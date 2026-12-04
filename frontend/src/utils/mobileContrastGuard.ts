const STYLE_ID = 'shop-mobile-contrast-guard';
const ANDROID_FINAL_STYLE_ID = 'shop-android-ui-final-guard';

const CONTRAST_CSS_TOKENS: ReadonlyArray<readonly [string, string]> = [
  ['~A', 'body.shop-mobile-app.shop-mobile-app.shop-mobile-app .shop-app-shell'],
  ['~B', 'body.shop-mobile-app.shop-mobile-app .shop-app-shell'],
  ['~C', 'body.shop-mobile-app .shop-app-shell'],
  ['~D', 'body.shop-mobile-app'],
  ['~E', '.shop-app-shell'],
  ['~F', ' !important'],
  ['~G', 'var(--app-contrast-'],
  ['~H', '-webkit-text-fill-color:'],
  ['~I', 'env(safe-area-inset-'],
  ['~J', ':where(span,strong,small,.anticon)'],
  ['~K', 'border-color:'],
  ['~L', 'background:'],
  ['~M', 'color:'],
  ['~N', 'opacity:1'],
  ['~O', 'rgba(255,255,255,'],
  ['~P', 'rgba(18,71,52,'],
  ['~Q', '.ant-typography'],
  ['~R', '.ant-btn'],
  ['~S', '.ant-modal-'],
  ['~T', '.ant-drawer-'],
  ['~U', '.ant-picker-'],
  ['~V', '.ant-select-'],
  ['~W', '.ant-dropdown-'],
  ['~X', '.ant-'],
  ['~Y', '.coupon-center-page__'],
  ['~Z', '.coupon-claim-section__'],
  ['~a', '.checkout-page__'],
  ['~b', '.product-list__'],
  ['~c', '.cart-page__'],
  ['~d', '.profile-'],
  ['~e', '.shopee-'],
  ['~f', '.browsing-history__'],
  ['~g', '.stock-alerts__'],
  ['~h', '.wishlist-page__'],
  ['~i', '.pet-finder-page__'],
  ['~j', '.notifications-page__'],
  ['~k', '.customer-support-widget__'],
  ['~l', '.order-tracking-page__'],
  ['~m', '.pet-gallery-'],
  ['~n', '.product-'],
  ['~o', '.admin-'],
  ['~p', '--shop-readable-'],
  ['~q', '--shop-mobile-'],
  ['~r', 'box-shadow:'],
  ['~s', 'max-width:'],
  ['~t', 'calc(100vw - 16px - '],
  ['~u', 'line-height:'],
  ['~v', 'transparent'],
  ['~w', 'currentColor'],
  ['~x', '[class*="'],
  ['~y', '.ant-tabs-'],
  ['~z', '.ant-card-'],
];

const expandContrastCss = (compact: string): string => {
  let css = compact;
  for (let index = CONTRAST_CSS_TOKENS.length - 1; index >= 0; index -= 1) {
    const [token, value] = CONTRAST_CSS_TOKENS[index];
    css = css.split(token).join(value);
  }
  return css;
};

