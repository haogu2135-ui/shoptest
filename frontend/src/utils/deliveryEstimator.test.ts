import {
  MEXICO_POSTAL_CODE_STORAGE_KEY,
  clearSavedDeliveryPostalCode,
  estimateMexicoDelivery,
  isValidMexicoPostalCode,
  loadSavedDeliveryPostalCode,
  normalizeMexicoPostalCode,
  saveDeliveryPostalCode,
} from './deliveryEstimator';

describe('deliveryEstimator', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('validates Mexico 5-digit postal codes in 01000-99999 range', () => {
    expect(normalizeMexicoPostalCode(' 06600 ')).toBe('06600');
    expect(isValidMexicoPostalCode('01000')).toBe(true);
    expect(isValidMexicoPostalCode('06600')).toBe(true);
    expect(isValidMexicoPostalCode('99999')).toBe(true);

    expect(isValidMexicoPostalCode('00000')).toBe(false);
    expect(isValidMexicoPostalCode('00999')).toBe(false);
    expect(isValidMexicoPostalCode('6600')).toBe(false);
    expect(isValidMexicoPostalCode('066001')).toBe(false);
    expect(isValidMexicoPostalCode('ABCDE')).toBe(false);
    expect(isValidMexicoPostalCode('')).toBe(false);
  });

  it('classifies CDMX and Estado de México Metro into 1-2 business days', () => {
    expect(estimateMexicoDelivery('06600')).toEqual({
      postalCode: '06600',
      zone: 'cdmx_metro',
      minDays: 1,
      maxDays: 2,
      zoneLabelKey: 'pages.productDetail.deliveryEtaZoneCdmxMetro',
      etaLabelKey: 'pages.productDetail.deliveryEtaWindow',
    });

    expect(estimateMexicoDelivery('53100')).toEqual(
      expect.objectContaining({
        postalCode: '53100',
        zone: 'cdmx_metro',
        minDays: 1,
        maxDays: 2,
      }),
    );
  });

  it('classifies major Mexico hubs into 2-3 business days', () => {
    const hubCodes = ['64000', '44100', '72000', '76000', '97000', '22000'];
    for (const cp of hubCodes) {
      expect(estimateMexicoDelivery(cp)).toEqual({
        postalCode: cp,
        zone: 'major_hub',
        minDays: 2,
        maxDays: 3,
        zoneLabelKey: 'pages.productDetail.deliveryEtaZoneMajorHub',
        etaLabelKey: 'pages.productDetail.deliveryEtaWindow',
      });
    }
  });

  it('classifies other valid Mexico postal codes as nationwide 3-5 business days', () => {
    expect(estimateMexicoDelivery('77500')).toEqual({
      postalCode: '77500',
      zone: 'nationwide',
      minDays: 3,
      maxDays: 5,
      zoneLabelKey: 'pages.productDetail.deliveryEtaZoneNationwide',
      etaLabelKey: 'pages.productDetail.deliveryEtaWindow',
    });
  });

  it('returns null for invalid postal codes', () => {
    expect(estimateMexicoDelivery('00999')).toBeNull();
    expect(estimateMexicoDelivery('1234')).toBeNull();
    expect(estimateMexicoDelivery(undefined)).toBeNull();
  });

  it('persists, loads, and clears valid postal codes via safeStorage', () => {
    expect(loadSavedDeliveryPostalCode()).toBe('');

    expect(saveDeliveryPostalCode('00001')).toBe(false);
    expect(window.localStorage.getItem(MEXICO_POSTAL_CODE_STORAGE_KEY)).toBeNull();

    expect(saveDeliveryPostalCode(' 06600 ')).toBe(true);
    expect(loadSavedDeliveryPostalCode()).toBe('06600');

    window.localStorage.setItem(MEXICO_POSTAL_CODE_STORAGE_KEY, 'invalid');
    expect(loadSavedDeliveryPostalCode()).toBe('');

    expect(saveDeliveryPostalCode('64000')).toBe(true);
    expect(clearSavedDeliveryPostalCode()).toBe(true);
    expect(loadSavedDeliveryPostalCode()).toBe('');

    expect(saveDeliveryPostalCode('44100')).toBe(true);
    expect(saveDeliveryPostalCode('')).toBe(true);
    expect(loadSavedDeliveryPostalCode()).toBe('');
  });
});
