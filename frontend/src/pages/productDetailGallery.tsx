import React, { useEffect, useRef, useState } from 'react';
import type { Dispatch, KeyboardEvent, MutableRefObject, SetStateAction, TouchEvent as ReactTouchEvent } from 'react';
import ShopModal from '../components/ShopModal';
import ShopTag from '../components/ShopTag';
import { ShopIcon, SI } from '../components/ShopIcon';
import { buildResponsiveImageSrcSet, getOptimizedImageUrl } from '../utils/mediaAssets';
import {
  applyImageFallback,
  eagerImagePriorityProps,
  handleGalleryZoomLeave,
  handleGalleryZoomMove,
  lazyImagePriorityProps,
} from './productDetailHelpers';

type GalleryPinchZoom = {
  active: boolean;
  scale: number;
  originX: number;
  originY: number;
};

type ProductDetailGalleryProps = {
  activeMobileImageIndex: number;
  discountPercent: number;
  galleryImages: string[];
  handleGalleryKeyDown: (event: KeyboardEvent<HTMLElement>, startIndex?: number) => void;
  handleGalleryTouchStart: (event: ReactTouchEvent<HTMLDivElement>) => void;
  handleMobileGalleryScroll: () => void;
  heroImage: string;
  heroImageSizes: string;
  heroImageSrcSet?: string;
  imagePaused: boolean;
  mobileGalleryRef: MutableRefObject<HTMLDivElement | null>;
  pauseImageRotation: () => void;
  pinchZoom: GalleryPinchZoom;
  productImages: string[];
  productName: string;
  resetGalleryPinch: () => void;
  resumeImageRotation: () => void;
  scheduleImageRotationResume: (delayMs?: number) => void;
  selectGalleryImage: (image: string, index: number) => void;
  selectedImage: string;
  setImagePaused: Dispatch<SetStateAction<boolean>>;
  setIsModalVisible: Dispatch<SetStateAction<boolean>>;
  setSelectedImage: Dispatch<SetStateAction<string>>;
  t: (key: string, params?: Record<string, string | number>) => string;
};

type ProductDetailImagePreviewModalProps = {
  activeMobileImageIndex?: number;
  galleryImages?: string[];
  isModalVisible: boolean;
  productImages: string[];
  productName: string;
  selectAdjacentGalleryImage?: (direction: -1 | 1, fromIndex?: number) => void;
  selectGalleryImage?: (image: string, index: number) => void;
  selectedImage: string;
  setIsModalVisible: Dispatch<SetStateAction<boolean>>;
  t: (key: string, params?: Record<string, string | number>) => string;
};

/**
 * Commercial product-detail media gallery:
 * hero image, mobile carousel, thumbs, pause/play controls, and pinch zoom surface.
 */
