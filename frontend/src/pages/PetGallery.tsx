import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { ShopIcon, SI } from '../components/ShopIcon';
import ShopModal from '../components/ShopModal';
import ShopPopconfirm from '../components/ShopPopconfirm';
import { useNavigate } from 'react-router-dom';
import { createApiAbortController, petGalleryApi } from '../api';
import { useLanguage } from '../i18n';
import { usePageTitle } from '../hooks/usePageTitle';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { buildBreadcrumbStructuredData } from '../utils/structuredData';
import { buildLoginUrlFromWindow } from '../utils/authRedirect';
import type { PetGalleryPhotoPublic, PetGalleryQuota } from '../types';
import { buildResponsiveImageSrcSet, getOptimizedImageUrl, imageFallbacks, resolveApiAssetUrl } from '../utils/mediaAssets';
import { getApiErrorMessage } from '../utils/apiError';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import PageError from '../components/PageError';
import { dispatchDomEvent } from '../utils/domEvents';
import PageEmpty from '../components/PageEmpty';
import { isSupportedPetGalleryImageFile } from '../utils/petGalleryUpload';
import { getLocalStorageItem, hasStoredValue, setLocalStorageItem } from '../utils/safeStorage';
import { AUTH_SESSION_CHANGED_EVENT, AUTH_SESSION_STORAGE_KEYS } from '../utils/authEvents';
import ShopButton from '../components/ShopButton';
import ShopAlert from '../components/ShopAlert';
import ShopBreadcrumb from '../components/ShopBreadcrumb';
import '../styles/pet-domain.css';
import './PetGallery.css';

const PET_GALLERY_MAX_FILE_SIZE = 5 * 1024 * 1024;
const PET_GALLERY_LOCAL_LIKES_KEY = 'shop-pet-gallery-local-likes';
const petGalleryImageFallback = imageFallbacks.media;

const fallbackPhotos = [
  { key: 'happy_pet_1', image: petGalleryImageFallback, label: '@happy_pet_1', likeCount: 42 },
  { key: 'cozy_paws', image: petGalleryImageFallback, label: '@cozy_paws', likeCount: 36 },
  { key: 'cat_window_club', image: petGalleryImageFallback, label: '@cat_window_club', likeCount: 31 },
  { key: 'weekend_walks', image: petGalleryImageFallback, label: '@weekend_walks', likeCount: 27 },
  { key: 'tailwag_home', image: petGalleryImageFallback, label: '@tailwag_home', likeCount: 22 },
  { key: 'softnap_cat', image: petGalleryImageFallback, label: '@softnap_cat', likeCount: 19 },
];

type GalleryItem = {
  key: string;
  image: string;
  label: string;
  likeCount: number;
  likedByMe: boolean;
  canDelete: boolean;
  isSample?: boolean;
  photo?: PetGalleryPhotoPublic;
};

