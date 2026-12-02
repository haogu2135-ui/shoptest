import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { ShopIcon, SI } from './ShopIcon';
import ShopModal from './ShopModal';
import ShopButton from './ShopButton';
import { createApiAbortController, paymentApi } from '../api';
import { useLanguage } from '../i18n';
import { createPaymentMethodOptions, filterPaymentChannelsForMarket, PaymentMethod, paymentMethodLabel } from '../utils/paymentMethods';
import { useMarket } from '../hooks/useMarket';
import { formatMarketMoney, isNonBaseCurrency } from '../utils/market';
import { getApiErrorMessage } from '../utils/apiError';
import type { PaymentChannel } from '../types';
import { navigateToCommercialPaymentUrl } from '../utils/paymentRecovery';
import ShopTag from './ShopTag';
import ShopAlert from './ShopAlert';
import ShopSpin from './ShopSpin';
import './Payment.css';

const getDefaultPaymentMethod = (channels: PaymentChannel[], currency: string) => {
    const marketChannels = filterPaymentChannelsForMarket(channels, { currency });
    return marketChannels.find((channel) => channel.recommended)?.code || marketChannels[0]?.code || '';
};

interface PaymentProps {
    amount: number;
    orderId: number;
    orderNo?: string;
    guestEmail?: string;
    onSuccess: () => void;
    onCancel: () => void;
}

