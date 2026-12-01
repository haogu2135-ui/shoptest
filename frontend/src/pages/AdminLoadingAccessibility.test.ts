import fs from 'fs';
import path from 'path';

const readPageSource = (filename: string) => fs.readFileSync(path.join(__dirname, filename), 'utf8');
const readComponentSource = (filename: string) => fs.readFileSync(path.join(__dirname, '..', 'components', filename), 'utf8');
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const loadingCards: Array<{
  file: string;
  className: string;
  cardLoading: boolean;
  skeletonInsideCard?: boolean;
}> = [
  { file: 'AnnouncementManagement.tsx', className: 'announcement-management__loadingState', cardLoading: true },
  { file: 'ProductManagement.tsx', className: 'product-management-page__loadingState', cardLoading: true },
  { file: 'SecurityAuditLogManagement.tsx', className: 'audit-log-page__loadingState', cardLoading: false },
  { file: 'CategoryManagement.tsx', className: 'category-management-page__loadingState', cardLoading: true },
  { file: 'UserManagement.tsx', className: 'user-management-page__loadingState', cardLoading: true },
  { file: 'IpBlacklistManagement.tsx', className: 'ip-blacklist__loadingState', cardLoading: false, skeletonInsideCard: true },
  { file: 'BrandManagement.tsx', className: 'brand-management-page__loadingState', cardLoading: true },
  { file: 'PetGalleryManagement.tsx', className: 'pet-gallery-management-page__loadingState', cardLoading: true },
  { file: 'CouponManagement.tsx', className: 'coupon-management-page__loadingState', cardLoading: true },
  { file: 'LogisticsCarrierManagement.tsx', className: 'logistics-carrier-page__loadingState', cardLoading: true },
  { file: 'PermissionManagement.tsx', className: 'permission-management-page__loadingState', cardLoading: true },
  { file: 'OrderManagement.tsx', className: 'order-management-page__loadingState', cardLoading: true },
  { file: 'InventoryManagement.tsx', className: 'inventory-page__loadingState', cardLoading: true },
];

// BugManagement announces its initial load through a skeleton wrapper rather than a
// ShopCard, and composes the page name into the label, so it is asserted separately
// instead of being forced into the ShopCard shape above.
const loadingRegions = [
  {
    file: 'BugManagement.tsx',
    className: 'bug-management__skeleton bug-management__loadingState',
    labelPattern: /aria-label=\{`\$\{bugPageLabel\}: \$\{t\('common\.loading'\)\}`\}/,
  },
];

describe('admin loading accessibility guards', () => {
  it('keeps admin management loading cards announced as busy status regions', () => {
    const skeletonSource = readComponentSource('ShopSkeleton.tsx');
    expect(skeletonSource).toContain('role="status"');
    expect(skeletonSource).toContain('aria-live="polite"');
    expect(skeletonSource).toContain('aria-busy="true"');

    loadingCards.forEach(({ file, className, cardLoading, skeletonInsideCard }) => {
      const source = readPageSource(file);
      if (skeletonInsideCard) {
        const blockMatch = source.match(
          new RegExp(`<ShopCard\\s+[\\s\\S]*?className="${escapeRegExp(className)}"[\\s\\S]*?</ShopCard>`),
        );
        expect(blockMatch?.[0]).toBeTruthy();
        const loadingCardBlock = blockMatch?.[0] || '';
        expect(loadingCardBlock).toContain('<ShopSkeleton');
        expect(loadingCardBlock).toContain("aria-label={t('common.loading')}");
        return;
      }

      const match = source.match(new RegExp(`<ShopCard\\s+[\\s\\S]*?className="${escapeRegExp(className)}"[\\s\\S]*?>`));

      expect(match?.[0]).toBeTruthy();
      const loadingCardSource = match?.[0] || '';
      expect(loadingCardSource).toContain('role="status"');
      expect(loadingCardSource).toContain('aria-live="polite"');
      expect(loadingCardSource).toContain('aria-busy="true"');
      expect(loadingCardSource).toContain("aria-label={t('common.loading')}");
      if (cardLoading) {
        expect(loadingCardSource).toMatch(/\bloading\b/);
      }
    });
  });

  it('keeps non-card admin loading regions announced as busy status regions', () => {
    loadingRegions.forEach(({ file, className, labelPattern }) => {
      const source = readPageSource(file);
      const match = source.match(new RegExp(`<div\\s+[\\s\\S]*?className="${escapeRegExp(className)}"[\\s\\S]*?>`));

      expect(match?.[0]).toBeTruthy();
      const loadingRegionSource = match?.[0] || '';
      expect(loadingRegionSource).toContain('role="status"');
      expect(loadingRegionSource).toContain('aria-live="polite"');
      expect(loadingRegionSource).toContain('aria-busy="true"');
      expect(loadingRegionSource).toMatch(labelPattern);
    });
  });
});
