import React from 'react';
import type { NavigateFunction } from 'react-router-dom';
import ShopAlert from '../components/ShopAlert';
import ShopButton from '../components/ShopButton';
import ShopInput from '../components/ShopInput';
import ShopTag from '../components/ShopTag';
import { ShopIcon, SI } from '../components/ShopIcon';
import type { PaymentCustomer } from '../types';
import { formatPaymentUrlLabel } from '../utils/paymentRecovery';

type Translate = (key: string, params?: Record<string, string | number>) => string;

export type PaymentInstructionsPanelsProps = {
  amountText: string;
  applyGuestEmailForVerify: () => void;
  canVerify: boolean;
  channel: string;
  copyOrderNo?: () => void | Promise<void>;
  copyOrderNoLabel?: string;
  countdownExpired?: boolean;
  countdownText?: string;
  expiresText: string;
  guestEmail: string;
  guestEmailInput: string;
  isAuthenticated: boolean;
  isCancelled?: boolean;
  isCountdownUrgent?: boolean;
  isExpiredOrFailed: boolean;
  isFailed: boolean;
  isPaid: boolean;
  isReconcileRequired: boolean;
  isRefunded: boolean;
  isRefunding: boolean;
  navigate: NavigateFunction;
  normalizeGuestEmailInput: (value: unknown) => string;
  normalizedOrderNo: string;
  openOrders: () => void;
  openPaymentActionLabel: string;
  openPaymentUrl: () => void;
  openRetryOrSwitchPayment?: () => void;
  openSupport: () => void;
  openTrackOrder: () => void;
  orderNoCopied?: boolean;
  orderNoCopiedLabel?: string;
  payment: PaymentCustomer | null;
  paymentContextLabel: string;
  paymentStatus: string;
  paymentStatusLabel?: string;
  paymentSteps: string[];
  recoveryIsExpired: boolean;
  refreshStatusActionLabel: string;
  refreshing: boolean;
  refreshPaymentStatus: (syncWithProvider?: boolean) => void | Promise<void>;
  retryVerifyActionLabel: string;
  setGuestEmailInput: (value: string) => void;
  setReloadToken: React.Dispatch<React.SetStateAction<number>>;
  statusTagColor: string;
  statusText: string;
  statusTitle: string;
  statusTone: string;
  supportActionLabel: string;
  t: Translate;
  trackOrderActionLabel: string;
  verifying: boolean;
  verifyError: string;
};