const CONTRAST_GUARD_BASE_COMPACT = `
~D{--app-contrast-panel:#ffffff;--app-contrast-panel-soft:#fbfdfb;--app-contrast-control:#ffffff;--app-contrast-ink:#102f22;--app-contrast-muted:#3f5147;--app-contrast-primary:#124734;--app-contrast-on-dark:#ffffff;--app-contrast-warn:#7a3a18;--app-contrast-danger:#8f2d17;--app-contrast-line:~P0.22);--app-contrast-shadow:0 12px 24px ~P0.08);}
~C :is( ~Xcard,~Xcard-body,~Xcard-head,~Xlist,~Xlist-item,~Xalert,~Xcollapse,~Xcollapse-content,~Xdescriptions,~Xempty,~Xresult,~Xstatistic,~Xtable,~Xtable-wrapper,~Xtabs,~Xtabs-content-holder,~eproduct,~emobile-priority,~emobile-quick-panel,~ehome-actions,~econversion-band,~econversion-band__card,~econversion-strip,~econversion-strip__item,~ecoupon-entry,~ecategories button,~bcard,~btoolbar,~bmobileContextChip,~bmobileDiscoveryButton,~bmobileNextStep,~bmobileConversionBar,~cmobileItem,~csummary,~csummaryStripCard,~cbulkActions,~creadiness,~cconfidencePanel,~cconfidenceItem,~cpaymentReturn,~cnextAction,~crecentRecovery,~crecentItem,~csavedCard,~csavedItem,~asectionCard,~asummaryStripCard,~aexpressCard,~apaymentMethod,~abenefitStrip,~abenefitItem,~asavingsCoach,~acouponOpportunity,~areadiness,~aitem,~aaddressOption,~aaddressChoice,~amobilePayBar,~YquickNav,~YmobileActionBar,~YstatCard,~YheroBadge,~YheroPlan,.coupon-section-header,.coupon-priority-card,.coupon-guidance-grid,.coupon-savings-path,.coupon-next-action,.coupon-claim-section,~Zcontrols,~Ztoolbar,~Ztoolbar>div,~Znotice,~ZclaimResult,~ZactiveContext,~ZresultSummary,~ZresultMetric,~Zempty,~ZfilterButton,~YcouponCard,~Ycoupon,~YcouponFit,~YcouponDetails,~YcouponMicroFacts,.coupon-wallet,.coupon-wallet__coupon,.coupon-wallet__summary,.coupon-wallet__guide,.coupon-wallet__filters,.coupon-wallet__fit,.coupon-wallet__quickFact,.coupon-wallet__expiryPill,.coupon-wallet__closedAction,~daction-center,~daction-center__intro,~daction-center__card,~dtabs>~Xtabs-nav,~dmobile-entry__item,~dsection-card,~daddress-card,~dorder-card,~dorders__toolbar,~dorders__tab,~dorder-card__top,~dorder-card__amount,~dorder-card__paid,~dorder-card__next,~dorder-item,~dorder-item__imageButton,~dpet-next-step,~dpet-shop-path,~daddress-readiness,~daddress-readiness__stats span,~dafter-sale-panel,~dafter-sale-panel__metrics button,~dorder-card__summary,~dorder-card__item,~dorder-flow,~dflow-focus,~dflow-focus__value,~dorder-flow__step,~dflow-actions__card,~dpayment-recommend,~dpayment-recommend__chip,~demail-code-warning,~dpayment-card,~dreturn-card,~hinsightBar,~hrecovery,~hreadiness,~hnextAction,~hbestPick,~hcard,~gassistant,~gsignal,~grecovery,~gnextAction,~gmobileAction,~jactionPlan,~jcard,~kpanel ),~D :is( .cart-drawer,.cart-drawer ~Tcontent,.cart-drawer ~Theader,.cart-drawer ~Tbody,.cart-drawer ~Tfooter,~dmobile-safe-modal ~Scontent,~dmobile-safe-modal ~Sheader,~dmobile-safe-modal ~Sbody,~dmobile-safe-modal ~Sfooter,~dpayment-modal ~Scontent,~dpayment-modal ~Sheader,~dpayment-modal ~Sbody,~dpayment-modal ~Sfooter,~dorder-detail-modal ~Scontent,~dorder-detail-modal ~Sheader,~dorder-detail-modal ~Sbody,~dorder-detail-modal ~Sfooter,~daddress-modal ~Scontent,~daddress-modal ~Sheader,~daddress-modal ~Sbody,~daddress-modal ~Sfooter,~Scontent,~Sheader,~Sfooter,~Tcontent,~Theader,~Tbody,~Tfooter,~Xpopover-inner,~Wmenu,~Vdropdown,~Xcascader-dropdown,~Udropdown ~Upanel-container,~Xmessage-notice-content,~Xnotification-notice ){~K~Gline)~F;~L~Gpanel-soft)~F;~M~Gink)~F;~r~Gshadow)~F;}
~C :is( ~Xcard,~Xcard-body,~Xcard-head,~Xlist,~Xlist-item,~Xalert,~Xcollapse,~Xcollapse-content,~Xdescriptions,~Xempty,~Xresult,~Xstatistic,~Xtable,~Xtable-wrapper,~Xtabs,~Xtabs-content-holder,.cart-page,.checkout-page,.coupon-center-page,~dpage,.wishlist-page,.stock-alerts,.stock-alerts-page,.notifications-page,~kpanel ) :where( ~Q,~Xcard-meta-title,~Xcard-head-title,~Xlist-item-meta-title,~Xdescriptions-title,~Xdescriptions-item-label,~Xdescriptions-item-content,~Xempty-description,~Xform-item-label>label,~Xform-item-extra,~Xform-item-explain,~Xprogress-text,~Xresult-title,~Xresult-subtitle,~Xstatistic-title,~Xstatistic-content,~Xstatistic-content-prefix,~Xstatistic-content-suffix,~Xstatistic-content-value,~Xsteps-item-title,~Xsteps-item-description,~Xtable-cell,~Xtimeline-item-content,h1,h2,h3,h4,h5,h6,p,label,small,strong,em,b,a,span:not(.anticon):not(~Xbadge-count):not(~Xscroll-number):not(~Xprogress-text) ),~D :is( .cart-drawer,~dmobile-safe-modal,~dpayment-modal,~dorder-detail-modal,~daddress-modal,~Scontent,~Tcontent,~Xpopover-inner,~Wmenu,~Vdropdown,~Xcascader-dropdown,~Udropdown ~Upanel-container,~Xmessage-notice-content,~Xnotification-notice ) :where( ~Ttitle,~Stitle,~Q,~Xcard-meta-title,~Xlist-item-meta-title,~Xdescriptions-title,~Xdescriptions-item-label,~Xdescriptions-item-content,~Xform-item-label>label,~Xstatistic-title,~Xstatistic-content,~Xstatistic-content-value,~Vitem-option-content,~Xcascader-menu-item,h1,h2,h3,h4,p,label,small,strong,em,b,a,span:not(.anticon):not(~Xbadge-count):not(~Xscroll-number) ){~M~Gink)~F;}
~C :where( ~Q-secondary,~Xcard-meta-description,~Xlist-item-meta-description,~Xform-item-extra,~Xform-item-explain,~Xtable-column-sorter,~Xtable-filter-trigger,.cart-drawer__shippingStatus,.cart-drawer__shippingGift,.cart-drawer__footerHint,~dpayment-history__time ),~D :is( .cart-drawer,~dmobile-safe-modal,~dpayment-modal,~dorder-detail-modal,~daddress-modal,~Scontent,~Tcontent ) :where( ~Q-secondary,~Xcard-meta-description,~Xlist-item-meta-description ){~M~Gmuted)~F;}
~C :is( ~bheroBand,~chero,~ahero,~Yhero,~ljourney,~doverview,~hheader,~jassistant,~mconversion ){~Llinear-gradient(135deg,~P0.99),~P0.92) 56%,rgba(238,77,45,0.78))~F;~M~Gon-dark)~F;}
~C :is( ~ehero__main,~bheroBand,~chero,~ahero,~Yhero,~ljourney,~doverview,~hheader,~jassistant,~mconversion ) :where( ~Q,~Q-secondary,~Xstatistic-title,~Xstatistic-content,~Xcard-meta-title,h1,h2,h3,h4,h5,h6,p,label,small,strong,em,b,a,.anticon,span:not(~Xbadge-count):not(~Xscroll-number) ){~M~Gon-dark)~F;}
~C ~ehero__main{~M~Gon-dark)~F;}
~C :is( .shop-nav__bottomItem--active,~daction-center__card--pay,~daction-center__card--return,~dmobile-entry__item--active,~dorders__tab--active,~dpayment-recommend__chip.is-active,~dflow-focus.is-ready,~dorder-flow__step--done,~dorder-card__next--done,~dorder-card__next--success,~daddress-readiness__stats span:first-child,~dafter-sale-panel__metrics button,~dafter-sale-panel__metrics button,~ZfilterButton--active,.coupon-wallet__filter--active,~YcouponReady,~YcouponFit--ready,.coupon-wallet__fit--ready,~cnextAction--ready,~cconfidenceItem--ready,~ccheckoutPathStep--ready>span:first-child,~x--active"],~x--selected"],~x--ready"],~x--success"],~x--done"],~xis-active"],~xis-ready"] ),~D :where( ~R-primary,~R-primary:hover,~R-primary:focus,~R-primary:active,~Xbadge-count,~Xswitch-checked,~Xsegmented-item-selected,~Xradio-button-wrapper-checked,~Xpagination-item-active,.cart-drawer__shippingIcon--ready,.cart-drawer__nextAction--ready .cart-drawer__nextActionIcon ){~Krgba(255,247,240,0.28)~F;~L~Gprimary)~F;~M~Gon-dark)~F;}
~C :is( .shop-nav__bottomItem--active,~daction-center__card--pay,~daction-center__card--return,~dmobile-entry__item--active,~dorders__tab--active,~dpayment-recommend__chip.is-active,~dflow-focus.is-ready,~dorder-flow__step--done,~dorder-card__next--done,~dorder-card__next--success,~daddress-readiness__stats span:first-child,~dafter-sale-panel__metrics button,~ZfilterButton--active,.coupon-wallet__filter--active,~YcouponReady,~YcouponFit--ready,.coupon-wallet__fit--ready,~cnextAction--ready,~cconfidenceItem--ready,~ccheckoutPathStep--ready,~x--active"],~x--selected"],~x--ready"],~x--success"],~x--done"],~xis-active"],~xis-ready"] ) :where( ~Q,~Q-secondary,~Xstatistic-title,~Xstatistic-content,~Xprogress-text,h1,h2,h3,h4,h5,h6,p,label,span,strong,small,em,b,a,.anticon ),~D :where( ~R-primary,~R-primary *,~Xbadge-count,~Xswitch-checked,~Xswitch-checked *,~Xsegmented-item-selected,~Xradio-button-wrapper-checked,~Xpagination-item-active,.cart-drawer__shippingIcon--ready,.cart-drawer__nextAction--ready .cart-drawer__nextActionIcon ) ~J{~M~Gon-dark)~F;}
~D :where( ~Xinput,~Xinput-affix-wrapper,~Xinput-number,~Xinput-number-input,~Xinput-group-addon,~Xpicker,~Uinput>input,~Vselector,~Vselection-item,~Vselection-placeholder,~Vitem,~Xcascader-menu,~Xcascader-menu-item,~Xsegmented,~Xsegmented-item,~Xradio-button-wrapper,~Xcheckbox-wrapper,textarea~Xinput ){~L~Gcontrol)~F;~M~Gink)~F;}
~D :where( ~Xtag,~Xtag-default,~Xtag-green,~Xtag-success,~Xtag-blue,~Xtag-cyan,~Xtag-purple,~Xtag-geekblue,~Xtag-gold,~Xtag-warning,~Xtag-orange,~Xtag-volcano,~Xtag-magenta,~Xtag-red,~Xtag-error ){~K~P0.22)~F;~L#fff4e8~F;~M~Gink)~F;}
~D :where(~Xtag-gold,~Xtag-warning,~Xtag-orange){~L#fff1df~F;~M~Gwarn)~F;}
~D :where(~Xtag-red,~Xtag-error,~Xtag-volcano){~L#ffe5da~F;~M~Gdanger)~F;}
~D :where( ~Xtag,~Xtag-default,~Xtag-green,~Xtag-success,~Xtag-blue,~Xtag-cyan,~Xtag-purple,~Xtag-geekblue,~Xtag-gold,~Xtag-warning,~Xtag-orange,~Xtag-volcano,~Xtag-magenta,~Xtag-red,~Xtag-error ) ~J{~Minherit~F;}
~C :is( .shop-nav__bottomItem--active,~daction-center__card--pay,~daction-center__card--return,~dmobile-entry__item--active,~dorders__tab--active,~dpayment-recommend__chip.is-active,~dflow-focus.is-ready,~dorder-card__next--done,~dorder-card__next--success,~daddress-readiness__stats span:first-child,~dafter-sale-panel__metrics button,~ZfilterButton--active,.coupon-wallet__filter--active,~YcouponReady,~YcouponFit--ready,.coupon-wallet__fit--ready,~cnextAction--ready,~cconfidenceItem--ready,~ccheckoutPathStep--ready>span:first-child,~x--active"],~x--selected"],~x--ready"],~x--success"],~x--done"],~xis-active"],~xis-ready"] ),~D :where( ~R-primary,~R-primary:hover,~R-primary:focus,~R-primary:active,~Xbadge-count,~Xswitch-checked,~Xsegmented-item-selected,~Xradio-button-wrapper-checked,~Xpagination-item-active,~Wmenu-item-active,~Wmenu-item-selected,~Vitem-option-active,~Vitem-option-selected,~Xcascader-menu-item-active,~Ucell-in-view~Ucell-selected ~Ucell-inner ){~Krgba(255,247,240,0.28)~F;~L~Gprimary)~F;~M~Gon-dark)~F;}
~C :is( .shop-nav__bottomItem--active,~daction-center__card--pay,~daction-center__card--return,~dmobile-entry__item--active,~dorders__tab--active,~dpayment-recommend__chip.is-active,~dflow-focus.is-ready,~dorder-card__next--done,~dorder-card__next--success,~daddress-readiness__stats span:first-child,~dafter-sale-panel__metrics button,~ZfilterButton--active,.coupon-wallet__filter--active,~YcouponReady,~YcouponFit--ready,.coupon-wallet__fit--ready,~cnextAction--ready,~cconfidenceItem--ready,~ccheckoutPathStep--ready,~x--active"],~x--selected"],~x--ready"],~x--success"],~x--done"],~xis-active"],~xis-ready"] ) :where( ~Q,~Q-secondary,~Xstatistic-title,~Xstatistic-content,~Xprogress-text,h1,h2,h3,h4,h5,h6,p,label,span,strong,small,em,b,a,.anticon ),~D :where( ~R-primary,~R-primary *,~Xbadge-count,~Xswitch-checked,~Xswitch-checked *,~Xsegmented-item-selected,~Xradio-button-wrapper-checked,~Xpagination-item-active,~Wmenu-item-active,~Wmenu-item-selected,~Vitem-option-active,~Vitem-option-selected,~Xcascader-menu-item-active,~Ucell-in-view~Ucell-selected ~Ucell-inner ) ~J{~M~Gon-dark)~F;}
~C :is( ~ehero__featuredCard,~ehero__spotlight,.pet-trust-strip,.pet-trust-strip>div,~estory-card,~eeditorial-band__feature,~eeditorial-band__miniCard,~epersonalized-insight,.pet-ugc__card,.pet-ugc__meta,.pet-ugc-preview__figure,~bsidebarCard,~bheroCard,~bmobileContextBar,~bmobileDiscovery,~bsnapshotNotice,~bsmartBar,~binsightPanel,~bcheckoutPath,~bcheckoutPathItem,~bconfidenceStrip,~bcategoryStack,~bfilterStack,~bemptyDiscoveryCard,~bloadFailed,~brecovery,~brecoveryTips,~bemptyContent,~bdrawerContent,~bdrawerSummary,~bdrawerPanels,~bdrawerFooter,~bquickAddContent,~bpreview,~bpreviewBody,~bpreviewSignals,~bpreviewActions,~ngallery-card,~nsummary-card,~nprice-panel,~nmobile-promo,~ncompact-signals,~npurchase-readiness,~npurchase-readiness__item,~noptions-anchor,~noption-header,~noption-radio,~nselected-summary,~ndetail-disclosure,~nsize-calculator,~nvalue-callout,~npurchase-mode,~nconversion-nudge,~npurchase-summary,~ncomplete-set,~ncomplete-set__item,~ndecision-card,~ndecision-item,~ndelivery-promise,~ntrust-card,~ntabs-card,~ntab-content,~nspec-row,~nwarranty-row,~nreview-card,~nqa-card,~nquestion-item,~nanswer-box,~nrecommendations__card,~cemptyHero,~cemptySignals,~cheroStat,~csummaryStrip,~ctable,~cmobileList,~cmobileItemInfo,~cmobileItemBottom,~cmobileItemCommerce,~caddOn,~cemptyPanel,~csavedValue,~csavedReminder,~csavedGrid,~csavedInfo,~apaymentRecovery,~aemptyHero,~aemptySignals,~aheroStat,~asummaryStrip,~aconfirmationBand,~atrustBar,~atrustItem,~apaymentGrid,~asavingsCoachItem,~areadinessItem,~aaddressChoice,~acouponRules,~acouponSummary,~apaymentConfidence,~asubmitReview,~asubmitMetric,~fassistant,~fassistant-actions button,~frecovery,~fnextAction,~fitem,~fcontent,~fempty,~fmobileAction,~iinsights,~isignal,~inextStep,~iproductCard,~mtoolbar,~minsights,~minsights__item,~maction-card,~mempty,~llookupCard,~lemptyState,~lconfidenceCard,~lnextAction,~lassurance,~litem,~lpaymentReturn,~hmobileAction,~gheader,~gitemDetails,~jheader,~jsignal,~jactionSignals,~kbrief,~kwelcomeCard,~kmessage,~korderCard,~ktriage,~kworkflowChip,~korderPicker,~korderDetail,~kclosedNotice,.payment-modal__content,~dhealth-panel,~dpet-insights__card,~dpet-card,~dpayment-recovery,~dpayment-method-hint,~dpayment-history__item,~dreturn-modal__content,~dorder-detail__descriptions ){~K~Gline)~F;~L~Gpanel-soft)~F;~M~Gink)~F;}
~C :is( ~ehome,~nlist,~ndetail-page,.cart-page,.checkout-page,.coupon-center-page,~dpage,.wishlist-page,.stock-alerts,.notifications-page,.browsing-history,.pet-finder-page,~mpage,.order-tracking-page,~kpanel ) :where( ~Q,~Q-secondary,~Xcard-meta-title,~Xcard-meta-description,~Xlist-item-meta-title,~Xlist-item-meta-description,~Xdescriptions-title,~Xdescriptions-item-label,~Xdescriptions-item-content,~Xempty-description,~Xform-item-label>label,~Xprogress-text,~Xstatistic-title,~Xstatistic-content,~Xsteps-item-title,~Xsteps-item-description,~Xtable-cell,h1,h2,h3,h4,h5,h6,p,label,small,strong,em,b,a,button:not(~R-primary),span:not(.anticon):not(~Xbadge-count):not(~Xscroll-number):not(~Xprogress-text) ){~M~Gink)~F;}
~D :where( ~R:not(~R-primary):not(~R-link):not(~R-text),~R-default ){~K~Gline)~F;~L~Gcontrol)~F;~M~Gink)~F;}
~C :is( ~bheroBand,~chero,~ahero,~Yhero,~doverview,~hheader,~jassistant,~fhero,~mhero,~mconversion,~ljourney ){~Llinear-gradient(135deg,~P0.99),~P0.92) 56%,rgba(238,77,45,0.78))~F;~M~Gon-dark)~F;}
~C :is( ~ehero__main,~bheroBand,~chero,~ahero,~Yhero,~doverview,~hheader,~jassistant,~fhero,~mhero,~mconversion,~ljourney ) :where( ~Q,~Q-secondary,h1,h2,h3,h4,h5,h6,p,label,small,strong,em,b,a,.anticon,span:not(~Xbadge-count):not(~Xscroll-number) ){~M~Gon-dark)~F;}
~C :is( ~x--warning"],~x--urgent"],~x--risk"],~xis-warm"],~xis-risk"] ){~Krgba(122,58,24,0.22)~F;~L#fff4e8~F;~M~Gwarn)~F;}
~C :is( ~x--warning"],~x--urgent"],~x--risk"],~xis-warm"],~xis-risk"] ) :where( ~Q,~Q-secondary,h1,h2,h3,h4,p,label,span,strong,small,.anticon ){~M~Gwarn)~F;}
~C :is( ~x--active"],~x--selected"],~x--ready"],~x--success"],~x--done"],~xis-active"],~xis-ready"],~Xtag-checkable-checked ),~D :where( ~R-primary,~R-primary:hover,~R-primary:focus,~R-primary:active,~Xbadge-count,~Xswitch-checked,~Xsegmented-item-selected,~Xradio-button-wrapper-checked,~Xpagination-item-active,~Wmenu-item-active,~Wmenu-item-selected,~Vitem-option-active,~Vitem-option-selected,~Xcascader-menu-item-active,~Ucell-in-view~Ucell-selected ~Ucell-inner ){~Krgba(255,247,240,0.28)~F;~L~Gprimary)~F;~M~Gon-dark)~F;}
~C :is( ~x--active"],~x--selected"],~x--ready"],~x--success"],~x--done"],~xis-active"],~xis-ready"],~Xtag-checkable-checked ) :where( ~Q,~Q-secondary,h1,h2,h3,h4,h5,h6,p,label,span,strong,small,em,b,a,.anticon ),~D :where( ~R-primary,~R-primary *,~Xbadge-count,~Xswitch-checked,~Xsegmented-item-selected,~Xradio-button-wrapper-checked,~Xpagination-item-active,~Wmenu-item-active,~Wmenu-item-selected,~Vitem-option-active,~Vitem-option-selected,~Xcascader-menu-item-active,~Ucell-in-view~Ucell-selected ~Ucell-inner ) ~J{~M~Gon-dark)~F;}
~C :is( ~YheroPlan,.coupon-section-header,.coupon-guidance-grid,~Ztoolbar>div,~ZresultMetric,~Zempty,~ZfilterButton,~YcouponDetails,~YcouponMicroFacts,.coupon-wallet__quickFact,.coupon-wallet__expiryPill,.coupon-wallet__closedAction,~dtabs>~Xtabs-nav,~dorders__toolbar,~dorders__tab,~dorder-card__top,~dorder-card__amount,~dorder-card__paid,~dorder-card__next,~dorder-item,~dorder-item__imageButton,~daddress-readiness__stats span,~dafter-sale-panel__metrics button,~dorder-flow,~dflow-focus,~dflow-focus__value,~dorder-flow__step,~dflow-actions__card,~dpayment-recommend,~dpayment-recommend__chip,~demail-code-warning,~dorder-detail__itemsHeader,~dorder-detail__productButton,~dorder-detail__imageButton ){~K~Gline)~F;~L~Gpanel-soft)~F;~M~Gink)~F;~r~Gshadow)~F;}
~C :is( ~YheroPlan,.coupon-section-header,.coupon-guidance-grid,~Ztoolbar>div,~ZresultMetric,~Zempty,~ZfilterButton,~YcouponDetails,~YcouponMicroFacts,.coupon-wallet__quickFact,.coupon-wallet__expiryPill,.coupon-wallet__closedAction,~dtabs>~Xtabs-nav,~dorders__toolbar,~dorders__tab,~dorder-card__top,~dorder-card__amount,~dorder-card__paid,~dorder-card__next,~dorder-item,~dorder-item__imageButton,~daddress-readiness__stats span,~dafter-sale-panel__metrics button,~dorder-flow,~dflow-focus,~dflow-focus__value,~dorder-flow__step,~dflow-actions__card,~dpayment-recommend,~dpayment-recommend__chip,~demail-code-warning,~dorder-detail__itemsHeader,~dorder-detail__productButton,~dorder-detail__imageButton ) :where( ~Q,~Q-secondary,~Xform-item-extra,~Xform-item-explain,h1,h2,h3,h4,h5,h6,p,label,span,strong,small,em,b,a,button:not(~R-primary),.anticon ){~M~Gink)~F;}
~D :where( ~Xpopover-title,~Xpopconfirm-title,~Xpopconfirm-description,~Vitem-empty,~Xcascader-menu-empty,~Uheader button,~Ucell-inner,~Xcascader-menu-item-content,~Xcascader-menu-item-expand-icon,~Xcheckbox + span,~Xradio + span ){~M~Gink)~F;}
~D :where( ~Xinput,~Xinput-affix-wrapper,~Xinput-number,~Xinput-number-input,~Xinput-group-addon,~Xpicker,~Upanel,~Uheader,~Ucontent th,~Ucell,~Ucell-inner,~Uinput>input,~Vselector,~Vselection-item,~Vselection-placeholder,~Vitem,~Vitem-option-content,~Xcascader-menu,~Xcascader-menu-item,~Xcascader-menu-item-content,~Xcascader-menu-item-expand-icon,~Xsegmented,~Xsegmented-item,~Xradio-wrapper,~Xradio-button-wrapper,~Xcheckbox-wrapper,~Xcheckbox + span,textarea~Xinput ){~K~Gline)~F;~L~Gcontrol)~F;~M~Gink)~F;}
~C :is( ~dorder-card__next--pay,~dorder-card__next--return,~dflow-focus.is-pending,~dorder-flow__step--current,~x--warning"],~x--urgent"],~x--risk"],~x--current"],~xis-pending"],~xis-warm"],~xis-risk"] ){~Krgba(122,58,24,0.22)~F;~L#fff4e8~F;~M~Gwarn)~F;}
~C :is( ~dorder-card__next--pay,~dorder-card__next--return,~dflow-focus.is-pending,~dorder-flow__step--current,~x--warning"],~x--urgent"],~x--risk"],~x--current"],~xis-pending"],~xis-warm"],~xis-risk"] ) :where( ~Q,~Q-secondary,h1,h2,h3,h4,p,label,span,strong,small,.anticon ){~M~Gwarn)~F;}
~C :is( .shop-nav__bottomItem--active,~daction-center__card--pay,~daction-center__card--return,~dmobile-entry__item--active,~dorders__tab--active,~dpayment-recommend__chip.is-active,~dflow-focus.is-ready,~dorder-flow__step--done,~dorder-card__next--done,~dorder-card__next--success,~daddress-readiness__stats span:first-child,~dafter-sale-panel__metrics button,~ZfilterButton--active,.coupon-wallet__filter--active,~YcouponReady,~YcouponFit--ready,.coupon-wallet__fit--ready,~x--active"],~x--selected"],~x--ready"],~x--success"],~x--done"],~x--checked"],~xis-active"],~xis-ready"] ),~D :where( ~R-primary,~R-primary:hover,~R-primary:focus,~R-primary:active,~Xbadge-count,~Xswitch-checked,~Xsegmented-item-selected,~Xradio-button-wrapper-checked,~Xpagination-item-active,~Wmenu-item-active,~Wmenu-item-selected,~Vitem-option-active,~Vitem-option-selected,~Xcascader-menu-item-active,~Xcascader-menu-item:hover,~Ucell-in-view~Ucell-selected ~Ucell-inner ){~Krgba(255,247,240,0.28)~F;~L~Gprimary)~F;~M~Gon-dark)~F;}
~C :is( .shop-nav__bottomItem--active,~daction-center__card--pay,~daction-center__card--return,~dmobile-entry__item--active,~dorders__tab--active,~dpayment-recommend__chip.is-active,~dflow-focus.is-ready,~dorder-flow__step--done,~dorder-card__next--done,~dorder-card__next--success,~daddress-readiness__stats span:first-child,~dafter-sale-panel__metrics button,~ZfilterButton--active,.coupon-wallet__filter--active,~YcouponReady,~YcouponFit--ready,.coupon-wallet__fit--ready,~x--active"],~x--selected"],~x--ready"],~x--success"],~x--done"],~x--checked"],~xis-active"],~xis-ready"] ) :where( ~Q,~Q-secondary,h1,h2,h3,h4,h5,h6,p,label,span,strong,small,em,b,a,.anticon ),~D :where( ~R-primary,~R-primary *,~Xbadge-count,~Xswitch-checked,~Xsegmented-item-selected,~Xradio-button-wrapper-checked,~Xpagination-item-active,~Wmenu-item-active,~Wmenu-item-selected,~Vitem-option-active,~Vitem-option-selected,~Xcascader-menu-item-active,~Xcascader-menu-item:hover,~Ucell-in-view~Ucell-selected ~Ucell-inner ) ~J{~M~Gon-dark)~F;}
~C :is( ~YheroBadge--muted,~YstatCard--empty,~ZfilterButton--empty:not(~ZfilterButton--active),.coupon-wallet__filter--empty:not(.coupon-wallet__filter--active),.coupon-wallet__expiryPill--muted,.coupon-wallet__quickFact--empty,~Ycoupon--claimed ~YcouponValue,~Ycoupon--empty ~YcouponValue,~nmobile-buybar__status--attention,~ndetail-tabs ~Xtabs-tab-active ~Xtabs-tab-btn ){~K~P0.18)~F;~L#fff4e8~F;~M~Gink)~F;}
~C :is( ~bfilterCount,~bpreviewDiscount,~bmobileDiscoveryButton--active ~bmobileDiscoveryIcon,~nprice-line ~Xtag,~nactions ~Xspace-item:nth-child(2) ~R,~eproduct__discount,.coupon-wallet__coupon--used .coupon-wallet__couponIcon,.coupon-wallet__coupon--expired .coupon-wallet__couponIcon ){~Krgba(255,247,240,0.28)~F;~L#8f2d17~F;~M~Gon-dark)~F;~r0 12px 24px rgba(143,45,23,0.18)~F;}
~C :is( ~bfilterCount,~bpreviewDiscount,~bmobileDiscoveryButton--active ~bmobileDiscoveryIcon,~nprice-line ~Xtag,~nactions ~Xspace-item:nth-child(2) ~R,~eproduct__discount,.coupon-wallet__coupon--used .coupon-wallet__couponIcon,.coupon-wallet__coupon--expired .coupon-wallet__couponIcon ) ~J{~M~Gon-dark)~F;}
~C :is( ~bactionButton~R-primary,~nactions ~R-primary,~nmobile-buybar__buy ){~K~v~F;~Llinear-gradient(135deg,#b84222,#7f2d16)~F;~M~Gon-dark)~F;~r0 14px 28px rgba(127,45,22,0.28)~F;}
~C :is( ~bactionButton~R-primary,~nactions ~R-primary,~nmobile-buybar__buy ) ~J{~M~Gon-dark)~F;}
~C :is( ~bpriceLine,~nprice-line ){height:auto~F;overflow:visible~F;}
~D{~qfloating-action-gap:10px;~qoverlay-z:9800;}
~C--product-detail .shop-nav__bottomBar,~C--checkout-flow .shop-nav__bottomBar{display:none~F;pointer-events:none~F;}
~C--product-detail ~Xlayout-content,~C--checkout-flow ~Xlayout-content{padding-bottom:calc(118px + ~Ibottom,0px))~F;}
~C--product-detail ~ndetail-page,~C--checkout-flow .checkout-page{padding-bottom:calc(140px + ~Ibottom,0px))~F;scroll-padding-bottom:calc(164px + ~Ibottom,0px))~F;}
~C--product-detail ~nmobile-buybar,~C--checkout-flow ~amobilePayBar{right:max(8px,~Iright,0px))~F;bottom:max(var(~qfloating-action-gap),~Ibottom,0px))~F;left:max(8px,~Ileft,0px))~F;z-index:7600~F;width:auto~F;~s~t~Ileft,0px) - ~Iright,0px))~F;border-radius:14px~F;}
~C--checkout-flow ~asubmitReview{position:static~F;inset:auto~F;margin-right:0~F;margin-left:0~F;}
~D :where( ~Sroot,~Smask,~Swrap,~Xdrawer,~Tmask,~Tcontent-wrapper,~Xdropdown,~Vdropdown,~Xcascader-dropdown,~Udropdown,~Xpopover,~Xmessage,~Xnotification,.shop-mobile-popup-layer ){z-index:var(~qoverlay-z)~F;}
~D :where( ~Xdropdown,~Vdropdown,~Xcascader-dropdown,~Udropdown,.shop-mobile-popup-layer ){~s~t~Ileft,0px) - ~Iright,0px))~F;max-height:min(70dvh,520px)~F;overflow:auto~F;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;}
~D ~Sroot ~Xmodal:not(~Sconfirm){top:max(8px,~Itop,0px))~F;~s~t~Ileft,0px) - ~Iright,0px))~F;margin:0 auto~F;padding-bottom:calc(8px + ~Ibottom,0px))~F;}
~D ~Sroot ~Xmodal:not(~Sconfirm) ~Scontent{max-height:calc(100vh - 16px - ~Itop,0px) - ~Ibottom,0px))~F;display:flex~F;flex-direction:column;overflow:hidden~F;}
@supports (height:100dvh){~D ~Sroot ~Xmodal:not(~Sconfirm) ~Scontent{max-height:calc(100dvh - 16px - ~Itop,0px) - ~Ibottom,0px))~F;}
}
~D ~Sroot ~Xmodal:not(~Sconfirm) :where(~Sheader,~Sfooter){flex:0 0 auto;}
~D ~Sroot ~Xmodal:not(~Sconfirm) ~Sbody{flex:1 1 auto;min-height:0;overflow-y:auto~F;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;}
~D ~kbutton{z-index:8700~F;bottom:calc(var(~qbottom-nav-height,72px) + 18px + ~Ibottom,0px))~F;}
~D ~kbackdrop{z-index:9798~F;}
~D ~kpanel{right:max(8px,~Iright,0px))~F;bottom:max(8px,~Ibottom,0px))~F;left:max(8px,~Ileft,0px))~F;z-index:9799~F;max-height:calc(100vh - 16px - ~Itop,0px) - ~Ibottom,0px))~F;}
~D ~kbutton--open{z-index:9800~F;}
@supports (height:100dvh){~D ~kpanel{max-height:calc(100dvh - 16px - ~Itop,0px) - ~Ibottom,0px))~F;}
}
~D :where(~elogin-card__intro,~elogin-subtitle){display:block~F;overflow:visible~F;text-overflow:clip~F;white-space:normal~F;overflow-wrap:break-word;-webkit-box-orient:initial~F;-webkit-line-clamp:unset~F;}
~D ~inextStepCopy>span~Q:not(~ieyebrow),~D .coupon-next-action p,~D ~YmobileActionInsight span,~D ~YmobileActionInsight strong{overflow:visible~F;text-overflow:clip~F;white-space:normal~F;overflow-wrap:break-word;-webkit-line-clamp:unset~F;}
~B :is( ~ehome,~nlist,~ndetail-page,.cart-page,.checkout-page,.coupon-center-page,~dpage,.wishlist-page,.stock-alerts,.stock-alerts-page,.notifications-page,.browsing-history,.pet-finder-page,~mpage,.order-tracking-page,~kpanel,.cart-drawer ) :where( ~Q-secondary,~Xcard-meta-description,~Xlist-item-meta-description,~Xempty-description,~Xform-item-extra,~Xform-item-explain,~Xstatistic-title,~Xsteps-item-description,~Xtable-column-sorter,~Xtable-filter-trigger,~x__subtitle"],~x__Subtitle"],~x__description"],~x__Description"],~x__desc"],~x__Desc"],~x__caption"],~x__Caption"],~x__helper"],~x__Helper"],~x__hint"],~x__Hint"],~x__meta"],~x__Meta"],~x__muted"],~x__Muted"],~x__note"],~x__Note"],~x__time"],~x__Time"] ){~M~Gmuted)~F;~N~F;}
~D :where( ~Xtabs-tab,~Xtabs-tab-btn,~Xsteps-item-title,~Xsteps-item-description,~Xcollapse-header,~Xpagination-item,~Xpagination-prev,~Xpagination-next,~Xtable-thead>tr>th,~Xtable-tbody>tr>td,~Xmenu-item,~Wmenu-item,~Vitem-option-content,~Xcascader-menu-item-content,~Uheader button,~Ucell-inner,~Xcheckbox-wrapper,~Xradio-wrapper,~Xcheckbox + span,~Xradio + span ){~M~Gink)~F;}
~D :where( ~Xtabs-tab:not(~Xtabs-tab-active),~Xsteps-item-wait ~Xsteps-item-title,~Xsteps-item-wait ~Xsteps-item-description,~Xsteps-item-process ~Xsteps-item-description,~Xpagination-disabled,~R[disabled],~R-disabled,~Xinput[disabled],~Xinput-disabled,~Xinput-number-disabled,~Vdisabled,~Udisabled ){~M~Gmuted)~F;~N~F;}
~D ~Xinput::placeholder,~D textarea~Xinput::placeholder,~D ~Xinput-number-input::placeholder,~D ~Uinput>input::placeholder{~M~Gmuted)~F;~N~F;}
~D :where( ~Vselection-placeholder,~Xcascader-picker-label,~Usuffix,~Xinput-prefix,~Xinput-suffix ){~M~Gmuted)~F;~N~F;}
~D :where( ~R[disabled],~R-disabled,~Xinput[disabled],~Xinput-disabled,~Xinput-number-disabled ~Xinput-number-input,~Vdisabled ~Vselector,~Udisabled ){~K~P0.18)~F;~L#eef4ef~F;}
~B :is( ~ehero__main,~bheroBand,~chero,~ahero,~Yhero,~doverview,~hheader,~jassistant,~fhero,~mhero,~mconversion,~ljourney,~x--active"],~x--selected"],~x--ready"],~x--success"],~x--done"],~x--checked"],~xis-active"],~xis-ready"] ) :where( ~Q,~Q-secondary,~Xcard-meta-description,~Xlist-item-meta-description,~Xstatistic-title,~Xsteps-item-description,~x__subtitle"],~x__description"],~x__desc"],~x__caption"],~x__helper"],~x__hint"],~x__meta"],~x__muted"],~x__note"],~x__time"],h1,h2,h3,h4,h5,h6,p,label,span,strong,small,em,b,a,.anticon ){~M~Gon-dark)~F;~N~F;}
~D :where([data-shop-contrast-text="dark"]){~M~Gink)~F;}
~D :where([data-shop-contrast-text="light"]){~M~Gon-dark)~F;}
~D :where([data-shop-contrast-text="dark"],[data-shop-contrast-text="light"]) :where( ~Q,~Q-secondary,span,strong,small,em,b,a,label,.anticon ){~Minherit~F;}
~D{~psurface:#fbfdfb;~pcontrol:#ffffff;~pink:var(--mobile-page-ink,~Gink,#102f22));~pmuted:var(--mobile-page-muted,~Gmuted,#3f5147));~pprimary:var(--mobile-page-primary,~Gprimary,#124734));~pon-dark:var(--mobile-page-on-dark,~Gon-dark,#ffffff));~pline:var(--mobile-page-line,~Gline,~P0.22)));~pwarn:#7a3a18;~pdanger:#8f2d17;}
~D.shop-mobile-app :is( ~E,~olayout,~Sroot,~Xdrawer,~Xpopover,~Xdropdown,~Vdropdown,~Xcascader-dropdown,~Udropdown,~Xmessage,~Xnotification,.shop-mobile-popup-layer ) :where( ~Xcard,~Xcard-body,~Xcard-head,~Xlist,~Xlist-item,~Xalert:not(~Xalert-error):not(~Xalert-warning):not(~Xalert-success):not(~Xalert-info),~Xcollapse,~Xcollapse-content,~Xcollapse-content-box,~Xdescriptions,~Xdescriptions-view,~Xempty,~Xresult,~Xstatistic,~Xtable,~Xtable-container,~Xtable-content,~Xtable-wrapper,~Xtabs,~Xtabs-content-holder,~Scontent,~Sheader,~Sbody,~Sfooter,~Tcontent,~Theader,~Tbody,~Tfooter,~x__card"],~x__Card"],~x__panel"],~x__Panel"],~x__sheet"],~x__Sheet"],~x__section"],~x__Section"],~x__tile"],~x__Tile"],~x__entry"],~x__Entry"],~x__notice"],~x__Notice"],~x__toolbar"],~x__Toolbar"],~x__summary"],~x__Summary"],~x__details"],~x__Details"],~x__metric"],~x__Metric"],~x__stat"],~x__Stat"] ){~Kvar(~pline)~F;~Lvar(~psurface)~F;~Mvar(~pink)~F;}
~D.shop-mobile-app :is( ~E,~olayout,~Sroot,~Xdrawer,~Xpopover,~Xdropdown,~Vdropdown,~Xcascader-dropdown,~Udropdown,~Xmessage,~Xnotification,.shop-mobile-popup-layer ) :where( ~Q,~Xcard-meta-title,~Xcard-head-title,~Xlist-item-meta-title,~Xdescriptions-title,~Xdescriptions-item-label,~Xdescriptions-item-content,~Xempty-description,~Xform-item-label>label,~Xform-item-extra,~Xform-item-explain,~Xprogress-text,~Xresult-title,~Xresult-subtitle,~Xstatistic-title,~Xstatistic-content,~Xsteps-item-title,~Xsteps-item-description,~Xtable-cell,~Xtabs-tab-btn,~Xtimeline-item-content,~Xmenu-title-content,h1,h2,h3,h4,h5,h6,p,label,small,strong,em,b,a:not(~R-primary),button:not(~R-primary),span:not(.anticon):not(~Xbadge-count):not(~Xscroll-number) ){~Mvar(~pink)~F;~N~F;}
~D.shop-mobile-app :is( ~E,~olayout,~Sroot,~Xdrawer,~Xpopover,~Xdropdown,~Vdropdown,~Xcascader-dropdown,~Udropdown,~Xmessage,~Xnotification,.shop-mobile-popup-layer ) :where( ~Q-secondary,~Xcard-meta-description,~Xlist-item-meta-description,~Xempty-description,~Xform-item-extra,~Xform-item-explain,~Xresult-subtitle,~Xstatistic-title,~Xsteps-item-description,~Xtable-column-sorter,~Xtable-filter-trigger,~x__subtitle"],~x__Subtitle"],~x__description"],~x__Description"],~x__desc"],~x__Desc"],~x__caption"],~x__Caption"],~x__helper"],~x__Helper"],~x__hint"],~x__Hint"],~x__meta"],~x__Meta"],~x__muted"],~x__Muted"],~x__note"],~x__Note"],~x__time"],~x__Time"] ){~Mvar(~pmuted)~F;~N~F;}
~D.shop-mobile-app :where( ~Xinput,~Xinput-affix-wrapper,~Xinput-number,~Xinput-number-input,~Xinput-group-addon,~Xpicker,~Upanel,~Uheader,~Ucell,~Uinput>input,~Vselector,~Vselection-item,~Vitem,~Vitem-option-content,~Xcascader-menu,~Xcascader-menu-item,~Xcascader-menu-item-content,~Xsegmented,~Xsegmented-item,~Xradio-button-wrapper,~Xradio-wrapper,~Xcheckbox-wrapper,~Xcheckbox + span,textarea~Xinput ){~Kvar(~pline)~F;~Lvar(~pcontrol)~F;~Mvar(~pink)~F;~N~F;}
~D.shop-mobile-app :where( ~R-link:not(~R-dangerous),~R-text:not(~R-dangerous),~Xpagination-item-link,~Xtable-filter-trigger,~Xtable-column-sorter ){~Mvar(~pprimary)~F;~N~F;}
~D.shop-mobile-app ~Xinput::placeholder,~D.shop-mobile-app textarea~Xinput::placeholder,~D.shop-mobile-app ~Xinput-number-input::placeholder,~D.shop-mobile-app ~Uinput>input::placeholder,~D.shop-mobile-app :where( ~Vselection-placeholder,~Xcascader-picker-label ){~Mvar(~pmuted)~F;~N~F;}
~D.shop-mobile-app :where(~Xtag,~Xtag-default){~K~P0.22)~F;~L#eef4ef~F;~Mvar(~pink)~F;}
~D.shop-mobile-app :where(~Xtag-green,~Xtag-success,~Xtag-cyan){~K~P0.26)~F;~L#e6f3ec~F;~Mvar(~pprimary)~F;}
~D.shop-mobile-app :where(~Xtag-blue,~Xtag-geekblue,~Xtag-purple,~Xtag-magenta){~Krgba(30,77,120,0.24)~F;~L#eaf2ff~F;~M#1e4d78~F;}
~D.shop-mobile-app :where(~Xtag-gold,~Xtag-warning,~Xtag-orange){~Krgba(122,58,24,0.24)~F;~L#fff1df~F;~Mvar(~pwarn)~F;}
~D.shop-mobile-app :where(~Xtag-red,~Xtag-error,~Xtag-volcano,~R-dangerous){~Krgba(143,45,23,0.24)~F;~L#ffe5da~F;~Mvar(~pdanger)~F;}
~D.shop-mobile-app :where(~Xform-item-explain-error,~Q-danger){~Mvar(~pdanger)~F;~N~F;}
~D.shop-mobile-app :is( ~E,~olayout,~Sroot,~Xdrawer,~Xpopover,~Xdropdown,~Vdropdown,~Xcascader-dropdown,~Udropdown,~Xmessage,~Xnotification,.shop-mobile-popup-layer ) :is( ~ehero__main,~elogin-card__header,~bheroBand,~chero,~ahero,~Yhero,~doverview,~hheader,~jassistant,~fhero,~mhero,~mconversion,~ljourney,~olayout__sider,~olayout__brand,~R-primary,~Xmenu-dark ~Xmenu-item-selected,~Xsegmented-item-selected,~Xradio-button-wrapper-checked,~Xpagination-item-active,~Xswitch-checked,~x--active"],~x--selected"],~x--ready"],~x--success"],~x--done"],~x--checked"],~xis-active"],~xis-ready"] ){~Krgba(255,247,240,0.28)~F;~Lvar(~pprimary)~F;~Mvar(~pon-dark)~F;}
~D.shop-mobile-app :is( ~E,~olayout,~Sroot,~Xdrawer,~Xpopover,~Xdropdown,~Vdropdown,~Xcascader-dropdown,~Udropdown,~Xmessage,~Xnotification,.shop-mobile-popup-layer ) :is( ~ehero__main,~elogin-card__header,~bheroBand,~chero,~ahero,~Yhero,~doverview,~hheader,~jassistant,~fhero,~mhero,~mconversion,~ljourney,~olayout__sider,~olayout__brand,~R-primary,~Xmenu-dark ~Xmenu-item-selected,~Xsegmented-item-selected,~Xradio-button-wrapper-checked,~Xpagination-item-active,~Xswitch-checked,~x--active"],~x--selected"],~x--ready"],~x--success"],~x--done"],~x--checked"],~xis-active"],~xis-ready"] ) :where( ~Q,~Q-secondary,~Xcard-meta-description,~Xlist-item-meta-description,~Xstatistic-title,~Xsteps-item-description,h1,h2,h3,h4,h5,h6,p,label,span,strong,small,em,b,a,button,.anticon ){~Mvar(~pon-dark)~F;~N~F;}
~D.shop-mobile-app :is( ~E,~olayout ) :is( ~x--warning"],~x--urgent"],~x--risk"],~x--current"],~xis-pending"],~xis-warm"],~xis-risk"] ){~Krgba(122,58,24,0.24)~F;~L#fff1df~F;~Mvar(~pwarn)~F;}
~D.shop-mobile-app :is( ~E,~olayout ) :is( ~x--warning"],~x--urgent"],~x--risk"],~x--current"],~xis-pending"],~xis-warm"],~xis-risk"] ) :where( ~Q,~Q-secondary,span,strong,small,em,b,a,.anticon ){~Mvar(~pwarn)~F;~N~F;}
~D.shop-mobile-app.shop-mobile-app [data-shop-contrast-text="dark"][data-shop-contrast-text="dark"],~D.shop-mobile-app.shop-mobile-app [data-shop-contrast-text="dark"][data-shop-contrast-text="dark"] :where( ~Q,~Q-secondary,span,strong,small,em,b,a,label,button,.anticon ){~Mvar(~pink)~F;~Hvar(~pink)~F;~N~F;text-shadow:none~F;}
~D.shop-mobile-app.shop-mobile-app [data-shop-contrast-text="light"][data-shop-contrast-text="light"],~D.shop-mobile-app.shop-mobile-app [data-shop-contrast-text="light"][data-shop-contrast-text="light"] :where( ~Q,~Q-secondary,span,strong,small,em,b,a,label,button,.anticon ){~Mvar(~pon-dark)~F;~Hvar(~pon-dark)~F;~N~F;}
`;

