import React, { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useLanguage } from '../i18n';
import { addAppScrollListener, getAppScrollMetrics, scrollAppToTop } from '../utils/nativeScroll';
import ShopButton from './ShopButton';
import { ShopIcon, SI } from './ShopIcon';
import './BackToTopButton.css';

const SCROLL_SHOW_THRESHOLD_PX = 640;
const SCROLL_MIN_OVERFLOW_PX = 320;
const AUTH_PATH_PREFIXES = ['/login', '/register', '/forgot-password'];

const BackToTopButton: React.FC = () => {
  const { t } = useLanguage();
  const location = useLocation();
  const [visible, setVisible] = useState(false);

  // ProductList renders its own catalog-scoped back-to-top control.
  const disabledOnRoute = location.pathname === '/products'
    || AUTH_PATH_PREFIXES.some((prefix) => location.pathname === prefix || location.pathname.startsWith(`${prefix}/`));

  const updateVisibility = useCallback(() => {
    if (disabledOnRoute) {
      setVisible(false);
      return;
    }
    const metrics = getAppScrollMetrics();
    const shouldShow = metrics.scrollTop > SCROLL_SHOW_THRESHOLD_PX
      && metrics.scrollHeight > metrics.viewportHeight + SCROLL_MIN_OVERFLOW_PX;
    setVisible((current) => (current === shouldShow ? current : shouldShow));
  }, [disabledOnRoute]);

  useEffect(() => {
    updateVisibility();
    if (disabledOnRoute) return undefined;
    const removeScrollListener = addAppScrollListener(updateVisibility, { passive: true });
    window.addEventListener('resize', updateVisibility, { passive: true });
    return () => {
      removeScrollListener();
      window.removeEventListener('resize', updateVisibility);
    };
  }, [disabledOnRoute, updateVisibility]);

  if (disabledOnRoute || !visible) return null;

  const label = t('common.backToTop');

  return (
    <ShopButton
      type="primary"
      shape="circle"
      size="large"
      icon={<ShopIcon path={SI.arrowUp} />}
      className="back-to-top shop-back-to-top"
      aria-label={label}
      title={label}
      data-testid="global-back-to-top"
      onClick={() => {
        setVisible(false);
        scrollAppToTop('smooth');
      }}
    />
  );
};

export default BackToTopButton;
