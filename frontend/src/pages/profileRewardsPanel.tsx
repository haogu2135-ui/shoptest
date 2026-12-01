import React, { useState } from 'react';
import type { NavigateFunction } from 'react-router-dom';
import type { LoyaltyLedgerEventType, LoyaltyRewardOption, LoyaltySummary, LoyaltyTier } from '../types';
import ShopAlert from '../components/ShopAlert';
import ShopButton from '../components/ShopButton';
import ShopConfirm from '../components/ShopConfirm';
import { ShopIcon, SI } from '../components/ShopIcon';
import ShopProgress from '../components/ShopProgress';
import ShopTag from '../components/ShopTag';
import SkeletonLoader from '../components/SkeletonLoader';
import { formatSafeDateTime } from '../utils/dateFormat';
import type { ProfileTranslate } from '../utils/profileHelpers';

const KNOWN_LOYALTY_TIERS = new Set<LoyaltyTier>(['BRONZE', 'SILVER', 'GOLD', 'PAW_VIP']);
const KNOWN_LEDGER_EVENTS = new Set<string>([
  'ORDER_EARN',
  'ORDER_CLAWBACK',
  'REDEEM_COUPON',
  'ADMIN_ADJUST',
]);

const resolveTierClassSuffix = (tier: LoyaltyTier | string): string => {
  const normalized = String(tier || 'BRONZE').trim().toUpperCase();
  if (normalized === 'PAW_VIP') return 'paw-vip';
  if (normalized === 'GOLD') return 'gold';
  if (normalized === 'SILVER') return 'silver';
  return 'bronze';
};

const resolveTierLabel = (tier: LoyaltyTier | string | null | undefined, t: ProfileTranslate): string => {
  const normalized = String(tier || 'BRONZE').trim().toUpperCase() as LoyaltyTier;
  if (KNOWN_LOYALTY_TIERS.has(normalized)) {
    return t(`pages.profile.tiers.${normalized}`);
  }
  return normalized || t('pages.profile.tiers.BRONZE');
};

const resolveLedgerEventLabel = (eventType: LoyaltyLedgerEventType, t: ProfileTranslate): string => {
  const normalized = String(eventType || '').trim().toUpperCase();
  if (KNOWN_LEDGER_EVENTS.has(normalized)) {
    return t(`pages.profile.ledgerEvents.${normalized}`);
  }
  return normalized || t('common.unknown');
};

const resolveTierProgressPercent = (summary: LoyaltySummary): number => {
  if (!summary.nextTier) return 100;
  const lifetimeSpend = Math.max(0, Number(summary.lifetimeSpend || 0));
  const spendToNextTier = Math.max(0, Number(summary.spendToNextTier || 0));
  const targetSpend = lifetimeSpend + spendToNextTier;
  if (targetSpend <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((lifetimeSpend / targetSpend) * 100)));
};

export type ProfileRewardsPanelProps = {
  dateLocale: string;
  fetchLoyalty: () => void | Promise<void>;
  formatMoney: (amount?: number | null) => string;
  handleRedeemReward: (rewardCode: string) => Promise<boolean>;
  loyaltyLoadFailed: boolean;
  loyaltyLoading: boolean;
  loyaltySummary: LoyaltySummary | null;
  navigate: NavigateFunction;
  redeemingRewardCode: string | null;
  t: ProfileTranslate;
};