const CONTRAST_GUARD_CSS = `${expandContrastCss(CONTRAST_GUARD_BASE_COMPACT)}\n
/* Native home buttons are not Ant buttons. Keep their literal text and WebView
   text fill aligned with the surface after the broad hero readability rules. */
body.shop-mobile-app.shop-mobile-app.shop-mobile-app .shop-app-shell .shopee-home :is(
  .shopee-hero__actions .home-btn,
  .shopee-hero__authActions .home-btn,
  .shopee-hero__featuredActions .home-btn,
  .shopee-hero__spotlight .home-btn
) {
  border-color: rgba(18, 71, 52, 0.22) !important;
  background: #ffffff !important;
  color: #173f2b !important;
  -webkit-text-fill-color: #173f2b !important;
  opacity: 1 !important;
}

body.shop-mobile-app.shop-mobile-app.shop-mobile-app .shop-app-shell .shopee-home :is(
  .shopee-hero__actions .home-btn:first-child,
  .shopee-hero__featuredActions .home-btn--primary,
  .shopee-hero__spotlight .home-btn--primary
) {
  border-color: #124734 !important;
  background: #124734 !important;
  color: #ffffff !important;
  -webkit-text-fill-color: #ffffff !important;
}

body.shop-mobile-app.shop-mobile-app.shop-mobile-app .shop-app-shell .shopee-home .shopee-hero__authActions .home-btn--primary {
  border-color: #ee4d2d !important;
  background: #ee4d2d !important;
  color: #ffffff !important;
  -webkit-text-fill-color: #ffffff !important;
}

body.shop-mobile-app.shop-mobile-app.shop-mobile-app .shop-app-shell .shopee-home :is(
  .shopee-hero__actions .home-btn,
  .shopee-hero__authActions .home-btn,
  .shopee-hero__featuredActions .home-btn,
  .shopee-hero__spotlight .home-btn
) :where(span, strong, small, .anticon, svg, svg *) {
  color: inherit !important;
  -webkit-text-fill-color: inherit !important;
  fill: currentColor !important;
  stroke: currentColor !important;
}

body.shop-mobile-app.shop-mobile-app.shop-mobile-app .shop-app-shell .shopee-home :is(
  .shopee-hero__actions .home-btn:disabled,
  .shopee-hero__authActions .home-btn:disabled,
  .shopee-hero__featuredActions .home-btn:disabled,
  .shopee-hero__spotlight .home-btn:disabled
) {
  border-color: #cbd9cf !important;
  background: #eef5f0 !important;
  color: #53645b !important;
  -webkit-text-fill-color: #53645b !important;
  opacity: 1 !important;
}

body.shop-mobile-app.shop-mobile-app.shop-mobile-app .shop-app-shell .shopee-home :is(
  .shopee-hero__actions .home-btn:disabled,
  .shopee-hero__authActions .home-btn:disabled,
  .shopee-hero__featuredActions .home-btn:disabled,
  .shopee-hero__spotlight .home-btn:disabled
) :where(span, strong, small, .anticon, svg, svg *) {
  color: inherit !important;
  -webkit-text-fill-color: inherit !important;
  fill: currentColor !important;
  stroke: currentColor !important;
}

/* ShopButton renders label/icon spans whose WebKit text fill can retain the
   dark desktop value even when the native app changes the button color. */
body.shop-mobile-app.shop-mobile-app.shop-mobile-app .shop-app-shell .product-list__actionButton.ant-btn-primary {
  border-color: #124734 !important;
  background: #124734 !important;
  color: #ffffff !important;
  -webkit-text-fill-color: #ffffff !important;
  opacity: 1 !important;
}

body.shop-mobile-app.shop-mobile-app.shop-mobile-app .shop-app-shell .product-list__actionButton.ant-btn-primary :where(
  .ant-btn-icon,
  .shop-button__icon,
  .shop-button__label,
  .product-list__actionLabel,
  .anticon,
  svg,
  svg *
) {
  color: #ffffff !important;
  -webkit-text-fill-color: #ffffff !important;
  fill: currentColor !important;
  stroke: currentColor !important;
}

body.shop-mobile-app.shop-mobile-app.shop-mobile-app .shop-app-shell .product-list__actionButton.ant-btn-primary:disabled,
body.shop-mobile-app.shop-mobile-app.shop-mobile-app .shop-app-shell .product-list__actionButton.ant-btn-primary.ant-btn-disabled {
  border-color: #cbd9cf !important;
  background: #eef5f0 !important;
  color: #53645b !important;
  -webkit-text-fill-color: #53645b !important;
  opacity: 1 !important;
}

body.shop-mobile-app.shop-mobile-app.shop-mobile-app .shop-app-shell .product-list__actionButton.ant-btn-primary:disabled :where(
  .ant-btn-icon,
  .shop-button__icon,
  .shop-button__label,
  .product-list__actionLabel,
  .anticon,
  svg,
  svg *
),
body.shop-mobile-app.shop-mobile-app.shop-mobile-app .shop-app-shell .product-list__actionButton.ant-btn-primary.ant-btn-disabled :where(
  .ant-btn-icon,
  .shop-button__icon,
  .shop-button__label,
  .product-list__actionLabel,
  .anticon,
  svg,
  svg *
) {
  color: #53645b !important;
  -webkit-text-fill-color: #53645b !important;
  fill: currentColor !important;
  stroke: currentColor !important;
}

/* A selected address is an input surface, not a dark action control; keep its
   radio state visible without mixing dark and light text on one card. */
body.shop-mobile-app.shop-mobile-app.shop-mobile-app .shop-app-shell .checkout-page__addressChoice.checkout-page__addressChoice--selected {
  border-color: #124734 !important;
  background: #f8fcf9 !important;
  color: #173f2b !important;
}

body.shop-mobile-app.shop-mobile-app.shop-mobile-app .shop-app-shell .checkout-page__addressChoice.checkout-page__addressChoice--selected :where(
  .ant-typography,
  strong,
  span,
  small,
  b,
  .checkout-page__addressText,
  .anticon
) {
  color: #173f2b !important;
  -webkit-text-fill-color: #173f2b !important;
}

/* A coupon discount line is informational text on the light summary surface,
   not a selected action state matched by the generic --success rule. */
body.shop-mobile-app.shop-mobile-app.shop-mobile-app .shop-app-shell .checkout-page__couponSummary .checkout-page__text--success,
body.shop-mobile-app.shop-mobile-app.shop-mobile-app .shop-app-shell .checkout-page__couponSummary .checkout-page__text--success .commerce-money {
  background: transparent !important;
  color: #2f4f3a !important;
  -webkit-text-fill-color: #2f4f3a !important;
}

/* Checkout hero stats sit on a dark panel; keep the card and its text on the
   same readable contrast treatment after the generic card scan runs. */
body.shop-mobile-app.shop-mobile-app.shop-mobile-app .shop-app-shell .checkout-page__hero .checkout-page__heroStat {
  border-color: rgba(255, 247, 240, 0.28) !important;
  background: rgba(255, 255, 255, 0.12) !important;
  color: #ffffff !important;
}

body.shop-mobile-app.shop-mobile-app.shop-mobile-app .shop-app-shell .checkout-page__hero .checkout-page__heroStat :where(
  .ant-typography,
  strong,
  span,
  small,
  b,
  .anticon
) {
  color: #ffffff !important;
  -webkit-text-fill-color: #ffffff !important;
}

/* Hero statistic cards are light information panels. Keep their explicit
   foreground after the broad dark-Hero and generic state rules above. */
body.shop-mobile-app.shop-mobile-app.shop-mobile-app .shop-app-shell :is(
  .profile-overview__stat,
  .pet-gallery-hero__stats,
  .pet-gallery-hero__stats .pet-gallery-hero__stat,
  .coupon-center-page__statCard
) {
  border-color: rgba(18, 71, 52, 0.22) !important;
  background: #fbfdfb !important;
  color: #102f22 !important;
}

body.shop-mobile-app.shop-mobile-app.shop-mobile-app .shop-app-shell :is(
  .profile-overview__stat,
  .pet-gallery-hero__stats,
  .pet-gallery-hero__stats .pet-gallery-hero__stat,
  .coupon-center-page__statCard
) :where(strong, span, .ant-typography, .anticon) {
  color: #102f22 !important;
  -webkit-text-fill-color: #102f22 !important;
}

body.shop-mobile-app.shop-mobile-app.shop-mobile-app .shop-app-shell :is(
  .profile-overview__stat span,
  .pet-gallery-hero__statTitle,
  .coupon-center-page__statCard > span:not(.coupon-center-page__statIcon)
) {
  color: #3f5147 !important;
  -webkit-text-fill-color: #3f5147 !important;
}

body.shop-mobile-app.shop-mobile-app.shop-mobile-app .shop-app-shell .coupon-center-page__statCard .coupon-center-page__statIcon,
body.shop-mobile-app.shop-mobile-app.shop-mobile-app .shop-app-shell .coupon-center-page__statCard .coupon-center-page__statIcon :where(.anticon, svg, svg *) {
  border-color: rgba(18, 71, 52, 0.18) !important;
  background: #e6f3ec !important;
  color: #124734 !important;
  -webkit-text-fill-color: #124734 !important;
  fill: currentColor !important;
  stroke: currentColor !important;
}

body.shop-mobile-app.shop-mobile-app.shop-mobile-app .shop-app-shell :is(
  .profile-overview .ant-btn-default,
  .pet-gallery-hero .ant-btn-default,
  .coupon-center-page__heroBadge
) {
  border-color: rgba(18, 71, 52, 0.22) !important;
  background: #fff4e8 !important;
  color: #173f2b !important;
  -webkit-text-fill-color: #173f2b !important;
}

body.shop-mobile-app.shop-mobile-app.shop-mobile-app .shop-app-shell :is(
  .profile-overview .ant-btn-default,
  .pet-gallery-hero .ant-btn-default,
  .coupon-center-page__heroBadge
) :where(span, strong, small, .anticon, svg, svg *) {
  color: inherit !important;
  -webkit-text-fill-color: inherit !important;
  fill: currentColor !important;
  stroke: currentColor !important;
}

body.shop-mobile-app.shop-mobile-app.shop-mobile-app .shop-app-shell .coupon-center-page__heroBadge--muted {
  background: #fbfdfb !important;
  color: #3f5147 !important;
  -webkit-text-fill-color: #3f5147 !important;
}

body.shop-mobile-app.shop-mobile-app.shop-mobile-app .shop-app-shell .coupon-center-page__heroBadge--primary {
  background: #fff4e8 !important;
  color: #8f2d17 !important;
  -webkit-text-fill-color: #8f2d17 !important;
}
`;

