import React, { useEffect, useMemo, useState } from 'react';
import { ShopIcon, SI } from './ShopIcon';
import { useLanguage } from '../i18n';
import { conversionConfig, type SocialProofEvent } from '../utils/conversionConfig';
import { useDocumentVisibility } from '../hooks/useDocumentVisibility';
import './SocialProofToast.css';

const SocialProofToast: React.FC = () => {
  const { t } = useLanguage();
  const [activeIndex, setActiveIndex] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const events = useMemo<SocialProofEvent[]>(() => conversionConfig.socialProof.events.filter((event) => event.verified === true), []);
  const documentVisible = useDocumentVisibility();

  useEffect(() => {
    if (!conversionConfig.socialProof.enabled || dismissed || events.length <= 1 || !documentVisible) return;
    const timer = window.setTimeout(() => {
      setActiveIndex((current) => (current + 1) % events.length);
    }, conversionConfig.socialProof.rotateMs);
    return () => window.clearTimeout(timer);
  }, [activeIndex, dismissed, documentVisible, events.length]);

  if (!conversionConfig.socialProof.enabled || events.length === 0) return null;
  if (dismissed) return null;

  const event = events[activeIndex];
  return (
    <aside className="social-proof-toast" aria-live="polite">
      <span className="social-proof-toast__icon"><ShopIcon path={SI.checkCircle} /></span>
      <span>
        <strong>{t('home.socialProofTitle')}</strong>
        <span>
          {t('home.socialProofMessage', {
            name: event.name,
            city: t(event.cityKey),
            product: t(event.productKey),
            minutes: event.minutesAgo,
          })}
        </span>
      </span>
      <button
        type="button"
        className="social-proof-toast__close"
        aria-label={t('common.close')}
        onClick={() => setDismissed(true)}
      >
        <ShopIcon path={SI.close} />
      </button>
    </aside>
  );
};

export default SocialProofToast;
