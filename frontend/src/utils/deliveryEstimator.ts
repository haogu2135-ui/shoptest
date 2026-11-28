import {
  getLocalStorageItem,
  removeLocalStorageItem,
  setLocalStorageItem,
} from './safeStorage';

export type MexicoDeliveryZone = 'cdmx_metro' | 'major_hub' | 'nationwide';

export interface MexicoDeliveryEstimate {
  postalCode: string;
  zone: MexicoDeliveryZone;
  minDays: number;
  maxDays: number;
  zoneLabelKey: string;
  etaLabelKey: string;
}

export const MEXICO_POSTAL_CODE_STORAGE_KEY = 'shop_mexico_delivery_cp';

const MEXICO_CP_MIN = 1000;
const MEXICO_CP_MAX = 99999;

const CDMX_METRO_RANGES: ReadonlyArray<readonly [number, number]> = [
  [1000, 16999], // Ciudad de México
  [50000, 57999], // Estado de México metro
];

const MAJOR_HUB_RANGES: ReadonlyArray<readonly [number, number]> = [
  [22000, 22699], // Tijuana / Baja California
  [44000, 45999], // Guadalajara / Jalisco metro
  [64000, 67999], // Monterrey / Nuevo León metro
  [72000, 72999], // Puebla metro
  [76000, 76999], // Querétaro metro
  [97000, 97399], // Mérida / Yucatán metro
];

const inNumericRanges = (
  code: number,
  ranges: ReadonlyArray<readonly [number, number]>,
): boolean => ranges.some(([min, max]) => code >= min && code <= max);

export const normalizeMexicoPostalCode = (value: unknown): string =>
  String(value ?? '')
    .trim()
    .replace(/\s+/g, '');

export const isValidMexicoPostalCode = (value: unknown): boolean => {
  const normalized = normalizeMexicoPostalCode(value);
  if (!/^\d{5}$/.test(normalized)) return false;
  const numeric = Number(normalized);
  return numeric >= MEXICO_CP_MIN && numeric <= MEXICO_CP_MAX;
};

export const estimateMexicoDelivery = (
  postalCode: unknown,
): MexicoDeliveryEstimate | null => {
  const normalized = normalizeMexicoPostalCode(postalCode);
  if (!isValidMexicoPostalCode(normalized)) return null;

  const numeric = Number(normalized);

  if (inNumericRanges(numeric, CDMX_METRO_RANGES)) {
    return {
      postalCode: normalized,
      zone: 'cdmx_metro',
      minDays: 1,
      maxDays: 2,
      zoneLabelKey: 'pages.productDetail.deliveryEtaZoneCdmxMetro',
      etaLabelKey: 'pages.productDetail.deliveryEtaWindow',
    };
  }

  if (inNumericRanges(numeric, MAJOR_HUB_RANGES)) {
    return {
      postalCode: normalized,
      zone: 'major_hub',
      minDays: 2,
      maxDays: 3,
      zoneLabelKey: 'pages.productDetail.deliveryEtaZoneMajorHub',
      etaLabelKey: 'pages.productDetail.deliveryEtaWindow',
    };
  }

  return {
    postalCode: normalized,
    zone: 'nationwide',
    minDays: 3,
    maxDays: 5,
    zoneLabelKey: 'pages.productDetail.deliveryEtaZoneNationwide',
    etaLabelKey: 'pages.productDetail.deliveryEtaWindow',
  };
};

export const loadSavedDeliveryPostalCode = (): string => {
  const stored = getLocalStorageItem(MEXICO_POSTAL_CODE_STORAGE_KEY);
  if (!stored) return '';
  const normalized = normalizeMexicoPostalCode(stored);
  return isValidMexicoPostalCode(normalized) ? normalized : '';
};

export const saveDeliveryPostalCode = (postalCode: unknown): boolean => {
  const normalized = normalizeMexicoPostalCode(postalCode);
  if (!normalized) {
    return removeLocalStorageItem(MEXICO_POSTAL_CODE_STORAGE_KEY);
  }
  if (!isValidMexicoPostalCode(normalized)) return false;
  return setLocalStorageItem(MEXICO_POSTAL_CODE_STORAGE_KEY, normalized);
};

export const clearSavedDeliveryPostalCode = (): boolean =>
  removeLocalStorageItem(MEXICO_POSTAL_CODE_STORAGE_KEY);