const isBrowser = () => typeof document !== 'undefined' && typeof window !== 'undefined';
const CONTRAST_TEXT_ATTRIBUTE = 'data-shop-contrast-text';
const MAX_CONTRAST_TEXT_NODES = 6000;
const MIN_TEXT_CONTRAST = 4.5;
const MIN_LARGE_TEXT_CONTRAST = 3.2;
const CONTRAST_SCAN_DELAY_MS = 140;
const CONTRAST_SCROLL_QUIET_MS = 220;
const HEX_COLOR_LENGTHS = new Set([3, 4, 6, 8]);
const CONTRAST_EXCLUDED_TAGS = new Set(['script', 'style', 'noscript', 'svg', 'path', 'textarea', 'input', 'select', 'option']);
const MOBILE_SHELL_ROOT_SELECTOR = [
  '.shop-app-shell',
  '.admin-layout',
  '.ant-app',
  '.ant-modal-root',
  '.ant-drawer',
  '.ant-dropdown',
  '.ant-select-dropdown',
  '.ant-cascader-dropdown',
  '.ant-picker-dropdown',
  '.ant-popover',
  '.ant-tooltip',
  '.ant-tour',
  '.ant-message',
  '.ant-notification',
  '.shop-mobile-popup-layer',
].join(',');

