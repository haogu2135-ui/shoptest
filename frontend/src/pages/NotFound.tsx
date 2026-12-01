import React, { useState } from 'react';
import { ShopIcon, SI } from '../components/ShopIcon';
import { useLocation, useNavigate } from 'react-router-dom';
import { useLanguage } from '../i18n';
import { usePageTitle } from '../hooks/usePageTitle';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import ShopButton from '../components/ShopButton';
import ShopInput from '../components/ShopInput';
import './NotFound.css';

const NotFound: React.FC = () => {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchQuery, setSearchQuery] = useState('');
  const isAdminRoute = location.pathname.startsWith('/admin');

  usePageTitle(t('notFound.title'));
  useDocumentMeta({
    title: t('notFound.title'),
    description: t('common.siteDescription'),
    path: '/404',
    type: 'website',
    noIndex: true,
    siteName: t('common.siteTitle'),
  });

  const title = t('notFound.title');
  const subtitle = isAdminRoute ? t('notFound.adminSubtitle') : t('notFound.subtitle');
  const hint = isAdminRoute ? t('notFound.adminHint') : t('notFound.hint');
  const titleId = 'not-found-title';
  const subtitleId = 'not-found-subtitle';

  const handleSearchSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = searchQuery.trim();
    navigate(trimmed ? `/products?keyword=${encodeURIComponent(trimmed)}` : '/products');
  };

  return (
    <div
      className="not-found-page"
      aria-labelledby={titleId}
      aria-describedby={subtitleId}
    >
      <section className="not-found-page__result not-found-page__result--404" role="status" aria-live="polite">
        <div className="not-found-page__resultIcon" aria-hidden="true">404</div>
        <h1 id={titleId} className="not-found-page__title">{title}</h1>
        <div id={subtitleId} className="not-found-page__status">
          <span className="not-found-page__subtitle">{subtitle}</span>
          <span className="not-found-page__hint">{hint}</span>
        </div>
        {!isAdminRoute ? (
          <form
            className="not-found-page__search"
            role="search"
            aria-label={t('notFound.searchAriaLabel')}
            onSubmit={handleSearchSubmit}
          >
            <ShopInput
              value={searchQuery}
              maxLength={80}
              allowClear
              placeholder={t('notFound.searchPlaceholder')}
              aria-label={t('notFound.searchAriaLabel')}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
            <ShopButton
              htmlType="submit"
              type="primary"
              icon={<ShopIcon path={SI.search} />}
              aria-label={t('notFound.searchSubmit')}
              title={t('notFound.searchSubmit')}
            >
              {t('notFound.searchSubmit')}
            </ShopButton>
          </form>
        ) : null}
        <div className="not-found-page__resultExtra">
          {isAdminRoute ? (
            <>
              <ShopButton
                key="admin-dashboard"
                type="primary"
                icon={<ShopIcon path={SI.home} />}
                onClick={() => navigate('/admin/dashboard')}
              >
                {t('notFound.backToAdmin')}
              </ShopButton>
              <ShopButton
                key="home"
                icon={<ShopIcon path={SI.home} />}
                onClick={() => navigate('/')}
              >
                {t('notFound.backHome')}
              </ShopButton>
            </>
          ) : (
            <>
              <ShopButton
                key="home"
                type="primary"
                icon={<ShopIcon path={SI.home} />}
                onClick={() => navigate('/')}
              >
                {t('notFound.backHome')}
              </ShopButton>
              <ShopButton
                key="search"
                icon={<ShopIcon path={SI.search} />}
                onClick={() => navigate('/products')}
              >
                {t('notFound.searchProducts')}
              </ShopButton>
              <ShopButton
                key="coupons"
                icon={<ShopIcon path={SI.gift} />}
                onClick={() => navigate('/coupons')}
              >
                {t('notFound.browseCoupons')}
              </ShopButton>
              <ShopButton
                key="track"
                icon={<ShopIcon path={SI.fileSearch} />}
                onClick={() => navigate('/track-order')}
              >
                {t('notFound.trackOrder')}
              </ShopButton>
            </>
          )}
        </div>
      </section>
    </div>
  );
};

export default NotFound;
