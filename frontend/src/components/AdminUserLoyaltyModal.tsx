import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Form, Table } from 'antd';
import { createApiAbortController } from '../api';
import { adminApi } from '../api/admin';
import type {
  AdminLoyaltyAdjustResponse,
  AdminLoyaltyLedgerEntry,
  AdminUserLoyaltyResponse,
} from '../types';
import { useLanguage } from '../i18n';
import { useMarket } from '../hooks/useMarket';
import { getApiErrorMessage } from '../utils/apiError';
import { formatSafeDateTime } from '../utils/dateFormat';
import ShopAlert from './ShopAlert';
import ShopButton from './ShopButton';
import { ShopIcon, SI } from './ShopIcon';
import ShopInput from './ShopInput';
import ShopInputNumber from './ShopInputNumber';
import ShopModal from './ShopModal';
import ShopTag from './ShopTag';
import ShopTypography from './ShopTypography';
import message from './ShopMessage';

const Title = ShopTypography.Title;

const LOYALTY_LEDGER_PAGE_SIZE = 10;
const LOYALTY_EVENT_LABEL_KEYS = new Set(['ORDER_EARN', 'ORDER_CLAWBACK', 'REDEEM_COUPON', 'ADMIN_ADJUST']);
const LOYALTY_TIER_COLORS: Record<string, string> = {
  BRONZE: 'default',
  SILVER: 'cyan',
  GOLD: 'gold',
  PAW_VIP: 'purple',
};

const ADMIN_LOYALTY_KEYS = {
  modalTitle: 'pages.adminLoyalty.modalTitle',
  loadFailed: 'pages.adminLoyalty.loadFailed',
  noAdjustPermission: 'pages.adminLoyalty.noAdjustPermission',
  pointsDeltaRequired: 'pages.adminLoyalty.pointsDeltaRequired',
  reasonRequired: 'pages.adminLoyalty.reasonRequired',
  adjustReplayNotice: 'pages.adminLoyalty.adjustReplayNotice',
  adjustSuccess: 'pages.adminLoyalty.adjustSuccess',
  adjustFailed: 'pages.adminLoyalty.adjustFailed',
  tierColumn: 'pages.adminLoyalty.tierColumn',
  pointsColumn: 'pages.adminLoyalty.pointsColumn',
  lifetimePointsColumn: 'pages.adminLoyalty.lifetimePointsColumn',
  lifetimeSpend: 'pages.adminLoyalty.lifetimeSpend',
  adjustTitle: 'pages.adminLoyalty.adjustTitle',
  pointsDeltaLabel: 'pages.adminLoyalty.pointsDeltaLabel',
  reasonLabel: 'pages.adminLoyalty.reasonLabel',
  reasonPlaceholder: 'pages.adminLoyalty.reasonPlaceholder',
  adjustSubmit: 'pages.adminLoyalty.adjustSubmit',
  ledgerTitle: 'pages.adminLoyalty.ledgerTitle',
  ledgerEmpty: 'pages.adminLoyalty.ledgerEmpty',
  balanceAfterColumn: 'pages.adminLoyalty.balanceAfterColumn',
  auditAction: 'pages.auditLogs.action',
} as const;

type LoyaltyAdjustFormValues = {
  pointsDelta?: number | null;
  reason?: string;
};

export interface AdminUserLoyaltyTarget {
  id: number;
  username: string;
}

export interface AdminUserLoyaltyModalTestIds {
  body?: string;
  pointsBalance?: string;
  lifetimeSpend?: string;
  noAdjustPermission?: string;
}

export interface AdminUserLoyaltyModalProps {
  open: boolean;
  user: AdminUserLoyaltyTarget | null;
  canAdjust: boolean;
  onClose: () => void;
  onAdjusted?: (response: AdminLoyaltyAdjustResponse) => void | Promise<void>;
  testIds?: AdminUserLoyaltyModalTestIds;
  formatPointsWithLocale?: boolean;
}

const isFormValidationError = (error: unknown): error is { errorFields: unknown[] } => (
  Boolean(error) && typeof error === 'object' && Array.isArray((error as { errorFields?: unknown }).errorFields)
);