type Rgba = {
  r: number;
  g: number;
  b: number;
  a: number;
};

type MobileContrastGuardState = {
  scanTimer: number;
  scanFrame: number;
  markedElements: Set<HTMLElement>;
  lastInteractionAt: number;
};

const CONTRAST_GUARD_STATE_PROP = '__shopMobileContrastGuardState__';

type MobileContrastGuardStyleElement = HTMLStyleElement & {
  [CONTRAST_GUARD_STATE_PROP]?: MobileContrastGuardState;
};

const DARK_TEXT: Rgba = { r: 16, g: 47, b: 34, a: 1 };
const LIGHT_TEXT: Rgba = { r: 255, g: 255, b: 255, a: 1 };
const FALLBACK_BACKGROUND: Rgba = { r: 251, g: 253, b: 251, a: 1 };

const nowMs = () => {
  if (!isBrowser()) return Date.now();
  return window.performance?.now?.() ?? Date.now();
};

const getMobileContrastGuardState = (style: HTMLStyleElement): MobileContrastGuardState => {
  const statefulStyle = style as MobileContrastGuardStyleElement;
  if (!statefulStyle[CONTRAST_GUARD_STATE_PROP]) {
    statefulStyle[CONTRAST_GUARD_STATE_PROP] = {
      scanTimer: 0,
      scanFrame: 0,
      markedElements: new Set<HTMLElement>(),
      lastInteractionAt: 0,
    };
  }
  return statefulStyle[CONTRAST_GUARD_STATE_PROP];
};

