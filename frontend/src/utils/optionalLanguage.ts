import * as i18n from '../i18n';

export const MODAL_OVERLAY_POPUP_MIN_Z_INDEX = 9600;

export const useSafeOptionalLanguage = () => {
  if (typeof i18n.useOptionalLanguage === 'function') {
    return i18n.useOptionalLanguage();
  }
  if (typeof i18n.useLanguage === 'function') {
    try {
      return i18n.useLanguage();
    } catch (_error) {
      return undefined;
    }
  }
  return undefined;
};

export const resolveDefaultLabel = (
  lang: ReturnType<typeof useSafeOptionalLanguage>,
  key: string,
  fallback: string,
) => {
  if (!lang) return fallback;
  const translated = lang.t(key, { defaultValue: fallback });
  return translated && translated !== key ? translated : fallback;
};

export const resolveOverlayPopupZIndex = (
  baseZIndex: number,
  triggerElement: HTMLElement | null | undefined,
  modalMinZIndex = MODAL_OVERLAY_POPUP_MIN_Z_INDEX,
) => {
  if (triggerElement?.closest?.('.shop-modal, .shop-drawer')) {
    return Math.max(baseZIndex, modalMinZIndex);
  }
  return baseZIndex;
};