/** Commercial payment-instructions hero, verify card, next-steps, and trust panels. */
export const PaymentInstructionsPanels: React.FC<PaymentInstructionsPanelsProps> = (props) => {
  const {
    amountText,
    applyGuestEmailForVerify,
    canVerify,
    channel,
    copyOrderNo,
    copyOrderNoLabel = '',
    countdownExpired = false,
    countdownText = '',
    expiresText,
    guestEmail,
    guestEmailInput,
    isAuthenticated,
    isCancelled = false,
    isCountdownUrgent = false,
    isExpiredOrFailed,
    isFailed,
    isPaid,
    isReconcileRequired,
    isRefunded,
    isRefunding,
    navigate,
    normalizeGuestEmailInput,
    normalizedOrderNo,
    openOrders,
    openPaymentActionLabel,
    openPaymentUrl,
    openRetryOrSwitchPayment,
    openSupport,
    openTrackOrder,
    orderNoCopied = false,
    orderNoCopiedLabel = '',
    payment,
    paymentContextLabel,
    paymentStatus,
    paymentStatusLabel,
    paymentSteps,
    recoveryIsExpired,
    refreshStatusActionLabel,
    refreshing,
    refreshPaymentStatus,
    retryVerifyActionLabel,
    setGuestEmailInput,
    setReloadToken,
    statusTagColor,
    statusText,
    statusTitle,
    statusTone,
    supportActionLabel,
    t,
    trackOrderActionLabel,
    verifying,
    verifyError,
  } = props;
  const recovery = { isExpired: recoveryIsExpired };

  return (
    <>
      <section className="payment-instructions-page__hero">
        <span className="payment-instructions-page__text payment-instructions-page__eyebrow">{t('pages.payment.secureEyebrow')}</span>
        <h1 className="payment-instructions-page__title">
          {isPaid
            ? t('pages.paymentInstructions.paidTitle')
            : isRefunded
              ? t('pages.profile.paymentRefundedTitle')
              : isReconcileRequired
                ? t('pages.checkout.paymentRecoveryReconcileRequired')
                : isCancelled
                  ? t('status.CANCELLED')
                  : isFailed
                    ? t('pages.paymentInstructions.failedTitle')
                    : recovery.isExpired
                      ? t('pages.paymentInstructions.expiredTitle')
                      : t('pages.paymentInstructions.title')}
        </h1>
        <span className="payment-instructions-page__text payment-instructions-page__subtitle">
          {isPaid
            ? t('pages.paymentInstructions.paidText')
            : isRefunded
              ? t('pages.profile.paymentRefundedNext')
              : isReconcileRequired
                ? t('pages.checkout.paymentRecoveryNextReconcileRequired')
                : isCancelled
                  ? t('pages.paymentInstructions.expiredText')
                  : isFailed
                    ? t('pages.paymentInstructions.failedText')
                    : recovery.isExpired
                      ? t('pages.paymentInstructions.expiredText')
                      : t('pages.paymentInstructions.subtitle')}
        </span>
      </section>

      {!normalizedOrderNo ? (
        <ShopAlert
          className="payment-instructions-page__banner"
          type="warning"
          showIcon
          role="alert"
          aria-live="assertive"
          message={t('pages.paymentInstructions.missingOrder')}
          description={t('pages.paymentInstructions.missingOrderText')}
          action={(
            <ShopButton size="small" type="primary" onClick={openTrackOrder}>
              {t('nav.trackOrder')}
            </ShopButton>
          )}
        />
      ) : null}

      <div className="payment-instructions-page__grid">
        <section className="payment-instructions-page__card">
          <div
            className="payment-instructions-page__verifyPanel"
            role="status"
            aria-live="polite"
            aria-busy={verifying}
            aria-label={verifying ? t('common.loading') : undefined}
          >
            {verifying ? (
              <div className="payment-instructions-page__spinnerOverlay" role="status" aria-live="polite">
                <span className="payment-instructions-page__spinner" aria-hidden="true" />
              </div>
            ) : null}
            <div className="payment-instructions-page__stack">
                {verifyError ? (
                  <ShopAlert
                    type="error"
                    showIcon
                    role="alert"
                    aria-live="assertive"
                    message={verifyError}
                    action={(
                      <ShopButton
                        size="small"
                        type="primary"
                        icon={<ShopIcon path={SI.reload} />}
                        loading={verifying}
                        aria-label={retryVerifyActionLabel}
                        title={retryVerifyActionLabel}
                        onClick={() => setReloadToken((value) => value + 1)}
                      >
                        {t('pages.paymentInstructions.retryVerify')}
                      </ShopButton>
                    )}
                  />
                ) : !guestEmail && !isAuthenticated ? (
                  <div className="payment-instructions-page__guestEmailGate" data-payment-guest-email-gate="true">
                    <ShopAlert
                      type="info"
                      showIcon
                      message={t('pages.paymentInstructions.guestEmailRequiredTitle')}
                      description={t('pages.paymentInstructions.guestEmailRequiredText')}
                    />
                    <div className="payment-instructions-page__guestEmailForm">
                      <ShopInput
                        prefix={<ShopIcon path={SI.mail} />}
                        type="email"
                        inputMode="email"
                        autoComplete="email"
                        maxLength={120}
                        value={guestEmailInput}
                        onChange={(event) => setGuestEmailInput(normalizeGuestEmailInput(event.target.value))}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            applyGuestEmailForVerify();
                          }
                        }}
                        placeholder={t('pages.checkout.guestEmailPlaceholder')}
                        aria-label={t('pages.paymentInstructions.guestEmailLabel')}
                        title={t('pages.paymentInstructions.guestEmailLabel')}
                      />
                      <ShopButton
                        type="primary"
                        onClick={applyGuestEmailForVerify}
                        aria-label={t('pages.paymentInstructions.guestEmailSubmit')}
                        title={t('pages.paymentInstructions.guestEmailSubmit')}
                      >
                        {t('pages.paymentInstructions.guestEmailSubmit')}
                      </ShopButton>
                    </div>
                    <div className="payment-instructions-page__guestEmailRecovery" data-payment-guest-email-recovery="true">
                      <ShopButton type="link" onClick={openTrackOrder} aria-label={t('nav.trackOrder')} title={t('nav.trackOrder')}>
                        {t('pages.paymentInstructions.verifyWithTrackOrder')}
                      </ShopButton>
                      <ShopButton type="link" onClick={() => navigate('/products')} aria-label={t('pages.cart.browse')} title={t('pages.cart.browse')}>
                        {t('pages.cart.browse')}
                      </ShopButton>
                      <ShopButton type="link" onClick={() => navigate('/coupons')} aria-label={t('nav.coupons')} title={t('nav.coupons')}>
                        {t('nav.coupons')}
                      </ShopButton>
                      <ShopButton type="link" onClick={openSupport} aria-label={t('pages.profile.contactSupport')} title={t('pages.profile.contactSupport')}>
                        {t('pages.profile.contactSupport')}
                      </ShopButton>
                    </div>
                  </div>
                ) : null}

                <div
                  className={`payment-instructions-page__status payment-instructions-page__status--${statusTone}`}
                  aria-label={`${statusTitle}: ${paymentContextLabel}`}
                >
                  {(isPaid || isRefunded) ? <ShopIcon path={SI.safety} /> : <ShopIcon path={SI.creditCard} />}
                  <span>
                    <span className="payment-instructions-page__text payment-instructions-page__text--strong">{statusTitle}</span>
                    <span className="payment-instructions-page__text payment-instructions-page__text--secondary">{statusText}</span>
                  </span>
                  <ShopTag color={statusTagColor}>{channel}</ShopTag>
                </div>

                <dl className="payment-instructions-page__descList">
                  <div className="payment-instructions-page__descRow">
                    <dt className="payment-instructions-page__descLabel">{t('pages.paymentInstructions.orderNo')}</dt>
                    <dd className="payment-instructions-page__descValue payment-instructions-page__orderNoValue">
                      <span className="payment-instructions-page__orderNoText">{normalizedOrderNo || '-'}</span>
                      {normalizedOrderNo && copyOrderNo ? (
                        <ShopButton
                          size="small"
                          className={`payment-instructions-page__copyBtn${orderNoCopied ? ' payment-instructions-page__copyBtn--copied' : ''}`}
                          icon={<ShopIcon path={orderNoCopied ? SI.check : SI.copy} />}
                          data-payment-copy-order-no="true"
                          data-copied={orderNoCopied ? 'true' : 'false'}
                          aria-label={`${copyOrderNoLabel}: ${normalizedOrderNo}`}
                          title={`${copyOrderNoLabel}: ${normalizedOrderNo}`}
                          onClick={() => { void copyOrderNo(); }}
                        >
                          {orderNoCopied ? orderNoCopiedLabel : copyOrderNoLabel}
                        </ShopButton>
                      ) : null}
                    </dd>
                  </div>
                  <div className="payment-instructions-page__descRow">
                    <dt className="payment-instructions-page__descLabel">{t('pages.paymentInstructions.amount')}</dt>
                    <dd className="payment-instructions-page__descValue">
                      <span className="payment-instructions-page__amount commerce-money">{amountText}</span>
                    </dd>
                  </div>
                  <div className="payment-instructions-page__descRow">
                    <dt className="payment-instructions-page__descLabel">{t('pages.paymentInstructions.channel')}</dt>
                    <dd className="payment-instructions-page__descValue">{channel}</dd>
                  </div>
                  <div className="payment-instructions-page__descRow">
                    <dt className="payment-instructions-page__descLabel">{t('pages.paymentInstructions.statusLabel')}</dt>
                    <dd className="payment-instructions-page__descValue">
                      <ShopTag color={statusTagColor}>{paymentStatusLabel || paymentStatus || t('pages.paymentInstructions.pendingTitle')}</ShopTag>
                    </dd>
                  </div>
                  <div className="payment-instructions-page__descRow">
                    <dt className="payment-instructions-page__descLabel">{t('pages.paymentInstructions.expiresAt')}</dt>
                    <dd className="payment-instructions-page__descValue payment-instructions-page__expiresValue">
                      <span>{expiresText}</span>
                      {countdownText ? (
                        <span
                          className={`payment-instructions-page__countdown${isCountdownUrgent ? ' payment-instructions-page__countdown--urgent' : ''}`}
                          data-payment-countdown="active"
                          role="timer"
                          aria-live="off"
                        >
                          <ShopIcon path={SI.clock} />
                          <span>{t('pages.productDetail.limitedTimeCountdown')} {countdownText}</span>
                        </span>
                      ) : countdownExpired ? (
                        <span
                          className="payment-instructions-page__countdown payment-instructions-page__countdown--expired"
                          data-payment-countdown="expired"
                          role="status"
                          aria-live="polite"
                        >
                          <ShopIcon path={SI.clock} />
                          <span>{t('pages.checkout.paymentRecoveryExpired')}</span>
                        </span>
                      ) : null}
                    </dd>
                  </div>
                  {payment?.paymentUrl && !isReconcileRequired && !isExpiredOrFailed ? (
                    <div className="payment-instructions-page__descRow">
                      <dt className="payment-instructions-page__descLabel">{t('pages.paymentInstructions.paymentLink')}</dt>
                      <dd className="payment-instructions-page__descValue">
                        <span className="payment-instructions-page__paymentUrl">{formatPaymentUrlLabel(payment.paymentUrl)}</span>
                      </dd>
                    </div>
                  ) : null}
                </dl>

                <div className="payment-instructions-page__notice">
                  <ShopIcon path={SI.lock} />
                  <span className="payment-instructions-page__text">{t('pages.paymentInstructions.notice')}</span>
                </div>

                <div className="payment-instructions-page__primaryActions">
                  {!isPaid && !isRefunded && !isRefunding && !isReconcileRequired && !isFailed && payment?.paymentUrl && !recovery.isExpired && !isCancelled ? (
                    <ShopButton
                      type="primary"
                      size="large"
                      icon={<ShopIcon path={SI.creditCard} />}
                      aria-label={openPaymentActionLabel}
                      title={openPaymentActionLabel}
                      onClick={openPaymentUrl}
                    >
                      {t('pages.paymentInstructions.openPayment')}
                    </ShopButton>
                  ) : null}
                  {isExpiredOrFailed && !isPaid && !isRefunded && !isRefunding && !isReconcileRequired && openRetryOrSwitchPayment ? (
                    <ShopButton
                      type="primary"
                      size="large"
                      icon={<ShopIcon path={SI.creditCard} />}
                      data-payment-retry-switch="true"
                      aria-label={`${t('pages.paymentInstructions.retryOrSwitchPayment')}: ${paymentContextLabel}`}
                      title={t('pages.paymentInstructions.switchPaymentMethodHint')}
                      onClick={openRetryOrSwitchPayment}
                    >
                      {t('pages.paymentInstructions.retryOrSwitchPayment')}
                    </ShopButton>
                  ) : null}
                  {canVerify ? (
                    <ShopButton
                      icon={<ShopIcon path={SI.reload} />}
                      loading={refreshing || verifying}
                      aria-label={refreshStatusActionLabel}
                      title={refreshStatusActionLabel}
                      onClick={() => { void refreshPaymentStatus(true); }}
                    >
                      {t('pages.paymentInstructions.refreshStatus')}
                    </ShopButton>
                  ) : null}
                </div>
                {isExpiredOrFailed && !isPaid && !isRefunded && !isRefunding && !isReconcileRequired ? (
                  <p className="payment-instructions-page__text payment-instructions-page__text--secondary payment-instructions-page__retryHint">
                    {t('pages.paymentInstructions.switchPaymentMethodHint')}
                  </p>
                ) : null}
              </div>
          </div>
        </section>

        <section className="payment-instructions-page__card">
          <div className="payment-instructions-page__stack">
            <div>
              <span className="payment-instructions-page__text payment-instructions-page__recoveryEyebrow">{t('pages.paymentInstructions.recoveryEyebrow')}</span>
              <h3 className="payment-instructions-page__title">{t('pages.paymentInstructions.nextTitle')}</h3>
            </div>
            <div className="payment-instructions-page__steps" role="list" aria-label={`${t('pages.paymentInstructions.nextTitle')}: ${paymentContextLabel}`}>
              {paymentSteps.map((step, index) => (
                <div className="payment-instructions-page__step" role="listitem" aria-label={`${index + 1}. ${step}`} key={step}>
                  <span className="payment-instructions-page__stepNumber" aria-hidden="true">{index + 1}</span>
                  <span className="payment-instructions-page__text">{step}</span>
                </div>
              ))}
            </div>
            <div className="payment-instructions-page__actions">
              <ShopButton type="primary" icon={<ShopIcon path={SI.fileSearch} />} aria-label={trackOrderActionLabel} title={trackOrderActionLabel} onClick={openTrackOrder}>
                {t('nav.trackOrder')}
              </ShopButton>
              <ShopButton aria-label={`${t('pages.paymentInstructions.backToOrders')}: ${paymentContextLabel}`} title={t('pages.paymentInstructions.backToOrders')} onClick={openOrders}>
                {t('pages.paymentInstructions.backToOrders')}
              </ShopButton>
              <ShopButton icon={<ShopIcon path={SI.support} />} aria-label={supportActionLabel} title={supportActionLabel} onClick={openSupport}>
                {t('pages.profile.contactSupport')}
              </ShopButton>
            </div>
          </div>
        </section>
      </div>

      <div className="payment-instructions-page__trustBar" aria-label={t('pages.paymentInstructions.trustTitle')}>
        <div className="payment-instructions-page__trustItem">
          <ShopIcon path={SI.lock} aria-hidden="true" />
          <div>
            <span className="payment-instructions-page__text payment-instructions-page__text--strong">{t('pages.paymentInstructions.trustSecureTitle')}</span>
            <span className="payment-instructions-page__text payment-instructions-page__text--secondary">{t('pages.paymentInstructions.trustSecureText')}</span>
          </div>
        </div>
        <div className="payment-instructions-page__trustItem">
          <ShopIcon path={SI.fileSearch} aria-hidden="true" />
          <div>
            <span className="payment-instructions-page__text payment-instructions-page__text--strong">{t('pages.paymentInstructions.trustTrackTitle')}</span>
            <span className="payment-instructions-page__text payment-instructions-page__text--secondary">{t('pages.paymentInstructions.trustTrackText')}</span>
          </div>
        </div>
        <div className="payment-instructions-page__trustItem">
          <ShopIcon path={SI.support} aria-hidden="true" />
          <div>
            <span className="payment-instructions-page__text payment-instructions-page__text--strong">{t('pages.paymentInstructions.trustSupportTitle')}</span>
            <span className="payment-instructions-page__text payment-instructions-page__text--secondary">{t('pages.paymentInstructions.trustSupportText')}</span>
          </div>
        </div>
      </div>

    </>
  );
};