const readMobileContrastGuardState = () => {
  if (!isBrowser()) return null;
  const style = document.getElementById(STYLE_ID);
  return style instanceof HTMLStyleElement ? getMobileContrastGuardState(style) : null;
};

const noteMobileInteraction = () => {
  const state = readMobileContrastGuardState();
  if (state) {
    state.lastInteractionAt = nowMs();
  }
};

const shouldDelayContrastScan = (state: MobileContrastGuardState) => (
  isBrowser() && nowMs() - state.lastInteractionAt < CONTRAST_SCROLL_QUIET_MS
);

const clampChannel = (value: number) => Math.max(0, Math.min(255, value));

const parseHexColor = (value: string): Rgba | null => {
  const hex = value.replace('#', '').trim();
  if (!HEX_COLOR_LENGTHS.has(hex.length)) return null;

  let expanded = hex;
  if (hex.length <= 4) {
    expanded = '';
    for (const part of hex) expanded += `${part}${part}`;
  }
  const r = Number.parseInt(expanded.slice(0, 2), 16);
  const g = Number.parseInt(expanded.slice(2, 4), 16);
  const b = Number.parseInt(expanded.slice(4, 6), 16);
  const a = expanded.length === 8 ? Number.parseInt(expanded.slice(6, 8), 16) / 255 : 1;

  return [r, g, b, a].every(Number.isFinite) ? { r, g, b, a } : null;
};

