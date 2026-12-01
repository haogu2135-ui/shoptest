import fs from 'fs';
import path from 'path';

const readPetGallerySource = () => fs.readFileSync(path.resolve(__dirname, 'PetGallery.tsx'), 'utf8');
const readPetGalleryCss = () => fs.readFileSync(path.resolve(__dirname, 'PetGallery.css'), 'utf8');

describe('PetGallery mobile layout source contracts', () => {
  it('keeps the mobile toolbar above the fixed storefront bottom nav', () => {
    const source = readPetGallerySource();
    const css = readPetGalleryCss();
    const f2858Css = css.slice(css.indexOf('/* F2858'));

    expect(source).toContain('<section className="pet-gallery-toolbar">');
    expect(source).toContain('aria-label={galleryLoginActionLabel}');
    expect(source).toContain('aria-label={galleryRefreshActionLabel}');
    expect(f2858Css).toMatch(/@media \(max-width:\s*620px\)\s*\{/);
    expect(f2858Css).toMatch(/\.pet-gallery-page\s*\{[\s\S]*?padding-bottom:\s*calc\(var\(--shop-mobile-bottom-nav-height,\s*72px\) \+ 36px \+ env\(safe-area-inset-bottom,\s*0px\)\)\s*!important;[\s\S]*?scroll-padding-bottom:/);
    expect(f2858Css).toMatch(/\.pet-gallery-toolbar\s*\{[\s\S]*?position:\s*sticky\s*!important;[\s\S]*?top:\s*auto\s*!important;[\s\S]*?bottom:\s*calc\(var\(--shop-mobile-bottom-nav-height,\s*72px\) \+ 12px \+ env\(safe-area-inset-bottom,\s*0px\)\)\s*!important;[\s\S]*?z-index:\s*1240;/);
    expect(f2858Css).toMatch(/\.pet-gallery-toolbar \.pet-gallery-page__actionRow\s*\{[\s\S]*?display:\s*grid\s*!important;[\s\S]*?grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/);
    expect(f2858Css).toMatch(/\.pet-gallery-insights\s*\{[\s\S]*?scroll-margin-bottom:\s*calc\(var\(--shop-mobile-bottom-nav-height,\s*72px\) \+ 24px \+ env\(safe-area-inset-bottom,\s*0px\)\);/);
  });

  it('defers duplicate toolbar actions while first-visit consent is open', () => {
    const css = readPetGalleryCss();
    const consentRuleStart = css.lastIndexOf('First-visit consent covers the utility row below the hero.');
    const consentRule = css.slice(consentRuleStart);

    expect(consentRuleStart).toBeGreaterThan(-1);
    expect(consentRule).toMatch(/@media \(max-width:\s*620px\)/);
    expect(consentRule).toMatch(/body\.shop-cookie-consent-visible:has\(\.pet-gallery-page\) \.pet-gallery-toolbar \.pet-gallery-page__actionRow\s*\{[\s\S]*?display:\s*none\s*!important;/);
  });

  it('keeps social-proof copy readable in short landscape viewports and consolidates post-grid CTA into a single strip', () => {
    const source = readPetGallerySource();
    const css = readPetGalleryCss();
    const f2757Start = css.indexOf('/* F2757');
    const f2757Css = css.slice(f2757Start);

    expect(source).not.toContain('<section className="pet-gallery-insights"');
    expect(source).not.toContain('<section className="pet-gallery-actions"');
    expect(source).toContain('data-pet-gallery-cta-strip="true"');
    expect(source).toContain('pet-gallery-conversion');
    expect(f2757Start).toBeGreaterThanOrEqual(0);
    expect(f2757Css).toMatch(/@media \(max-width:\s*900px\) and \(max-height:\s*480px\)\s*\{/);
    expect(f2757Css).toMatch(/\.pet-gallery-insights,[\s\S]*?\.pet-gallery-actions,[\s\S]*?\.pet-gallery-conversion\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)\s*!important;[\s\S]*?align-items:\s*stretch;/);
    expect(f2757Css).toMatch(/\.pet-gallery-insights__copy,[\s\S]*?\.pet-gallery-action-card,[\s\S]*?\.pet-gallery-conversion > div:first-child\s*\{[\s\S]*?min-width:\s*min\(100%,\s*280px\);[\s\S]*?word-break:\s*normal;[\s\S]*?writing-mode:\s*horizontal-tb;/);
    expect(f2757Css).toMatch(/\.pet-gallery-insights__eyebrow,[\s\S]*?\.pet-gallery-conversion \.pet-gallery-page__text[\s\S]*?\{[\s\S]*?overflow-wrap:\s*break-word;[\s\S]*?white-space:\s*normal;[\s\S]*?writing-mode:\s*horizontal-tb;/);
    expect(f2757Css).toMatch(/\.pet-gallery-insights__grid,[\s\S]*?\.pet-gallery-conversion__signals\s*\{[\s\S]*?grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\);[\s\S]*?overflow:\s*visible\s*!important;[\s\S]*?mask-image:\s*none\s*!important;/);
    expect(f2757Css).toMatch(/\.pet-gallery-action-card \.pet-gallery-page__actionRow,[\s\S]*?\.pet-gallery-conversion__actions\s*\{[\s\S]*?display:\s*grid\s*!important;[\s\S]*?grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/);
  });

  it('keeps mobile gallery card owner labels readable on image cards', () => {
    const source = readPetGallerySource();
    const css = readPetGalleryCss();
    const f9349Start = css.indexOf('/* F9349');
    const f9349Css = css.slice(f9349Start);

    expect(source).toContain('className="pet-gallery-card__owner"');
    expect(css).not.toContain('.overlay-title');
    expect(css).not.toMatch(/rgba\(0,\s*0,\s*0,\s*0\.6\)/);
    expect(source).not.toContain('className="overlay"');
    expect(f9349Start).toBeGreaterThanOrEqual(0);
    expect(f9349Css).toMatch(/@media \(max-width:\s*620px\)\s*\{/);
    expect(f9349Css).toMatch(/\.pet-gallery-card__owner\s*\{[\s\S]*?min-height:\s*32px;[\s\S]*?display:\s*inline-flex;[\s\S]*?align-items:\s*center;/);
    expect(f9349Css).toMatch(/\.pet-gallery-card__owner\s*\{[\s\S]*?background:\s*rgba\(18,\s*71,\s*52,\s*0\.92\);[\s\S]*?font-size:\s*14px\s*!important;[\s\S]*?line-height:\s*1\.25\s*!important;/);
  });

  it('keeps fallback gallery photos on local placeholder assets', () => {
    const source = readPetGallerySource();

    expect(source).toContain("import { buildResponsiveImageSrcSet, getOptimizedImageUrl, imageFallbacks, resolveApiAssetUrl } from '../utils/mediaAssets';");
    expect(source).toContain('const petGalleryImageFallback = imageFallbacks.media;');
    expect(source).toContain('image: petGalleryImageFallback');
    expect(source).not.toContain('images.unsplash.com');
    expect(source).not.toContain('unsplash.com');
  });

  it('keeps App gallery previews above the fixed bottom navigation', () => {
    const css = readPetGalleryCss();
    const f3562Start = css.indexOf('/* F3562: keep App gallery previews above the fixed bottom navigation. */');
    const f3562Css = css.slice(f3562Start);

    expect(f3562Start).toBeGreaterThanOrEqual(0);
    expect(f3562Css).toMatch(/body\.shop-mobile-app \.pet-gallery-preview-root \.shop-modal__wrap\s*\{[\s\S]*?align-items:\s*flex-end;[\s\S]*?padding:[\s\S]*?var\(--shop-mobile-bottom-nav-height,\s*72px\) \+ 8px/);
    expect(f3562Css).toMatch(/body\.shop-mobile-app \.pet-gallery-preview-root \.pet-gallery-preview\.shop-modal__panel\s*\{[\s\S]*?top:\s*0;[\s\S]*?margin:\s*0 auto;/);
    expect(f3562Css).toMatch(/body\.shop-mobile-app \.pet-gallery-preview-root \.pet-gallery-preview \.shop-modal__content\s*\{[\s\S]*?max-height:\s*calc\(100dvh - var\(--shop-mobile-bottom-nav-height,\s*72px\)/);
  });

  it('keeps failed community loads distinct from live gallery content', () => {
    const source = readPetGallerySource();

    expect(source).toContain('setLoadError(true);');
    expect(source).not.toContain('setPhotos([]);');
    expect(source).toContain('if (loadError) {');
    expect(source).toContain('return apiItems.sort(');
    expect(source).toContain('const canUseLiveInteractions = hasLiveGalleryData && !isSampleOnlyGallery;');
    expect(source).toContain("announceAccessibleMessage(t('pages.petGallery.staleActionBlocked'), 'warning')");
    expect(source).toContain("message={t('pages.petGallery.staleDataWarning')}");
    expect(source).toContain("title={t('pages.petGallery.loadFailed')}");
    expect(source).toContain('PageError');
    expect(source).toContain("description={t('pages.petGallery.sampleFallbackDescription')}");
    expect(source).toContain("onClick={() => refreshGallery(true)}");
    expect(source).toContain("navigate('/products')");
    expect(source).not.toContain('/products?keyword=pet');
    expect(source).not.toContain('<h4 className="pet-gallery-page__title">');
  });
});

describe('PetGallery action lifecycle guards', () => {
  it('latches upload, like, and delete actions and suppresses stale continuations', () => {
    const page = readPetGallerySource();

    expect(page).toContain('const uploadingRef = useRef(false);');
    expect(page).toContain('const likingPhotoIdsRef = useRef(new Set<number>());');
    expect(page).toContain('const deletingPhotoIdsRef = useRef(new Set<number>());');
    expect(page).toContain('if (!mountedRef.current || uploadingRef.current) return;');
    expect(page).toContain('uploadingRef.current = true;');
    expect(page).toContain('if (!mountedRef.current) return;');
    expect(page).toContain('if (likingPhotoIdsRef.current.has(item.photo.id)) return;');
    expect(page).toContain('likingPhotoIdsRef.current.add(item.photo.id);');
    expect(page).toContain('likingPhotoIdsRef.current.delete(item.photo.id);');
    expect(page).toContain('if (!mountedRef.current || deletingPhotoIdsRef.current.has(photo.id)) return;');
    expect(page).toContain('deletingPhotoIdsRef.current.add(photo.id);');
    expect(page).toContain('deletingPhotoIdsRef.current.delete(photo.id);');
    expect(page).toMatch(/catch \(error\) \{\s*if \(mountedRef\.current\) \{[\s\S]*?getApiErrorMessage\(error, t\('home\.petUgcUploadFailed'\), language\)/);
    expect(page).toMatch(/finally \{\s*uploadingRef\.current = false;\s*if \(mountedRef\.current\) setUploading\(false\);/);
    expect(page).toMatch(/await petGalleryApi\.like\(item\.photo\.id\);\s*if \(!mountedRef\.current \|\| galleryRefreshSeqRef\.current !== mutationSeq\) return;/);
    expect(page).toMatch(/await petGalleryApi\.delete\(photo\.id\);\s*if \(!mountedRef\.current \|\| galleryRefreshSeqRef\.current !== mutationSeq\) return;/);
  });

  it('reflects persisted localLikes state on sample gallery items', () => {
    const page = readPetGallerySource();
    expect(page).toContain('const localLikeSet = new Set(localLikes);');
    expect(page).toContain('const liked = localLikeSet.has(item.key);');
    expect(page).toContain('likeCount: liked ? 1 : 0,');
    expect(page).toContain('likedByMe: liked,');
    expect(page).toContain('}, [loadError, localLikes, photos]);');
  });

  it('places the photo grid above the consolidated post-grid CTA strip and aligns desktop hero stats horizontally', () => {
    const page = readPetGallerySource();
    const css = readPetGalleryCss();
    const gridPos = page.indexOf('<div className="pet-gallery-grid">');
    const ctaPos = page.indexOf('data-pet-gallery-cta-strip="true"');
    expect(gridPos).toBeGreaterThan(-1);
    expect(ctaPos).toBeGreaterThan(gridPos);
    expect(css).toMatch(/@media \(min-width:\s*901px\)[\s\S]*?\.pet-gallery-hero__stats\s*\{[\s\S]*?grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\);/);
  });
});
