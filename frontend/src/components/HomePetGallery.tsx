import React from 'react';
import { ShopIcon, SI } from './ShopIcon';
import ShopPopconfirm from './ShopPopconfirm';
import ShopModal from './ShopModal';
import type { PetGalleryPhotoPublic } from '../types';
import { buildResponsiveImageSrcSet, getOptimizedImageUrl, imageFallbacks } from '../utils/mediaAssets';

const petGalleryImageSizes = '(max-width: 575px) 50vw, (max-width: 991px) 25vw, 180px';
const petGalleryImageFallback = imageFallbacks.media;
const LOCAL_PET_GALLERY_ASSET_PATTERN = /^\/assets\/[a-zA-Z0-9/_.-]+$/;

const resolveHomePetGallerySrc = (imageUrl: string, width: number) => {
  const optimized = getOptimizedImageUrl(imageUrl, width);
  if (optimized) return optimized;
  const trimmed = String(imageUrl || '').trim();
  if (LOCAL_PET_GALLERY_ASSET_PATTERN.test(trimmed)) return trimmed;
  return petGalleryImageFallback;
};

type HomeTranslate = (key: string, values?: Record<string, string | number>) => string;

export type HomePetGalleryItem = {
  key: string;
  image: string;
  label: string;
  likeCount: number;
  likedByMe: boolean;
  canDelete: boolean;
  isSample?: boolean;
  photo?: PetGalleryPhotoPublic;
};

export type HomePetGalleryProps = {
  t: HomeTranslate;
  items: HomePetGalleryItem[];
  previewItem: HomePetGalleryItem | null;
  uploadInputRef: React.RefObject<HTMLInputElement>;
  uploadButtonLabel: string;
  uploading: boolean;
  uploadDisabled: boolean;
  galleryActionLabel: string;
  onUploadClick: () => void;
  onPhotoSelected: React.ChangeEventHandler<HTMLInputElement>;
  onOpenGallery: () => void;
  onPreviewItem: (item: HomePetGalleryItem) => void;
  onClosePreview: () => void;
  onLike: (item: HomePetGalleryItem) => void;
  onDeletePhoto: (photo: PetGalleryPhotoPublic) => void;
};

const applyPetGalleryImageFallback = (event: React.SyntheticEvent<HTMLImageElement>) => {
  if (event.currentTarget.src !== petGalleryImageFallback) {
    event.currentTarget.removeAttribute('srcset');
    event.currentTarget.src = petGalleryImageFallback;
  }
};

