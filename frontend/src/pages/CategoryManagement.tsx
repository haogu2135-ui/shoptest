import { useNavigate } from 'react-router-dom';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Form, Table } from 'antd';
import ShopInput, { ShopTextArea } from '../components/ShopInput';
import ShopPopconfirm from '../components/ShopPopconfirm';
import ShopModal from '../components/ShopModal';
import ShopTreeSelect from '../components/ShopTreeSelect';
import { BranchesOutlined, DeleteOutlined, EditOutlined, GlobalOutlined, PictureOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons';
import { ShopIcon, SI } from '../components/ShopIcon';
import { adminApi } from '../api/admin';
import { createApiAbortController } from '../api';
import type { AdminCategorySummary, Category } from '../types';
import {
  buildCategoryTree,
  descendantIdSet,
  flattenCategoryTree,
  getCategoryPath,
  toTreeOptions,
} from '../utils/categoryTree';
import { useLanguage } from '../i18n';
import { imageFallbacks, resolveApiAssetUrl } from '../utils/mediaAssets';
import PageError from '../components/PageError';
import { getApiErrorMessage } from '../utils/apiError';
import { adminTableCell } from '../utils/adminPageHelpers';
import { downloadBlob } from '../utils/adminDownload';
import { csvRow } from '../utils/csvExport';
import { CATEGORIES_DELETE_PERMISSION, CATEGORIES_WRITE_PERMISSION } from '../utils/roles';
import { useAdminPermissions } from '../hooks/useAdminPermissions';
import ShopButton from '../components/ShopButton';
import ShopProgress from '../components/ShopProgress';
import ShopTabs from '../components/ShopTabs';
import message from '../components/ShopMessage';
import ShopTag from '../components/ShopTag';
import ShopAlert from '../components/ShopAlert';
import ShopSpace from '../components/ShopSpace';
import ShopTypography from '../components/ShopTypography';
import ShopCard from '../components/ShopCard';
import ShopDivider from '../components/ShopDivider';
import ShopImage from '../components/ShopImage';
import './CategoryManagement.css';

const Title = ShopTypography.Title;
const Text = ShopTypography.Text;
const categoryImageFallback = imageFallbacks.category;
const resolveCategoryImage = (imageUrl?: string) => resolveApiAssetUrl(imageUrl, categoryImageFallback);
type CategoryLocalizedFields = {
  name?: string;
  description?: string;
};

type CategoryFormValues = {
  name: string;
  parentId?: number | null;
  imageUrl?: string;
  description?: string;
  localizedContent?: {
    en?: CategoryLocalizedFields;
    es?: CategoryLocalizedFields;
    zh?: CategoryLocalizedFields;
  };
};

const isFormValidationError = (error: unknown): error is { errorFields: unknown[] } => (
  Boolean(error) && typeof error === 'object' && Array.isArray((error as { errorFields?: unknown }).errorFields)
);

const CategoryManagement: React.FC = () => {
  const navigate = useNavigate();
  const [categories, setCategories] = useState<Category[]>([]);
  const [categorySummary, setCategorySummary] = useState<AdminCategorySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [categoryLoadError, setCategoryLoadError] = useState<string | null>(null);
  const [categorySnapshotLoaded, setCategorySnapshotLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [healthFilter, setHealthFilter] = useState<'missingImages' | 'localizationGaps' | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState('');
  const {
    error: permissionsError,
    reloadPermissions,
    hasPermission,
  } = useAdminPermissions();
  const categoriesRequestSeqRef = useRef(0);
  const categoriesAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const mutationRef = useRef(false);
  const [mutationPending, setMutationPending] = useState(false);
  const [form] = Form.useForm();
  const { t, language } = useLanguage();
  const canWriteCategories = hasPermission(CATEGORIES_WRITE_PERMISSION);
  const canDeleteCategories = hasPermission(CATEGORIES_DELETE_PERMISSION);
  const categoryActionDisabled = loading || Boolean(categoryLoadError) || !categorySnapshotLoaded || mutationPending;
  const categoryActionUnavailableMessage = categoryLoadError || (loading ? t('common.loading') : t('pages.categoryAdmin.fetchFailed'));

  const categoryTree = useMemo(() => buildCategoryTree(categories), [categories]);
  const flatCategories = useMemo(() => flattenCategoryTree(categoryTree), [categoryTree]);
  const byId = useMemo(() => {
    const next = new Map<number, Category>();
    for (const category of flatCategories) next.set(category.id, category);
    return next;
  }, [flatCategories]);
  const categoryHealth = useMemo(() => {
    const metrics = {
      rootCategories: 0,
      leafCategories: 0,
      missingImages: 0,
      missingEnglish: 0,
      missingSpanish: 0,
      shallowRoots: 0,
    };
    for (const category of flatCategories) {
      const isRoot = !category.parentId;
      const isLeaf = !category.children?.length;
      if (isRoot) metrics.rootCategories += 1;
      if (isLeaf) metrics.leafCategories += 1;
      if (!category.imageUrl?.trim()) metrics.missingImages += 1;
      if (!category.localizedContent?.en?.name?.trim()) metrics.missingEnglish += 1;
      if (!category.localizedContent?.es?.name?.trim()) metrics.missingSpanish += 1;
      if (isRoot && isLeaf) metrics.shallowRoots += 1;
    }
    const { rootCategories, leafCategories, missingImages, missingEnglish, missingSpanish, shallowRoots } = metrics;
    const localizationGaps = missingEnglish + missingSpanish;
    const score = Math.max(0, 100 - missingImages * 10 - localizationGaps * 7 - shallowRoots * 14);

    return {
      rootCategories,
      leafCategories,
      missingImages,
      localizationGaps,
      score,
    };
  }, [flatCategories]);

  const parentOptions = useMemo(() => {
    const blockedIds = editingCategory ? descendantIdSet(editingCategory) : new Set<number>();
    return toTreeOptions(categoryTree, (category) => category.level === 3 || blockedIds.has(category.id), language);
  }, [categoryTree, editingCategory, language]);
  const categoryPageLabel = t('pages.categoryAdmin.title');
  const getCategoryLabel = useCallback((category?: Category | null) => {
    if (!category) return t('pages.categoryAdmin.addTitle');
    return category.localizedContent?.[language]?.name
      || category.localizedContent?.en?.name
      || category.name
      || `${t('pages.categoryAdmin.name')} #${category.id}`;
  }, [language, t]);
  const getCategoryPathLabel = useCallback((category?: Category | null) => {
    if (!category) return t('pages.categoryAdmin.root');
    return getCategoryPath(flatCategories, category.id, language) || getCategoryLabel(category);
  }, [flatCategories, getCategoryLabel, language, t]);
  const categoryEditorLabel = editingCategory
    ? `${t('pages.categoryAdmin.editTitle')}: ${getCategoryLabel(editingCategory)}`
    : t('pages.categoryAdmin.addTitle');
  const categorySearchLabel = `${t('common.search')}: ${categoryPageLabel}`;
  const addRootCategoryLabel = `${t('pages.categoryAdmin.addRoot')}: ${categoryPageLabel}`;
  const categoryHealthLabels = {
    score: `${t('pages.categoryAdmin.healthScore')}: ${categoryHealth.score}`,
    roots: `${categoryPageLabel}: ${t('pages.categoryAdmin.rootCount')} ${categoryHealth.rootCategories}`,
    leaves: `${categoryPageLabel}: ${t('pages.categoryAdmin.leafCount')} ${categoryHealth.leafCategories}`,
    missingImages: `${categoryPageLabel}: ${t('pages.categoryAdmin.missingImages')} ${categoryHealth.missingImages}`,
    localizationGaps: `${categoryPageLabel}: ${t('pages.categoryAdmin.localizationGaps')} ${categoryHealth.localizationGaps}`,
  };

  const getCategoryReadiness = (category: Category) => {
    let count = 0;
    if (category.name?.trim()) count += 1;
    if (category.imageUrl?.trim()) count += 1;
    if (category.localizedContent?.en?.name?.trim()) count += 1;
    if (category.localizedContent?.es?.name?.trim()) count += 1;
    if (category.description?.trim() || category.localizedContent?.en?.description?.trim()) count += 1;
    return count;
  };

  const displayCategoryTree = useMemo(() => {
    const text = keyword.trim().toLowerCase();
    if (!text && !healthFilter) return categoryTree;

    const matches = (category: Category) => {
      if (healthFilter === 'missingImages' && Boolean(category.imageUrl?.trim())) return false;
      if (
        healthFilter === 'localizationGaps'
        && Boolean(category.localizedContent?.en?.name?.trim())
        && Boolean(category.localizedContent?.es?.name?.trim())
      ) {
        return false;
      }
      if (!text) return true;
      const contains = (value?: string | null) => Boolean(value && value.toLowerCase().includes(text));
      return contains(category.name)
        || contains(category.description)
        || contains(category.localizedContent?.en?.name)
        || contains(category.localizedContent?.en?.description)
        || contains(category.localizedContent?.es?.name)
        || contains(category.localizedContent?.es?.description)
        || contains(category.localizedContent?.zh?.name)
        || contains(category.localizedContent?.zh?.description)
        || contains(category.imageUrl)
        || contains(getCategoryPath(flatCategories, category.id, language));
    };

    const filterTree = (items: Category[]): Category[] => {
      const result: Category[] = [];
      for (const category of items) {
        const children = filterTree(category.children || []);
        if (matches(category) || children.length) result.push({ ...category, children });
      }
      return result;
    };

    return filterTree(categoryTree);
  }, [categoryTree, flatCategories, healthFilter, keyword, language]);

  const fetchCategories = useCallback(async () => {
    const requestSeq = categoriesRequestSeqRef.current + 1;
    categoriesRequestSeqRef.current = requestSeq;
    categoriesAbortRef.current?.abort();
    const abortController = createApiAbortController();
    categoriesAbortRef.current = abortController;
    setLoading(true);
    try {
      const [res, summaryRes] = await Promise.all([
        adminApi.getCategories({ signal: abortController.signal }),
        typeof adminApi?.getCategorySummary === 'function'
          ? Promise.resolve(adminApi.getCategorySummary({ signal: abortController.signal })).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (!mountedRef.current || abortController.signal.aborted || categoriesRequestSeqRef.current !== requestSeq) return;
      setCategoryLoadError(null);
      setCategories(res.data);
      if (summaryRes?.data) {
        setCategorySummary(summaryRes.data);
      }
      setCategorySnapshotLoaded(true);
    } catch (error: unknown) {
      if (!mountedRef.current || abortController.signal.aborted || categoriesRequestSeqRef.current !== requestSeq) return;
      const errorMessage = getApiErrorMessage(error, t('pages.categoryAdmin.fetchFailed'), language);
      setCategoryLoadError(errorMessage);
      message.error(errorMessage);
    } finally {
      if (categoriesAbortRef.current === abortController) categoriesAbortRef.current = null;
      if (mountedRef.current && categoriesRequestSeqRef.current === requestSeq) setLoading(false);
    }
  }, [language, t]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
    mountedRef.current = false;
    categoriesRequestSeqRef.current += 1;
    categoriesAbortRef.current?.abort();
    categoriesAbortRef.current = null;
    mutationRef.current = false;
    };
  }, []);

  useEffect(() => {
    fetchCategories();
  }, [fetchCategories]);

  const openModal = (category?: Category | null, parent?: Category | null) => {
    if (!canWriteCategories) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (categoryActionDisabled) {
      message.warning(categoryActionUnavailableMessage);
      return;
    }
    setEditingCategory(category || null);
    setImagePreviewUrl(category?.imageUrl || '');
    form.resetFields();
    form.setFieldsValue({
      name: category?.name,
      parentId: category ? category.parentId : parent?.id,
      imageUrl: category?.imageUrl,
      description: category?.description,
      localizedContent: {
        en: {
          name: category?.localizedContent?.en?.name || category?.name,
          description: category?.localizedContent?.en?.description || category?.description,
        },
        es: {
          name: category?.localizedContent?.es?.name,
          description: category?.localizedContent?.es?.description,
        },
        zh: {
          name: category?.localizedContent?.zh?.name,
          description: category?.localizedContent?.zh?.description,
        },
      },
    });
    setModalVisible(true);
  };

  const handleDelete = async (id: number) => {
    if (!mountedRef.current || mutationRef.current) return;
    if (!canDeleteCategories) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (categoryActionDisabled) {
      message.warning(categoryActionUnavailableMessage);
      return;
    }
    mutationRef.current = true;
    setMutationPending(true);
    try {
      await adminApi.deleteCategory(id);
      if (!mountedRef.current) return;
      message.success(t('messages.deleteSuccess'));
      if (mountedRef.current) await fetchCategories();
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.categoryAdmin.deleteChildFirst'), language));
    } finally {
      mutationRef.current = false;
      if (mountedRef.current) setMutationPending(false);
    }
  };

  const handleSubmit = async () => {
    if (!mountedRef.current || mutationRef.current) return;
    if (!canWriteCategories) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (categoryActionDisabled) {
      message.warning(categoryActionUnavailableMessage);
      return;
    }
    mutationRef.current = true;
    setMutationPending(true);
    try {
      const validatedValues = await form.validateFields() as CategoryFormValues;
      const allValues = (form.getFieldsValue(true) || {}) as Partial<CategoryFormValues>;
      const values: CategoryFormValues = {
        ...allValues,
        ...validatedValues,
        localizedContent: {
          ...(allValues.localizedContent || {}),
          ...(validatedValues.localizedContent || {}),
          en: {
            ...(allValues.localizedContent?.en || {}),
            ...(validatedValues.localizedContent?.en || {}),
          },
          es: {
            ...(allValues.localizedContent?.es || {}),
            ...(validatedValues.localizedContent?.es || {}),
          },
          zh: {
            ...(allValues.localizedContent?.zh || {}),
            ...(validatedValues.localizedContent?.zh || {}),
          },
        },
      };
      if (!mountedRef.current) return;
      setSaving(true);
      const localizedContent: Record<string, { name?: string; description?: string }> = {};
      let hasLocalizedContent = false;
      for (const locale of ['en', 'es', 'zh'] as const) {
        const localized = values.localizedContent?.[locale] || {};
        const name = localized.name?.trim();
        const description = localized.description?.trim();
        if (name || description) {
          hasLocalizedContent = true;
          localizedContent[locale] = {
            ...(name ? { name } : {}),
            ...(description ? { description } : {}),
          };
        }
      }
      const payload: Partial<Category> = {
        name: values.name.trim(),
        parentId: values.parentId || null,
        imageUrl: values.imageUrl?.trim() || undefined,
        description: values.description?.trim() || undefined,
        localizedContent: hasLocalizedContent ? localizedContent : null,
      };

      if (editingCategory) {
        await adminApi.updateCategory(editingCategory.id, payload);
      } else {
        await adminApi.createCategory(payload);
      }
      if (!mountedRef.current) return;
      message.success(editingCategory ? t('pages.categoryAdmin.updated') : t('pages.categoryAdmin.created'));
      setModalVisible(false);
      setEditingCategory(null);
      setImagePreviewUrl('');
      form.resetFields();
      if (mountedRef.current) await fetchCategories();
    } catch (error: unknown) {
      if (isFormValidationError(error)) return;
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.categoryAdmin.saveFailed'), language));
    } finally {
      mutationRef.current = false;
      if (mountedRef.current) {
        setSaving(false);
        setMutationPending(false);
      }
    }
  };

  const closeModal = () => {
    if (saving || mutationRef.current) return;
    setModalVisible(false);
    setEditingCategory(null);
    setImagePreviewUrl('');
    form.resetFields();
  };

  const handleExportCsv = () => {
    const header = csvRow([
      'ID',
      t('pages.categoryAdmin.name'),
      t('pages.categoryAdmin.level'),
      t('pages.categoryAdmin.parent'),
      t('common.image'),
      t('pages.categoryAdmin.readiness'),
    ]);
    const rows = flattenCategoryTree(displayCategoryTree).map((cat) => csvRow([
      cat.id,
      getCategoryPath(flatCategories, cat.id, language) || cat.name,
      cat.level || 1,
      cat.parentId ? getCategoryLabel(byId.get(cat.parentId)) : t('pages.categoryAdmin.root'),
      cat.imageUrl || '',
      getCategoryReadiness(cat),
    ]));
    const blob = new Blob([`\uFEFF${[header, ...rows].join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
    downloadBlob(blob, `categories-${new Date().toISOString().slice(0, 10)}.csv`);
    message.success(t('pages.categoryAdmin.exportSuccess'));
  };

  const columns = [
    {
      title: t('common.image'),
      dataIndex: 'imageUrl',
      key: 'imageUrl',
      width: 88,
      onCell: () => adminTableCell(t('common.image')),
      render: (url?: string, record?: Category) => {
        const imageLabel = record ? `${t('common.image')}: ${getCategoryLabel(record)}` : t('common.image');
        return (
          url ? (
            <ShopImage
              src={resolveCategoryImage(url)}
              alt={imageLabel}
              title={imageLabel}
              width={56}
              height={56}
              className="category-management-page__thumb"
              fallback={categoryImageFallback}
            />
          ) : (
            <div className="category-management-page__imagePlaceholder" role="img" aria-label={`${t('pages.categoryAdmin.missingImages')}: ${record ? getCategoryLabel(record) : t('common.image')}`} title={`${t('pages.categoryAdmin.missingImages')}: ${record ? getCategoryLabel(record) : t('common.image')}`} />
          )
        );
      },
    },
    {
      title: t('pages.categoryAdmin.name'),
      dataIndex: 'name',
      key: 'name',
      width: 220,
      onCell: () => adminTableCell(t('pages.categoryAdmin.name')),
      render: (name: string, record: Category) => (
        <ShopSpace direction="vertical" size={0}>
          <Text strong>{record.localizedContent?.[language]?.name || record.localizedContent?.en?.name || name}</Text>
          <Text type="secondary" className="category-management-metaText">
            {getCategoryPath(flatCategories, record.id, language)}
          </Text>
        </ShopSpace>
      ),
    },
    {
      title: t('pages.categoryAdmin.level'),
      dataIndex: 'level',
      key: 'level',
      width: 100,
      onCell: () => adminTableCell(t('pages.categoryAdmin.level')),
      render: (level: number) => <ShopTag color={level === 1 ? 'orange' : level === 2 ? 'blue' : 'green'}>{t('pages.categoryAdmin.levelValue', { level: level || 1 })}</ShopTag>,
    },
    {
      title: t('pages.categoryAdmin.parent'),
      dataIndex: 'parentId',
      key: 'parentId',
      width: 180,
      onCell: () => adminTableCell(t('pages.categoryAdmin.parent')),
      render: (parentId?: number | null) => {
        const parent = parentId ? byId.get(parentId) : null;
        return parent ? parent.localizedContent?.[language]?.name || parent.localizedContent?.en?.name || parent.name : t('pages.categoryAdmin.root');
      },
    },
    {
      title: t('pages.categoryAdmin.description'),
      dataIndex: 'description',
      key: 'description',
      ellipsis: true,
      onCell: () => adminTableCell(t('pages.categoryAdmin.description')),
      render: (description: string, record: Category) => record.localizedContent?.[language]?.description || record.localizedContent?.en?.description || description,
    },
    {
      title: t('pages.categoryAdmin.readiness'),
      key: 'readiness',
      width: 140,
      onCell: () => adminTableCell(t('pages.categoryAdmin.readiness')),
      render: (_: unknown, record: Category) => {
        const readySignals = getCategoryReadiness(record);
        const readinessLabel = `${t('pages.categoryAdmin.readiness')}: ${getCategoryLabel(record)} ${t('pages.categoryAdmin.readySignals', { count: readySignals })}`;
        return (
          <ShopTag color={readySignals >= 5 ? 'green' : readySignals >= 3 ? 'orange' : 'red'} aria-label={readinessLabel} title={readinessLabel}>
            {t('pages.categoryAdmin.readySignals', { count: readySignals })}
          </ShopTag>
        );
      },
    },
    {
      title: t('common.actions'),
      key: 'action',
      width: 280,
      onCell: () => adminTableCell(t('common.actions')),
      render: (_: unknown, record: Category) => {
        const categoryName = getCategoryLabel(record);
        const childActionLabel = `${t('pages.categoryAdmin.child')}: ${categoryName}`;
        const editActionLabel = `${t('common.edit')}: ${categoryName}`;
        const deleteActionLabel = `${t('common.delete')}: ${categoryName}`;
        return (
          <ShopSpace size="small">
            {canWriteCategories && (record.level || 1) < 3 ? (
              <ShopButton icon={<PlusOutlined />} size="small" disabled={categoryActionDisabled} aria-label={childActionLabel} title={childActionLabel} onClick={() => openModal(null, record)}>
                {t('pages.categoryAdmin.child')}
              </ShopButton>
            ) : null}
            {canWriteCategories ? <ShopButton icon={<EditOutlined />} size="small" disabled={categoryActionDisabled} aria-label={editActionLabel} title={editActionLabel} onClick={() => openModal(record)}>
              {t('common.edit')}
            </ShopButton> : null}
            {canDeleteCategories ? (
              <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
                title={t('pages.categoryAdmin.deleteConfirm')}
                description={categoryName}
                onConfirm={() => handleDelete(record.id)}
                disabled={categoryActionDisabled}
                okText={t('common.confirm')}
                cancelText={t('common.cancel')}
                okButtonProps={{ danger: true, disabled: categoryActionDisabled, 'aria-label': deleteActionLabel, title: deleteActionLabel }}
                cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${categoryName}`, title: `${t('common.cancel')}: ${categoryName}` }}
              >
                <ShopButton icon={<DeleteOutlined />} danger size="small" disabled={categoryActionDisabled} aria-label={deleteActionLabel} title={deleteActionLabel}>
                  {t('common.delete')}
                </ShopButton>
              </ShopPopconfirm>
            ) : null}
          </ShopSpace>
        );
      },
    },
  ];

  const showInitialCategoryLoading = loading && !categorySnapshotLoaded;
  const categorySnapshotUnavailable = Boolean(categoryLoadError) && !categorySnapshotLoaded;
  const canRenderCategorySnapshot = !showInitialCategoryLoading && !categorySnapshotUnavailable;

  return (
    <div className={`category-management-page category-management-page--${language}`}>
      <Title level={3} className="category-management-page__title">
        {t('pages.categoryAdmin.title')}
      </Title>
      {permissionsError ? (
        <ShopAlert
          className="category-management-page__alert"
          type="warning"
          showIcon
          message={t('common.permissionsLoadWarning')}
          action={(
            <ShopButton size="small" onClick={() => { void reloadPermissions(); }}>
              {t('common.retryPermissions')}
            </ShopButton>
          )}
        />
      ) : null}
      <ShopDivider />

      {categoryLoadError && categorySnapshotLoaded ? (
        <ShopAlert
          className="category-management-page__alert"
          type="warning"
          showIcon
          message={categoryLoadError}
          description={t('pages.categoryAdmin.staleDataWarning')}
          action={(
            <ShopSpace wrap data-admin-categories-stale-recovery="true">
              <ShopButton size="small" type="primary" loading={loading} onClick={fetchCategories}>
                {t('common.retry')}
              </ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin')}>{t('pages.adminDashboard.title')}</ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin/products')}>{t('pages.adminDashboard.products')}</ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin/orders')}>{t('pages.adminDashboard.orders')}</ShopButton>
            </ShopSpace>
          )}
        />
      ) : null}

      {categoryLoadError && !categorySnapshotLoaded ? (
        <div className="category-management-page__error" data-admin-categories-load-recovery="true">
          <PageError
            title={t('pages.categoryAdmin.fetchFailed')}
            description={categoryLoadError}
            actions={[
              { key: 'retry', label: t('common.retry'), onClick: () => { void fetchCategories(); }, type: 'primary' },
              { key: 'dashboard', label: t('pages.adminDashboard.title'), onClick: () => navigate('/admin'), type: 'default' },
              { key: 'products', label: t('pages.adminDashboard.products'), onClick: () => navigate('/admin/products'), type: 'default' },
              { key: 'orders', label: t('pages.adminDashboard.orders'), onClick: () => navigate('/admin/orders'), type: 'default' },
            ]}
          />
        </div>
      ) : null}

      {showInitialCategoryLoading ? (
        <ShopCard
          className="category-management-page__loadingState"
          loading
          role="status"
          aria-live="polite"
          aria-busy="true"
          aria-label={t('common.loading')}
        />
      ) : null}

      {canRenderCategorySnapshot ? (
        <>
      <ShopCard className="category-management-page__toolbar">
        <ShopSpace wrap>
          <Text type="secondary">{t('pages.categoryAdmin.healthSubtitle')}</Text>
          <ShopInput
            allowClear
            prefix={<SearchOutlined />}
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            disabled={categoryActionDisabled}
            placeholder={t('common.search')}
            className="category-management-page__keywordInput"
            aria-label={categorySearchLabel}
            title={categorySearchLabel}
          />
          {categorySummary ? (
            <ShopTag color="green" data-testid="category-summary-products-tag">
              {t('pages.categoryAdmin.categoriesWithProducts', {
                count: categorySummary.categoriesWithProducts,
                depth: categorySummary.maxDepth,
              })}
            </ShopTag>
          ) : null}
          <ShopButton
            icon={<ShopIcon path={SI.download} />}
            disabled={categoryActionDisabled || displayCategoryTree.length === 0}
            aria-label={`${t('pages.categoryAdmin.exportCsv')}: ${categoryPageLabel}`}
            title={`${t('pages.categoryAdmin.exportCsv')}: ${categoryPageLabel}`}
            onClick={handleExportCsv}
          >
            {t('pages.categoryAdmin.exportCsv')}
          </ShopButton>
          {canWriteCategories ? (
            <ShopButton type="primary" icon={<PlusOutlined />} disabled={categoryActionDisabled} aria-label={addRootCategoryLabel} title={addRootCategoryLabel} onClick={() => openModal()}>
              {t('pages.categoryAdmin.addRoot')}
            </ShopButton>
          ) : null}
        </ShopSpace>
      </ShopCard>

      <section className="category-management-page__health" aria-label={t('pages.categoryAdmin.healthTitle')}>
        <div className="category-management-page__healthCopy">
          <Text className="category-management-page__eyebrow">{t('pages.categoryAdmin.healthEyebrow')}</Text>
          <Title level={5}>{t('pages.categoryAdmin.healthTitle')}</Title>
          <Text type="secondary">{t('pages.categoryAdmin.healthDescription')}</Text>
        </div>
        <div className="category-management-page__score" role="group" aria-label={categoryHealthLabels.score} title={categoryHealthLabels.score}>
          <ShopProgress
            type="circle"
            percent={categoryHealth.score}
            width={86}
            strokeColor={categoryHealth.score >= 80 ? '#2f855a' : categoryHealth.score >= 60 ? '#d97706' : '#dc2626'}
            format={(value) => `${value || 0}`}
          />
          <Text type="secondary">{t('pages.categoryAdmin.healthScore')}</Text>
        </div>
        <div className="category-management-page__healthGrid">
          <div className="category-management-page__healthItem is-ok" role="group" aria-label={categoryHealthLabels.roots} title={categoryHealthLabels.roots}>
            <BranchesOutlined />
            <strong>{categoryHealth.rootCategories}</strong>
            <span>{t('pages.categoryAdmin.rootCount')}</span>
          </div>
          <div className="category-management-page__healthItem is-ok" role="group" aria-label={categoryHealthLabels.leaves} title={categoryHealthLabels.leaves}>
            <BranchesOutlined />
            <strong>{categoryHealth.leafCategories}</strong>
            <span>{t('pages.categoryAdmin.leafCount')}</span>
          </div>
          <button
            type="button"
            className={`category-management-page__healthItem ${categoryHealth.missingImages ? 'is-risk' : 'is-ok'}${healthFilter === 'missingImages' ? ' is-active' : ''}`}
            aria-pressed={healthFilter === 'missingImages'}
            aria-label={categoryHealthLabels.missingImages}
            title={categoryHealthLabels.missingImages}
            onClick={() => setHealthFilter((prev) => (prev === 'missingImages' ? null : 'missingImages'))}
          >
            <PictureOutlined />
            <strong>{categoryHealth.missingImages}</strong>
            <span>{t('pages.categoryAdmin.missingImages')}</span>
          </button>
          <button
            type="button"
            className={`category-management-page__healthItem ${categoryHealth.localizationGaps ? 'is-risk' : 'is-ok'}${healthFilter === 'localizationGaps' ? ' is-active' : ''}`}
            aria-pressed={healthFilter === 'localizationGaps'}
            aria-label={categoryHealthLabels.localizationGaps}
            title={categoryHealthLabels.localizationGaps}
            onClick={() => setHealthFilter((prev) => (prev === 'localizationGaps' ? null : 'localizationGaps'))}
          >
            <GlobalOutlined />
            <strong>{categoryHealth.localizationGaps}</strong>
            <span>{t('pages.categoryAdmin.localizationGaps')}</span>
          </button>
        </div>
      </section>

      <Table
        className="admin-shared-card-table"
        columns={columns}
        dataSource={displayCategoryTree}
        rowKey="id"
        loading={loading}
        bordered
        size="middle"
        pagination={false}
        scroll={{ x: 1240 }}
        locale={{
          emptyText: (keyword.trim() || healthFilter) ? (
            <div className="category-management-page__filteredEmpty">
              <Text strong>{t('common.filteredEmptyTitle')}</Text>
              <Text type="secondary">{t('common.filteredEmptyDescription')}</Text>
              <ShopButton size="small" onClick={() => { setKeyword(''); setHealthFilter(null); }}>
                {t('common.resetFilters')}
              </ShopButton>
            </div>
          ) : undefined,
        }}
      />
        </>
      ) : null}

      <ShopModal
        className="profile-mobile-safe-modal category-management-page__editorModal"
        title={editingCategory ? t('pages.categoryAdmin.editTitle') : t('pages.categoryAdmin.addTitle')}
        open={modalVisible}
        onOk={handleSubmit}
        onClose={closeModal}
        confirmLoading={saving}
        okText={t('common.save')}
        cancelText={t('common.cancel')}
        okButtonProps={{ disabled: categoryActionDisabled, 'aria-label': `${t('common.save')}: ${categoryEditorLabel}`, title: `${t('common.save')}: ${categoryEditorLabel}` }}
        cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${categoryEditorLabel}`, title: `${t('common.cancel')}: ${categoryEditorLabel}` }}
      >
        <Form form={form} layout="vertical">
          <Form.Item name="name" label={t('pages.categoryAdmin.name')} rules={[{ required: true, message: t('pages.categoryAdmin.nameRequired') }]}>
            <ShopInput maxLength={100} showCount placeholder={t('pages.categoryAdmin.namePlaceholder')} aria-label={`${categoryEditorLabel}: ${t('pages.categoryAdmin.name')}`} title={`${categoryEditorLabel}: ${t('pages.categoryAdmin.name')}`} />
          </Form.Item>

          <ShopDivider>{t('pages.categoryAdmin.languageSettings')}</ShopDivider>
          <ShopTabs
            keepMounted
            items={[
              {
                key: 'en',
                label: t('pages.categoryAdmin.english'),
                children: (
                  <>
                    <Form.Item name={['localizedContent', 'en', 'name']} label={t('pages.categoryAdmin.englishName')}>
                      <ShopInput maxLength={100} showCount placeholder={t('pages.categoryAdmin.namePlaceholder')} aria-label={`${categoryEditorLabel}: ${t('pages.categoryAdmin.englishName')}`} title={`${categoryEditorLabel}: ${t('pages.categoryAdmin.englishName')}`} />
                    </Form.Item>
                    <Form.Item name={['localizedContent', 'en', 'description']} label={t('pages.categoryAdmin.englishDescription')}>
                      <ShopTextArea rows={3} maxLength={500} showCount placeholder={t('pages.categoryAdmin.descriptionPlaceholder')} aria-label={`${categoryEditorLabel}: ${t('pages.categoryAdmin.englishDescription')}`} title={`${categoryEditorLabel}: ${t('pages.categoryAdmin.englishDescription')}`} />
                    </Form.Item>
                  </>
                ),
              },
              {
                key: 'es',
                label: t('pages.categoryAdmin.spanish'),
                children: (
                  <>
                    <Form.Item name={['localizedContent', 'es', 'name']} label={t('pages.categoryAdmin.spanishName')}>
                      <ShopInput maxLength={100} showCount placeholder={t('pages.categoryAdmin.namePlaceholder')} aria-label={`${categoryEditorLabel}: ${t('pages.categoryAdmin.spanishName')}`} title={`${categoryEditorLabel}: ${t('pages.categoryAdmin.spanishName')}`} />
                    </Form.Item>
                    <Form.Item name={['localizedContent', 'es', 'description']} label={t('pages.categoryAdmin.spanishDescription')}>
                      <ShopTextArea rows={3} maxLength={500} showCount placeholder={t('pages.categoryAdmin.descriptionPlaceholder')} aria-label={`${categoryEditorLabel}: ${t('pages.categoryAdmin.spanishDescription')}`} title={`${categoryEditorLabel}: ${t('pages.categoryAdmin.spanishDescription')}`} />
                    </Form.Item>
                  </>
                ),
              },
              {
                key: 'zh',
                label: t('pages.categoryAdmin.chinese'),
                children: (
                  <>
                    <Form.Item name={['localizedContent', 'zh', 'name']} label={t('pages.categoryAdmin.chineseName')}>
                      <ShopInput maxLength={100} showCount placeholder={t('pages.categoryAdmin.namePlaceholder')} aria-label={`${categoryEditorLabel}: ${t('pages.categoryAdmin.chineseName')}`} title={`${categoryEditorLabel}: ${t('pages.categoryAdmin.chineseName')}`} />
                    </Form.Item>
                    <Form.Item name={['localizedContent', 'zh', 'description']} label={t('pages.categoryAdmin.chineseDescription')}>
                      <ShopTextArea rows={3} maxLength={500} showCount placeholder={t('pages.categoryAdmin.descriptionPlaceholder')} aria-label={`${categoryEditorLabel}: ${t('pages.categoryAdmin.chineseDescription')}`} title={`${categoryEditorLabel}: ${t('pages.categoryAdmin.chineseDescription')}`} />
                    </Form.Item>
                  </>
                ),
              },
            ]}
          />

          <Form.Item name="parentId" label={t('pages.categoryAdmin.parent')}>
            <ShopTreeSelect
              allowClear
              treeDefaultExpandAll
              placeholder={t('pages.categoryAdmin.noParent')}
              treeData={parentOptions}
              popupClassName="shop-mobile-popup-layer"
              ariaLabel={`${categoryEditorLabel}: ${t('pages.categoryAdmin.parent')}`}
              title={`${categoryEditorLabel}: ${t('pages.categoryAdmin.parent')} ${editingCategory ? getCategoryPathLabel(editingCategory) : t('pages.categoryAdmin.root')}`}
            />
          </Form.Item>

          <Form.Item name="imageUrl" label={t('pages.categoryAdmin.imageUrl')}>
            <ShopInput maxLength={500} showCount placeholder="https://..." onChange={(event) => setImagePreviewUrl(event.target.value)} aria-label={`${categoryEditorLabel}: ${t('pages.categoryAdmin.imageUrl')}`} title={`${categoryEditorLabel}: ${t('pages.categoryAdmin.imageUrl')}`} />
          </Form.Item>

          {imagePreviewUrl ? (
            <div className="category-management-page__preview">
              <ShopImage
                src={resolveCategoryImage(imagePreviewUrl)}
                alt={`${t('common.image')}: ${editingCategory ? getCategoryLabel(editingCategory) : t('pages.categoryAdmin.addTitle')}`}
                title={`${t('common.image')}: ${editingCategory ? getCategoryLabel(editingCategory) : t('pages.categoryAdmin.addTitle')}`}
                width={180}
                height={120}
                className="category-management-page__preview"
                fallback={categoryImageFallback}
              />
            </div>
          ) : null}

          <Form.Item name="description" label={t('pages.categoryAdmin.description')}>
            <ShopTextArea rows={3} maxLength={500} showCount placeholder={t('pages.categoryAdmin.descriptionPlaceholder')} aria-label={`${categoryEditorLabel}: ${t('pages.categoryAdmin.description')}`} title={`${categoryEditorLabel}: ${t('pages.categoryAdmin.description')}`} />
          </Form.Item>
        </Form>
      </ShopModal>
    </div>
  );
};

export default CategoryManagement;
