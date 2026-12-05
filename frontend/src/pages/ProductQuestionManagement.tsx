import { useNavigate } from 'react-router-dom';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Table } from 'antd';
import ShopSearchField from '../components/ShopSearchField';
import ShopPopconfirm from '../components/ShopPopconfirm';
import ShopSelect from '../components/ShopSelect';
import ShopModal from '../components/ShopModal';
import { ShopTextArea } from '../components/ShopInput';
import { CheckCircleOutlined, ClockCircleOutlined, DeleteOutlined, SearchOutlined, WarningOutlined } from '@ant-design/icons';
import { ShopIcon, SI } from '../components/ShopIcon';
import { createApiAbortController } from '../api';
import { adminApi } from '../api/admin';
import type { ProductQuestion, ProductQuestionAdminSummary } from '../types';
import { useLanguage } from '../i18n';
import { useAdminPermissions } from '../hooks/useAdminPermissions';
import PageError from '../components/PageError';
import { getApiErrorMessage } from '../utils/apiError';
import { formatSafeDateTime } from '../utils/dateFormat';
import {
  QUESTIONS_ANSWER_PERMISSION,
  QUESTIONS_DELETE_PERMISSION,
} from '../utils/roles';
import ShopButton from '../components/ShopButton';
import ShopEmpty from '../components/ShopEmpty';
import message from '../components/ShopMessage';
import ShopTag from '../components/ShopTag';
import ShopAlert from '../components/ShopAlert';
import ShopSpace from '../components/ShopSpace';
import ShopTypography from '../components/ShopTypography';
import ShopDivider from '../components/ShopDivider';
import './ProductQuestionManagement.css';

const Title = ShopTypography.Title;
const Paragraph = ShopTypography.Paragraph;
const QUESTION_ANSWER_MAX_LENGTH = 1000;
const QUESTION_PAGE_SIZE = 10;

type QuestionStatus = 'UNANSWERED' | 'ANSWERED' | 'ALL';
type CannedAnswerKey = 'cannedSizing' | 'cannedShipping' | 'cannedCare' | 'cannedStock';

const CANNED_ANSWER_TEMPLATES: Record<'en' | 'es' | 'zh', Record<CannedAnswerKey, string>> = {
  en: {
    cannedSizing: "Please check the size chart on the product page and measure your pet's chest girth and back length. If your pet falls between sizes, we recommend sizing up for comfort.",
    cannedShipping: 'Orders ship within 1-2 business days after payment confirmation. You can follow live carrier updates from the Track Order page once dispatched.',
    cannedCare: 'Clean gently with mild pet-safe soap and air dry away from direct heat. Check the product details section for full material and care instructions.',
    cannedStock: 'Currently out-of-stock options are restocked regularly. Tap the back-in-stock alert on the product page to receive an instant notification when inventory arrives.',
  },
  es: {
    cannedSizing: 'Consulta la guía de tallas en la página del producto y mide el pecho y el lomo de tu mascota. Si está entre dos tallas, recomendamos elegir la talla mayor.',
    cannedShipping: 'Los pedidos se envían en 1-2 días hábiles tras confirmar el pago. Podrás seguir el envío en tiempo real desde la página de Rastrear pedido.',
    cannedCare: 'Limpia suavemente con jabón neutro seguro para mascotas y deja secar al aire libre. Revisa los detalles del producto para instrucciones completas de cuidado.',
    cannedStock: 'Reponemos las variantes agotadas con frecuencia. Activa la alerta de reposición en la página del producto para recibir un aviso en cuanto vuelva el inventario.',
  },
  zh: {
    cannedSizing: '请参考商品详情页尺码表，重点测量宠物的胸围与背长；若介于两码之间，建议选择偏大一码更舒适。',
    cannedShipping: '订单付款确认后通常在 1-2 个工作日内发出，发货后可在订单追踪页面查看实时物流进度。',
    cannedCare: '建议使用温和的宠物安全清洁剂轻柔清洗并自然阴干，具体材质与使用说明请以商品详情页为准。',
    cannedStock: '缺货规格会定期补货，您可以在商品详情页开启到货提醒，补货后会第一时间通知您。',
  },
};

