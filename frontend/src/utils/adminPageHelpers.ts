export interface FormValidationError {
  errorFields: unknown[];
}

export const isFormValidationError = (err: unknown): err is FormValidationError => (
  Boolean(
    err
    && typeof err === 'object'
    && 'errorFields' in err
    && Array.isArray((err as { errorFields?: unknown }).errorFields),
  )
);

export const resolveDateLocale = (language: string): string => (
  language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US'
);

export const adminTableCell = (label: string): { 'data-label': string } => ({
  'data-label': label,
});
