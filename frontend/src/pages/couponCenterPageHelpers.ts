import { couponApi } from '../api';
import type { CouponPublic, UserCoupon } from '../types';

export const couponStatusColor: Record<string, string> = {
  UNUSED: 'green',
  USED: 'default',
  EXPIRED: 'volcano',
};

export const COUPON_WALLET_STATUS_KEYS = new Set(['UNUSED', 'USED', 'EXPIRED']);

export type WalletFilter = 'all' | 'UNUSED' | 'USED' | 'EXPIRED';

export const CLAIM_BATCH_SIZE = 4;

export const getCouponDisplayName = (coupon: CouponPublic | UserCoupon) =>
  'couponName' in coupon ? coupon.couponName : coupon.name;

export const isFallbackCoupon = (couponId: number) => couponId < 0;

export type CouponScopeBadge = {
  scope: 'ALL' | 'CATEGORY' | 'PRODUCT';
  labelKey: 'pages.coupons.scopeAll' | 'pages.coupons.scopeCategory' | 'pages.coupons.scopeProduct';
  color: 'green' | 'purple' | 'cyan';
};

export const resolveCouponScopeBadge = (
  applicableScope?: CouponPublic['applicableScope'],
): CouponScopeBadge => {
  const normalized = String(applicableScope || 'ALL').trim().toUpperCase();
  if (normalized === 'CATEGORY') {
    return { scope: 'CATEGORY', labelKey: 'pages.coupons.scopeCategory', color: 'purple' };
  }
  if (normalized === 'PRODUCT') {
    return { scope: 'PRODUCT', labelKey: 'pages.coupons.scopeProduct', color: 'cyan' };
  }
  return { scope: 'ALL', labelKey: 'pages.coupons.scopeAll', color: 'green' };
};

export const getUserCouponClaimQuota = (
  coupon: Pick<CouponPublic, 'maxClaimsPerUser' | 'userClaimedCount'>,
  ownedCount: number,
): { maxClaimsPerUser: number; claimedCount: number; remainingClaims: number } => {
  const parsedMax = Number(coupon.maxClaimsPerUser);
  const maxClaimsPerUser = Number.isFinite(parsedMax) && parsedMax >= 1 ? Math.floor(parsedMax) : 1;
  const parsedServerClaimed = Number(coupon.userClaimedCount);
  const safeOwned = Math.max(0, Math.floor(ownedCount));
  const claimedCount = Number.isFinite(parsedServerClaimed) && parsedServerClaimed >= 0
    ? Math.max(Math.floor(parsedServerClaimed), safeOwned)
    : safeOwned;
  return {
    maxClaimsPerUser,
    claimedCount,
    remainingClaims: Math.max(0, maxClaimsPerUser - claimedCount),
  };
};

export const claimCouponsInBatches = async (coupons: CouponPublic[]) => {
  const results: PromiseSettledResult<unknown>[] = [];
  for (let index = 0; index < coupons.length; index += CLAIM_BATCH_SIZE) {
    const batch = coupons.slice(index, index + CLAIM_BATCH_SIZE);
    results.push(...await Promise.allSettled(batch.map((coupon) => couponApi.claim(coupon.id, 0))));
  }
  return results;
};