const parseCssColor = (value: string | null | undefined): Rgba | null => {
  if (!value) return null;
  const trimmed = value.trim().toLowerCase();
  if (!trimmed || trimmed === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  if (trimmed.startsWith('#')) return parseHexColor(trimmed);
  if (!trimmed.startsWith('rgb')) return null;

  const rawParts = trimmed.match(/[\d.]+/g);
  if (!rawParts || rawParts.length < 3) {
    return null;
  }
  const parts: number[] = [];
  for (let index = 0; index < Math.min(rawParts.length, 4); index += 1) {
    parts.push(Number(rawParts[index]));
  }
  if (!Number.isFinite(parts[0]) || !Number.isFinite(parts[1]) || !Number.isFinite(parts[2])) return null;

  return {
    r: clampChannel(parts[0]),
    g: clampChannel(parts[1]),
    b: clampChannel(parts[2]),
    a: Number.isFinite(parts[3]) ? Math.max(0, Math.min(1, parts[3])) : 1,
  };
};

const blendOver = (foreground: Rgba, background: Rgba): Rgba => {
  const alpha = Math.max(0, Math.min(1, foreground.a));
  if (alpha >= 0.995) return { r: foreground.r, g: foreground.g, b: foreground.b, a: 1 };
  if (alpha <= 0.005) return background;

  return {
    r: foreground.r * alpha + background.r * (1 - alpha),
    g: foreground.g * alpha + background.g * (1 - alpha),
    b: foreground.b * alpha + background.b * (1 - alpha),
    a: 1,
  };
};

const averageColors = (colors: Rgba[]): Rgba | null => {
  const total = { r: 0, g: 0, b: 0, a: 0 };
  let count = 0;
  for (const color of colors) {
    if (color.a <= 0.05) continue;
    total.r += color.r;
    total.g += color.g;
    total.b += color.b;
    total.a += color.a;
    count += 1;
  }
  if (!count) return null;

  return {
    r: total.r / count,
    g: total.g / count,
    b: total.b / count,
    a: Math.max(0, Math.min(1, total.a / count)),
  };
};

const extractImageTone = (backgroundImage: string): Rgba | null => {
  if (!backgroundImage || backgroundImage === 'none') return null;
  const colors: Rgba[] = [];
  const appendMatches = (matches: RegExpMatchArray | null) => {
    if (!matches) return;
    for (const match of matches) {
      const color = parseCssColor(match);
      if (color) colors.push(color);
    }
  };
  appendMatches(backgroundImage.match(/rgba?\([^)]*\)/gi));
  appendMatches(backgroundImage.match(/#[0-9a-f]{3,8}\b/gi));
  return averageColors(colors);
};

const channelToLinear = (value: number) => {
  const normalized = value / 255;
  return normalized <= 0.03928
    ? normalized / 12.92
    : ((normalized + 0.055) / 1.055) ** 2.4;
};

const relativeLuminance = (color: Rgba) => (
  0.2126 * channelToLinear(color.r)
  + 0.7152 * channelToLinear(color.g)
  + 0.0722 * channelToLinear(color.b)
);

const contrastRatio = (first: Rgba, second: Rgba) => {
  const firstLuminance = relativeLuminance(first);
  const secondLuminance = relativeLuminance(second);
  const lighter = Math.max(firstLuminance, secondLuminance);
  const darker = Math.min(firstLuminance, secondLuminance);
  return (lighter + 0.05) / (darker + 0.05);
};

const getCachedStyle = (
  element: Element,
  styleCache: WeakMap<Element, CSSStyleDeclaration>,
) => {
  let style = styleCache.get(element);
  if (!style) {
    style = window.getComputedStyle(element);
    styleCache.set(element, style);
  }
  return style;
};

const getEffectiveBackground = (
  element: Element,
  styleCache: WeakMap<Element, CSSStyleDeclaration>,
  backgroundCache: WeakMap<Element, Rgba>,
  depth = 0,
): Rgba => {
  const cached = backgroundCache.get(element);
  if (cached) return cached;

  const parent = element.parentElement;
  let background = parent && depth < 48
    ? getEffectiveBackground(parent, styleCache, backgroundCache, depth + 1)
    : FALLBACK_BACKGROUND;
  const style = getCachedStyle(element, styleCache);
  const backgroundColor = parseCssColor(style.backgroundColor);
  if (backgroundColor && backgroundColor.a > 0.01) {
    background = blendOver(backgroundColor, background);
  }
  const imageTone = extractImageTone(style.backgroundImage);
  if (imageTone) {
    background = blendOver(imageTone, background);
  }

  backgroundCache.set(element, background);
  return background;
};

const shouldScanTextElement = (
  element: HTMLElement,
  styleCache: WeakMap<Element, CSSStyleDeclaration>,
) => {
  const tagName = element.tagName.toLowerCase();
  if (CONTRAST_EXCLUDED_TAGS.has(tagName)) {
    return false;
  }
  if (element.closest('svg, .anticon, .ant-scroll-number')) {
    return false;
  }

  const style = getCachedStyle(element, styleCache);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  const opacity = Number.parseFloat(style.opacity || '1');
  if (Number.isFinite(opacity) && opacity < 0.08) return false;
  return element.getClientRects().length > 0;
};

const contrastThresholdFor = (style: CSSStyleDeclaration) => {
  const fontSize = Number.parseFloat(style.fontSize || '14');
  const numericWeight = Number.parseInt(style.fontWeight || '400', 10);
  const fontWeight = Number.isFinite(numericWeight)
    ? numericWeight
    : style.fontWeight === 'bold' || style.fontWeight === 'bolder'
      ? 700
      : 400;
  return fontSize >= 24 || (fontSize >= 18 && fontWeight >= 600)
    ? MIN_LARGE_TEXT_CONTRAST
    : MIN_TEXT_CONTRAST;
};

const applyContrastFixToElement = (
  element: HTMLElement,
  styleCache: WeakMap<Element, CSSStyleDeclaration>,
  backgroundCache: WeakMap<Element, Rgba>,
  nextMarkedElements: Set<HTMLElement>,
) => {
  const style = getCachedStyle(element, styleCache);
  const foreground = parseCssColor(style.color);
  if (!foreground) {
    element.removeAttribute(CONTRAST_TEXT_ATTRIBUTE);
    return;
  }

  const background = getEffectiveBackground(element, styleCache, backgroundCache);
  const visibleForeground = foreground.a < 0.995 ? blendOver(foreground, background) : foreground;
  const ratio = contrastRatio(visibleForeground, background);
  if (ratio >= contrastThresholdFor(style)) {
    element.removeAttribute(CONTRAST_TEXT_ATTRIBUTE);
    return;
  }

  const darkRatio = contrastRatio(DARK_TEXT, background);
  const lightRatio = contrastRatio(LIGHT_TEXT, background);
  element.setAttribute(CONTRAST_TEXT_ATTRIBUTE, darkRatio >= lightRatio ? 'dark' : 'light');
  nextMarkedElements.add(element);
};

const scanRootForContrast = (
  root: Element,
  styleCache: WeakMap<Element, CSSStyleDeclaration>,
  backgroundCache: WeakMap<Element, Rgba>,
  nextMarkedElements: Set<HTMLElement>,
  scanned: Set<HTMLElement>,
  remaining: { count: number },
) => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.textContent?.trim()) return NodeFilter.FILTER_REJECT;
      const parent = node.parentElement;
      if (!parent || scanned.has(parent)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  let textNode = walker.nextNode();
  while (textNode && remaining.count > 0) {
    const element = textNode.parentElement;
    if (element && !scanned.has(element)) {
      scanned.add(element);
      remaining.count -= 1;
      if (shouldScanTextElement(element, styleCache)) {
        applyContrastFixToElement(element, styleCache, backgroundCache, nextMarkedElements);
      }
    }
    textNode = walker.nextNode();
  }
};

const applyMobileContrastFixes = (state: MobileContrastGuardState) => {
  if (!isBrowser() || !document.body?.classList.contains('shop-mobile-app')) return;
  const roots = document.querySelectorAll(MOBILE_SHELL_ROOT_SELECTOR);
  if (!roots.length) return;

  const styleCache = new WeakMap<Element, CSSStyleDeclaration>();
  const backgroundCache = new WeakMap<Element, Rgba>();
  const nextMarkedElements = new Set<HTMLElement>();
  const scanned = new Set<HTMLElement>();
  const remaining = { count: MAX_CONTRAST_TEXT_NODES };

  for (let index = 0; index < roots.length; index += 1) {
    if (remaining.count > 0) {
      scanRootForContrast(roots[index], styleCache, backgroundCache, nextMarkedElements, scanned, remaining);
    }
  }

  state.markedElements.forEach((element) => {
    if (!nextMarkedElements.has(element)) {
      element.removeAttribute(CONTRAST_TEXT_ATTRIBUTE);
    }
  });
  state.markedElements = nextMarkedElements;
};

const cancelMobileContrastScan = () => {
  if (!isBrowser()) return;
  const state = readMobileContrastGuardState();
  if (!state) return;
  if (state.scanTimer) {
    window.clearTimeout(state.scanTimer);
    state.scanTimer = 0;
  }
  if (state.scanFrame) {
    window.cancelAnimationFrame(state.scanFrame);
    state.scanFrame = 0;
  }
};

const scheduleMobileContrastScan = (delayMs = CONTRAST_SCAN_DELAY_MS) => {
  const state = readMobileContrastGuardState();
  if (!isBrowser() || !state || state.scanTimer || state.scanFrame) return;
  state.scanTimer = window.setTimeout(() => {
    state.scanTimer = 0;
    if (readMobileContrastGuardState() !== state) return;
    if (shouldDelayContrastScan(state)) {
      scheduleMobileContrastScan(CONTRAST_SCROLL_QUIET_MS);
      return;
    }
    state.scanFrame = window.requestAnimationFrame(() => {
      state.scanFrame = 0;
      if (readMobileContrastGuardState() !== state) return;
      applyMobileContrastFixes(state);
    });
  }, delayMs);
};

export const refreshMobileContrastGuard = () => {
  if (!isBrowser()) return;
  let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = STYLE_ID;
    style.setAttribute('data-shop-mobile-contrast', 'true');
  }
  getMobileContrastGuardState(style);
  if (style.textContent !== CONTRAST_GUARD_CSS) {
    style.textContent = CONTRAST_GUARD_CSS;
  }
  const finalGuard = document.getElementById(ANDROID_FINAL_STYLE_ID);
  if (finalGuard?.parentElement === document.head && finalGuard !== style) {
    if (style.parentElement !== document.head || style.nextElementSibling !== finalGuard) {
      document.head.insertBefore(style, finalGuard);
    }
  } else if (style.parentElement !== document.head || document.head.lastElementChild !== style) {
    document.head.appendChild(style);
  }
  scheduleMobileContrastScan();
};

