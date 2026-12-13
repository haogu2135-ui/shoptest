import fs from 'fs';
import path from 'path';

const homeSource = [
  fs.readFileSync(path.join(__dirname, 'Home.tsx'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'homeFirstFoldPanels.tsx'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'homeShellStates.tsx'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'homeHelpers.tsx'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'homeProductPanels.tsx'), 'utf8'),
].join('\n');
const localesRoot = path.resolve(__dirname, '../locales');
const localeFiles = ['en.json', 'es.json', 'zh.json'];
const requiredTrustKeys = [
  'freeShipping',
  'fastDispatch',
  'petSafe',
  'nonToxic',
  'easyReturns',
  'betterFit',
  'loved',
  'happyTails',
];

describe('Home trust badge i18n contracts', () => {
  it('keeps homepage trust badges translated instead of hardcoded', () => {
    for (const key of requiredTrustKeys) {
      expect(homeSource).toContain(`t('home.trust.${key}`);
    }

    expect(homeSource).not.toMatch(/['"`]24\/7[^'"`]*['"`]/);
    expect(homeSource).not.toMatch(/['"`]SSL[^'"`]*['"`]/);
    expect(homeSource).not.toContain('24/7 Customer Support');
    expect(homeSource).not.toContain('SSL Encrypted');
  });

  it('keeps every homepage trust key localized in supported locales', () => {
    for (const localeFile of localeFiles) {
      const locale = JSON.parse(fs.readFileSync(path.join(localesRoot, localeFile), 'utf8')) as {
        home?: { trust?: Record<string, string> };
      };
      const trust = locale.home?.trust || {};

      for (const key of requiredTrustKeys) {
        expect(typeof trust[key]).toBe('string');
        expect(trust[key].trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('streamlines the hero without duplicate auth CTAs or duplicated trust pills, renders a featured pick thumbnail, and avoids hardcoded $20 promo copy', () => {
    const firstFoldSource = fs.readFileSync(path.join(__dirname, 'homeFirstFoldPanels.tsx'), 'utf8');
    expect(firstFoldSource).not.toContain('home-hero-register');
    expect(firstFoldSource).not.toContain('home-hero-login');
    expect(firstFoldSource).not.toContain('shopee-hero__trustPills');
    expect(firstFoldSource).not.toContain('shopee-coupon-entry');
    expect(firstFoldSource).toContain('className="shopee-hero__featuredThumb"');

    for (const localeFile of localeFiles) {
      const locale = JSON.parse(fs.readFileSync(path.join(localesRoot, localeFile), 'utf8')) as {
        home?: { heroText?: string; heroTitle?: string; heroEyebrow?: string };
      };
      const heroText = locale.home?.heroText || '';
      expect(heroText.trim().length).toBeGreaterThan(0);
      expect(heroText).not.toContain('$20');
      expect([locale.home?.heroTitle, locale.home?.heroEyebrow, heroText].join(' '))
        .not.toMatch(/\d+\s*(%|折)|welcome coupons|cupones de bienvenida|新客专享/i);
    }
  });
});
