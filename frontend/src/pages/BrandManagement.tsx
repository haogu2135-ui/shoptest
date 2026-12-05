import { useNavigate } from 'react-router-dom';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Form, Table } from 'antd';
import ShopInput, { ShopTextArea } from '../components/ShopInput';
import ShopPopconfirm from '../components/ShopPopconfirm';
import ShopSelect from '../components/ShopSelect';
import ShopInputNumber from '../components/ShopInputNumber';
import ShopModal from '../components/ShopModal';
import { AppstoreOutlined, CheckCircleOutlined, DeleteOutlined, EditOutlined, GlobalOutlined, PictureOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons';
import { ShopIcon, SI } from '../components/ShopIcon';
import { createApiAbortController } from '../api';
import { adminApi } from '../api/admin';
import type { AdminBrandSummary, Brand } from '../types';
import { useLanguage } from '../i18n';
import { useAdminPermissions } from '../hooks/useAdminPermissions';
import { imageFallbacks, resolveApiAssetUrl } from '../utils/mediaAssets';
import PageError from '../components/PageError';
import { getApiErrorMessage } from '../utils/apiError';
import { adminTableCell } from '../utils/adminPageHelpers';
import { downloadBlob } from '../utils/adminDownload';
import { csvRow } from '../utils/csvExport';
import { BRANDS_DELETE_PERMISSION, BRANDS_WRITE_PERMISSION } from '../utils/roles';
import ShopButton from '../components/ShopButton';
import ShopProgress from '../components/ShopProgress';
import ShopTag from '../components/ShopTag';
import ShopAlert from '../components/ShopAlert';
import ShopSpace from '../components/ShopSpace';
import ShopTypography from '../components/ShopTypography';
import ShopCard from '../components/ShopCard';
import ShopDivider from '../components/ShopDivider';
import ShopImage from '../components/ShopImage';
import message from '../components/ShopMessage';
import './BrandManagement.css';

const Title = ShopTypography.Title;
const Text = ShopTypography.Text;
const brandImageFallback = imageFallbacks.brand;
const resolveBrandImage = (imageUrl?: string) => resolveApiAssetUrl(imageUrl, brandImageFallback);
const mobilePopupClassNames = { popup: { root: 'shop-mobile-popup-layer' } };
const brandAdminTableCell = (label: string): React.TdHTMLAttributes<HTMLElement> & Record<'data-label', string> => adminTableCell(label);
const isFormValidationError = (error: unknown): error is { errorFields: unknown[] } => (
  Boolean(error) && typeof error === 'object' && Array.isArray((error as { errorFields?: unknown }).errorFields)
);

const statusColors: Record<string, string> = {
  ACTIVE: 'green',
  INACTIVE: 'default',
};

type BrandHealthFilter = 'active' | 'missingLogo' | 'missingWebsite' | 'weakDescription' | null;

const BrandManagement: React.FC = () => {
  const navigate = useNavigate();
  const [brands, setBrands] = useState<Brand[]>([]);
  const [brandSummary, setBrandSummary] = useState<AdminBrandSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [brandLoadError, setBrandLoadError] = useState<string | null>(null);
  const [brandSnapshotLoaded, setBrandSnapshotLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState<string | undefined>();
  const [healthFilter, setHealthFilter] = useState<BrandHealthFilter>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [editingBrand, setEditingBrand] = useState<Brand | null>(null);
  const [logoPreviewUrl, setLogoPreviewUrl] = useState('');
  const { hasPermission } = useAdminPermissions();
  const brandsRequestSeqRef = useRef(0);
  const brandsAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const mutationRef = useRef(false);
  const [mutationPending, setMutationPending] = useState(false);
  const [form] = Form.useForm();
  const { t, language } = useLanguage();
  const canWriteBrands = hasPermission(BRANDS_WRITE_PERMISSION);
  const canDeleteBrands = hasPermission(BRANDS_DELETE_PERMISSION);
  const brandActionDisabled = loading || Boolean(brandLoadError) || !brandSnapshotLoaded || mutationPending;
  const brandActionUnavailableMessage = brandLoadError || (loading ? t('common.loading') : t('pages.brandAdmin.fetchFailed'));
  const formatBrandStatus = useCallback((status?: string) => {
    const rawStatus = String(status || '').trim();
    const normalizedStatus = (rawStatus || 'ACTIVE').toUpperCase();
    if (normalizedStatus === 'ACTIVE' || normalizedStatus === 'INACTIVE') {
      return t(`status.${normalizedStatus}`);
    }
    return rawStatus || '-';
  }, [t]);

  const brandHealth = useMemo(() => {
    const metrics = brands.reduce((acc, brand) => {
      if ((brand.status || 'ACTIVE') === 'ACTIVE') acc.active += 1;
      if (!brand.logoUrl?.trim()) acc.missingLogo += 1;
      if (!brand.websiteUrl?.trim()) acc.missingWebsite += 1;
      if ((brand.description?.trim().length || 0) < 24) acc.weakDescription += 1;
      const key = String(brand.sortOrder ?? 0);
      const nextCount = (acc.duplicateSortKeys[key] || 0) + 1;
      acc.duplicateSortKeys[key] = nextCount;
      if (nextCount === 2) acc.sortConflicts += 1;
      return acc;
    }, {
      active: 0,
      missingLogo: 0,
      missingWebsite: 0,
      weakDescription: 0,
      sortConflicts: 0,
      duplicateSortKeys: {} as Record<string, number>,
    });
    const score = Math.max(0, 100 - metrics.missingLogo * 18 - metrics.missingWebsite * 12 - metrics.weakDescription * 10 - metrics.sortConflicts * 8);

    return {
      active: metrics.active,
      missingLogo: metrics.missingLogo,
      missingWebsite: metrics.missingWebsite,
      weakDescription: metrics.weakDescription,
      score,
    };
  }, [brands]);
  const getBrandLabel = (brand?: Pick<Brand, 'id' | 'name'> | null) => {
    const name = String(brand?.name || '').trim();
    if (name) return name;
    return brand?.id ? `${t('pages.brandAdmin.brand')} #${brand.id}` : t('pages.brandAdmin.addTitle');
  };
  const brandPageLabel = t('pages.brandAdmin.title');
  const brandSearchRegionLabel = `${brandPageLabel} - ${t('common.search')}`;
  const brandSearchInputLabel = `${t('common.search')}: ${brandPageLabel}`;
  const selectedStatusLabel = statusFilter === 'ACTIVE'
    ? t('status.ACTIVE')
    : statusFilter === 'INACTIVE'
      ? t('status.INACTIVE')
      : t('common.all');
  const brandStatusFilterLabel = `${t('common.status')}: ${brandPageLabel} - ${selectedStatusLabel}`;
  const addBrandActionLabel = `${t('pages.brandAdmin.addBrand')}: ${brandPageLabel}`;
  const editorTitle = editingBrand ? t('pages.brandAdmin.editTitle') : t('pages.brandAdmin.addTitle');
  const editorTargetLabel = editingBrand ? `${editorTitle}: ${getBrandLabel(editingBrand)}` : editorTitle;
  const brandNameFieldLabel = `${editorTargetLabel} - ${t('pages.brandAdmin.brandName')}`;
  const logoUrlFieldLabel = `${editorTargetLabel} - ${t('pages.brandAdmin.logoUrl')}`;
  const websiteUrlFieldLabel = `${editorTargetLabel} - ${t('pages.brandAdmin.websiteUrl')}`;
  const descriptionFieldLabel = `${editorTargetLabel} - ${t('pages.brandAdmin.description')}`;
  const statusFieldLabel = `${editorTargetLabel} - ${t('common.status')}`;
  const sortOrderFieldLabel = `${editorTargetLabel} - ${t('pages.brandAdmin.sortOrder')}`;
  const saveBrandActionLabel = `${t('common.save')}: ${editorTargetLabel}`;
  const cancelBrandActionLabel = `${t('common.cancel')}: ${editorTargetLabel}`;
  const healthScoreLabel = `${t('pages.brandAdmin.healthScore')}: ${brandHealth.score}`;
  const activeBrandsMetricLabel = `${t('pages.brandAdmin.activeBrands')}: ${brandHealth.active}`;
  const missingLogoMetricLabel = `${t('pages.brandAdmin.missingLogo')}: ${brandHealth.missingLogo}`;
  const missingWebsiteMetricLabel = `${t('pages.brandAdmin.missingWebsite')}: ${brandHealth.missingWebsite}`;
  const weakDescriptionMetricLabel = `${t('pages.brandAdmin.weakDescription')}: ${brandHealth.weakDescription}`;

  const getBrandReadiness = (brand: Brand) => [
    brand.name?.trim(),
    brand.logoUrl?.trim(),
    brand.websiteUrl?.trim(),
    (brand.description?.trim().length || 0) >= 24,
    (brand.status || 'ACTIVE') === 'ACTIVE',
  ].filter(Boolean).length;

  const filteredBrands = useMemo(() => {
    const text = keyword.trim().toLowerCase();
    return brands.filter((brand) => {
      const status = brand.status || 'ACTIVE';
      if (statusFilter && status !== statusFilter) return false;
      if (healthFilter === 'active' && status !== 'ACTIVE') return false;
      if (healthFilter === 'missingLogo' && Boolean(brand.logoUrl?.trim())) return false;
      if (healthFilter === 'missingWebsite' && Boolean(brand.websiteUrl?.trim())) return false;
      if (healthFilter === 'weakDescription' && (brand.description?.trim().length || 0) >= 24) return false;
      if (!text) return true;
      return [brand.name, brand.description, brand.logoUrl, brand.websiteUrl, status, brand.sortOrder]
        .some((value) => String(value || '').toLowerCase().includes(text));
    });
  }, [brands, healthFilter, keyword, statusFilter]);

  const toggleHealthFilter = (nextFilter: Exclude<BrandHealthFilter, null>) => {
    setHealthFilter((prev) => (prev === nextFilter ? null : nextFilter));
  };

  const fetchBrands = useCallback(async () => {
    const requestSeq = brandsRequestSeqRef.current + 1;
    brandsRequestSeqRef.current = requestSeq;
    brandsAbortRef.current?.abort();
    const abortController = createApiAbortController();
    brandsAbortRef.current = abortController;
    setLoading(true);
    try {
      const [response, summaryResponse] = await Promise.all([
        adminApi.getBrands(undefined, { signal: abortController.signal }),
        typeof adminApi?.getBrandSummary === 'function'
          ? Promise.resolve(adminApi.getBrandSummary({ signal: abortController.signal })).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (!mountedRef.current || abortController.signal.aborted || brandsRequestSeqRef.current !== requestSeq) return;
      setBrandLoadError(null);
      setBrands(response.data);
      if (summaryResponse?.data) {
        setBrandSummary(summaryResponse.data);
      }
      setBrandSnapshotLoaded(true);
    } catch (error: unknown) {
      if (!mountedRef.current || abortController.signal.aborted || brandsRequestSeqRef.current !== requestSeq) return;
      const errorMessage = getApiErrorMessage(error, t('pages.brandAdmin.fetchFailed'), language);
      setBrandLoadError(errorMessage);
      message.error(errorMessage);
    } finally {
      if (brandsAbortRef.current === abortController) brandsAbortRef.current = null;
      if (mountedRef.current && brandsRequestSeqRef.current === requestSeq) setLoading(false);
    }
  }, [language, t]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
    mountedRef.current = false;
    brandsRequestSeqRef.current += 1;
    brandsAbortRef.current?.abort();
    brandsAbortRef.current = null;
    mutationRef.current = false;
    };
  }, []);

  useEffect(() => {
    fetchBrands();
  }, [fetchBrands]);

  const openModal = (brand?: Brand) => {
    if (!canWriteBrands) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (brandActionDisabled) {
      message.warning(brandActionUnavailableMessage);
      return;
    }
    setEditingBrand(brand || null);
    setLogoPreviewUrl(brand?.logoUrl || '');
    form.resetFields();
    form.setFieldsValue({
      name: brand?.name,
      description: brand?.description,
      logoUrl: brand?.logoUrl,
      websiteUrl: brand?.websiteUrl,
      status: brand?.status || 'ACTIVE',
      sortOrder: brand?.sortOrder || 0,
    });
    setModalVisible(true);
  };

  const handleSubmit = async () => {
    if (!mountedRef.current || mutationRef.current) return;
    if (!canWriteBrands) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (brandActionDisabled) {
      message.warning(brandActionUnavailableMessage);
      return;
    }
    mutationRef.current = true;
    setMutationPending(true);
    try {
      const values = await form.validateFields();
      if (!mountedRef.current) return;
      setSaving(true);
      const payload = {
        name: values.name.trim(),
        description: values.description?.trim() || null,
        logoUrl: values.logoUrl?.trim() || null,
        websiteUrl: values.websiteUrl?.trim() || null,
        status: values.status || 'ACTIVE',
        sortOrder: values.sortOrder ?? 0,
      };
      if (editingBrand) {
        await adminApi.updateBrand(editingBrand.id, payload);
      } else {
        await adminApi.createBrand(payload);
      }
      if (!mountedRef.current) return;
      message.success(editingBrand ? t('pages.brandAdmin.updated') : t('pages.brandAdmin.created'));
      setModalVisible(false);
      setEditingBrand(null);
      setLogoPreviewUrl('');
      form.resetFields();
      if (mountedRef.current) await fetchBrands();
    } catch (error: unknown) {
      if (isFormValidationError(error)) return;
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.brandAdmin.saveFailed'), language));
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
    setEditingBrand(null);
    setLogoPreviewUrl('');
    form.resetFields();
  };

  const handleDelete = async (id: number) => {
    if (!mountedRef.current || mutationRef.current) return;
    if (!canDeleteBrands) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (brandActionDisabled) {
      message.warning(brandActionUnavailableMessage);
      return;
    }
    mutationRef.current = true;
    setMutationPending(true);
    try {
      await adminApi.deleteBrand(id);
      if (!mountedRef.current) return;
      message.success(t('pages.brandAdmin.deleted'));
      if (mountedRef.current) await fetchBrands();
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.brandAdmin.deleteFailed'), language));
    } finally {
      mutationRef.current = false;
      if (mountedRef.current) setMutationPending(false);
    }
  };

  const handleToggleStatus = async (record: Brand) => {
    if (!mountedRef.current || mutationRef.current) return;
    if (!canWriteBrands) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (brandActionDisabled) {
      message.warning(brandActionUnavailableMessage);
      return;
    }
    const currentStatus = String(record.status || 'ACTIVE').trim().toUpperCase();
    const nextStatus = currentStatus === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    mutationRef.current = true;
    setMutationPending(true);
    try {
      if (typeof adminApi?.updateBrandStatus === 'function') {
        await adminApi.updateBrandStatus(record.id, nextStatus);
      } else {
        await adminApi.updateBrand(record.id, {
          name: record.name,
          description: record.description,
          logoUrl: record.logoUrl,
          websiteUrl: record.websiteUrl,
          status: nextStatus,
          sortOrder: record.sortOrder ?? 0,
        });
      }
      if (!mountedRef.current) return;
      message.success(t(nextStatus === 'ACTIVE' ? 'pages.brandAdmin.enabledSuccess' : 'pages.brandAdmin.disabledSuccess'));
      if (mountedRef.current) await fetchBrands();
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.brandAdmin.saveFailed'), language));
    } finally {
      mutationRef.current = false;
      if (mountedRef.current) setMutationPending(false);
    }
  };

  const handleExportCsv = () => {
    const header = csvRow([
      'ID',
      t('pages.brandAdmin.brandName'),
      t('common.status'),
      t('pages.brandAdmin.websiteUrl'),
      t('pages.brandAdmin.sortOrder'),
      t('pages.brandAdmin.readiness'),
    ]);
    const rows = filteredBrands.map((brand) => csvRow([
      brand.id,
      brand.name,
      brand.status || 'ACTIVE',
      brand.websiteUrl || '',
      brand.sortOrder ?? 0,
      getBrandReadiness(brand),
    ]));
    const blob = new Blob([`\uFEFF${[header, ...rows].join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
    downloadBlob(blob, `brands-${new Date().toISOString().slice(0, 10)}.csv`);
    message.success(t('pages.brandAdmin.exportSuccess'));
  };

  const columns = [
    {
      title: t('pages.brandAdmin.logo'),
      dataIndex: 'logoUrl',
      key: 'logoUrl',
      width: 88,
      onCell: () => brandAdminTableCell(t('pages.brandAdmin.logo')),
      render: (url?: string, record?: Brand) => {
        const brandLabel = getBrandLabel(record);
        const logoLabel = `${t('pages.brandAdmin.logo')}: ${brandLabel}`;
        const missingLogoLabel = `${logoLabel} - ${t('pages.brandAdmin.missingLogo')}`;
        return url ? (
          <ShopImage src={resolveBrandImage(url)} alt={logoLabel} title={logoLabel} width={56} height={56} className="brand-management-page__thumb" fallback={brandImageFallback} />
        ) : (
          <div className="brand-management-page__imagePlaceholder" role="img" aria-label={missingLogoLabel} title={missingLogoLabel} />
        );
      },
    },
    {
      title: t('pages.brandAdmin.brand'),
      dataIndex: 'name',
      key: 'name',
      width: 220,
      onCell: () => brandAdminTableCell(t('pages.brandAdmin.brand')),
      render: (name: string, record: Brand) => (
        <ShopSpace direction="vertical" size={0}>
          <Text strong>{name}</Text>
          {record.websiteUrl ? <Text type="secondary" className="brand-management-metaText">{record.websiteUrl}</Text> : null}
        </ShopSpace>
      ),
    },
    {
      title: t('pages.brandAdmin.description'),
      dataIndex: 'description',
      key: 'description',
      ellipsis: true,
      onCell: () => brandAdminTableCell(t('pages.brandAdmin.description')),
    },
    {
      title: t('common.status'),
      dataIndex: 'status',
      key: 'status',
      width: 110,
      onCell: () => brandAdminTableCell(t('common.status')),
      render: (status = 'ACTIVE') => {
        const normalizedStatus = String(status || 'ACTIVE').trim().toUpperCase();
        return <ShopTag color={statusColors[normalizedStatus] || 'default'}>{formatBrandStatus(status)}</ShopTag>;
      },
    },
    {
      title: t('pages.brandAdmin.readiness'),
      key: 'readiness',
      width: 140,
      onCell: () => brandAdminTableCell(t('pages.brandAdmin.readiness')),
      render: (_: unknown, record: Brand) => {
        const readySignals = getBrandReadiness(record);
        return (
          <ShopTag color={readySignals >= 5 ? 'green' : readySignals >= 3 ? 'orange' : 'red'}>
            {t('pages.brandAdmin.readySignals', { count: readySignals })}
          </ShopTag>
        );
      },
    },
    {
      title: t('pages.brandAdmin.sortOrder'),
      dataIndex: 'sortOrder',
      key: 'sortOrder',
      width: 90,
      onCell: () => brandAdminTableCell(t('pages.brandAdmin.sortOrder')),
    },
    {
      title: t('common.actions'),
      key: 'actions',
      width: 260,
      onCell: () => brandAdminTableCell(t('common.actions')),
      render: (_: unknown, record: Brand) => {
        const brandName = getBrandLabel(record);
        const isActive = String(record.status || 'ACTIVE').trim().toUpperCase() === 'ACTIVE';
        const toggleLabel = `${t(isActive ? 'pages.brandAdmin.disable' : 'pages.brandAdmin.enable')}: ${brandName}`;
        const viewProductsActionLabel = `${t('pages.brandAdmin.viewBrandProducts')}: ${brandName}`;
        const editActionLabel = `${t('common.edit')}: ${brandName}`;
        const deleteActionLabel = `${t('common.delete')}: ${brandName}`;
        return (
          <ShopSpace size="small" wrap className="brand-management-page__tableActions">
            <ShopButton
              icon={<AppstoreOutlined />}
              size="small"
              aria-label={viewProductsActionLabel}
              title={viewProductsActionLabel}
              onClick={() => navigate(`/admin/products?keyword=${encodeURIComponent(record.name || '')}`)}
            >
              {t('pages.brandAdmin.viewBrandProducts')}
            </ShopButton>
            {canWriteBrands ? (
              <ShopButton
                size="small"
                disabled={brandActionDisabled}
                aria-label={toggleLabel}
                title={toggleLabel}
                data-testid={`brand-status-toggle-${record.id}`}
                onClick={() => { void handleToggleStatus(record); }}
              >
                {t(isActive ? 'pages.brandAdmin.disable' : 'pages.brandAdmin.enable')}
              </ShopButton>
            ) : null}
            {canWriteBrands ? <ShopButton icon={<EditOutlined />} size="small" disabled={brandActionDisabled} aria-label={editActionLabel} title={editActionLabel} onClick={() => openModal(record)}>
              {t('common.edit')}
            </ShopButton> : null}
            {canDeleteBrands ? (
              <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
                title={t('pages.brandAdmin.deleteConfirm')}
                description={brandName}
                onConfirm={() => handleDelete(record.id)}
                disabled={brandActionDisabled}
                okText={t('common.confirm')}
                cancelText={t('common.cancel')}
                okButtonProps={{ danger: true, disabled: brandActionDisabled, 'aria-label': deleteActionLabel, title: deleteActionLabel }}
                cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${deleteActionLabel}`, title: `${t('common.cancel')}: ${deleteActionLabel}` }}
              >
                <ShopButton icon={<DeleteOutlined />} danger size="small" disabled={brandActionDisabled} aria-label={deleteActionLabel} title={deleteActionLabel}>
                  {t('common.delete')}
                </ShopButton>
              </ShopPopconfirm>
            ) : null}
          </ShopSpace>
        );
      },
    },
  ];

  const showInitialBrandLoading = loading && !brandSnapshotLoaded;
  const brandSnapshotUnavailable = Boolean(brandLoadError) && !brandSnapshotLoaded;
  const canRenderBrandSnapshot = !showInitialBrandLoading && !brandSnapshotUnavailable;

  return (
    <div className={`brand-management-page brand-management-page--${language}`}>
      <Title level={3} className="brand-management-page__title">{t('pages.brandAdmin.title')}</Title>
      <ShopDivider />

      {brandLoadError && brandSnapshotLoaded ? (
        <ShopAlert
          className="brand-management-page__alert"
          type="warning"
          showIcon
          message={brandLoadError}
          description={t('pages.brandAdmin.staleDataWarning')}
          action={(
            <ShopSpace wrap data-admin-brands-stale-recovery="true">
              <ShopButton size="small" type="primary" loading={loading} onClick={fetchBrands}>
                {t('common.retry')}
              </ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin')}>{t('pages.adminDashboard.title')}</ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin/products')}>{t('pages.adminDashboard.products')}</ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin/orders')}>{t('pages.adminDashboard.orders')}</ShopButton>
            </ShopSpace>
          )}
        />
      ) : null}

      {brandLoadError && !brandSnapshotLoaded ? (
        <div className="brand-management-page__error" data-admin-brands-load-recovery="true">
          <PageError
            title={t('pages.brandAdmin.fetchFailed')}
            description={brandLoadError}
            actions={[
              { key: 'retry', label: t('common.retry'), onClick: () => { void fetchBrands(); }, type: 'primary' },
              { key: 'dashboard', label: t('pages.adminDashboard.title'), onClick: () => navigate('/admin'), type: 'default' },
              { key: 'products', label: t('pages.adminDashboard.products'), onClick: () => navigate('/admin/products'), type: 'default' },
              { key: 'orders', label: t('pages.adminDashboard.orders'), onClick: () => navigate('/admin/orders'), type: 'default' },
            ]}
          />
        </div>
      ) : null}

      {showInitialBrandLoading ? (
        <ShopCard
          className="brand-management-page__loadingState"
          loading
          role="status"
          aria-live="polite"
          aria-busy="true"
          aria-label={t('common.loading')}
        />
      ) : null}

      {canRenderBrandSnapshot ? (
        <>
      <ShopCard className="brand-management-page__toolbar">
        <ShopSpace wrap role="search" aria-label={brandSearchRegionLabel} title={brandSearchRegionLabel}>
          <Text type="secondary">{t('pages.brandAdmin.healthSubtitle')}</Text>
          <ShopInput
            allowClear
            prefix={<SearchOutlined />}
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            disabled={brandActionDisabled}
            placeholder={t('common.search')}
            aria-label={brandSearchInputLabel}
            title={brandSearchInputLabel}
            className="brand-management-page__keywordInput"
          />
          <ShopSelect
            allowClear
            value={statusFilter}
            onChange={(value) => setStatusFilter(value || undefined)}
            disabled={brandActionDisabled}
            placeholder={t('common.status')}
            ariaLabel={brandStatusFilterLabel}
            title={brandStatusFilterLabel}
            className="brand-management-page__statusFilterSelect" popupClassName="shop-mobile-popup-layer"
            options={[
              { value: 'ACTIVE', label: t('status.ACTIVE') },
              { value: 'INACTIVE', label: t('status.INACTIVE') },
            ]}
          />
          {brandSummary ? (
            <ShopTag color="green" data-testid="brand-summary-products-tag">
              {t('pages.brandAdmin.brandsWithProducts', { count: brandSummary.brandsWithProducts })}
            </ShopTag>
          ) : null}
          <ShopButton
            icon={<ShopIcon path={SI.download} />}
            disabled={brandActionDisabled || filteredBrands.length === 0}
            aria-label={`${t('pages.brandAdmin.exportCsv')}: ${brandPageLabel}`}
            title={`${t('pages.brandAdmin.exportCsv')}: ${brandPageLabel}`}
            onClick={handleExportCsv}
          >
            {t('pages.brandAdmin.exportCsv')}
          </ShopButton>
          {canWriteBrands ? (
            <ShopButton type="primary" icon={<PlusOutlined />} disabled={brandActionDisabled} aria-label={addBrandActionLabel} title={addBrandActionLabel} onClick={() => openModal()}>
              {t('pages.brandAdmin.addBrand')}
            </ShopButton>
          ) : null}
        </ShopSpace>
      </ShopCard>

      <section className="brand-management-page__health" aria-label={t('pages.brandAdmin.healthTitle')}>
        <div className="brand-management-page__healthCopy">
          <Text className="brand-management-page__eyebrow">{t('pages.brandAdmin.healthEyebrow')}</Text>
          <Title level={5}>{t('pages.brandAdmin.healthTitle')}</Title>
          <Text type="secondary">{t('pages.brandAdmin.healthDescription')}</Text>
        </div>
        <div className="brand-management-page__score" aria-label={healthScoreLabel} title={healthScoreLabel}>
          <ShopProgress
            type="circle"
            percent={brandHealth.score}
            size={86}
            strokeColor={brandHealth.score >= 80 ? '#2f855a' : brandHealth.score >= 60 ? '#d97706' : '#dc2626'}
            format={(value) => `${value || 0}`}
          />
          <Text type="secondary">{t('pages.brandAdmin.healthScore')}</Text>
        </div>
        <div className="brand-management-page__healthGrid">
          <button
            type="button"
            className={`brand-management-page__healthItem is-ok${healthFilter === 'active' ? ' is-active' : ''}`}
            aria-label={activeBrandsMetricLabel}
            aria-pressed={healthFilter === 'active'}
            title={activeBrandsMetricLabel}
            onClick={() => toggleHealthFilter('active')}
          >
            <CheckCircleOutlined />
            <strong>{brandHealth.active}</strong>
            <span>{t('pages.brandAdmin.activeBrands')}</span>
          </button>
          <button
            type="button"
            className={`brand-management-page__healthItem ${brandHealth.missingLogo ? 'is-risk' : 'is-ok'}${healthFilter === 'missingLogo' ? ' is-active' : ''}`}
            aria-label={missingLogoMetricLabel}
            aria-pressed={healthFilter === 'missingLogo'}
            title={missingLogoMetricLabel}
            onClick={() => toggleHealthFilter('missingLogo')}
          >
            <PictureOutlined />
            <strong>{brandHealth.missingLogo}</strong>
            <span>{t('pages.brandAdmin.missingLogo')}</span>
          </button>
          <button
            type="button"
            className={`brand-management-page__healthItem ${brandHealth.missingWebsite ? 'is-risk' : 'is-ok'}${healthFilter === 'missingWebsite' ? ' is-active' : ''}`}
            aria-label={missingWebsiteMetricLabel}
            aria-pressed={healthFilter === 'missingWebsite'}
            title={missingWebsiteMetricLabel}
            onClick={() => toggleHealthFilter('missingWebsite')}
          >
            <GlobalOutlined />
            <strong>{brandHealth.missingWebsite}</strong>
            <span>{t('pages.brandAdmin.missingWebsite')}</span>
          </button>
          <button
            type="button"
            className={`brand-management-page__healthItem ${brandHealth.weakDescription ? 'is-risk' : 'is-ok'}${healthFilter === 'weakDescription' ? ' is-active' : ''}`}
            aria-label={weakDescriptionMetricLabel}
            aria-pressed={healthFilter === 'weakDescription'}
            title={weakDescriptionMetricLabel}
            onClick={() => toggleHealthFilter('weakDescription')}
          >
            <EditOutlined />
            <strong>{brandHealth.weakDescription}</strong>
            <span>{t('pages.brandAdmin.weakDescription')}</span>
          </button>
        </div>
      </section>

      <Table
        className="brand-management-page__mobileCardTable"
        columns={columns}
        dataSource={filteredBrands}
        rowKey="id"
        loading={loading}
        bordered
        size="middle"
        scroll={{ x: 1080 }}
        pagination={{
          showTotal: (count) => t('common.tableTotal', { count }),
        }}
        locale={{
          emptyText: (keyword.trim() || statusFilter || healthFilter) ? (
            <div className="brand-management-page__filteredEmpty">
              <Text strong>{t('common.filteredEmptyTitle')}</Text>
              <Text type="secondary">{t('common.filteredEmptyDescription')}</Text>
              <ShopButton
                size="small"
                onClick={() => {
                  setKeyword('');
                  setStatusFilter(undefined);
                  setHealthFilter(null);
                }}
              >
                {t('common.resetFilters')}
              </ShopButton>
            </div>
          ) : undefined,
        }}
      />
        </>
      ) : null}

      <ShopModal
        className="profile-mobile-safe-modal brand-management-page__editorModal"
        title={editorTitle}
        open={modalVisible}
        onOk={handleSubmit}
        onClose={closeModal}
        okText={t('common.save')}
        cancelText={t('common.cancel')}
        okButtonProps={{ disabled: brandActionDisabled, 'aria-label': saveBrandActionLabel, title: saveBrandActionLabel }}
        cancelButtonProps={{ 'aria-label': cancelBrandActionLabel, title: cancelBrandActionLabel }}
        confirmLoading={saving}
      >
        <Form form={form} layout="vertical">
          <Form.Item name="name" label={t('pages.brandAdmin.brandName')} rules={[{ required: true, message: t('pages.brandAdmin.nameRequired') }]}>
            <ShopInput maxLength={100} showCount placeholder="PawPilot" aria-label={brandNameFieldLabel} title={brandNameFieldLabel} />
          </Form.Item>

          <Form.Item
            name="logoUrl"
            label={t('pages.brandAdmin.logoUrl')}
            rules={[
              {
                validator: (_, value?: string) => {
                  const trimmed = String(value || '').trim();
                  if (!trimmed) return Promise.resolve();
                  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return Promise.resolve();
                  try {
                    const parsed = new URL(trimmed);
                    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
                      return Promise.resolve();
                    }
                    return Promise.reject(new Error(t('pages.productAdmin.richInvalidUrl')));
                  } catch (_error: unknown) {
                    return Promise.reject(new Error(t('pages.productAdmin.richInvalidUrl')));
                  }
                },
              },
            ]}
          >
            <ShopInput maxLength={500} showCount placeholder="https://..." aria-label={logoUrlFieldLabel} title={logoUrlFieldLabel} onChange={(event) => setLogoPreviewUrl(event.target.value)} />
          </Form.Item>

          {logoPreviewUrl ? (
            <div className="brand-management-page__preview">
              <ShopImage src={resolveBrandImage(logoPreviewUrl)} alt={`${t('pages.brandAdmin.logo')}: ${getBrandLabel(editingBrand)}`} title={`${t('pages.brandAdmin.logo')}: ${getBrandLabel(editingBrand)}`} width={180} height={120} className="brand-management-page__preview" fallback={brandImageFallback} />
            </div>
          ) : null}

          <Form.Item
            name="websiteUrl"
            label={t('pages.brandAdmin.websiteUrl')}
            rules={[
              {
                validator: (_, value?: string) => {
                  const trimmed = String(value || '').trim();
                  if (!trimmed) return Promise.resolve();
                  try {
                    const parsed = new URL(trimmed);
                    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
                      return Promise.resolve();
                    }
                    return Promise.reject(new Error(t('pages.productAdmin.urlImportInvalid')));
                  } catch (_error: unknown) {
                    return Promise.reject(new Error(t('pages.productAdmin.urlImportInvalid')));
                  }
                },
              },
            ]}
          >
            <ShopInput maxLength={500} showCount placeholder="https://..." aria-label={websiteUrlFieldLabel} title={websiteUrlFieldLabel} />
          </Form.Item>

          <Form.Item name="description" label={t('pages.brandAdmin.description')}>
            <ShopTextArea rows={3} maxLength={1000} showCount placeholder={t('pages.brandAdmin.descriptionPlaceholder')} aria-label={descriptionFieldLabel} title={descriptionFieldLabel} />
          </Form.Item>

          <ShopSpace className="brand-management-page__formRow" align="start">
            <Form.Item name="status" label={t('common.status')} className="brand-management-page__statusField">
              <ShopSelect
                ariaLabel={statusFieldLabel}
                title={statusFieldLabel} popupClassName="shop-mobile-popup-layer"
                options={[
                  { value: 'ACTIVE', label: t('status.ACTIVE') },
                  { value: 'INACTIVE', label: t('status.INACTIVE') },
                ]}
              />
            </Form.Item>
            <Form.Item name="sortOrder" label={t('pages.brandAdmin.sortOrder')}>
              <ShopInputNumber min={0} precision={0} aria-label={sortOrderFieldLabel} title={sortOrderFieldLabel} />
            </Form.Item>
          </ShopSpace>
        </Form>
      </ShopModal>
    </div>
  );
};

export default BrandManagement;