export const ProfileRewardsPanel: React.FC<ProfileRewardsPanelProps> = ({
  dateLocale,
  fetchLoyalty,
  formatMoney,
  handleRedeemReward,
  loyaltyLoadFailed,
  loyaltyLoading,
  loyaltySummary,
  navigate,
  redeemingRewardCode,
  t,
}) => {
  const [confirmReward, setConfirmReward] = useState<LoyaltyRewardOption | null>(null);

  const handleConfirmRedeem = async () => {
    if (!confirmReward) return;
    const redeemed = await handleRedeemReward(confirmReward.code);
    if (redeemed) {
      setConfirmReward(null);
    }
  };

  if (loyaltyLoading && !loyaltySummary) {
    return (
      <section
        className="profile-rewards"
        data-profile-rewards-panel="true"
        role="status"
        aria-live="polite"
        aria-busy="true"
        aria-label={t('common.loading')}
      >
        <SkeletonLoader rows={3} type="card" />
      </section>
    );
  }

  if (loyaltyLoadFailed && !loyaltySummary) {
    return (
      <section className="profile-rewards" data-profile-rewards-panel="true">
        <ShopAlert
          type="error"
          showIcon
          role="alert"
          aria-live="assertive"
          message={t('common.loadFailed')}
          description={t('common.loadFailedRetry')}
          action={(
            <ShopButton
              size="small"
              type="primary"
              icon={<ShopIcon path={SI.reload} />}
              onClick={() => { void fetchLoyalty(); }}
            >
              {t('common.retry')}
            </ShopButton>
          )}
        />
      </section>
    );
  }

  const tierClass = resolveTierClassSuffix(loyaltySummary?.tier || 'BRONZE');
  const tierLabel = resolveTierLabel(loyaltySummary?.tier, t);
  const pointsBalance = Math.max(0, Number(loyaltySummary?.pointsBalance || 0));
  const lifetimeSpend = Math.max(0, Number(loyaltySummary?.lifetimeSpend || 0));
  const tierMultiplier = Number(loyaltySummary?.tierMultiplier || 1);
  const progressPercent = loyaltySummary ? resolveTierProgressPercent(loyaltySummary) : 0;
  const rewardCatalog = loyaltySummary && Array.isArray(loyaltySummary.rewardCatalog)
    ? loyaltySummary.rewardCatalog
    : [];
  const recentLedger = loyaltySummary && Array.isArray(loyaltySummary.recentLedger)
    ? loyaltySummary.recentLedger
    : [];

  return (
    <section className="profile-rewards" data-profile-rewards-panel="true">
      <div className="profile-rewards__header">
        <div>
          <h2 className="profile-page__title profile-rewards__title">{t('pages.profile.rewardsTitle')}</h2>
          <p className="profile-page__text profile-page__text--secondary profile-rewards__subtitle">
            {t('pages.profile.rewardsSubtitle')}
          </p>
        </div>
        <div className="profile-rewards__headerActions">
          <ShopButton
            icon={<ShopIcon path={SI.gift} />}
            onClick={() => navigate('/coupons')}
          >
            {t('pages.profile.emptyOrdersCoupons')}
          </ShopButton>
          <ShopButton
            icon={<ShopIcon path={SI.reload} />}
            loading={loyaltyLoading}
            onClick={() => { void fetchLoyalty(); }}
            aria-label={t('common.retry')}
            title={t('common.retry')}
          >
            {t('common.retry')}
          </ShopButton>
        </div>
      </div>

      {loyaltyLoadFailed && loyaltySummary ? (
        <ShopAlert
          type="warning"
          showIcon
          message={t('common.loadFailed')}
          description={t('common.loadFailedRetry')}
        />
      ) : null}

      {loyaltySummary ? (
        <>
          <div
            className={`profile-rewards__tierCard profile-rewards__tierCard--${tierClass}`}
            data-profile-loyalty-tier-card="true"
            data-loyalty-tier={loyaltySummary.tier}
          >
            <div className="profile-rewards__tierTop">
              <div className="profile-rewards__tierIdentity">
                <span className={`profile-rewards__tierBadge profile-rewards__tierBadge--${tierClass}`}>
                  <ShopIcon path={SI.star} />
                  <span>{tierLabel}</span>
                </span>
                <ShopTag className="profile-rewards__multiplierTag">
                  {t('pages.profile.tierMultiplier', { multiplier: tierMultiplier })}
                </ShopTag>
              </div>
              <div className="profile-rewards__metrics">
                <div className="profile-rewards__metric">
                  <span className="profile-rewards__metricLabel">{t('pages.profile.pointsBalance')}</span>
                  <strong className="profile-rewards__metricValue" data-loyalty-points-balance="true">
                    {pointsBalance.toLocaleString(dateLocale)}
                  </strong>
                </div>
                <div className="profile-rewards__metric">
                  <span className="profile-rewards__metricLabel">{t('pages.profile.lifetimeSpend')}</span>
                  <strong className="profile-rewards__metricValue commerce-money" data-loyalty-lifetime-spend="true">
                    {formatMoney(lifetimeSpend)}
                  </strong>
                </div>
              </div>
            </div>

            <div className="profile-rewards__progress">
              <ShopProgress
                percent={progressPercent}
                status={loyaltySummary.nextTier ? 'normal' : 'success'}
                strokeColor={loyaltySummary.nextTier ? '#124734' : '#237804'}
                aria-label={loyaltySummary.nextTier
                  ? t('pages.profile.nextTierProgress', {
                    amount: formatMoney(loyaltySummary.spendToNextTier),
                    tier: resolveTierLabel(loyaltySummary.nextTier, t),
                  })
                  : t('pages.profile.maxTierReached')}
              />
              <p className="profile-rewards__progressText" data-loyalty-tier-progress="true">
                {loyaltySummary.nextTier
                  ? t('pages.profile.nextTierProgress', {
                    amount: formatMoney(loyaltySummary.spendToNextTier),
                    tier: resolveTierLabel(loyaltySummary.nextTier, t),
                  })
                  : t('pages.profile.maxTierReached')}
              </p>
            </div>
          </div>

          <div className="profile-rewards__section" data-profile-loyalty-catalog="true">
            <h3 className="profile-page__title profile-rewards__sectionTitle">
              {t('pages.profile.redeemCatalogTitle')}
            </h3>
            <div className="profile-rewards__catalogGrid">
              {rewardCatalog.map((reward) => {
                const shortfall = Math.max(0, reward.pointsCost - pointsBalance);
                const canAfford = shortfall === 0;
                const isRedeemingThis = redeemingRewardCode === reward.code;
                const amountLabel = formatMoney(reward.reductionAmount);
                const thresholdLabel = formatMoney(reward.thresholdAmount);
                return (
                  <article
                    key={reward.code}
                    className={`profile-rewards__voucherCard${canAfford ? '' : ' profile-rewards__voucherCard--locked'}`}
                    data-loyalty-reward-card={reward.code}
                  >
                    <div className="profile-rewards__voucherHead">
                      <span className="profile-rewards__voucherAmount commerce-money">{amountLabel}</span>
                      <ShopTag color={canAfford ? 'green' : 'default'}>
                        {reward.pointsCost.toLocaleString(dateLocale)} pts
                      </ShopTag>
                    </div>
                    <p className="profile-rewards__voucherDesc">
                      {t('pages.profile.redeemConfirmDesc', {
                        points: reward.pointsCost,
                        amount: amountLabel,
                        threshold: thresholdLabel,
                        days: reward.validDays,
                      })}
                    </p>
                    <div className="profile-rewards__voucherFooter">
                      {!canAfford ? (
                        <span className="profile-rewards__insufficientHint" data-loyalty-insufficient={reward.code}>
                          {t('pages.profile.insufficientPoints', { points: shortfall })}
                        </span>
                      ) : null}
                      <ShopButton
                        type="primary"
                        block
                        icon={<ShopIcon path={SI.gift} />}
                        loading={isRedeemingThis}
                        disabled={!canAfford || Boolean(redeemingRewardCode)}
                        data-loyalty-redeem-btn={reward.code}
                        onClick={() => setConfirmReward(reward)}
                      >
                        {t('pages.profile.redeemButton', { points: reward.pointsCost })}
                      </ShopButton>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>

          <div className="profile-rewards__section" data-profile-loyalty-ledger="true">
            <h3 className="profile-page__title profile-rewards__sectionTitle">
              {t('pages.profile.ledgerTitle')}
            </h3>
            {recentLedger.length === 0 ? (
              <div className="profile-rewards__ledgerEmpty" data-loyalty-ledger-empty="true">
                <ShopIcon path={SI.history} />
                <span>{t('pages.profile.ledgerEmpty')}</span>
              </div>
            ) : (
              <ul className="profile-rewards__ledgerList">
                {recentLedger.map((entry) => {
                  const delta = Number(entry.deltaPoints || 0);
                  const isPositive = delta >= 0;
                  const formattedDate = formatSafeDateTime(entry.createdAt, dateLocale, '');
                  return (
                    <li
                      key={entry.id}
                      className="profile-rewards__ledgerItem"
                      data-loyalty-ledger-entry={entry.id}
                    >
                      <div className="profile-rewards__ledgerInfo">
                        <span className="profile-rewards__ledgerEvent">
                          {resolveLedgerEventLabel(entry.eventType, t)}
                        </span>
                        {entry.description ? (
                          <span className="profile-rewards__ledgerDesc">{entry.description}</span>
                        ) : null}
                        {formattedDate ? (
                          <span className="profile-rewards__ledgerDate">{formattedDate}</span>
                        ) : null}
                      </div>
                      <div className="profile-rewards__ledgerPoints">
                        <strong
                          className={isPositive
                            ? 'profile-rewards__delta profile-rewards__delta--positive'
                            : 'profile-rewards__delta profile-rewards__delta--negative'}
                        >
                          {isPositive ? `+${delta.toLocaleString(dateLocale)}` : delta.toLocaleString(dateLocale)}
                        </strong>
                        <span className="profile-rewards__balanceAfter">
                          {Number(entry.balanceAfter || 0).toLocaleString(dateLocale)}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </>
      ) : null}

      <ShopConfirm
        open={Boolean(confirmReward)}
        title={confirmReward
          ? t('pages.profile.redeemConfirmTitle', { amount: formatMoney(confirmReward.reductionAmount) })
          : ''}
        description={confirmReward
          ? t('pages.profile.redeemConfirmDesc', {
            points: confirmReward.pointsCost,
            amount: formatMoney(confirmReward.reductionAmount),
            threshold: formatMoney(confirmReward.thresholdAmount),
            days: confirmReward.validDays,
          })
          : undefined}
        okText={confirmReward ? t('pages.profile.redeemButton', { points: confirmReward.pointsCost }) : t('common.confirm')}
        cancelText={t('common.cancel')}
        confirmLoading={Boolean(confirmReward && redeemingRewardCode === confirmReward.code)}
        className="profile-mobile-safe-modal profile-rewards__confirmModal"
        closeLabel={t('common.close', { defaultValue: 'Close' })}
        onOk={handleConfirmRedeem}
        onCancel={() => {
          if (!redeemingRewardCode) setConfirmReward(null);
        }}
      />
    </section>
  );
};

export default ProfileRewardsPanel;