export const installMobileContrastGuard = () => {
  if (!isBrowser()) return () => undefined;

  let frameId = 0;
  const scheduleRefresh = () => {
    if (frameId) return;
    frameId = window.requestAnimationFrame(() => {
      frameId = 0;
      refreshMobileContrastGuard();
    });
  };

  refreshMobileContrastGuard();
  const headObserver = new MutationObserver(scheduleRefresh);
  const bodyObserver = new MutationObserver(() => scheduleMobileContrastScan());
  const interactionListenerOptions: AddEventListenerOptions = { passive: true, capture: true };
  headObserver.observe(document.head, { childList: true });
  bodyObserver.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['class', 'style', 'open', 'aria-hidden'],
  });
  window.addEventListener('scroll', noteMobileInteraction, interactionListenerOptions);
  window.addEventListener('touchstart', noteMobileInteraction, interactionListenerOptions);
  window.addEventListener('touchmove', noteMobileInteraction, interactionListenerOptions);
  window.addEventListener('wheel', noteMobileInteraction, interactionListenerOptions);

  return () => {
    headObserver.disconnect();
    bodyObserver.disconnect();
    window.removeEventListener('scroll', noteMobileInteraction, interactionListenerOptions);
    window.removeEventListener('touchstart', noteMobileInteraction, interactionListenerOptions);
    window.removeEventListener('touchmove', noteMobileInteraction, interactionListenerOptions);
    window.removeEventListener('wheel', noteMobileInteraction, interactionListenerOptions);
    if (frameId) {
      window.cancelAnimationFrame(frameId);
    }
    cancelMobileContrastScan();
  };
};