export const Payment: React.FC<PaymentProps> = ({
    amount,
    orderId,
    orderNo,
    guestEmail,
    onSuccess,
    onCancel,
}) => {
    const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('');
    const [paymentChannels, setPaymentChannels] = useState<PaymentChannel[]>([]);
    const [paymentChannelsLoading, setPaymentChannelsLoading] = useState(false);
    const [paymentChannelsError, setPaymentChannelsError] = useState('');
    const [loading, setLoading] = useState(false);
    const paymentChannelsAbortRef = useRef<AbortController | null>(null);
    const paymentCreateAbortRef = useRef<AbortController | null>(null);
    const methodButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
    const { t, language } = useLanguage();
    const { formatMoney, currency } = useMarket();
    const languageRef = useRef(language);
    const translateRef = useRef(t);
    languageRef.current = language;
    translateRef.current = t;
    const paymentOptions = useMemo(() => createPaymentMethodOptions(t, paymentChannels, { currency }), [currency, paymentChannels, t]);
    const marketPaymentChannels = useMemo(
        () => filterPaymentChannelsForMarket(paymentChannels, { currency }),
        [currency, paymentChannels],
    );
    const selectedChannel = useMemo(
        () => marketPaymentChannels.find((channel) => channel.code === paymentMethod),
        [marketPaymentChannels, paymentMethod],
    );
    const formattedAmount = formatMoney(amount);
    const paymentTargetLabel = orderNo
        ? `${t('pages.paymentInstructions.orderNo')}: ${orderNo}`
        : `${t('pages.adminOrders.orderLabel')} #${orderId}`;
    const paymentContextLabel = `${paymentTargetLabel} · ${formattedAmount}`;
    const paymentMethodGroupLabel = `${t('pages.checkout.paymentMethod')}: ${paymentContextLabel}`;
    const paymentOptionLabel = (method: PaymentMethod) => {
        const channel = paymentChannels.find((item) => item.code === method);
        if (channel?.labelKey) return t(channel.labelKey);
        return channel?.displayName || paymentMethodLabel(method, t);
    };
    const selectedPaymentLabel = paymentMethod ? paymentOptionLabel(paymentMethod) : t('pages.checkout.paymentRequired');
    const confirmPaymentLabel = `${t('pages.payment.confirm')}: ${paymentContextLabel} · ${selectedPaymentLabel}`;
    const selectedOptionIndex = paymentOptions.findIndex((option) => option.value === paymentMethod);

    const handlePaymentMethodKeyDown = useCallback((event: React.KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
        if (paymentOptions.length === 0) return;
        let nextIndex = -1;
        if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
            nextIndex = (currentIndex + 1) % paymentOptions.length;
        } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
            nextIndex = (currentIndex - 1 + paymentOptions.length) % paymentOptions.length;
        } else if (event.key === 'Home') {
            nextIndex = 0;
        } else if (event.key === 'End') {
            nextIndex = paymentOptions.length - 1;
        }
        if (nextIndex < 0) return;
        event.preventDefault();
        const nextOption = paymentOptions[nextIndex];
        if (!nextOption) return;
        setPaymentMethod(nextOption.value);
        methodButtonRefs.current[nextIndex]?.focus();
    }, [paymentOptions]);

    const loadPaymentChannels = useCallback(async (isActive: () => boolean = () => true) => {
        paymentChannelsAbortRef.current?.abort();
        const abortController = createApiAbortController();
        paymentChannelsAbortRef.current = abortController;
        const isCurrentRequest = () => (
            isActive()
            && paymentChannelsAbortRef.current === abortController
            && !abortController.signal.aborted
        );
        setPaymentChannelsLoading(true);
        setPaymentChannelsError('');
        try {
            const res = await paymentApi.getChannels({ signal: abortController.signal });
            if (!isCurrentRequest()) return;
            const channels = res.data || [];
            setPaymentChannels(channels);
            setPaymentMethod(getDefaultPaymentMethod(channels, currency));
        } catch (error: unknown) {
            if (!isCurrentRequest()) return;
            setPaymentChannels([]);
            setPaymentMethod('');
            setPaymentChannelsError(getApiErrorMessage(
                error,
                translateRef.current('pages.checkout.paymentUnavailableDescription'),
                languageRef.current
            ));
        } finally {
            if (isCurrentRequest()) setPaymentChannelsLoading(false);
            if (paymentChannelsAbortRef.current === abortController) paymentChannelsAbortRef.current = null;
        }
    }, [currency]);

    useEffect(() => {
        let disposed = false;
        void loadPaymentChannels(() => !disposed);
        return () => {
            disposed = true;
            paymentChannelsAbortRef.current?.abort();
            paymentChannelsAbortRef.current = null;
        };
    }, [loadPaymentChannels]);

    useEffect(() => () => {
        paymentCreateAbortRef.current?.abort();
        paymentCreateAbortRef.current = null;
    }, []);

    useEffect(() => {
        if (!paymentChannels.length) return;
        if (paymentMethod && paymentOptions.some((option) => option.value === paymentMethod)) return;
        setPaymentMethod(getDefaultPaymentMethod(paymentChannels, currency));
    }, [currency, paymentChannels, paymentMethod, paymentOptions]);

    const handlePayment = async () => {
        paymentCreateAbortRef.current?.abort();
        const abortController = createApiAbortController();
        paymentCreateAbortRef.current = abortController;
        setLoading(true);
        try {
            const safePaymentMethod = marketPaymentChannels.some((channel) => channel.code === paymentMethod)
                ? paymentMethod
                : getDefaultPaymentMethod(paymentChannels, currency);
            if (!safePaymentMethod) {
                announceAccessibleMessage(t('pages.checkout.paymentUnavailable'), 'error');
                return;
            }
            if (safePaymentMethod !== paymentMethod) {
                setPaymentMethod(safePaymentMethod);
            }
            const response = await paymentApi.create(orderId, safePaymentMethod, guestEmail, orderNo, { signal: abortController.signal });
            if (abortController.signal.aborted || paymentCreateAbortRef.current !== abortController) return;
            const payment = response.data;
            if (payment.paymentUrl) {
                if (!navigateToCommercialPaymentUrl(payment.paymentUrl)) {
                    announceAccessibleMessage(t('pages.payment.failed'), 'error');
                    return;
                }
                announceAccessibleMessage(t('pages.checkout.paymentReady'), 'success');
                return;
            }
            onSuccess();
        } catch (error: unknown) {
            if (abortController.signal.aborted || paymentCreateAbortRef.current !== abortController) return;
            announceAccessibleMessage(getApiErrorMessage(error, t('pages.payment.createFailed'), language), 'error');
        } finally {
            if (paymentCreateAbortRef.current === abortController) {
                paymentCreateAbortRef.current = null;
                if (!abortController.signal.aborted) setLoading(false);
            }
        }
    };

    return (
        <ShopModal
            title={t('pages.payment.title')}
            open
            onClose={onCancel}
            footer={null}
            className="profile-mobile-safe-modal payment-modal"
            rootClassName="payment-modal-root"
            ariaLabel={t('pages.payment.title')}
            closeLabel={t('common.close', { defaultValue: 'Close' })}
        >
            <div className="payment-modal__content payment-modal__stack">
                <div className="payment-modal__summary">
                    <span className="payment-modal__text payment-modal__eyebrow">{t('pages.payment.secureEyebrow')}</span>
                    <h3 className="payment-modal__amount commerce-money">{t('pages.payment.amount', { amount: formattedAmount })}</h3>
                    <span className="payment-modal__text payment-modal__text--secondary">{t('pages.payment.secureSubtitle')}</span>
                    <div className="payment-modal__badges">
                        <ShopTag icon={<ShopIcon path={SI.safety} />} color="green">{t('pages.payment.encrypted')}</ShopTag>
                        <ShopTag icon={<ShopIcon path={SI.thunder} />} color="orange">{t('pages.payment.localMethods')}</ShopTag>
                        {currency ? <ShopTag>{`${t('nav.currency')}: ${currency}`}</ShopTag> : null}
                    </div>
                </div>
                {currency && isNonBaseCurrency(currency) ? (
                    <ShopAlert
                        type="info"
                        showIcon
                        className="payment-modal__mxnDisclosure"
                        data-payment-mxn-disclosure="true"
                        message={t('pages.checkout.mxnBillingDisclosure', {
                            currency,
                            amount: formatMarketMoney(amount, 'MXN'),
                        })}
                        description={t('pages.cart.fxRateNotice')}
                    />
                ) : null}
                <div
                    className="payment-modal__methodGroup"
                    role="radiogroup"
                    aria-label={paymentMethodGroupLabel}
                >
                    <div className="payment-modal__methodList payment-modal__stack">
                        {paymentChannelsLoading && paymentOptions.length === 0 ? (
                            <div className="payment-modal__loading">
                                <ShopSpin tip={t('common.loading')} />
                            </div>
                        ) : !paymentChannelsLoading && paymentOptions.length === 0 ? (
                            <ShopAlert
                                type="warning"
                                showIcon
                                message={t('pages.checkout.paymentUnavailable')}
                                description={paymentChannelsError || t('pages.checkout.paymentUnavailableDescription')}
                                action={(
                                    <ShopButton
                                        size="small"
                                        onClick={() => void loadPaymentChannels()}
                                        loading={paymentChannelsLoading}
                                    >
                                        {t('common.retry')}
                                    </ShopButton>
                                )}
                            />
                        ) : null}
                        {paymentOptions.map((option, index) => {
                            const optionLabel = paymentOptionLabel(option.value);
                            const optionActionLabel = `${t('pages.checkout.paymentMethod')}: ${optionLabel} · ${paymentContextLabel}`;
                            const selected = paymentMethod === option.value;
                            const isTabStop = selected || (selectedOptionIndex < 0 && index === 0);
                            return (
                                <button
                                    key={option.value}
                                    ref={(node) => {
                                        methodButtonRefs.current[index] = node;
                                    }}
                                    type="button"
                                    role="radio"
                                    aria-checked={selected}
                                    tabIndex={isTabStop ? 0 : -1}
                                    className={`payment-modal__method${selected ? ' payment-modal__method--selected' : ''}`}
                                    aria-label={optionActionLabel}
                                    title={optionActionLabel}
                                    onClick={() => setPaymentMethod(option.value)}
                                    onKeyDown={(event) => handlePaymentMethodKeyDown(event, index)}
                                >
                                    <span className="payment-modal__methodLabel">{option.label}</span>
                                </button>
                            );
                        })}
                    </div>
                </div>
                {selectedChannel ? (
                    <div className="payment-modal__channelNote" role="status" aria-label={`${t('pages.checkout.paymentConfidenceTitle')}: ${selectedPaymentLabel}`}>
                        <span className="payment-modal__text payment-modal__text--strong">{selectedPaymentLabel}</span>
                        <span className="payment-modal__text payment-modal__text--secondary">
                            {selectedChannel.descriptionKey ? t(selectedChannel.descriptionKey) : t('pages.payment.channelFallback')}
                        </span>
                    </div>
                ) : null}
                <ShopButton
                    type="primary"
                    block
                    onClick={handlePayment}
                    loading={loading}
                    disabled={paymentChannelsLoading || paymentOptions.length === 0}
                    className="payment-modal__confirm"
                    aria-label={confirmPaymentLabel}
                    title={confirmPaymentLabel}
                >
                    {t('pages.payment.confirm')}
                </ShopButton>
            </div>
        </ShopModal>
    );
}; 
