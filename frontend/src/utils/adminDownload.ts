export interface ExportTruncatedMeta {
  truncated: boolean;
  rowCount: number | null;
  total: number | null;
  returned: number | null;
  limit: number | null;
}

const OBJECT_URL_REVOKE_DELAY_MS = 1000;

const readHeaderCaseInsensitive = (headers: unknown, headerName: string): string => {
  if (!headers || typeof headers !== 'object') return '';
  const targetLower = headerName.toLowerCase();
  const record = headers as Record<string, unknown> & { get?: (name: string) => unknown };
  if (typeof record.get === 'function') {
    const direct = record.get(headerName) ?? record.get(targetLower);
    if (direct !== undefined && direct !== null) {
      return String(direct).trim();
    }
  }
  for (const [key, value] of Object.entries(record)) {
    if (key.toLowerCase() === targetLower && value !== undefined && value !== null) {
      return String(value).trim();
    }
  }
  return '';
};

const parseOptionalNonNegativeInt = (raw: unknown): number | null => {
  if (raw === null || raw === undefined || raw === '') return null;
  const parsed = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.floor(parsed);
};

export const downloadBlob = (blob: Blob, filename: string): void => {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !document.body) {
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    if (link.parentNode) {
      link.parentNode.removeChild(link);
    }
    window.setTimeout(() => {
      if (typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(url);
      }
    }, OBJECT_URL_REVOKE_DELAY_MS);
  }
};

export const readExportTruncatedMeta = (res: unknown): ExportTruncatedMeta => {
  if (!res || typeof res !== 'object') {
    return {
      truncated: false,
      rowCount: null,
      total: null,
      returned: null,
      limit: null,
    };
  }
  const record = res as Record<string, unknown>;
  const headers = record.headers;

  const headerTruncated = readHeaderCaseInsensitive(headers, 'x-export-truncated').toLowerCase() === 'true';
  const truncated = typeof record.truncated === 'boolean' ? record.truncated : headerTruncated;

  const rowCount = parseOptionalNonNegativeInt(record.rowCount)
    ?? parseOptionalNonNegativeInt(readHeaderCaseInsensitive(headers, 'x-export-row-count'));
  const total = parseOptionalNonNegativeInt(record.total)
    ?? parseOptionalNonNegativeInt(readHeaderCaseInsensitive(headers, 'x-export-total'));
  const returned = parseOptionalNonNegativeInt(record.returned)
    ?? parseOptionalNonNegativeInt(readHeaderCaseInsensitive(headers, 'x-export-returned'));
  const limit = parseOptionalNonNegativeInt(record.limit)
    ?? parseOptionalNonNegativeInt(readHeaderCaseInsensitive(headers, 'x-export-limit'));

  return {
    truncated,
    rowCount,
    total,
    returned,
    limit,
  };
};
