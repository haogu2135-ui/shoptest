import { useEffect, useMemo, useState } from 'react';
import { createApiAbortController, seckillApi } from '../api';
import type { SeckillCampaign, SeckillItem } from '../types';
import { useDocumentVisibility } from './useDocumentVisibility';
import { reportNonBlockingError } from '../utils/nonBlockingError';

export type HomeSeckillCountdown = {
  days: number;
  hours: string;
  minutes: string;
  seconds: string;
  formatted: string;
  remainingMs: number;
};

export const getSeckillRemainingMs = (target?: string, now = Date.now()): number => {
  if (!target) return 0;
  const timestamp = new Date(target).getTime();
  return Number.isFinite(timestamp) ? Math.max(0, timestamp - now) : 0;
};

export const resolveHomeSeckillState = (campaign: SeckillCampaign, now = Date.now()): string => {
  const rawState = String(campaign.state || '').toUpperCase();
  if (rawState === 'UPCOMING' && getSeckillRemainingMs(campaign.startAt, now) === 0) {
    return getSeckillRemainingMs(campaign.endAt, now) > 0 ? 'ONGOING' : 'ENDED';
  }
  if (rawState === 'ONGOING' && getSeckillRemainingMs(campaign.endAt, now) === 0) {
    return 'ENDED';
  }
  return rawState;
};

export const selectActiveHomeSeckillCampaign = (
  campaigns: SeckillCampaign[],
  now = Date.now(),
): SeckillCampaign | null => {
  const validCampaigns = campaigns.filter((campaign) => Array.isArray(campaign.items) && campaign.items.length > 0);
  if (validCampaigns.length === 0) return null;

  const ongoing = validCampaigns.find((campaign) => resolveHomeSeckillState(campaign, now) === 'ONGOING');
  if (ongoing) return ongoing;

  const upcoming = validCampaigns
    .filter((campaign) => resolveHomeSeckillState(campaign, now) === 'UPCOMING')
    .sort((left, right) => getSeckillRemainingMs(left.startAt, now) - getSeckillRemainingMs(right.startAt, now));
  return upcoming[0] || null;
};

export const formatSeckillCountdown = (milliseconds: number): HomeSeckillCountdown => {
  const safeMs = Number.isFinite(milliseconds) ? Math.max(0, milliseconds) : 0;
  const totalSeconds = Math.floor(safeMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = String(Math.floor((totalSeconds % 86400) / 3600)).padStart(2, '0');
  const minutes = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, '0');
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  const timePart = `${hours}:${minutes}:${seconds}`;
  return {
    days,
    hours,
    minutes,
    seconds,
    formatted: days > 0 ? `${days}d ${timePart}` : timePart,
    remainingMs: safeMs,
  };
};

export const getSeckillDiscountPercent = (item: Pick<SeckillItem, 'originalPrice' | 'seckillPrice'>): number => {
  const original = Number(item.originalPrice || 0);
  const sale = Number(item.seckillPrice || 0);
  if (!Number.isFinite(original) || !Number.isFinite(sale) || original <= 0 || sale <= 0 || sale >= original) {
    return 0;
  }
  return Math.max(1, Math.min(99, Math.round(((original - sale) / original) * 100)));
};

export const getSeckillClaimedPercent = (item: Pick<SeckillItem, 'sold' | 'quota' | 'remaining'>): number => {
  const quota = Number(item.quota || 0);
  if (!Number.isFinite(quota) || quota <= 0) {
    return Number(item.remaining || 0) <= 0 ? 100 : 0;
  }
  const sold = Number.isFinite(Number(item.sold)) ? Math.max(0, Number(item.sold)) : Math.max(0, quota - Number(item.remaining || 0));
  return Math.min(100, Math.max(0, Math.round((sold / quota) * 100)));
};

export const useHomeSeckill = () => {
  const [campaigns, setCampaigns] = useState<SeckillCampaign[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const documentVisible = useDocumentVisibility();

  useEffect(() => {
    let disposed = false;
    const abortController = createApiAbortController();
    seckillApi.getCampaigns({ signal: abortController.signal })
      .then((response) => {
        if (!disposed && !abortController.signal.aborted) {
          setCampaigns(Array.isArray(response.data) ? response.data : []);
          setNow(Date.now());
        }
      })
      .catch((error) => {
        if (!disposed && !abortController.signal.aborted) {
          reportNonBlockingError('Home.fetchSeckillCampaigns', error);
          setCampaigns([]);
        }
      });
    return () => {
      disposed = true;
      abortController.abort();
    };
  }, []);

  const activeCampaign = useMemo(
    () => selectActiveHomeSeckillCampaign(campaigns, now),
    [campaigns, now],
  );

  const activeState = activeCampaign ? resolveHomeSeckillState(activeCampaign, now) : '';
  const hasActiveCampaign = Boolean(activeCampaign);

  useEffect(() => {
    if (!hasActiveCampaign || !documentVisible) return;
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [documentVisible, hasActiveCampaign]);

  const countdown = useMemo(() => {
    if (!activeCampaign) return null;
    const targetTime = activeState === 'UPCOMING' ? activeCampaign.startAt : activeCampaign.endAt;
    return formatSeckillCountdown(getSeckillRemainingMs(targetTime, now));
  }, [activeCampaign, activeState, now]);

  return {
    activeCampaign,
    activeState,
    countdown,
  };
};