const HomePetGallery: React.FC<HomePetGalleryProps> = ({
  t,
  items,
  previewItem,
  uploadInputRef,
  uploadButtonLabel,
  uploading,
  uploadDisabled,
  galleryActionLabel,
  onUploadClick,
  onPhotoSelected,
  onOpenGallery,
  onPreviewItem,
  onClosePreview,
  onLike,
  onDeletePhoto,
}) => (
  <>
    <section className="shopee-section pet-ugc">
      <div className="shopee-section__header">
        <h2><ShopIcon path={SI.camera} /> {t('home.petUgcTitle')}</h2>
        <div className="pet-ugc__actions">
          <input
            ref={uploadInputRef}
            type="file"
            accept="image/jpeg,image/png,image/gif"
            onChange={onPhotoSelected}
            className="pet-ugc__file"
            aria-label={uploadButtonLabel}
          />
          <button
            type="button"
            className="pet-ugc__upload"
            onClick={onUploadClick}
            disabled={uploading || uploadDisabled}
          >
            <ShopIcon path={SI.camera} /> {uploadButtonLabel}
          </button>
          <button type="button" aria-label={galleryActionLabel} title={galleryActionLabel} onClick={onOpenGallery}>
            {t('nav.petGallery')}
          </button>
        </div>
      </div>
      <div className="pet-ugc__grid">
        {items.map((item, index) => {
          const photo = item.photo;
          const likeActionLabel = `${t('home.petUgcLikes', { count: item.likeCount })}: ${item.label}`;
          const deleteActionLabel = `${t('home.petUgcDelete')}: ${item.label}`;
          const previewActionLabel = item.isSample
            ? `${t('pages.petGallery.preview')}: ${item.label} (${t('pages.petGallery.sampleBadge')})`
            : `${t('home.petUgcTitle')} ${item.label}`;
          return (
            <div key={item.key} className={item.isSample ? 'pet-ugc__card pet-ugc__card--sample' : 'pet-ugc__card'}>
              <button
                className="pet-ugc__imageButton"
                type="button"
                aria-label={previewActionLabel}
                onClick={() => onPreviewItem(item)}
              >
                <img
                  src={resolveHomePetGallerySrc(item.image, 360)}
                  srcSet={buildResponsiveImageSrcSet(item.image, [240, 360, 520])}
                  sizes={petGalleryImageSizes}
                  alt={t('home.petUgcImageAlt', { count: index + 1 })}
                  width={360}
                  height={360}
                  loading="lazy"
                  decoding="async"
                  onError={applyPetGalleryImageFallback}
                />
                <span className="pet-ugc__owner">{item.label}</span>
                {item.isSample ? <span className="pet-ugc__sampleBadge">{t('pages.petGallery.sampleBadge')}</span> : null}
              </button>
              <div className="pet-ugc__meta">
                {item.isSample ? (
                  <span className="pet-ugc__sampleMeta"><ShopIcon path={SI.camera} /> {t('pages.petGallery.sampleSource')}</span>
                ) : (
                  <button
                    type="button"
                    className={item.likedByMe ? 'pet-ugc__like pet-ugc__like--active' : 'pet-ugc__like'}
                    aria-pressed={item.likedByMe}
                    aria-label={likeActionLabel}
                    title={likeActionLabel}
                    onClick={() => onLike(item)}
                  >
                    {item.likedByMe ? <ShopIcon path={SI.heartFill} /> : <ShopIcon path={SI.heart} />}
                    {t('home.petUgcLikes', { count: item.likeCount })}
                  </button>
                )}
                {item.canDelete && photo ? (
                  <ShopPopconfirm
                    rootClassName='shop-mobile-popup-layer shopee-home-popconfirm'
                    title={t('home.petUgcDeleteConfirm')}
                    okText={t('common.confirm')}
                    cancelText={t('common.cancel')}
                    okButtonProps={{ danger: true, 'aria-label': deleteActionLabel, title: deleteActionLabel }}
                    cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${deleteActionLabel}`, title: `${t('common.cancel')}: ${deleteActionLabel}` }}
                    onConfirm={() => onDeletePhoto(photo)}
                  >
                    <button type="button" className="pet-ugc__delete" aria-label={deleteActionLabel} title={deleteActionLabel}>
                      <ShopIcon path={SI.delete} />
                    </button>
                  </ShopPopconfirm>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </section>

    <ShopModal
      open={Boolean(previewItem)}
      footer={null}
      width={720}
      className="profile-mobile-safe-modal pet-ugc-preview"
      rootClassName="pet-ugc-preview-root"
      title={null}
      ariaLabel={previewItem?.label || t('home.petUgcTitle')}
      closeLabel={t('common.close', { defaultValue: 'Close' })}
      onClose={onClosePreview}
    >
      {previewItem ? (
        <figure className="pet-ugc-preview__figure">
          <img
            src={resolveHomePetGallerySrc(previewItem.image, 960)}
            srcSet={buildResponsiveImageSrcSet(previewItem.image, [720, 960, 1200])}
            sizes="min(720px, 100vw)"
            alt={previewItem.label}
            width={960}
            height={960}
            decoding="async"
            onError={applyPetGalleryImageFallback}
          />
          <figcaption>{previewItem.label}</figcaption>
        </figure>
      ) : null}
    </ShopModal>
  </>
);

export default HomePetGallery;
