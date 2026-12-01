import {
  installAndroidUiFinalGuard,
  refreshAndroidUiFinalGuard,
  removeAndroidUiFinalGuard,
  shouldActivateAndroidUiFinalGuard,
} from './androidUiFinalGuard';

describe('androidUiFinalGuard', () => {
  const originalUserAgent = navigator.userAgent;
  const originalMatchMedia = window.matchMedia;

  const setUserAgent = (value: string) => {
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value,
    });
  };

  beforeEach(() => {
    removeAndroidUiFinalGuard();
    document.body.classList.remove('shop-mobile-app');
    delete (window as Window & { Capacitor?: unknown }).Capacitor;
    setUserAgent('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36');
    window.matchMedia = jest.fn().mockReturnValue({ matches: false }) as unknown as typeof window.matchMedia;
  });

  afterAll(() => {
    removeAndroidUiFinalGuard();
    setUserAgent(originalUserAgent);
    window.matchMedia = originalMatchMedia;
  });

  it('stays inactive on desktop non-touch browsers and cleans up any stray style tag', () => {
    expect(shouldActivateAndroidUiFinalGuard()).toBe(false);
    const cleanup = installAndroidUiFinalGuard();
    refreshAndroidUiFinalGuard();

    expect(document.getElementById('shop-android-ui-final-guard')).toBeNull();
    cleanup();
  });

  it('activates on Android user agents and injects guard stylesheet', () => {
    setUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Mobile Safari/537.36');
    expect(shouldActivateAndroidUiFinalGuard()).toBe(true);

    const cleanup = installAndroidUiFinalGuard();
    expect(document.getElementById('shop-android-ui-final-guard')).not.toBeNull();
    cleanup();
  });

  it('activates when shop-mobile-app native class or coarse touch pointer is active', () => {
    document.body.classList.add('shop-mobile-app');
    expect(shouldActivateAndroidUiFinalGuard()).toBe(true);
    refreshAndroidUiFinalGuard();
    expect(document.getElementById('shop-android-ui-final-guard')).not.toBeNull();

    document.body.classList.remove('shop-mobile-app');
    refreshAndroidUiFinalGuard();
    expect(document.getElementById('shop-android-ui-final-guard')).toBeNull();

    window.matchMedia = jest.fn().mockReturnValue({ matches: true }) as unknown as typeof window.matchMedia;
    expect(shouldActivateAndroidUiFinalGuard()).toBe(true);
  });
});