const CANNED_ANSWER_KEYS: CannedAnswerKey[] = ['cannedSizing', 'cannedShipping', 'cannedCare', 'cannedStock'];

const ProductQuestionManagement: React.FC = () => {
  const navigate = useNavigate();
  const [questions, setQuestions] = useState<ProductQuestion[]>([]);
  const [summary, setSummary] = useState<ProductQuestionAdminSummary | null>(null);
  const [statusFilter, setStatusFilter] = useState<QuestionStatus>('UNANSWERED');
  const [staleOnly, setStaleOnly] = useState(false);
  const [mobilePage, setMobilePage] = useState(1);
  const [keyword, setKeyword] = useState('');
  const [searchText, setSearchText] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [answerTarget, setAnswerTarget] = useState<ProductQuestion | null>(null);
  const [answerText, setAnswerText] = useState('');
  const [answering, setAnswering] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const { hasPermission } = useAdminPermissions();
  const mountedRef = useRef(true);
  const questionsAbortRef = useRef<AbortController | null>(null);
  const loadedFilterKeyRef = useRef<string | null>(null);
  const mutationRef = useRef(false);
  const [mutationPending, setMutationPending] = useState(false);
  const { t, language } = useLanguage();
  const canAnswerQuestions = hasPermission(QUESTIONS_ANSWER_PERMISSION);
  const canDeleteQuestions = hasPermission(QUESTIONS_DELETE_PERMISSION);
  const actionsDisabledByStaleData = Boolean(loadError) || mutationPending;

  const locale = language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US';
  const adminQuestionProductName = (record: ProductQuestion) => (
    (record.productName || record.product?.name || '').trim()
      || t('pages.profile.productFallback', { id: record.productId || record.product?.id || record.id })
  );

  const normalizeStatus = useCallback(
    (status: QuestionStatus) => (status === 'ALL' ? undefined : status),
    [],
  );

  const loadQuestions = useCallback(async () => {
    if (!mountedRef.current) return;
    questionsAbortRef.current?.abort();
    const abortController = createApiAbortController();
    questionsAbortRef.current = abortController;
    const isCurrentRequest = () => mountedRef.current
      && questionsAbortRef.current === abortController
      && !abortController.signal.aborted;
    const requestFilterKey = `${statusFilter}:${searchText.trim()}`;
    try {
      setLoading(true);
      const normalizedStatus = normalizeStatus(statusFilter);
      const normalizedSearch = searchText.trim() || undefined;
      const summaryRes = await adminApi.getQuestionSummary({ status: normalizedStatus, search: normalizedSearch }, { signal: abortController.signal });
      if (!isCurrentRequest()) return;
      const limit = summaryRes.data.maxAdminRows || 200;
      const questionsRes = await adminApi.getQuestions({ status: normalizedStatus, search: normalizedSearch, limit }, { signal: abortController.signal });
      if (!isCurrentRequest()) return;
      loadedFilterKeyRef.current = requestFilterKey;
      setSummary(summaryRes.data);
      setQuestions(questionsRes.data);
      setLoadError(null);
    } catch (err: unknown) {
      if (!isCurrentRequest()) return;
      if (loadedFilterKeyRef.current !== null && loadedFilterKeyRef.current !== requestFilterKey) {
        setQuestions([]);
      }
      const errorMessage = getApiErrorMessage(err, t('pages.adminQuestions.fetchFailed'), language);
      setLoadError(errorMessage);
      message.error(errorMessage);
    } finally {
      const shouldUpdateLoading = isCurrentRequest();
      if (questionsAbortRef.current === abortController) {
        questionsAbortRef.current = null;
      }
      if (shouldUpdateLoading) {
        setLoading(false);
      }
    }
  }, [language, normalizeStatus, searchText, statusFilter, t]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      questionsAbortRef.current?.abort();
      questionsAbortRef.current = null;
      mutationRef.current = false;
    };
  }, []);

  useEffect(() => {
    void loadQuestions();
  }, [loadQuestions]);

  useEffect(() => {
    setMobilePage(1);
  }, [searchText, staleOnly, statusFilter]);

  const staleHours = summary?.staleHours ?? 24;
  const visibleQuestions = useMemo(() => {
    if (!staleOnly) return questions;
    const cutoffMs = Date.now() - staleHours * 60 * 60 * 1000;
    return questions.filter((item) => {
      if (String(item.answer || '').trim()) return false;
      if (!item.createdAt) return true;
      const createdMs = Date.parse(item.createdAt);
      return Number.isFinite(createdMs) ? createdMs <= cutoffMs : true;
    });
  }, [questions, staleHours, staleOnly]);

  const mobileTotalPages = Math.max(1, Math.ceil(visibleQuestions.length / QUESTION_PAGE_SIZE));
  const safeMobilePage = Math.min(mobilePage, mobileTotalPages);
  const paginatedMobileQuestions = useMemo(() => {
    const start = (safeMobilePage - 1) * QUESTION_PAGE_SIZE;
    return visibleQuestions.slice(start, start + QUESTION_PAGE_SIZE);
  }, [safeMobilePage, visibleQuestions]);

  const hasQuestionSnapshot = questions.length > 0 || summary !== null;
  const visibleQuestionMetrics = useMemo(() => visibleQuestions.reduce((metrics, item) => {
    if (String(item.answer || '').trim()) metrics.answered += 1;
    else metrics.unanswered += 1;
    return metrics;
  }, { answered: 0, unanswered: 0 }), [visibleQuestions]);
  const answeredCount = summary?.answeredQuestions ?? visibleQuestionMetrics.answered;
  const unansweredCount = summary?.unansweredQuestions ?? visibleQuestionMetrics.unanswered;
  const responseScore = summary?.responseScore ?? Math.max(0, 100 - unansweredCount * 8);
  const staleCount = summary?.staleUnansweredQuestions ?? 0;
  const cannedTemplates = CANNED_ANSWER_TEMPLATES[language === 'zh' ? 'zh' : language === 'es' ? 'es' : 'en'];

  const applyCannedAnswer = (key: CannedAnswerKey) => {
    const snippet = cannedTemplates[key];
    setAnswerText((current) => {
      const trimmed = current.trim();
      const next = trimmed ? `${trimmed}\n\n${snippet}` : snippet;
      return next.slice(0, QUESTION_ANSWER_MAX_LENGTH);
    });
  };
  const currentQuestionStatusLabel = statusFilter === 'ALL'
    ? t('pages.adminQuestions.statusAll')
    : statusFilter === 'ANSWERED'
      ? t('pages.adminQuestions.statusAnswered')
      : t('pages.adminQuestions.statusUnanswered');
  const currentQuestionSearchLabel = keyword.trim() || searchText || t('common.search');
  const questionSearchInputLabel = `${t('pages.adminQuestions.title')} ${t('common.search')}: ${currentQuestionSearchLabel}`;
  const questionSearchButtonLabel = `${t('common.search')}: ${currentQuestionSearchLabel}`;
  const questionStatusFilterLabel = `${t('pages.adminQuestions.statusFilter')}: ${currentQuestionStatusLabel}`;
  const answerTargetLabel = answerTarget
    ? `${adminQuestionProductName(answerTarget)}: ${String(answerTarget.question || '').trim().replace(/\s+/g, ' ').slice(0, 60) || `#${answerTarget.id}`}`
    : t('pages.adminQuestions.title');
  const answerInputLabel = `${t('pages.adminQuestions.answerAction')}: ${answerTargetLabel}`;
  const answerSubmitActionLabel = `${t('pages.adminQuestions.answerAction')}: ${answerTargetLabel}`;

  const openAnswer = (question: ProductQuestion) => {
    if (actionsDisabledByStaleData) {
      message.warning(t('pages.adminQuestions.staleActionBlocked'));
      return;
    }
    if (!canAnswerQuestions) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    setAnswerTarget(question);
    setAnswerText(question.answer || '');
  };

  const handleAnswer = async () => {
    if (!mountedRef.current || mutationRef.current) return;
    if (actionsDisabledByStaleData) {
      message.warning(t('pages.adminQuestions.staleActionBlocked'));
      return;
    }
    if (!canAnswerQuestions) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (!answerTarget) return;
    if (!answerText.trim()) {
      message.warning(t('pages.adminQuestions.answerRequired'));
      return;
    }
    mutationRef.current = true;
    setMutationPending(true);
    try {
      setAnswering(true);
      await adminApi.answerQuestion(answerTarget.id, answerText.trim());
      if (!mountedRef.current) return;
      message.success(t('pages.adminQuestions.answerSuccess'));
      setAnswerTarget(null);
      setAnswerText('');
      if (mountedRef.current) await loadQuestions();
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(err, t('pages.adminQuestions.answerFailed'), language));
    } finally {
      mutationRef.current = false;
      if (mountedRef.current) {
        setAnswering(false);
        setMutationPending(false);
      }
    }
  };

  const closeAnswerModal = () => {
    if (answering || mutationRef.current) return;
    setAnswerTarget(null);
    setAnswerText('');
  };

  const deleteQuestion = async (question: ProductQuestion) => {
    if (!mountedRef.current || mutationRef.current) return;
    if (actionsDisabledByStaleData) {
      message.warning(t('pages.adminQuestions.staleActionBlocked'));
      return;
    }
    if (!canDeleteQuestions) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    mutationRef.current = true;
    setMutationPending(true);
    try {
      setDeletingId(question.id);
      await adminApi.deleteQuestion(question.id);
      if (!mountedRef.current) return;
      message.success(t('messages.deleteSuccess'));
      if (mountedRef.current) await loadQuestions();
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(err, t('messages.deleteFailed'), language));
    } finally {
      mutationRef.current = false;
      if (mountedRef.current) {
        setDeletingId(null);
        setMutationPending(false);
      }
    }
  };

  const formatTime = (value?: string) => formatSafeDateTime(value, locale, '-');

  const renderQuestionActions = (record: ProductQuestion, variant: 'table' | 'card' = 'table') => {
    const productName = adminQuestionProductName(record);
    const questionSnippet = String(record.question || '').trim().replace(/\s+/g, ' ').slice(0, 60) || `#${record.id}`;
    const questionLabel = `${productName}: ${questionSnippet}`;
    const answerActionLabel = `${t('pages.adminQuestions.answerAction')}: ${questionLabel}`;
    const deleteActionLabel = `${t('common.delete')}: ${questionLabel}`;
    const buttonSize = variant === 'card' ? 'middle' : 'small';
    const actions = [
      canAnswerQuestions ? (
        <ShopButton key="answer" size={buttonSize} icon={<ShopIcon path={SI.message} />} aria-label={answerActionLabel} title={answerActionLabel} onClick={() => openAnswer(record)} disabled={actionsDisabledByStaleData}>
          {t('pages.adminQuestions.answerAction')}
        </ShopButton>
      ) : null,
      canDeleteQuestions ? (
        <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
          key="delete"
          title={t('pages.adminQuestions.deleteConfirm')}
          description={t('pages.adminQuestions.deleteConfirmDescription')}
          okText={t('common.confirm')}
          cancelText={t('common.cancel')}
          okButtonProps={{ danger: true, disabled: actionsDisabledByStaleData, 'aria-label': deleteActionLabel, title: deleteActionLabel }}
          cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${deleteActionLabel}`, title: `${t('common.cancel')}: ${deleteActionLabel}` }}
          onConfirm={() => deleteQuestion(record)}
        >
          <ShopButton size={buttonSize} danger icon={<DeleteOutlined />} aria-label={deleteActionLabel} title={deleteActionLabel} loading={deletingId === record.id} disabled={actionsDisabledByStaleData}>
            {t('common.delete')}
          </ShopButton>
        </ShopPopconfirm>
      ) : null,
    ].filter(Boolean);
    return actions.length ? <ShopSpace wrap className={variant === 'card' ? 'product-question-card__actions' : undefined}>{actions}</ShopSpace> : '-';
  };

  const columns = [
    {
      title: t('pages.adminQuestions.product'),
      key: 'product',
      width: 180,
      render: (_: unknown, record: ProductQuestion) => (
        <ShopSpace direction="vertical" size={0}>
          <strong>{adminQuestionProductName(record)}</strong>
          <span className="product-question-management-page__muted">#{record.productId || record.product?.id || '-'}</span>
        </ShopSpace>
      ),
    },
    {
      title: t('pages.adminQuestions.user'),
      key: 'user',
      width: 130,
      render: (_: unknown, record: ProductQuestion) => record.username || record.userId || '-',
    },
    {
      title: t('pages.adminQuestions.question'),
      dataIndex: 'question',
      key: 'question',
      width: 280,
      render: (text: string) => <Paragraph ellipsis={{ rows: 3 }} className="product-question-management-page__cellText">{text}</Paragraph>,
    },
    {
      title: t('pages.adminQuestions.answer'),
      dataIndex: 'answer',
      key: 'answer',
      width: 280,
      render: (text: string) => text
        ? <Paragraph ellipsis={{ rows: 3 }} className="product-question-management-page__cellText">{text}</Paragraph>
        : <ShopTag icon={<ClockCircleOutlined />} color="orange">{t('pages.adminQuestions.noAnswer')}</ShopTag>,
    },
    {
      title: t('pages.adminQuestions.createdAt'),
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 170,
      render: formatTime,
    },
    {
      title: t('pages.adminQuestions.answeredAt'),
      dataIndex: 'answeredAt',
      key: 'answeredAt',
      width: 170,
      render: formatTime,
    },
    {
      title: t('common.actions'),
      key: 'actions',
      width: 210,
      render: (_: unknown, record: ProductQuestion) => renderQuestionActions(record),
    },
  ];

  return (
    <div className={`product-question-management-page product-question-management-page--${language}`}>
      <Title level={4}>{t('pages.adminQuestions.title')}</Title>
      <ShopDivider />
      <section className="product-question-ops-panel">
        <div className="product-question-ops-panel__copy">
          <span>{t('pages.adminQuestions.opsEyebrow')}</span>
          <h2>{t('pages.adminQuestions.opsTitle')}</h2>
          <p>{t('pages.adminQuestions.opsSubtitle')}</p>
        </div>
        <div className="product-question-ops-panel__metrics">
          <button
            type="button"
            className={`product-question-ops-panel__metricBtn${statusFilter === 'ALL' && !staleOnly ? ' is-active' : ''}`}
            aria-pressed={statusFilter === 'ALL' && !staleOnly}
            onClick={() => {
              setStaleOnly(false);
              setStatusFilter('ALL');
            }}
          >
            <ShopIcon path={SI.help} />
            <strong>{hasQuestionSnapshot ? summary?.totalQuestions ?? visibleQuestions.length : '-'}</strong>
            <span>{t('pages.adminQuestions.totalQuestions')}</span>
          </button>
          <button
            type="button"
            className={`product-question-ops-panel__metricBtn${statusFilter === 'UNANSWERED' && !staleOnly ? ' is-active' : ''}`}
            aria-pressed={statusFilter === 'UNANSWERED' && !staleOnly}
            onClick={() => {
              setStaleOnly(false);
              setStatusFilter('UNANSWERED');
            }}
          >
            <ShopIcon path={SI.message} />
            <strong>{hasQuestionSnapshot ? unansweredCount : '-'}</strong>
            <span>{t('pages.adminQuestions.unansweredQuestions')}</span>
          </button>
          <button
            type="button"
            className={`product-question-ops-panel__metricBtn${staleOnly ? ' is-active' : ''}`}
            aria-pressed={staleOnly}
            onClick={() => {
              setStaleOnly((prev) => {
                const next = !prev;
                if (next && statusFilter === 'ANSWERED') {
                  setStatusFilter('UNANSWERED');
                }
                return next;
              });
            }}
          >
            <WarningOutlined />
            <strong>{hasQuestionSnapshot ? staleCount : '-'}</strong>
            <span>{t('pages.adminQuestions.staleQuestions', { hours: staleHours })}</span>
          </button>
          <button
            type="button"
            className={`product-question-ops-panel__metricBtn${statusFilter === 'ANSWERED' && !staleOnly ? ' is-active' : ''}`}
            aria-pressed={statusFilter === 'ANSWERED' && !staleOnly}
            onClick={() => {
              setStaleOnly(false);
              setStatusFilter('ANSWERED');
            }}
          >
            <CheckCircleOutlined />
            <strong>{hasQuestionSnapshot ? responseScore : '-'}</strong>
            <span>{t('pages.adminQuestions.responseScore')}</span>
          </button>
        </div>
      </section>
      <ShopSpace className="product-question-management-page__toolbar" wrap>
        <ShopSearchField
          allowClear
          prefix={<SearchOutlined />}
          value={keyword}
          onChange={(nextKeyword) => {
            setKeyword(nextKeyword);
            if (!nextKeyword.trim()) {
              setSearchText('');
            }
          }}
          onSearch={(value) => setSearchText(value.trim())}
          placeholder={t('common.search')}
          className="product-question-management-page__keywordInput"
          ariaLabel={questionSearchInputLabel}
          title={questionSearchInputLabel}
          submitLabel={questionSearchButtonLabel}
        />
        <ShopSelect
          className="product-question-management-page__statusFilter"
          value={statusFilter}
          onChange={(value) => setStatusFilter((value as QuestionStatus) || 'UNANSWERED')} popupClassName="shop-mobile-popup-layer"
          ariaLabel={questionStatusFilterLabel}
          title={questionStatusFilterLabel}
          options={[
            { value: 'UNANSWERED', label: t('pages.adminQuestions.statusUnanswered') },
            { value: 'ANSWERED', label: t('pages.adminQuestions.statusAnswered') },
            { value: 'ALL', label: t('pages.adminQuestions.statusAll') },
          ]}
        />
        <ShopTag color={answeredCount > unansweredCount ? 'green' : 'orange'}>
          {t('pages.adminQuestions.answeredQuestions', { count: hasQuestionSnapshot ? answeredCount : '-' })}
        </ShopTag>
      </ShopSpace>
      {loadError && visibleQuestions.length > 0 ? (
        <ShopAlert
          className="product-question-management-page__loadAlert"
          type="warning"
          showIcon
          message={t('pages.adminQuestions.loadErrorTitle')}
          description={t('pages.adminQuestions.staleDataWarning')}
          action={(
            <ShopSpace wrap data-admin-questions-stale-recovery="true">
              <ShopButton size="small" type="primary" onClick={loadQuestions} loading={loading}>
                {t('common.retry')}
              </ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin')}>{t('pages.adminDashboard.title')}</ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin/products')}>{t('pages.adminDashboard.products')}</ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin/orders')}>{t('pages.adminDashboard.orders')}</ShopButton>
            </ShopSpace>
          )}
        />
      ) : null}

      {loadError && visibleQuestions.length === 0 ? (
        <div className="product-question-management-page__error" data-admin-questions-load-recovery="true">
          <PageError
            title={t('pages.adminQuestions.loadErrorTitle')}
            description={loadError}
            actions={[
              { key: 'retry', label: t('common.retry'), onClick: () => { void loadQuestions(); }, type: 'primary' },
              { key: 'dashboard', label: t('pages.adminDashboard.title'), onClick: () => navigate('/admin'), type: 'default' },
              { key: 'products', label: t('pages.adminDashboard.products'), onClick: () => navigate('/admin/products'), type: 'default' },
              { key: 'orders', label: t('pages.adminDashboard.orders'), onClick: () => navigate('/admin/orders'), type: 'default' },
            ]}
          />
        </div>
      ) : (
        <>
          <div className="product-question-mobile-list" aria-label={t('pages.adminQuestions.title')}>
            {loading ? (
              <div className="product-question-mobile-list__state">{t('common.loading')}</div>
            ) : paginatedMobileQuestions.length ? (
              <>
                {paginatedMobileQuestions.map((question) => {
                  const hasAnswer = Boolean(String(question.answer || '').trim());
                  return (
                    <article className="product-question-card" key={question.id}>
                      <div className="product-question-card__header">
                        <div>
                          <strong>{adminQuestionProductName(question)}</strong>
                          <span>#{question.productId || question.product?.id || '-'}</span>
                        </div>
                        <ShopTag color={hasAnswer ? 'green' : 'orange'}>
                          {hasAnswer ? t('pages.adminQuestions.statusAnswered') : t('pages.adminQuestions.statusUnanswered')}
                        </ShopTag>
                      </div>
                      <dl className="product-question-card__details">
                        <div>
                          <dt>{t('pages.adminQuestions.user')}</dt>
                          <dd>{question.username || question.userId || '-'}</dd>
                        </div>
                        <div>
                          <dt>{t('pages.adminQuestions.question')}</dt>
                          <dd>{question.question || '-'}</dd>
                        </div>
                        <div>
                          <dt>{t('pages.adminQuestions.answer')}</dt>
                          <dd className={!hasAnswer ? 'product-question-card__pending' : undefined}>
                            {hasAnswer ? question.answer : t('pages.adminQuestions.noAnswer')}
                          </dd>
                        </div>
                        <div className="product-question-card__timeGrid">
                          <div>
                            <dt>{t('pages.adminQuestions.createdAt')}</dt>
                            <dd>{formatTime(question.createdAt)}</dd>
                          </div>
                          <div>
                            <dt>{t('pages.adminQuestions.answeredAt')}</dt>
                            <dd>{formatTime(question.answeredAt)}</dd>
                          </div>
                        </div>
                      </dl>
                      {renderQuestionActions(question, 'card')}
                    </article>
                  );
                })}
                {visibleQuestions.length > QUESTION_PAGE_SIZE ? (
                  <div className="product-question-mobile-list__pagination">
                    <span>{t('pages.adminQuestions.total', { count: visibleQuestions.length })}</span>
                    <div className="product-question-mobile-list__paginationControls">
                      <ShopButton
                        size="small"
                        disabled={safeMobilePage <= 1}
                        onClick={() => setMobilePage((page) => Math.max(1, page - 1))}
                      >
                        {t('common.prev')}
                      </ShopButton>
                      <span>{safeMobilePage} / {mobileTotalPages}</span>
                      <ShopButton
                        size="small"
                        disabled={safeMobilePage >= mobileTotalPages}
                        onClick={() => setMobilePage((page) => Math.min(mobileTotalPages, page + 1))}
                      >
                        {t('common.next')}
                      </ShopButton>
                    </div>
                  </div>
                ) : null}
              </>
            ) : (
              <div className="product-question-mobile-list__state">
                <span>{t('pages.adminQuestions.empty', { defaultValue: 'No questions' })}</span>
                {(statusFilter === 'UNANSWERED' || staleOnly) ? (
                  <ShopButton
                    size="small"
                    type="primary"
                    className="product-question-management-page__showAllBtn"
                    onClick={() => {
                      setStaleOnly(false);
                      setStatusFilter('ALL');
                    }}
                  >
                    {t('pages.adminQuestions.showAllQuestions')}
                  </ShopButton>
                ) : null}
              </div>
            )}
          </div>
          <Table
            className="product-question-management-page__table"
            columns={columns}
            dataSource={visibleQuestions}
            rowKey="id"
            loading={loading}
            pagination={{ pageSize: QUESTION_PAGE_SIZE, showTotal: (total) => t('pages.adminQuestions.total', { count: total }) }}
            locale={{
              emptyText: !loading && !loadError && (statusFilter === 'UNANSWERED' || staleOnly) ? (
                <div className="product-question-management-page__emptyState">
                  <ShopEmpty description={t('pages.adminQuestions.empty', { defaultValue: 'No questions' })} />
                  <ShopButton
                    size="small"
                    type="primary"
                    className="product-question-management-page__showAllBtn"
                    onClick={() => {
                      setStaleOnly(false);
                      setStatusFilter('ALL');
                    }}
                  >
                    {t('pages.adminQuestions.showAllQuestions')}
                  </ShopButton>
                </div>
              ) : undefined,
            }}
            bordered
            size="middle"
            scroll={{ x: 1460 }}
          />
        </>
      )}
      <ShopModal
        className="profile-mobile-safe-modal product-question-management-page__answerModal"
        open={!!answerTarget}
        onClose={closeAnswerModal}
        onOk={handleAnswer}
        okText={t('pages.adminQuestions.answerAction')}
        cancelText={t('common.cancel')}
        okButtonProps={{
          disabled: !canAnswerQuestions || actionsDisabledByStaleData || !answerText.trim(),
          'aria-label': answerSubmitActionLabel,
          title: answerSubmitActionLabel,
        }}
        cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${answerSubmitActionLabel}`, title: `${t('common.cancel')}: ${answerSubmitActionLabel}` }}
        confirmLoading={answering}
        title={t('pages.adminQuestions.answerAction')}
      >
        {answerTarget ? (
          <div className="product-question-management-page__answerContext" data-testid="admin-question-answer-context">
            <div className="product-question-management-page__answerContextProduct">
              <strong>{t('pages.adminQuestions.product')}:</strong>{' '}
              <span>{adminQuestionProductName(answerTarget)}</span>
            </div>
            <div className="product-question-management-page__answerContextQuestion">
              <strong>{t('pages.adminQuestions.question')}:</strong>{' '}
              <span>{answerTarget.question || '-'}</span>
            </div>
          </div>
        ) : null}
        <div className="product-question-management-page__cannedSection">
          <span className="product-question-management-page__cannedLabel">{t('pages.adminQuestions.cannedAnswersLabel')}</span>
          <div className="product-question-management-page__cannedList">
            {CANNED_ANSWER_KEYS.map((key) => (
              <ShopButton
                key={key}
                size="small"
                onClick={() => applyCannedAnswer(key)}
                disabled={actionsDisabledByStaleData}
              >
                {t(`pages.adminQuestions.${key}`)}
              </ShopButton>
            ))}
          </div>
        </div>
        <ShopTextArea
          rows={6}
          value={answerText}
          onChange={(event) => setAnswerText(event.target.value)}
          placeholder={t('pages.adminQuestions.answerPlaceholder')}
          maxLength={QUESTION_ANSWER_MAX_LENGTH}
          showCount
          aria-label={answerInputLabel}
          title={answerInputLabel}
        />
      </ShopModal>
    </div>
  );
};

export default ProductQuestionManagement;
