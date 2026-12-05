import { adminTableCell, isFormValidationError, resolveDateLocale } from './adminPageHelpers';

describe('adminPageHelpers', () => {
  describe('isFormValidationError', () => {
    it('returns true for Ant Design form validation errors with errorFields array', () => {
      expect(isFormValidationError({ errorFields: [{ name: ['code'], errors: ['Required'] }] })).toBe(true);
      expect(isFormValidationError({ errorFields: [] })).toBe(true);
    });

    it('returns false for non-validation errors and primitives', () => {
      expect(isFormValidationError(null)).toBe(false);
      expect(isFormValidationError(undefined)).toBe(false);
      expect(isFormValidationError('validation failed')).toBe(false);
      expect(isFormValidationError(new Error('Network error'))).toBe(false);
      expect(isFormValidationError({ errorFields: 'not-an-array' })).toBe(false);
      expect(isFormValidationError({ response: { status: 400 } })).toBe(false);
    });
  });

  describe('resolveDateLocale', () => {
    it('maps supported languages to commercial date locales', () => {
      expect(resolveDateLocale('zh')).toBe('zh-CN');
      expect(resolveDateLocale('es')).toBe('es-MX');
      expect(resolveDateLocale('en')).toBe('en-US');
      expect(resolveDateLocale('fr')).toBe('en-US');
    });
  });

  describe('adminTableCell', () => {
    it('returns mobile data-label attributes for responsive admin table cells', () => {
      expect(adminTableCell('Brand Name')).toEqual({ 'data-label': 'Brand Name' });
    });
  });
});