const AdminUserLoyaltyModal: React.FC<AdminUserLoyaltyModalProps> = ({
  open,
  user,
  canAdjust,
  onClose,
  onAdjusted,
  testIds,
  formatPointsWithLocale = true,
}) => {
  const { language, t } = useLanguage();
  const { formatMoney } = useMarket();
  const [form] = Form.useForm<LoyaltyAdjustFormValues>();

  const [loyaltyData, setLoyaltyData] = useState<AdminUserLoyaltyResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [ledgerPage, setLedgerPage] = useState(1);
  const [adjusting, setAdjusting] = useState(false);

  const mountedRef = useRef(true);
  const adjustingRef = useRef(false);
  const fetchSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const adjustKeyRef = useRef('');
  const languageRef = useRef(language);
  const tRef = useRef(t);

  languageRef.current = language;
  tRef.current = t;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      adjustingRef.current = false;
      fetchSeqRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  const loadUserLoyalty = useCallback(async (userId: number, page = 1) => {
    const requestSeq = fetchSeqRef.current + 1;
    fetchSeqRef.current = requestSeq;
    abortRef.current?.abort();
    const abortController = createApiAbortController();
    abortRef.current = abortController;
    const isCurrentRequest = () => mountedRef.current
      && fetchSeqRef.current === requestSeq
      && !abortController.signal.aborted;

    setLoading(true);
    setErrorText(null);
    try {
      const response = await adminApi.getUserLoyalty(
        userId,
        { page: Math.max(0, page - 1), size: LOYALTY_LEDGER_PAGE_SIZE },
        { signal: abortController.signal },
      );
      if (!isCurrentRequest()) return;
      setLoyaltyData(response.data);
      setLedgerPage(page);
    } catch (error: unknown) {
      if (!isCurrentRequest()) return;
      const errorMessage = getApiErrorMessage(error, tRef.current(ADMIN_LOYALTY_KEYS.loadFailed), languageRef.current);
      setErrorText(errorMessage);
      message.error(errorMessage);
    } finally {
      const shouldUpdateLoading = isCurrentRequest();
      if (abortRef.current === abortController) {
        abortRef.current = null;
      }
      if (shouldUpdateLoading) {
        setLoading(false);
      }
    }
  }, []);

  const targetUserId = user?.id ?? null;

  useEffect(() => {
    if (!open || !targetUserId) {
      fetchSeqRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
      adjustKeyRef.current = '';
      setLoyaltyData(null);
      setErrorText(null);
      setLoading(false);
      setLedgerPage(1);
      form.resetFields();
      return;
    }

    setLoyaltyData(null);
    setErrorText(null);
    setLedgerPage(1);
    adjustKeyRef.current = '';
    form.resetFields();
    void loadUserLoyalty(targetUserId, 1);
  }, [form, loadUserLoyalty, open, targetUserId]);

  const handleClose = useCallback(() => {
    if (adjusting || adjustingRef.current) return;
    fetchSeqRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    adjustKeyRef.current = '';
    onClose();
  }, [adjusting, onClose]);

  const handleAdjust = async () => {
    if (!mountedRef.current || adjustingRef.current || !user || adjusting || Boolean(errorText) || !loyaltyData) return;
    if (!canAdjust) {
      message.error(t(ADMIN_LOYALTY_KEYS.noAdjustPermission));
      return;
    }
    adjustingRef.current = true;
    try {
      const values = await form.validateFields();
      if (!mountedRef.current) return;
      const rawDelta = Number(values.pointsDelta);
      if (!Number.isInteger(rawDelta) || rawDelta === 0) {
        message.error(t(ADMIN_LOYALTY_KEYS.pointsDeltaRequired));
        return;
      }
      const trimmedReason = String(values.reason || '').trim();
      if (!trimmedReason) {
        message.error(t(ADMIN_LOYALTY_KEYS.reasonRequired));
        return;
      }
      if (!adjustKeyRef.current) {
        adjustKeyRef.current = `adm-loyalty-${user.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      }
      setAdjusting(true);
      const response = await adminApi.adjustUserLoyalty(user.id, {
        pointsDelta: rawDelta,
        reason: trimmedReason,
        idempotencyKey: adjustKeyRef.current,
      });
      if (!mountedRef.current) return;
      adjustKeyRef.current = '';
      form.resetFields();
      if (response.data?.idempotentReplay) {
        message.info(t(ADMIN_LOYALTY_KEYS.adjustReplayNotice));
      } else {
        const signedDelta = rawDelta > 0 ? `+${rawDelta}` : String(rawDelta);
        message.success(t(ADMIN_LOYALTY_KEYS.adjustSuccess, {
          delta: signedDelta,
          balance: response.data?.account?.pointsBalance ?? 0,
        }));
      }
      await Promise.all([
        loadUserLoyalty(user.id, 1),
        onAdjusted ? Promise.resolve(onAdjusted(response.data)) : Promise.resolve(),
      ]);
    } catch (error: unknown) {
      if (isFormValidationError(error)) return;
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t(ADMIN_LOYALTY_KEYS.adjustFailed), language));
    } finally {
      adjustingRef.current = false;
      if (mountedRef.current) {
        setAdjusting(false);
      }
    }
  };

  const formatLoyaltyEventLabel = useCallback((eventType?: string) => {
    const normalized = String(eventType || '').trim().toUpperCase();
    if (LOYALTY_EVENT_LABEL_KEYS.has(normalized)) {
      return t(`pages.adminLoyalty.eventLabels.${normalized}`);
    }
    return normalized || '-';
  }, [t]);

  const dateLocale = language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US';
  const modalTitle = user
    ? t(ADMIN_LOYALTY_KEYS.modalTitle, { user: user.username })
    : t(ADMIN_LOYALTY_KEYS.modalTitle, { user: '' });

  const formatPointsValue = (value: number | undefined | null) => {
    const numeric = Number(value || 0);
    return formatPointsWithLocale ? numeric.toLocaleString() : String(numeric);
  };

  const bodyTestId = testIds?.body ?? 'admin-loyalty-modal';
  const balanceTestId = testIds?.pointsBalance ?? 'admin-loyalty-points-balance';
  const lifetimeSpendTestId = testIds?.lifetimeSpend ?? 'admin-loyalty-lifetime-spend';
  const noAdjustTestId = testIds?.noAdjustPermission ?? 'loyalty-no-adjust-permission';

  return (
    <ShopModal
      className="profile-mobile-safe-modal admin-loyalty-modal"
      title={modalTitle}
      open={open && Boolean(user)}
      onClose={handleClose}
      footer={null}
      width={760}
      maskClosable={!adjusting}
      closable={!adjusting}
      closeLabel={t('common.close', { defaultValue: 'Close' })}
    >
      <div className="admin-loyalty-modal__body" data-testid={bodyTestId}>
        {errorText ? (
          <ShopAlert
            type="error"
            showIcon
            message={errorText}
            action={user ? (
              <ShopButton
                size="small"
                icon={<ShopIcon path={SI.reload}  />}
                onClick={() => { void loadUserLoyalty(user.id, ledgerPage); }}
              >
                {t('common.retry')}
              </ShopButton>
            ) : undefined}
          />
        ) : null}

        {loyaltyData?.account ? (
          <div className="admin-loyalty-modal__summary">
            <div className="admin-loyalty-modal__stat">
              <span>{t(ADMIN_LOYALTY_KEYS.tierColumn)}</span>
              <ShopTag color={LOYALTY_TIER_COLORS[loyaltyData.account.tier] || 'default'}>
                {loyaltyData.account.tier} ({loyaltyData.account.tierMultiplier}x)
              </ShopTag>
            </div>
            <div className="admin-loyalty-modal__stat">
              <span>{t(ADMIN_LOYALTY_KEYS.pointsColumn)}</span>
              <strong data-testid={balanceTestId}>
                {formatPointsValue(loyaltyData.account.pointsBalance)}
              </strong>
            </div>
            <div className="admin-loyalty-modal__stat">
              <span>{t(ADMIN_LOYALTY_KEYS.lifetimePointsColumn)}</span>
              <strong>{formatPointsValue(loyaltyData.account.lifetimePoints)}</strong>
            </div>
            <div className="admin-loyalty-modal__stat">
              <span>{t(ADMIN_LOYALTY_KEYS.lifetimeSpend)}</span>
              <strong className="commerce-money" data-testid={lifetimeSpendTestId}>
                {formatMoney(Number(loyaltyData.account.lifetimeSpend || 0))}
              </strong>
            </div>
          </div>
        ) : null}

        <section className="admin-loyalty-modal__section">
          <div className="admin-loyalty-modal__sectionHeader">
            <Title level={5}>{t(ADMIN_LOYALTY_KEYS.adjustTitle)}</Title>
          </div>
          {canAdjust ? (
            <Form
              form={form}
              layout="vertical"
              className="admin-loyalty-modal__adjustForm"
              onValuesChange={() => { adjustKeyRef.current = ''; }}
            >
              <div className="admin-loyalty-modal__adjustGrid">
                <Form.Item
                  name="pointsDelta"
                  label={t(ADMIN_LOYALTY_KEYS.pointsDeltaLabel)}
                  rules={[
                    {
                      validator: async (_, value) => {
                        if (value === null || value === undefined || value === '') {
                          throw new Error(t(ADMIN_LOYALTY_KEYS.pointsDeltaRequired));
                        }
                        const parsed = Number(value);
                        if (!Number.isInteger(parsed) || parsed === 0) {
                          throw new Error(t(ADMIN_LOYALTY_KEYS.pointsDeltaRequired));
                        }
                      },
                    },
                  ]}
                >
                  <ShopInputNumber
                    precision={0}
                    placeholder="100"
                    aria-label={`${modalTitle}: ${t(ADMIN_LOYALTY_KEYS.pointsDeltaLabel)}`}
                    title={`${modalTitle}: ${t(ADMIN_LOYALTY_KEYS.pointsDeltaLabel)}`}
                  />
                </Form.Item>
                <Form.Item
                  name="reason"
                  label={t(ADMIN_LOYALTY_KEYS.reasonLabel)}
                  rules={[
                    {
                      validator: async (_, value) => {
                        if (!String(value || '').trim()) {
                          throw new Error(t(ADMIN_LOYALTY_KEYS.reasonRequired));
                        }
                      },
                    },
                  ]}
                >
                  <ShopInput
                    maxLength={200}
                    showCount
                    placeholder={t(ADMIN_LOYALTY_KEYS.reasonPlaceholder)}
                    aria-label={`${modalTitle}: ${t(ADMIN_LOYALTY_KEYS.reasonLabel)}`}
                    title={`${modalTitle}: ${t(ADMIN_LOYALTY_KEYS.reasonLabel)}`}
                  />
                </Form.Item>
              </div>
              <ShopButton
                type="primary"
                loading={adjusting}
                disabled={loading || adjusting || Boolean(errorText) || !loyaltyData}
                onClick={() => { void handleAdjust(); }}
              >
                {t(ADMIN_LOYALTY_KEYS.adjustSubmit)}
              </ShopButton>
            </Form>
          ) : (
            <ShopAlert
              type="info"
              showIcon
              data-testid={noAdjustTestId}
              message={t(ADMIN_LOYALTY_KEYS.noAdjustPermission)}
            />
          )}
        </section>

        <section className="admin-loyalty-modal__section">
          <div className="admin-loyalty-modal__sectionHeader">
            <Title level={5}>{t(ADMIN_LOYALTY_KEYS.ledgerTitle)}</Title>
            {user ? (
              <ShopButton
                size="small"
                icon={<ShopIcon path={SI.reload}  />}
                loading={loading}
                onClick={() => { void loadUserLoyalty(user.id, ledgerPage); }}
              >
                {t('common.refresh')}
              </ShopButton>
            ) : null}
          </div>
          <Table
            rowKey="id"
            size="small"
            bordered
            loading={loading}
            dataSource={loyaltyData?.ledger?.items || []}
            locale={{ emptyText: t(ADMIN_LOYALTY_KEYS.ledgerEmpty) }}
            scroll={{ x: 560 }}
            pagination={{
              current: ledgerPage,
              pageSize: LOYALTY_LEDGER_PAGE_SIZE,
              total: loyaltyData?.ledger?.total || 0,
              hideOnSinglePage: true,
              onChange: (nextPage) => {
                if (user) {
                  void loadUserLoyalty(user.id, nextPage);
                }
              },
            }}
            columns={[
              {
                title: t(ADMIN_LOYALTY_KEYS.auditAction),
                dataIndex: 'eventType',
                key: 'eventType',
                width: 150,
                render: (value: string) => <ShopTag>{formatLoyaltyEventLabel(value)}</ShopTag>,
              },
              {
                title: t(ADMIN_LOYALTY_KEYS.pointsColumn),
                dataIndex: 'deltaPoints',
                key: 'deltaPoints',
                width: 96,
                align: 'right' as const,
                render: (delta: number) => (
                  <strong className={delta >= 0 ? 'admin-loyalty-modal__delta--pos' : 'admin-loyalty-modal__delta--neg'}>
                    {delta > 0 ? `+${delta}` : delta}
                  </strong>
                ),
              },
              {
                title: t(ADMIN_LOYALTY_KEYS.balanceAfterColumn),
                dataIndex: 'balanceAfter',
                key: 'balanceAfter',
                width: 108,
                align: 'right' as const,
              },
              {
                title: t(ADMIN_LOYALTY_KEYS.reasonLabel),
                dataIndex: 'description',
                key: 'description',
                render: (value: string | null | undefined, entry: AdminLoyaltyLedgerEntry) => value || entry.referenceKey || '-',
              },
              {
                title: t('common.time'),
                dataIndex: 'createdAt',
                key: 'createdAt',
                width: 150,
                render: (value: string) => formatSafeDateTime(value, dateLocale, '-'),
              },
            ]}
          />
        </section>
      </div>
    </ShopModal>
  );
};

export default AdminUserLoyaltyModal;