export const ProductDetailGallery: React.FC<ProductDetailGalleryProps> = ({
  activeMobileImageIndex,
  discountPercent,
  galleryImages,
  handleGalleryKeyDown,
  handleGalleryTouchStart,
  handleMobileGalleryScroll,
  heroImage,
  heroImageSizes,
  heroImageSrcSet,
  imagePaused,
  mobileGalleryRef,
  pauseImageRotation,
  pinchZoom,
  productImages,
  productName,
  resetGalleryPinch,
  resumeImageRotation,
  scheduleImageRotationResume,
  selectGalleryImage,
  selectedImage,
  setImagePaused,
  setIsModalVisible,
  t,
}) => {
  const slidePointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const suppressSlideClickRef = useRef(false);
  const galleryRegionLabel = `${productName}: ${t('pages.productDetail.product')} ${t('common.image')}`;
  const getGalleryImageLabel = (index: number) => t('pages.productDetail.imageThumb', {
    index: index + 1,
    total: galleryImages.length,
    name: productName,
  });
  const mainImagePreviewActionLabel = `${t('pages.productList.quickPreview')}: ${productName}`;
  const galleryFallback = productImages[productImages.length - 1];

  return (
    <div className="product-detail__gallery">
      <section className="product-gallery-card" aria-label={galleryRegionLabel}>
        <div
          className="product-detail-main-image"
          role="region"
          aria-roledescription="carousel"
          aria-label={galleryRegionLabel}
          tabIndex={0}
          onMouseEnter={pauseImageRotation}
          onMouseLeave={resumeImageRotation}
          onKeyDown={handleGalleryKeyDown}
        >
          <div
            ref={mobileGalleryRef}
            className="product-mobile-gallery"
            onScroll={handleMobileGalleryScroll}
            onPointerDown={(event) => {
              if (Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) {
                slidePointerStartRef.current = { x: event.clientX, y: event.clientY };
              }
              suppressSlideClickRef.current = false;
              pauseImageRotation();
            }}
            onPointerMove={(event) => {
              const start = slidePointerStartRef.current;
              if (
                start
                && Number.isFinite(event.clientX)
                && Number.isFinite(event.clientY)
                && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10
              ) {
                suppressSlideClickRef.current = true;
              }
            }}
            onPointerUp={() => {
              slidePointerStartRef.current = null;
              scheduleImageRotationResume();
            }}
            onPointerCancel={() => {
              slidePointerStartRef.current = null;
              scheduleImageRotationResume();
            }}
            onTouchStart={(event) => {
              if (event.touches.length >= 2) {
                suppressSlideClickRef.current = true;
              } else if (event.touches.length === 1) {
                const firstTouch = event.touches[0];
                slidePointerStartRef.current = { x: firstTouch.clientX, y: firstTouch.clientY };
                suppressSlideClickRef.current = false;
              }
              handleGalleryTouchStart(event);
            }}
            onTouchMove={(event) => {
              if (event.touches.length === 1) {
                const firstTouch = event.touches[0];
                const start = slidePointerStartRef.current;
                if (start && Math.hypot(firstTouch.clientX - start.x, firstTouch.clientY - start.y) > 10) {
                  suppressSlideClickRef.current = true;
                }
              }
            }}
            onTouchEnd={() => {
              slidePointerStartRef.current = null;
              resetGalleryPinch();
            }}
            onTouchCancel={() => {
              slidePointerStartRef.current = null;
              suppressSlideClickRef.current = false;
              resetGalleryPinch();
            }}
          >
            {galleryImages.map((image: string, index: number) => {
              const slideLabel = getGalleryImageLabel(index);
              const slideTriggerLabel = `${t('common.image')} ${index + 1}/${galleryImages.length}: ${productName}`;
              return (
                <div
                  key={`${image}-${index}`}
                  className="product-mobile-gallery__slide"
                  role="group"
                  aria-roledescription="slide"
                  aria-label={slideLabel}
                  aria-hidden={index === activeMobileImageIndex ? undefined : true}
                >
                  <button
                    type="button"
                    className="product-mobile-gallery__trigger"
                    tabIndex={index === activeMobileImageIndex ? 0 : -1}
                    aria-label={slideTriggerLabel}
                    title={slideTriggerLabel}
                    onClick={() => {
                      if (pinchZoom.active || suppressSlideClickRef.current) {
                        suppressSlideClickRef.current = false;
                        return;
                      }
                      if (selectedImage !== image) {
                        selectGalleryImage(image, index);
                      }
                      setIsModalVisible(true);
                    }}
                  >
                    <img
                      src={getOptimizedImageUrl(image, index === 0 ? 720 : 540)}
                      srcSet={buildResponsiveImageSrcSet(image, [360, 540, 720, 900])}
                      sizes="100vw"
                      alt={slideLabel}
                      className="product-mobile-gallery__img"
                      width={900}
                      height={900}
                      loading={index === 0 ? 'eager' : 'lazy'}
                      decoding="async"
                      {...(index === 0 ? eagerImagePriorityProps : lazyImagePriorityProps)}
                      style={pinchZoom.active && index === activeMobileImageIndex ? {
                        transform: `scale(${pinchZoom.scale})`,
                        transformOrigin: `${pinchZoom.originX}% ${pinchZoom.originY}%`,
                        transition: 'none',
                      } : undefined}
                      onError={(event) => {
                        applyImageFallback(event, galleryFallback);
                      }}
                    />
                  </button>
                </div>
              );
            })}
          </div>
          <button
            type="button"
            className="product-detail-main-image__button"
            aria-label={mainImagePreviewActionLabel}
            title={mainImagePreviewActionLabel}
            onClick={() => setIsModalVisible(true)}
          >
            <img
              src={heroImage}
              srcSet={heroImageSrcSet}
              sizes={heroImageSizes}
              alt={productName}
              className="product-detail-main-image__img"
              width={900}
              height={900}
              loading="eager"
              decoding="async"
              {...eagerImagePriorityProps}
              onMouseMove={handleGalleryZoomMove}
              onMouseLeave={handleGalleryZoomLeave}
              onError={(event) => {
                applyImageFallback(event, galleryFallback);
              }}
            />
          </button>
          {discountPercent > 0 && (
            <ShopTag color="gold" className="product-gallery-discount">
              -{discountPercent}%
            </ShopTag>
          )}
          {galleryImages.length > 1 && (
            <div className="product-gallery-controls">
              <span className="product-mobile-gallery__count" aria-live="polite">
                {activeMobileImageIndex + 1}/{galleryImages.length}
              </span>
              <button
                type="button"
                className="product-gallery-controls__pause"
                aria-pressed={imagePaused}
                aria-label={imagePaused ? t('pages.productDetail.galleryPlay') : t('pages.productDetail.galleryPause')}
                title={imagePaused ? t('pages.productDetail.galleryPlay') : t('pages.productDetail.galleryPause')}
                onClick={() => setImagePaused((paused) => !paused)}
              >
                {imagePaused ? t('pages.productDetail.galleryPlay') : t('pages.productDetail.galleryPause')}
              </button>
              <span className="product-detail__srOnly" aria-live="polite">
                {imagePaused ? t('pages.productDetail.galleryPaused') : t('pages.productDetail.galleryPlaying')}
              </span>
            </div>
          )}
        </div>

        {galleryImages.length > 1 && (
          <div
            className="product-detail-thumbs product-detail-thumbs--strip"
            role="list"
            aria-label={`${t('pages.productDetail.product')} ${t('common.image')}`}
          >
            {galleryImages.map((image: string, index: number) => {
              const thumbLabel = getGalleryImageLabel(index);
              const selectThumb = () => {
                selectGalleryImage(image, index);
                pauseImageRotation();
                scheduleImageRotationResume(5000);
              };
              return (
                <div key={index} className="product-detail-thumbs__slide" role="listitem">
                  <button
                    type="button"
                    className={`product-detail-thumbs__button${selectedImage === image ? ' product-detail-thumbs__button--active' : ''}`}
                    aria-pressed={selectedImage === image}
                    aria-label={thumbLabel}
                    title={thumbLabel}
                    onClick={selectThumb}
                    onKeyDown={(event) => handleGalleryKeyDown(event, index)}
                  >
                    <img
                      src={getOptimizedImageUrl(image, 144)}
                      srcSet={buildResponsiveImageSrcSet(image, [96, 144, 192, 288])}
                      sizes="120px"
                      alt=""
                      aria-hidden="true"
                      role="presentation"
                      className="product-detail-thumbs__img"
                      width={160}
                      height={160}
                      loading="lazy"
                      decoding="async"
                      onError={(event) => {
                        applyImageFallback(event, galleryFallback);
                      }}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        )}
        {galleryImages.length > 1 && (
          <div className="product-mobile-thumbs" aria-label={`${t('pages.productDetail.product')} ${t('common.image')}`}>
            {galleryImages.map((image: string, index: number) => (
              <button
                key={`mobile-thumb-${image}-${index}`}
                type="button"
                className={`product-mobile-thumbs__button${activeMobileImageIndex === index ? ' product-mobile-thumbs__button--active' : ''}`}
                aria-pressed={activeMobileImageIndex === index}
                aria-label={getGalleryImageLabel(index)}
                title={getGalleryImageLabel(index)}
                onClick={() => {
                  selectGalleryImage(image, index);
                  pauseImageRotation();
                  scheduleImageRotationResume(5000);
                }}
                onKeyDown={(event) => handleGalleryKeyDown(event, index)}
              >
                <img
                  src={getOptimizedImageUrl(image, 96)}
                  srcSet={buildResponsiveImageSrcSet(image, [96, 144, 192, 288])}
                  sizes="56px"
                  alt={getGalleryImageLabel(index)}
                  className="product-mobile-thumbs__img"
                  width={96}
                  height={96}
                  loading="lazy"
                  decoding="async"
                  onError={(event) => {
                    applyImageFallback(event, galleryFallback);
                  }}
                />
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

/**
 * Full-screen product image preview for conversion-safe media inspection.
 */
export const ProductDetailImagePreviewModal: React.FC<ProductDetailImagePreviewModalProps> = ({
  activeMobileImageIndex = 0,
  galleryImages,
  isModalVisible,
  productImages,
  productName,
  selectAdjacentGalleryImage,
  selectGalleryImage,
  selectedImage,
  setIsModalVisible,
  t,
}) => {
  const [zoomed, setZoomed] = useState(false);
  const modalImages = galleryImages && galleryImages.length > 0
    ? galleryImages
    : productImages.slice(0, Math.max(productImages.length - 1, 1));
  const selectedIndex = modalImages.indexOf(selectedImage);
  const currentIndex = selectedIndex >= 0
    ? selectedIndex
    : Math.min(Math.max(activeMobileImageIndex, 0), Math.max(modalImages.length - 1, 0));
  const canNavigate = modalImages.length > 1 && typeof selectAdjacentGalleryImage === 'function';

  useEffect(() => {
    setZoomed(false);
  }, [isModalVisible, selectedImage]);

  useEffect(() => {
    if (!isModalVisible || !canNavigate || !selectAdjacentGalleryImage) return;
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        selectAdjacentGalleryImage(-1, currentIndex);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        selectAdjacentGalleryImage(1, currentIndex);
      } else if (event.key === 'Home') {
        event.preventDefault();
        if (currentIndex !== 0) {
          selectAdjacentGalleryImage(1, modalImages.length - 1);
        }
      } else if (event.key === 'End') {
        event.preventDefault();
        const lastIndex = modalImages.length - 1;
        if (currentIndex !== lastIndex) {
          selectAdjacentGalleryImage(-1, 0);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [canNavigate, currentIndex, isModalVisible, modalImages.length, selectAdjacentGalleryImage]);

  const prevLabel = t('common.previousPage', { defaultValue: 'Previous' });
  const nextLabel = t('common.nextPage', { defaultValue: 'Next' });
  const zoomLabel = zoomed ? t('pages.productDetail.zoomOut') : t('pages.productDetail.zoomIn');
  const handleSelectThumb = (image: string, index: number) => {
    if (selectGalleryImage) {
      selectGalleryImage(image, index);
      return;
    }
    if (!selectAdjacentGalleryImage || index === currentIndex) return;
    const step: -1 | 1 = index > currentIndex ? 1 : -1;
    selectAdjacentGalleryImage(step, index - step);
  };

  return (
    <ShopModal
      open={isModalVisible}
      footer={null}
      onClose={() => setIsModalVisible(false)}
      width="min(800px, calc(100vw - 24px))"
      className="profile-mobile-safe-modal product-detail__imageModal"
      rootClassName="product-detail__imageModalRoot"
      closeLabel={t('common.close', { defaultValue: 'Close' })}
      ariaLabel={productName}
    >
      <div className="product-detail__imageModalToolbar">
        <button
          type="button"
          className={`product-detail__imageModalZoomBtn${zoomed ? ' product-detail__imageModalZoomBtn--active' : ''}`}
          aria-pressed={zoomed}
          aria-label={zoomLabel}
          title={zoomLabel}
          onClick={() => setZoomed((current) => !current)}
        >
          <ShopIcon path={SI.search} />
          <span>{zoomLabel}</span>
        </button>
      </div>
      <div className={`product-detail__imageModalStage${zoomed ? ' product-detail__imageModalStage--zoomed' : ''}`}>
        {canNavigate ? (
          <button
            type="button"
            className="product-detail__imageModalNav product-detail__imageModalNav--prev"
            aria-label={prevLabel}
            title={prevLabel}
            onClick={() => selectAdjacentGalleryImage?.(-1, currentIndex)}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
              <path fill="currentColor" d="M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z" />
            </svg>
          </button>
        ) : null}
        <img
          key={selectedImage}
          className={`product-detail__imageModalImg${zoomed ? ' product-detail__imageModalImg--zoomed' : ''}`}
          src={getOptimizedImageUrl(selectedImage, 1200)}
          srcSet={buildResponsiveImageSrcSet(selectedImage, [480, 720, 960, 1200, 1600])}
          sizes="min(800px, calc(100vw - 24px))"
          alt={modalImages.length > 1
            ? t('pages.productDetail.imageThumb', { index: currentIndex + 1, total: modalImages.length, name: productName })
            : productName}
          width={1200}
          height={1200}
          decoding="async"
          onClick={() => setZoomed((current) => !current)}
          onError={(event) => {
            applyImageFallback(event, productImages[productImages.length - 1]);
          }}
        />
        {canNavigate ? (
          <button
            type="button"
            className="product-detail__imageModalNav product-detail__imageModalNav--next"
            aria-label={nextLabel}
            title={nextLabel}
            onClick={() => selectAdjacentGalleryImage?.(1, currentIndex)}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
              <path fill="currentColor" d="M8.59 16.59 10 18l6-6-6-6-1.41 1.41L13.17 12z" />
            </svg>
          </button>
        ) : null}
      </div>
      {modalImages.length > 1 ? (
        <>
          <div className="product-detail__imageModalCounter" aria-live="polite">
            {currentIndex + 1} / {modalImages.length}
          </div>
          <div
            className="product-detail__imageModalThumbs"
            role="list"
            aria-label={`${productName}: ${t('common.image')}`}
          >
            {modalImages.map((thumbImage, thumbIndex) => {
              const isCurrent = thumbIndex === currentIndex;
              const thumbLabel = t('pages.productDetail.imageThumb', {
                index: thumbIndex + 1,
                total: modalImages.length,
                name: productName,
              });
              return (
                <button
                  key={`${thumbImage}-${thumbIndex}`}
                  type="button"
                  role="listitem"
                  className={`product-detail__imageModalThumb${isCurrent ? ' product-detail__imageModalThumb--active' : ''}`}
                  aria-pressed={isCurrent}
                  aria-label={thumbLabel}
                  title={thumbLabel}
                  onClick={() => handleSelectThumb(thumbImage, thumbIndex)}
                >
                  <img
                    src={getOptimizedImageUrl(thumbImage, 144)}
                    alt=""
                    aria-hidden="true"
                    width={52}
                    height={52}
                    onError={(event) => {
                      applyImageFallback(event, productImages[productImages.length - 1]);
                    }}
                  />
                </button>
              );
            })}
          </div>
        </>
      ) : null}
    </ShopModal>
  );
};

export default ProductDetailGallery;
