import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ShopIcon, SI } from './ShopIcon';
import { Link } from 'react-router-dom';
import { useLanguage } from '../i18n';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { acceptCookieConsent, hasCookieConsent, readCookieConsent } from '../utils/cookieConsent';
import { hasActiveFocusTrap } from '../utils/focusTrap';
import ShopButton from './ShopButton';
import './CookieConsentBanner.css';

export const COOKIE_CONSENT_OPEN_EVENT = 'shop:open-cookie-consent';
const COOKIE_CONSENT_BODY_CLASS = 'shop-cookie-consent-visible';
const COOKIE_CONSENT_CLEARANCE_VAR = '--shop-cookie-consent-clearance';

const clearCookieConsentLayout = () => {
  document.body.classList.remove(COOKIE_CONSENT_BODY_CLASS);
  document.documentElement.style.removeProperty(COOKIE_CONSENT_CLEARANCE_VAR);
};

const CookieConsentBanner: React.FC = () => {
  const { t } = useLanguage();
  // Commercial CLS: decide visibility on first paint (not after effect) so bottom nav
  // clearance does not jump from unset → reserved after hydration.
  const [visible, setVisible] = useState(() => {
    try {
      return !hasCookieConsent();
    } catch (error) {
      void error;
      return true;
    }
  });
  const [reopened, setReopened] = useState(false);
  const bannerRef = useRef<HTMLDivElement | null>(null);

  const accept = useCallback((essentialOnly: boolean) => {
    const hadPreviousChoice = reopened || hasCookieConsent();
    acceptCookieConsent({ essentialOnly });
    setVisible(false);
    setReopened(false);
    if (hadPreviousChoice) {
      announceAccessibleMessage(t('cookieConsent.preferencesUpdated'), 'success');
    }
  }, [reopened, t]);

  useEffect(() => {
    const handleOpenPreferences = () => {
      setReopened(true);
      setVisible(true);
    };
    window.addEventListener(COOKIE_CONSENT_OPEN_EVENT, handleOpenPreferences);
    return () => {
      window.removeEventListener(COOKIE_CONSENT_OPEN_EVENT, handleOpenPreferences);
    };
  }, []);

  useEffect(() => {
    if (!visible) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (event.defaultPrevented || hasActiveFocusTrap()) return;
      event.preventDefault();
      if (hasCookieConsent()) {
        setVisible(false);
        setReopened(false);
      } else {
        accept(true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [accept, visible]);

  useLayoutEffect(() => {
    if (!visible) {
      clearCookieConsentLayout();
      return;
    }

    document.body.classList.add(COOKIE_CONSENT_BODY_CLASS);

    const updateClearance = () => {
      const el = bannerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      // Keep sticky conversion rails above the visible cookie panel (+ 8px gap).
      const clearance = Math.max(0, Math.ceil(window.innerHeight - rect.top + 8));
      document.documentElement.style.setProperty(COOKIE_CONSENT_CLEARANCE_VAR, `${clearance}px`);
    };

    // Commercial CLS: seed a stable clearance before the first browser paint when possible.
    if (!document.documentElement.style.getPropertyValue(COOKIE_CONSENT_CLEARANCE_VAR)) {
      document.documentElement.style.setProperty(COOKIE_CONSENT_CLEARANCE_VAR, '200px');
    }
    updateClearance();
    const frame = window.requestAnimationFrame(updateClearance);
    const resizeObserver = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => updateClearance())
      : null;
    if (bannerRef.current && resizeObserver) {
      resizeObserver.observe(bannerRef.current);
    }
    window.addEventListener('resize', updateClearance);
    window.addEventListener('orientationchange', updateClearance);

    return () => {
      window.cancelAnimationFrame(frame);
      clearCookieConsentLayout();
      resizeObserver?.disconnect();
      window.removeEventListener('resize', updateClearance);
      window.removeEventListener('orientationchange', updateClearance);
    };
  }, [visible]);

  if (!visible) return null;

  const currentConsent = readCookieConsent();

  const banner = (
    <div
      ref={bannerRef}
      className="cookie-consent-banner"
      role="dialog"
      aria-modal="false"
      aria-label={t('cookieConsent.title')}
      aria-describedby="cookie-consent-banner-text"
      data-cookie-consent-visible="true"
    >
      <div className="cookie-consent-banner__inner">
        <div className="cookie-consent-banner__copy">
          <span className="cookie-consent-banner__eyebrow">
            <ShopIcon path={SI.safety} aria-hidden />
            {t('cookieConsent.title')}
          </span>
          <p id="cookie-consent-banner-text" className="cookie-consent-banner__text">
            {t('cookieConsent.body')}
          </p>
          {currentConsent ? (
            <div className="cookie-consent-banner__status" data-cookie-consent-current={currentConsent.essentialOnly ? 'essential' : 'all'}>
              {currentConsent.essentialOnly
                ? t('cookieConsent.currentChoiceEssential')
                : t('cookieConsent.currentChoiceAll')}
            </div>
          ) : null}
          <div className="cookie-consent-banner__legal" aria-label={t('cookieConsent.title')}>
            <Link to="/privacy" className="cookie-consent-banner__link">
              {t('footer.privacy')}
            </Link>
            <span className="cookie-consent-banner__separator" aria-hidden="true">·</span>
            <Link to="/terms" className="cookie-consent-banner__link">
              {t('footer.terms')}
            </Link>
          </div>
        </div>
        <div className="cookie-consent-banner__actions">
          <ShopButton
            type="default"
            className="cookie-consent-banner__button"
            onClick={() => accept(true)}
            aria-label={t('cookieConsent.acceptEssential')}
            title={t('cookieConsent.acceptEssential')}
          >
            {t('cookieConsent.acceptEssential')}
          </ShopButton>
          <ShopButton
            type="primary"
            className="cookie-consent-banner__button"
            onClick={() => accept(false)}
            aria-label={t('cookieConsent.acceptAll')}
            title={t('cookieConsent.acceptAll')}
          >
            {t('cookieConsent.acceptAll')}
          </ShopButton>
        </div>
      </div>
    </div>
  );

  return typeof document === 'undefined' ? banner : createPortal(banner, document.body);
};

export default CookieConsentBanner;