const readLocalLikes = () => {
  try {
    const parsed = JSON.parse(getLocalStorageItem(PET_GALLERY_LOCAL_LIKES_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    const likes: string[] = [];
    for (const value of parsed) likes.push(String(value));
    return likes;
  } catch (error) {
    reportNonBlockingError('PetGallery.readLocalLikes', error);
    return [];
  }
};

const writeLocalLikes = (likes: string[]) => {
  const uniqueLikes = new Set<string>();
  for (const like of likes) uniqueLikes.add(like);
  setLocalStorageItem(PET_GALLERY_LOCAL_LIKES_KEY, JSON.stringify(Array.from(uniqueLikes)));
};

const resolvePhotoUrl = (imageUrl: string) => resolveApiAssetUrl(imageUrl, petGalleryImageFallback);
const galleryCardImageSizes = '(max-width: 620px) 50vw, (max-width: 980px) 33vw, 25vw';
const isWithinDays = (value: string | undefined, days: number) => {
  if (!value) return false;
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) && Date.now() - timestamp <= days * 24 * 60 * 60 * 1000;
};

const usePetGalleryImageFallback = (event: React.SyntheticEvent<HTMLImageElement>) => {
  if (event.currentTarget.src !== petGalleryImageFallback) {
    event.currentTarget.src = petGalleryImageFallback;
  }
};

const PetGallery: React.FC = () => {
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  usePageTitle(t('pages.petGallery.title'));
  const petGalleryJsonLd = useMemo(
    () => buildBreadcrumbStructuredData([
      { name: t('nav.ariaHome'), path: '/' },
      { name: t('pages.petGallery.title'), path: '/pet-gallery' },
    ]),
    [t],
  );
  useDocumentMeta({
    title: t('pages.petGallery.title'),
    description: t('pages.petGallery.seoDescription'),
    path: '/pet-gallery',
    type: 'website',
    siteName: t('common.siteTitle'),
    jsonLdId: 'pet-gallery-breadcrumb',
    jsonLd: petGalleryJsonLd,
  });
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const [photos, setPhotos] = useState<PetGalleryPhotoPublic[]>([]);
  const [quota, setQuota] = useState<PetGalleryQuota | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [localLikes, setLocalLikes] = useState<string[]>(() => readLocalLikes());
  const [previewItem, setPreviewItem] = useState<GalleryItem | null>(null);
  const [galleryFilterMode, setGalleryFilterMode] = useState<'popular' | 'newest' | 'mine'>('popular');
  const [lastUpdatedAt, setLastUpdatedAt] = useState(() => new Date());
  const [loadError, setLoadError] = useState(false);
  const galleryRefreshSeqRef = useRef(0);
  const galleryAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const uploadingRef = useRef(false);
  const likingPhotoIdsRef = useRef(new Set<number>());
  const deletingPhotoIdsRef = useRef(new Set<number>());

  const isAuthenticated = hasStoredValue('token');
  const [, setAuthSessionTick] = useState(0);
  useEffect(() => {
    const refreshAuthState = () => setAuthSessionTick((tick) => tick + 1);
    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || AUTH_SESSION_STORAGE_KEYS.includes(event.key || '')) refreshAuthState();
    };
    window.addEventListener(AUTH_SESSION_CHANGED_EVENT, refreshAuthState);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, refreshAuthState);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const isMineFilterActive = galleryFilterMode === 'mine' && isAuthenticated;

  const refreshGallery = useCallback(async (force = false) => {
    const requestSeq = galleryRefreshSeqRef.current + 1;
    galleryRefreshSeqRef.current = requestSeq;
    galleryAbortRef.current?.abort();
    const abortController = createApiAbortController();
    galleryAbortRef.current = abortController;
    const isCurrentRequest = () => mountedRef.current
      && galleryRefreshSeqRef.current === requestSeq
      && !abortController.signal.aborted;
    try {
      setLoading(true);
      const [photosRes, quotaRes] = await Promise.all([
        isMineFilterActive
          ? petGalleryApi.getAll(force, { signal: abortController.signal }, true)
          : petGalleryApi.getAll(force, { signal: abortController.signal }),
        isAuthenticated
          ? petGalleryApi.getQuota(force, { signal: abortController.signal }).catch((error) => {
            reportNonBlockingError('PetGallery.refreshGalleryQuota', error);
            return null;
          })
          : Promise.resolve(null),
      ]);
      if (!isCurrentRequest()) return;
      setPhotos(photosRes.data);
      setQuota(quotaRes?.data || null);
      setLastUpdatedAt(new Date());
      setLoadError(false);
    } catch (error) {
      if (!isCurrentRequest()) return;
      reportNonBlockingError('PetGallery.refreshGallery', error);
      setQuota(null);
      setLoadError(true);
    } finally {
      const shouldUpdateLoading = isCurrentRequest();
      if (galleryAbortRef.current === abortController) galleryAbortRef.current = null;
      if (shouldUpdateLoading) setLoading(false);
    }
  }, [isAuthenticated, isMineFilterActive]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      galleryRefreshSeqRef.current += 1;
      galleryAbortRef.current?.abort();
      galleryAbortRef.current = null;
      uploadingRef.current = false;
      likingPhotoIdsRef.current.clear();
      deletingPhotoIdsRef.current.clear();
    };
  }, []);

  useEffect(() => {
    refreshGallery();
  }, [refreshGallery]);

  const items = useMemo<GalleryItem[]>(() => {
    const existingImages = new Set<string>();
    const existingLabels = new Set<string>();
    const apiItems = photos.reduce<GalleryItem[]>((items, photo) => {
      const item = {
        key: `photo-${photo.id}`,
        image: resolvePhotoUrl(photo.imageUrl),
        label: `@${photo.username || 'pet_parent'}`,
        likeCount: photo.likeCount || 0,
        likedByMe: Boolean(photo.likedByMe),
        canDelete: Boolean(photo.canDelete),
        photo,
      };
      items.push(item);
      existingImages.add(item.image);
      existingLabels.add(item.label.toLowerCase());
      return items;
    }, []);
    const localLikeSet = new Set(localLikes);
    const localItems = fallbackPhotos.reduce<GalleryItem[]>((items, item) => {
      if (existingImages.has(item.image) || existingLabels.has(item.label.toLowerCase())) return items;
      const liked = localLikeSet.has(item.key);
      items.push({
        ...item,
        likeCount: liked ? 1 : 0,
        likedByMe: liked,
        canDelete: false,
        isSample: true,
      });
      return items;
    }, []);
    if (loadError) {
      return apiItems.sort((left, right) => right.likeCount - left.likeCount || left.label.localeCompare(right.label));
    }
    if (apiItems.length > 0) {
      return apiItems.sort((left, right) => right.likeCount - left.likeCount || left.label.localeCompare(right.label));
    }
    return localItems.sort((left, right) => right.likeCount - left.likeCount || left.label.localeCompare(right.label));
  }, [loadError, localLikes, photos]);

  const hasLiveGalleryData = !loadError;
  const remainingUploads = quota ? Math.max(0, quota.remaining) : 3;
  const displayedRemainingUploads = hasLiveGalleryData ? remainingUploads : '-';
  const galleryInsights = useMemo(() => {
    const liveMetrics = items.reduce((metrics, item) => {
      if (item.isSample) return metrics;
      metrics.totalLikes += item.likeCount;
      if (item.likedByMe) metrics.likedByMe += 1;
      if (!metrics.topMoment) metrics.topMoment = item;
      metrics.activeMembers.add(item.label.toLowerCase());
      metrics.communityMoments += 1;
      return metrics;
    }, {
      totalLikes: 0,
      likedByMe: 0,
      topMoment: undefined as GalleryItem | undefined,
      activeMembers: new Set<string>(),
      communityMoments: 0,
    });
    const featuredMoments = photos.reduce((count, photo) => count + (isWithinDays(photo.createdAt, 7) ? 1 : 0), 0);
    return {
      totalLikes: liveMetrics.totalLikes,
      likedByMe: liveMetrics.likedByMe,
      topMoment: liveMetrics.topMoment,
      communityMoments: liveMetrics.communityMoments,
      activeMembers: liveMetrics.activeMembers.size,
      featuredMoments,
    };
  }, [items, photos]);
  const isSampleOnlyGallery = !loadError && items.length > 0 && galleryInsights.communityMoments === 0;
  const canUseLiveInteractions = hasLiveGalleryData && !isSampleOnlyGallery;
  const lastUpdated = useMemo(() => lastUpdatedAt.toLocaleTimeString(language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US', {
    hour: '2-digit',
    minute: '2-digit',
  }), [language, lastUpdatedAt]);
  const displayedItems = useMemo<GalleryItem[]>(() => {
    if (galleryFilterMode === 'mine') {
      return items.filter((item) => item.canDelete);
    }
    if (galleryFilterMode === 'newest') {
      return [...items].sort((left, right) => {
        const leftTs = left.photo?.createdAt ? new Date(left.photo.createdAt).getTime() : 0;
        const rightTs = right.photo?.createdAt ? new Date(right.photo.createdAt).getTime() : 0;
        if (Number.isFinite(rightTs) && Number.isFinite(leftTs) && rightTs !== leftTs) {
          return rightTs - leftTs;
        }
        return (right.photo?.id || 0) - (left.photo?.id || 0);
      });
    }
    return items;
  }, [galleryFilterMode, items]);

  const activePreviewItem = useMemo(
    () => (previewItem ? items.find((item) => item.key === previewItem.key) || previewItem : null),
    [items, previewItem],
  );
  const previewNavigationItems = displayedItems.length > 0 ? displayedItems : items;
  const activePreviewIndex = activePreviewItem
    ? previewNavigationItems.findIndex((item) => item.key === activePreviewItem.key)
    : -1;
  const canNavigatePreview = Boolean(activePreviewItem) && previewNavigationItems.length > 1 && activePreviewIndex >= 0;

  const stepPreviewItem = useCallback((direction: -1 | 1) => {
    if (!canNavigatePreview || previewNavigationItems.length <= 1) return;
    const nextIndex = (activePreviewIndex + direction + previewNavigationItems.length) % previewNavigationItems.length;
    setPreviewItem(previewNavigationItems[nextIndex] || null);
  }, [activePreviewIndex, canNavigatePreview, previewNavigationItems]);

  useEffect(() => {
    if (!activePreviewItem || !canNavigatePreview) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        stepPreviewItem(-1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        stepPreviewItem(1);
      } else if (event.key === 'Home') {
        event.preventDefault();
        setPreviewItem(previewNavigationItems[0] || null);
      } else if (event.key === 'End') {
        event.preventDefault();
        setPreviewItem(previewNavigationItems[previewNavigationItems.length - 1] || null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activePreviewItem, canNavigatePreview, previewNavigationItems, stepPreviewItem]);
  const galleryUploadActionLabel = isAuthenticated
    ? `${hasLiveGalleryData ? t('home.petUgcUploadRemaining', { count: remainingUploads }) : t('common.retry')}: ${t('pages.petGallery.title')}`
    : `${t('pages.petGallery.loginToUpload')}: ${t('pages.petGallery.title')}`;
  const galleryShopFeedActionLabel = `${t('home.petUgcShopFeed')}: ${t('pages.petGallery.title')}`;
  const galleryLoginActionLabel = `${t('pages.petGallery.loginToUpload')}: ${t('pages.petGallery.title')}`;
  const galleryRefreshActionLabel = `${t('common.refresh')}: ${t('pages.petGallery.latest')}`;
  const shopInspiredActionLabel = `${t('pages.petGallery.shopInspired')}: ${t('pages.petGallery.conversionTitle')}`;
  const galleryItemPreviewLabel = (item: Pick<GalleryItem, 'label'>) => `${t('pages.petGallery.preview')}: ${item.label}`;
  const galleryItemShopLabel = (item: Pick<GalleryItem, 'label'>) => `${t('home.petUgcShopFeed')}: ${item.label}`;
  const galleryItemLikeLabel = (item: Pick<GalleryItem, 'label' | 'likeCount'>) => `${t('home.petUgcLikes', { count: item.likeCount })}: ${item.label}`;
  const galleryItemDeleteLabel = (item: Pick<GalleryItem, 'label'>) => `${t('home.petUgcDelete')}: ${item.label}`;
  const heroUploadIcon = hasLiveGalleryData ? <ShopIcon path={SI.upload} /> : <ShopIcon path={SI.reload} />;

  const handleUploadClick = useCallback(() => {
    if (!isAuthenticated) {
      announceAccessibleMessage(t('messages.loginRequired'), 'warning');
      navigate(buildLoginUrlFromWindow());
      return;
    }
    if (!hasLiveGalleryData) {
      refreshGallery(true);
      return;
    }
    if (quota && !quota.canUpload) {
      announceAccessibleMessage(t('home.petUgcLimitReached'), 'warning');
      return;
    }
    uploadInputRef.current?.click();
  }, [hasLiveGalleryData, isAuthenticated, navigate, quota, refreshGallery, t]);

  const uploadReadiness = useMemo(() => {
    if (!isAuthenticated) {
      return {
        title: t('pages.petGallery.uploadLoginTitle'),
        text: t('pages.petGallery.uploadLoginText'),
        action: t('pages.petGallery.loginToUpload'),
        onClick: () => navigate(buildLoginUrlFromWindow()),
        icon: <ShopIcon path={SI.userAdd} />,
      };
    }
    if (!hasLiveGalleryData) {
      return {
        title: t('pages.petGallery.uploadStaleTitle'),
        text: t('pages.petGallery.uploadStaleText'),
        action: t('common.retry'),
        onClick: () => refreshGallery(true),
        icon: <ShopIcon path={SI.reload} />,
      };
    }
    if (quota && !quota.canUpload) {
      return {
        title: t('pages.petGallery.uploadLimitTitle'),
        text: t('pages.petGallery.uploadLimitText'),
        action: t('home.petUgcShopFeed'),
        onClick: () => navigate('/products'),
        icon: <ShopIcon path={SI.shop} />,
      };
    }
    return {
      title: t('pages.petGallery.uploadReadyTitle', { count: remainingUploads }),
      text: t('pages.petGallery.uploadReadyText'),
      action: t('home.petUgcUploadRemaining', { count: remainingUploads }),
      onClick: handleUploadClick,
      icon: <ShopIcon path={SI.upload} />,
    };
  }, [handleUploadClick, hasLiveGalleryData, isAuthenticated, navigate, quota, refreshGallery, remainingUploads, t]);
  const uploadReadinessActionLabel = `${uploadReadiness.action}: ${uploadReadiness.title}`;
  const conversionSubtitle = useMemo(() => {
    if (isSampleOnlyGallery) {
      return t('pages.petGallery.sampleConversionSubtitle');
    }
    if (galleryInsights.topMoment) {
      return t('pages.petGallery.conversionSubtitleTop', { name: galleryInsights.topMoment.label });
    }
    return t('pages.petGallery.conversionSubtitle');
  }, [galleryInsights.topMoment, isSampleOnlyGallery, t]);

  const handleSelectedPhoto: React.ChangeEventHandler<HTMLInputElement> = async (event) => {
    if (!mountedRef.current || uploadingRef.current) return;
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    if (!hasLiveGalleryData) {
      announceAccessibleMessage(t('pages.petGallery.staleActionBlocked'), 'warning');
      refreshGallery(true);
      return;
    }

    const isSupportedImage = isSupportedPetGalleryImageFile(file);
    if (!isSupportedImage) {
      announceAccessibleMessage(t('home.petUgcInvalidType'), 'error');
      return;
    }
    if (file.size > PET_GALLERY_MAX_FILE_SIZE) {
      announceAccessibleMessage(t('home.petUgcTooLarge'), 'error');
      return;
    }

    uploadingRef.current = true;
    const mutationSeq = galleryRefreshSeqRef.current;
    setUploading(true);
    try {
      const response = await petGalleryApi.upload(file);
      if (!mountedRef.current || galleryRefreshSeqRef.current !== mutationSeq) return;
      setPhotos((current) => [response.data, ...current.filter((photo) => photo.id !== response.data.id)].slice(0, 24));
      announceAccessibleMessage(t('home.petUgcUploadSuccess'), 'success');
      await refreshGallery(true);
    } catch (error) {
      if (mountedRef.current) {
        announceAccessibleMessage(getApiErrorMessage(error, t('home.petUgcUploadFailed'), language), 'error');
      }
    } finally {
      uploadingRef.current = false;
      if (mountedRef.current) setUploading(false);
    }
  };

  const handleLike = async (item: GalleryItem) => {
    if (!mountedRef.current) return;
    if (!canUseLiveInteractions) {
      announceAccessibleMessage(t('pages.petGallery.staleActionBlocked'), 'warning');
      return;
    }
    if (!item.photo) {
      if (localLikes.includes(item.key)) {
        announceAccessibleMessage(t('home.petUgcAlreadyLiked'), 'info');
        return;
      }
      const nextLikes = [...localLikes, item.key];
      setLocalLikes(nextLikes);
      writeLocalLikes(nextLikes);
      announceAccessibleMessage(t('home.petUgcLiked'), 'success');
      return;
    }
    if (item.photo.likedByMe) {
      announceAccessibleMessage(t('home.petUgcAlreadyLiked'), 'info');
      return;
    }
    if (likingPhotoIdsRef.current.has(item.photo.id)) return;
    likingPhotoIdsRef.current.add(item.photo.id);
    const mutationSeq = galleryRefreshSeqRef.current;
    try {
      const response = await petGalleryApi.like(item.photo.id);
      if (!mountedRef.current || galleryRefreshSeqRef.current !== mutationSeq) return;
      setPhotos((current) => current.map((photo) => photo.id === response.data.id ? response.data : photo));
      announceAccessibleMessage(t('home.petUgcLiked'), 'success');
    } catch (error) {
      if (mountedRef.current) {
        announceAccessibleMessage(getApiErrorMessage(error, t('home.petUgcLikeFailed'), language), 'error');
      }
    } finally {
      likingPhotoIdsRef.current.delete(item.photo.id);
    }
  };

  const handleDelete = async (photo: PetGalleryPhotoPublic) => {
    if (!mountedRef.current || deletingPhotoIdsRef.current.has(photo.id)) return;
    if (!canUseLiveInteractions) {
      announceAccessibleMessage(t('pages.petGallery.staleActionBlocked'), 'warning');
      return;
    }
    deletingPhotoIdsRef.current.add(photo.id);
    const mutationSeq = galleryRefreshSeqRef.current;
    try {
      await petGalleryApi.delete(photo.id);
      if (!mountedRef.current || galleryRefreshSeqRef.current !== mutationSeq) return;
      setPhotos((current) => current.filter((item) => item.id !== photo.id));
      announceAccessibleMessage(t('home.petUgcDeleted'), 'success');
      await refreshGallery(true);
    } catch (error) {
      if (mountedRef.current) {
        announceAccessibleMessage(getApiErrorMessage(error, t('home.petUgcDeleteFailed'), language), 'error');
      }
    } finally {
      deletingPhotoIdsRef.current.delete(photo.id);
    }
  };

  return (
    <div className={`pet-gallery-page pet-gallery-page--${language}`}>
      <ShopBreadcrumb
        ariaLabel={t('pages.petGallery.title')}
        items={[
          { key: 'home', label: t('nav.ariaHome'), path: '/' },
          { key: 'petGallery', label: t('pages.petGallery.title') },
        ]}
      />
      <section className="pet-gallery-hero">
        <div className="pet-gallery-hero__copy">
          <span className="pet-gallery-page__text pet-gallery-hero__eyebrow">{t('pages.petGallery.eyebrow')}</span>
          <h1 className="pet-gallery-page__title">{t('pages.petGallery.title')}</h1>
          <p className="pet-gallery-page__text pet-gallery-page__paragraph">{t('pages.petGallery.subtitle')}</p>
          <div className="pet-gallery-page__actionRow">
            <ShopButton
              type="primary"
              size="large"
              icon={heroUploadIcon}
              loading={uploading}
              aria-label={galleryUploadActionLabel}
              title={galleryUploadActionLabel}
              onClick={handleUploadClick}
            >
              {isAuthenticated
                ? hasLiveGalleryData
                  ? t('home.petUgcUploadRemaining', { count: remainingUploads })
                  : t('common.retry')
                : t('pages.petGallery.loginToUpload')}
            </ShopButton>
            <ShopButton size="large" icon={<ShopIcon path={SI.shop} />} aria-label={galleryShopFeedActionLabel} title={galleryShopFeedActionLabel} onClick={() => navigate('/products')}>
              {t('home.petUgcShopFeed')}
            </ShopButton>
          </div>
          <input
            ref={uploadInputRef}
            type="file"
            accept="image/jpeg,image/png,image/gif"
            className="pet-gallery-page__file"
            onChange={handleSelectedPhoto}
            aria-label={galleryUploadActionLabel}
          />
        </div>
        <div className="pet-gallery-hero__stats" aria-label={t('pages.petGallery.stats')}>
          <div className="pet-gallery-hero__stat">
            <span className="pet-gallery-hero__statTitle">{t('pages.petGallery.totalPhotos')}</span>
            <strong className="pet-gallery-hero__statValue">{items.length}</strong>
          </div>
          <div className="pet-gallery-hero__stat">
            <span className="pet-gallery-hero__statTitle">{t('pages.petGallery.communityUploads')}</span>
            <strong className="pet-gallery-hero__statValue">{galleryInsights.activeMembers}</strong>
          </div>
          <div className="pet-gallery-hero__stat">
            <span className="pet-gallery-hero__statTitle">{t('pages.petGallery.remainingUploads')}</span>
            <strong className="pet-gallery-hero__statValue">{displayedRemainingUploads}</strong>
          </div>
        </div>
      </section>

      <section className="pet-gallery-toolbar">
        <div className="pet-gallery-toolbar__meta">
          <span className="pet-gallery-page__text pet-gallery-page__text--strong">{t('pages.petGallery.latest')}</span>
          <span className="pet-gallery-page__text pet-gallery-page__text--secondary">{t('pages.petGallery.updatedAt', { time: lastUpdated })}</span>
          {items.length > 0 ? (
            <div className="pet-gallery-toolbar__filters" role="group" aria-label={t('pages.petGallery.latest')}>
              <button
                type="button"
                className={`pet-gallery-toolbar__filterPill${galleryFilterMode === 'popular' ? ' pet-gallery-toolbar__filterPill--active' : ''}`}
                aria-pressed={galleryFilterMode === 'popular'}
                onClick={() => setGalleryFilterMode('popular')}
              >
                {t('pages.petGallery.sortPopular')}
              </button>
              <button
                type="button"
                className={`pet-gallery-toolbar__filterPill${galleryFilterMode === 'newest' ? ' pet-gallery-toolbar__filterPill--active' : ''}`}
                aria-pressed={galleryFilterMode === 'newest'}
                onClick={() => setGalleryFilterMode('newest')}
              >
                {t('pages.petGallery.sortNewest')}
              </button>
              {(isAuthenticated || items.some((item) => item.canDelete)) ? (
                <button
                  type="button"
                  className={`pet-gallery-toolbar__filterPill${galleryFilterMode === 'mine' ? ' pet-gallery-toolbar__filterPill--active' : ''}`}
                  aria-pressed={galleryFilterMode === 'mine'}
                  onClick={() => setGalleryFilterMode('mine')}
                >
                  {t('pages.petGallery.filterMine')}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="pet-gallery-page__actionRow">
          {!isAuthenticated ? (
            <ShopButton icon={<ShopIcon path={SI.userAdd} />} aria-label={galleryLoginActionLabel} title={galleryLoginActionLabel} onClick={() => navigate(buildLoginUrlFromWindow())}>
              {t('pages.petGallery.loginToUpload')}
            </ShopButton>
          ) : null}
          <ShopButton icon={<ShopIcon path={SI.reload} />} aria-label={galleryRefreshActionLabel} title={galleryRefreshActionLabel} onClick={() => refreshGallery(true)}>
            {t('common.refresh')}
          </ShopButton>
        </div>
      </section>

      {loadError && !loading && items.length > 0 ? (
        <ShopAlert
          type="info"
          showIcon
          message={t('pages.petGallery.staleDataWarning')}
          action={(
            <ShopButton size="small" icon={<ShopIcon path={SI.reload} />} onClick={() => refreshGallery(true)}>
              {t('common.retry')}
            </ShopButton>
          )}
          className="pet-gallery-page__loadAlert"
        />
      ) : null}
      {loadError && !loading && items.length === 0 ? (
        <div data-pet-gallery-load-recovery="true">
          <PageError
            className="pet-gallery-page__loadAlert"
            title={t('pages.petGallery.loadFailed')}
            description={t('pages.petGallery.loadFailedEmpty')}
            actions={[
              {
                key: 'retry',
                label: t('common.retry'),
                onClick: () => refreshGallery(true),
                type: 'primary',
              },
              {
                key: 'browse',
                label: t('pages.petGallery.browsePetProducts'),
                onClick: () => navigate('/products'),
                type: 'default',
              },
              {
                key: 'pet-finder',
                label: t('nav.petFinder'),
                onClick: () => navigate('/pet-finder'),
                type: 'default',
              },
              {
                key: 'coupons',
                label: t('pages.productList.loadRecoveryCoupons'),
                onClick: () => navigate('/coupons'),
                type: 'default',
              },
              {
                key: 'support',
                label: t('pages.productList.loadRecoverySupport'),
                onClick: () => dispatchDomEvent('shop:open-support'),
                type: 'default',
              },
            ]}
          />
        </div>
      ) : null}

      {isSampleOnlyGallery ? (
        <ShopAlert
          type="info"
          showIcon
          message={t('pages.petGallery.sampleFallback')}
          description={t('pages.petGallery.sampleFallbackDescription')}
          action={(
            <ShopButton size="small" icon={<ShopIcon path={SI.shop} />} onClick={() => navigate('/products')}>
              {t('pages.petGallery.browsePetProducts')}
            </ShopButton>
          )}
          className="pet-gallery-page__loadAlert"
        />
      ) : null}

      {loading ? (
        <div className="pet-gallery-grid">
          {Array.from({ length: 12 }).map((_, index) => (
            <span key={index} className="pet-gallery-skeleton" aria-hidden="true" />
          ))}
        </div>
      ) : items.length === 0 ? (
        loadError ? null : (
          <PageEmpty
            className="pet-gallery-empty"
            description={(
              <div className="pet-gallery-empty__copy">
                <div>{t('pages.petGallery.empty')}</div>
                <div className="pet-gallery-empty__hint">{t('pages.petGallery.emptyHint')}</div>
              </div>
            )}
            actions={[
              {
                key: 'browse',
                label: t('pages.petGallery.browsePetProducts'),
                onClick: () => navigate('/products'),
              },
              {
                key: 'coupons',
                label: t('pages.petGallery.emptyCoupons'),
                onClick: () => navigate('/coupons'),
                type: 'default',
              },
              {
                key: 'finder',
                label: t('nav.petFinder'),
                onClick: () => navigate('/pet-finder'),
                type: 'default',
              },
            ]}
          />
        )
      ) : displayedItems.length === 0 ? (
        <PageEmpty
          className="pet-gallery-empty"
          description={(
            <div className="pet-gallery-empty__copy">
              <div>{t('pages.petGallery.filterEmptyTitle')}</div>
            </div>
          )}
          actions={[
            {
              key: 'show-all',
              label: t('pages.petGallery.filterEmptyAction'),
              onClick: () => setGalleryFilterMode('popular'),
              type: 'primary',
            },
            ...(isAuthenticated ? [{
              key: 'upload',
              label: t('home.petUgcUploadRemaining', { count: remainingUploads }),
              onClick: handleUploadClick,
              type: 'default' as const,
            }] : []),
          ]}
        />
      ) : (
        <div className="pet-gallery-grid">
          {displayedItems.map((item, index) => (
            <article key={item.key} className="pet-gallery-card">
              <button
                type="button"
                className="pet-gallery-card__imageButton"
                aria-label={galleryItemPreviewLabel(item)}
                title={galleryItemPreviewLabel(item)}
                onClick={() => setPreviewItem(item)}
              >
                <img
                  src={getOptimizedImageUrl(item.image, 520)}
                  srcSet={buildResponsiveImageSrcSet(item.image, [320, 520, 720])}
                  sizes={galleryCardImageSizes}
                  alt={`${t('pages.petGallery.photoAlt')} ${index + 1}: ${item.label}`}
                  width={520}
                  height={650}
                  loading="lazy"
                  decoding="async"
                  onError={usePetGalleryImageFallback}
                />
                <span className="pet-gallery-card__owner">{item.label}</span>
                {item.isSample ? (
                  <span className="pet-gallery-card__sample">{t('pages.petGallery.sampleBadge')}</span>
                ) : null}
              </button>
              <div className="pet-gallery-card__meta">
                {item.isSample || !canUseLiveInteractions ? (
                  <span className="pet-gallery-page__text pet-gallery-card__sampleMeta">{t('pages.petGallery.sampleSource')}</span>
                ) : (
                  <button
                    type="button"
                    className={item.likedByMe ? 'pet-gallery-card__like pet-gallery-card__like--active' : 'pet-gallery-card__like'}
                    aria-pressed={item.likedByMe}
                    aria-label={galleryItemLikeLabel(item)}
                    title={galleryItemLikeLabel(item)}
                    onClick={() => handleLike(item)}
                  >
                    {item.likedByMe ? <ShopIcon path={SI.heartFill} /> : <ShopIcon path={SI.heart} />}
                    {t('home.petUgcLikes', { count: item.likeCount })}
                  </button>
                )}
                {item.canDelete && item.photo && canUseLiveInteractions ? (
                  <ShopPopconfirm
                    rootClassName='shop-mobile-popup-layer pet-gallery-delete-popconfirm'
                    title={t('home.petUgcDeleteConfirm')}
                    okText={t('common.confirm')}
                    cancelText={t('common.cancel')}
                    okButtonProps={{ danger: true, 'aria-label': galleryItemDeleteLabel(item), title: galleryItemDeleteLabel(item) }}
                    cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${galleryItemDeleteLabel(item)}`, title: `${t('common.cancel')}: ${galleryItemDeleteLabel(item)}` }}
                    onConfirm={() => handleDelete(item.photo as PetGalleryPhotoPublic)}
                  >
                    <button type="button" className="pet-gallery-card__delete" aria-label={galleryItemDeleteLabel(item)} title={galleryItemDeleteLabel(item)}>
                      <ShopIcon path={SI.delete} />
                    </button>
                  </ShopPopconfirm>
                ) : (
                  <ShopIcon path={SI.camera} className="pet-gallery-card__camera" />
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {!loading ? (
        <section
          className="pet-scenario-strip"
          data-pet-gallery-scenarios="true"
          aria-label={t('petDomain.scenariosTitle')}
        >
          <span className="pet-gallery-page__text pet-gallery-page__text--strong">{t('petDomain.scenariosTitle')}</span>
          <button type="button" className="pet-scenario-chip" onClick={() => navigate('/products?keyword=dog')}>
            {t('petDomain.galleryShopDog')}
          </button>
          <button type="button" className="pet-scenario-chip" onClick={() => navigate('/products?keyword=cat')}>
            {t('petDomain.galleryShopCat')}
          </button>
          <button type="button" className="pet-scenario-chip" onClick={() => navigate('/products?keyword=small+pet')}>
            {t('petDomain.galleryShopSmall')}
          </button>
          <button type="button" className="pet-scenario-chip" onClick={() => navigate('/pet-finder')}>
            {t('nav.petFinder')}
          </button>
        </section>
      ) : null}

      {!loading ? (
        <section
          className="pet-gallery-conversion pet-gallery-ctaStrip"
          data-pet-gallery-cta-strip="true"
          aria-label={t('pages.petGallery.conversionTitle')}
        >
          <div>
            <span className="pet-gallery-page__text pet-gallery-insights__eyebrow">{t('pages.petGallery.conversionEyebrow')}</span>
            <h2 className="pet-gallery-page__title pet-gallery-page__title--section">{t('pages.petGallery.conversionTitle')}</h2>
            <span className="pet-gallery-page__text pet-gallery-page__text--secondary">{conversionSubtitle}</span>
          </div>
          {items.length > 0 ? (
            <div className="pet-gallery-conversion__signals">
              <span><ShopIcon path={SI.heartFill} /> {t('pages.petGallery.conversionLikes', { count: galleryInsights.totalLikes })}</span>
              <span><ShopIcon path={SI.camera} /> {t('pages.petGallery.conversionMoments', { count: galleryInsights.communityMoments })}</span>
            </div>
          ) : null}
          <div className="pet-gallery-conversion__actions">
            <ShopButton type="primary" icon={uploadReadiness.icon} loading={uploading || (loadError && loading)} aria-label={uploadReadinessActionLabel} title={uploadReadinessActionLabel} onClick={uploadReadiness.onClick}>
              {uploadReadiness.action}
            </ShopButton>
            <ShopButton icon={<ShopIcon path={SI.shop} />} aria-label={shopInspiredActionLabel} title={shopInspiredActionLabel} onClick={() => navigate('/products')}>
              {t('pages.petGallery.shopInspired')}
            </ShopButton>
            {galleryInsights.topMoment ? (
              <ShopButton aria-label={galleryItemPreviewLabel(galleryInsights.topMoment)} title={galleryItemPreviewLabel(galleryInsights.topMoment)} onClick={() => setPreviewItem(galleryInsights.topMoment || null)}>
                {t('pages.petGallery.previewTop')}
              </ShopButton>
            ) : null}
          </div>
        </section>
      ) : null}

      <ShopModal
        open={Boolean(activePreviewItem)}
        footer={null}
        width={760}
        title={null}
        className="profile-mobile-safe-modal pet-gallery-preview"
        rootClassName="pet-gallery-preview-root"
        ariaLabel={activePreviewItem?.label || t('nav.petGallery')}
        closeLabel={t('common.close', { defaultValue: 'Close' })}
        onClose={() => setPreviewItem(null)}
      >
        {activePreviewItem ? (
          <figure className="pet-gallery-preview__figure">
            <div className="pet-gallery-preview__stage">
              {canNavigatePreview ? (
                <button
                  type="button"
                  className="pet-gallery-preview__nav pet-gallery-preview__nav--prev"
                  aria-label={t('common.previousPage')}
                  title={t('common.previousPage')}
                  onClick={() => stepPreviewItem(-1)}
                >
                  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
                    <path fill="currentColor" d="M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z" />
                  </svg>
                </button>
              ) : null}
              <img
                src={getOptimizedImageUrl(activePreviewItem.image, 1200)}
                srcSet={buildResponsiveImageSrcSet(activePreviewItem.image, [720, 960, 1200, 1600])}
                sizes="min(760px, 100vw)"
                alt={activePreviewItem.label}
                width={1200}
                height={900}
                decoding="async"
                onError={usePetGalleryImageFallback}
              />
              {canNavigatePreview ? (
                <button
                  type="button"
                  className="pet-gallery-preview__nav pet-gallery-preview__nav--next"
                  aria-label={t('common.nextPage')}
                  title={t('common.nextPage')}
                  onClick={() => stepPreviewItem(1)}
                >
                  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
                    <path fill="currentColor" d="M8.59 16.59 10 18l6-6-6-6-1.41 1.41L13.17 12z" />
                  </svg>
                </button>
              ) : null}
              {canNavigatePreview ? (
                <div className="pet-gallery-preview__counter" aria-live="polite">
                  {activePreviewIndex + 1} / {previewNavigationItems.length}
                </div>
              ) : null}
            </div>
            <figcaption>
              <span>{activePreviewItem.label}</span>
              <div className="pet-gallery-page__actionRow">
                <ShopButton icon={<ShopIcon path={SI.shop} />} aria-label={galleryItemShopLabel(activePreviewItem)} title={galleryItemShopLabel(activePreviewItem)} onClick={() => navigate('/products')}>
                  {t('home.petUgcShopFeed')}
                </ShopButton>
                {!activePreviewItem.isSample && canUseLiveInteractions ? (
                  <ShopButton
                    type="primary"
                    icon={activePreviewItem.likedByMe ? <ShopIcon path={SI.heartFill} /> : <ShopIcon path={SI.heart} />}
                    aria-pressed={activePreviewItem.likedByMe}
                    aria-label={galleryItemLikeLabel(activePreviewItem)}
                    title={galleryItemLikeLabel(activePreviewItem)}
                    onClick={() => handleLike(activePreviewItem)}
                  >
                    {t('home.petUgcLikes', { count: activePreviewItem.likeCount })}
                  </ShopButton>
                ) : null}
              </div>
            </figcaption>
          </figure>
        ) : null}
      </ShopModal>
    </div>
  );
};

export default PetGallery;
