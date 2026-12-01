import React, { useEffect, useRef, useState } from 'react';
import { orderApi } from '../api';
import type { GuestOrderCredentials } from '../types';
import { loadGuestSupportContext } from '../utils/guestSupportContext';
import { resolveDefaultLabel, useSafeOptionalLanguage } from '../utils/optionalLanguage';
import './ReturnEvidenceImage.css';

export interface ReturnEvidenceImageProps {
  src?: string | null;
  alt: string;
  guestCredentials?: GuestOrderCredentials | null;
  className?: string;
  imgClassName?: string;
  size?: 'sm' | 'md' | 'lg';
  loading?: 'lazy' | 'eager';
  onClick?: (resolvedUrl?: string) => void;
  onResolvedUrl?: (resolvedUrl: string | null) => void;
}

const isLocalPreviewUrl = (value: string): boolean => (
  value.startsWith('blob:') || /^data:image\/[a-z0-9.+-]+;base64,/i.test(value)
);

const extractSameOriginPathname = (raw: string): string => {
  if (!raw || raw.includes('\\') || raw.includes('..')) return '';
  if (raw.startsWith('/') && !raw.startsWith('//')) {
    return raw.split(/[?#]/)[0] || '';
  }
  try {
    const parsed = new URL(raw);
    const browserOrigin = typeof window === 'undefined' ? '' : window.location.origin;
    return parsed.origin === browserOrigin ? parsed.pathname : '';
  } catch (_error) {
    return '';
  }
};

const resolveProtectedReturnImagePath = (value: string): string | null => {
  const pathname = extractSameOriginPathname(value);
  if (!pathname) return null;
  const normalized = pathname.startsWith('/api/') ? pathname.slice('/api'.length) : pathname;
  const match = /^\/orders\/(?:guest\/)?(\d+)\/return-images\/([A-Za-z0-9._-]+)$/.exec(normalized);
  if (!match) return null;
  const filename = match[2];
  if (!filename || filename.includes('..') || !/\.[A-Za-z0-9]+$/.test(filename)) return null;
  return `/orders/${match[1]}/return-images/${filename}`;
};

const isUnattachedReturnImageUrl = (value: string): boolean => {
  const pathname = extractSameOriginPathname(value);
  if (!pathname) return false;
  const normalized = pathname.startsWith('/api/') ? pathname.slice('/api'.length) : pathname;
  return /^\/orders\/(?:guest\/)?return-images\/[A-Za-z0-9._-]+$/.test(normalized);
};

const resolveEffectiveGuestCreds = (creds?: GuestOrderCredentials | null): {
  email: string;
  orderNo: string;
  guestAccessToken: string;
} | null => {
  if (!creds) return null;
  const orderNo = String(creds.orderNo || '').trim();
  if (!orderNo) return null;
  const explicitEmail = String(creds.email || creds.guestEmail || '').trim();
  const explicitToken = String(creds.guestAccessToken || '').trim();
  const hasValidExplicitEmail = Boolean(explicitEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(explicitEmail));
  let email = explicitEmail;
  let guestAccessToken = explicitToken;
  if (!guestAccessToken && !hasValidExplicitEmail) {
    const storedContext = loadGuestSupportContext();
    if (storedContext?.orderNo && storedContext.orderNo.trim().toUpperCase() === orderNo.toUpperCase()) {
      guestAccessToken = String(storedContext.accessToken || '').trim();
      email = String(storedContext.email || '').trim();
    }
  }
  const hasValidEmail = Boolean(email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
  if (!guestAccessToken && !hasValidEmail) return null;
  return { email, orderNo, guestAccessToken };
};

const ReturnEvidenceImage: React.FC<ReturnEvidenceImageProps> = ({
  src,
  alt,
  guestCredentials,
  className = '',
  imgClassName = '',
  size = 'md',
  loading = 'lazy',
  onClick,
  onResolvedUrl,
}) => {
  const lang = useSafeOptionalLanguage();
  const normalizedSrc = String(src || '').trim();
  const effectiveGuestCreds = resolveEffectiveGuestCreds(guestCredentials);
  const guestEmail = effectiveGuestCreds?.email || '';
  const guestOrderNo = effectiveGuestCreds?.orderNo || '';
  const guestAccessToken = effectiveGuestCreds?.guestAccessToken || '';
  const useGuestFetcher = Boolean(effectiveGuestCreds);

  const isLocal = Boolean(normalizedSrc) && isLocalPreviewUrl(normalizedSrc);
  const protectedPath = !isLocal && normalizedSrc ? resolveProtectedReturnImagePath(normalizedSrc) : null;
  const isUnattached = !isLocal && !protectedPath && normalizedSrc ? isUnattachedReturnImageUrl(normalizedSrc) : false;

  const [resolvedUrl, setResolvedUrl] = useState<string | null>(() => {
    if (!normalizedSrc || isUnattached) return null;
    if (isLocal || !protectedPath) return normalizedSrc;
    return null;
  });
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>(() => {
    if (!normalizedSrc || isUnattached) return 'error';
    if (isLocal || !protectedPath) return 'loaded';
    return 'loading';
  });

  const onResolvedUrlRef = useRef(onResolvedUrl);
  onResolvedUrlRef.current = onResolvedUrl;

  useEffect(() => {
    if (!normalizedSrc || isUnattached) {
      setResolvedUrl(null);
      setStatus('error');
      onResolvedUrlRef.current?.(null);
      return;
    }

    if (isLocal || !protectedPath) {
      setResolvedUrl(normalizedSrc);
      setStatus('loaded');
      onResolvedUrlRef.current?.(normalizedSrc);
      return;
    }

    let cancelled = false;
    let createdObjectUrl: string | null = null;
    const abortController = typeof AbortController !== 'undefined' ? new AbortController() : null;

    setResolvedUrl(null);
    setStatus('loading');
    onResolvedUrlRef.current?.(null);

    const requestOptions = abortController ? { signal: abortController.signal } : undefined;
    const fetcher = useGuestFetcher
      ? (typeof orderApi?.fetchGuestReturnImageBlob === 'function'
          ? orderApi.fetchGuestReturnImageBlob(
              normalizedSrc,
              {
                email: guestEmail || undefined,
                orderNo: guestOrderNo || undefined,
                guestAccessToken: guestAccessToken || undefined,
              },
              requestOptions,
            )
          : Promise.reject(new Error('Guest return image fetcher unavailable')))
      : (typeof orderApi?.fetchReturnImageBlob === 'function'
          ? orderApi.fetchReturnImageBlob(normalizedSrc, requestOptions)
          : Promise.reject(new Error('Return image fetcher unavailable')));

    fetcher
      .then((response) => {
        if (cancelled || abortController?.signal.aborted) return;
        const blob = response?.data;
        if (!(blob instanceof Blob) || blob.size === 0) {
          setStatus('error');
          setResolvedUrl(null);
          onResolvedUrlRef.current?.(null);
          return;
        }
        if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
          setStatus('error');
          setResolvedUrl(null);
          onResolvedUrlRef.current?.(null);
          return;
        }
        createdObjectUrl = URL.createObjectURL(blob);
        setResolvedUrl(createdObjectUrl);
        setStatus('loaded');
        onResolvedUrlRef.current?.(createdObjectUrl);
      })
      .catch(() => {
        if (cancelled || abortController?.signal.aborted) return;
        setResolvedUrl(null);
        setStatus('error');
        onResolvedUrlRef.current?.(null);
      });

    return () => {
      cancelled = true;
      abortController?.abort();
      if (createdObjectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [
    normalizedSrc,
    isLocal,
    isUnattached,
    protectedPath,
    useGuestFetcher,
    guestEmail,
    guestOrderNo,
    guestAccessToken,
  ]);

  const unavailableLabel = resolveDefaultLabel(lang, 'common.imageUnavailable', 'Image unavailable');
  const loadingLabel = resolveDefaultLabel(lang, 'common.loading', 'Loading');

  const frameClassName = [
    'return-evidence-image',
    `return-evidence-image--${size}`,
    status === 'loading' ? 'return-evidence-image--loading' : '',
    status === 'error' ? 'return-evidence-image--error' : '',
    className,
  ].filter(Boolean).join(' ');

  if (status === 'loading') {
    return (
      <span
        className={frameClassName}
        role="img"
        aria-label={alt || loadingLabel}
        aria-busy="true"
      >
        <span className="return-evidence-image__skeleton" aria-hidden="true" />
      </span>
    );
  }

  if (status === 'error' || !resolvedUrl) {
    return (
      <span
        className={frameClassName}
        role="img"
        aria-label={alt ? `${alt} (${unavailableLabel})` : unavailableLabel}
        title={unavailableLabel}
      >
        <span className="return-evidence-image__fallback" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
            <circle cx="8.5" cy="8.5" r="1.5" />
            <polyline points="21 15 16 10 5 21" />
            <line x1="3" y1="3" x2="21" y2="21" />
          </svg>
        </span>
      </span>
    );
  }

  const imageElement = (
    <img
      src={resolvedUrl}
      alt={alt}
      loading={loading}
      className={['return-evidence-image__img', imgClassName].filter(Boolean).join(' ')}
      onError={() => {
        setStatus('error');
        setResolvedUrl(null);
        onResolvedUrlRef.current?.(null);
      }}
    />
  );

  if (onClick) {
    return (
      <button
        type="button"
        className={`${frameClassName} return-evidence-image--clickable`}
        onClick={() => onClick(resolvedUrl)}
        aria-label={alt}
      >
        {imageElement}
      </button>
    );
  }

  return <span className={frameClassName}>{imageElement}</span>;
};

export default ReturnEvidenceImage;
