import { downloadBlob, readExportTruncatedMeta } from './adminDownload';

describe('adminDownload utilities', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe('downloadBlob', () => {
    it('appends anchor to document.body, clicks, removes it, and revokes object URL asynchronously', () => {
      const originalCreateObjectURL = URL.createObjectURL;
      const originalRevokeObjectURL = URL.revokeObjectURL;
      const createObjectURLMock = jest.fn(() => 'blob:mock-export-url');
      const revokeObjectURLMock = jest.fn();
      URL.createObjectURL = createObjectURLMock;
      URL.revokeObjectURL = revokeObjectURLMock;

      let wasConnectedOnClick = false;
      let clickedHref = '';
      let clickedDownload = '';
      const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function clickImpl(this: HTMLAnchorElement) {
        wasConnectedOnClick = this.isConnected && this.parentNode === document.body;
        clickedHref = this.href;
        clickedDownload = this.download;
      });

      try {
        const blob = new Blob(['id,name\n1,Kibble'], { type: 'text/csv;charset=utf-8;' });
        downloadBlob(blob, 'orders-export.csv');

        expect(createObjectURLMock).toHaveBeenCalledWith(blob);
        expect(clickSpy).toHaveBeenCalledTimes(1);
        expect(wasConnectedOnClick).toBe(true);
        expect(clickedHref).toBe('blob:mock-export-url');
        expect(clickedDownload).toBe('orders-export.csv');
        expect(document.body.querySelector('a[download="orders-export.csv"]')).toBeNull();
        expect(revokeObjectURLMock).not.toHaveBeenCalled();

        jest.advanceTimersByTime(1000);
        expect(revokeObjectURLMock).toHaveBeenCalledWith('blob:mock-export-url');
      } finally {
        URL.createObjectURL = originalCreateObjectURL;
        URL.revokeObjectURL = originalRevokeObjectURL;
      }
    });

    it('guards URL.revokeObjectURL inside setTimeout when missing during test teardown', () => {
      const originalCreateObjectURL = URL.createObjectURL;
      const originalRevokeObjectURL = URL.revokeObjectURL;
      URL.createObjectURL = jest.fn(() => 'blob:mock-teardown-url');
      jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

      try {
        downloadBlob(new Blob(['a,b\n1,2'], { type: 'text/csv' }), 'teardown.csv');
        (URL as unknown as { revokeObjectURL?: unknown }).revokeObjectURL = undefined;
        expect(() => jest.advanceTimersByTime(1000)).not.toThrow();
      } finally {
        URL.createObjectURL = originalCreateObjectURL;
        URL.revokeObjectURL = originalRevokeObjectURL;
      }
    });
  });

  describe('readExportTruncatedMeta', () => {
    it('reads pre-parsed truncated and rowCount properties directly', () => {
      expect(readExportTruncatedMeta({
        truncated: true,
        rowCount: 5000,
        total: 12000,
        returned: 5000,
        limit: 5000,
      })).toEqual({
        truncated: true,
        rowCount: 5000,
        total: 12000,
        returned: 5000,
        limit: 5000,
      });
    });

    it('reads Axios 1.x AxiosHeaders via headers.get()', () => {
      const headerMap = new Map<string, string>([
        ['x-export-truncated', 'TRUE'],
        ['x-export-row-count', '2500'],
        ['x-export-total', '9100'],
        ['x-export-returned', '2500'],
        ['x-export-limit', '2500'],
      ]);
      const response = {
        headers: {
          get: (name: string) => headerMap.get(name.toLowerCase()),
        },
      };

      expect(readExportTruncatedMeta(response)).toEqual({
        truncated: true,
        rowCount: 2500,
        total: 9100,
        returned: 2500,
        limit: 2500,
      });
    });

    it('reads plain object headers case-insensitively', () => {
      const response = {
        headers: {
          'X-Export-Truncated': 'true',
          'X-Export-Row-Count': '1000',
          'X-Export-Total': '3400',
          'X-Export-Returned': '1000',
          'X-Export-Limit': '1000',
        },
      };

      expect(readExportTruncatedMeta(response)).toEqual({
        truncated: true,
        rowCount: 1000,
        total: 3400,
        returned: 1000,
        limit: 1000,
      });
    });

    it('returns safe null defaults when response or headers are missing or invalid', () => {
      expect(readExportTruncatedMeta(null)).toEqual({
        truncated: false,
        rowCount: null,
        total: null,
        returned: null,
        limit: null,
      });
      expect(readExportTruncatedMeta({
        headers: {
          'x-export-truncated': 'false',
          'x-export-row-count': 'not-a-number',
          'x-export-total': '-5',
        },
      })).toEqual({
        truncated: false,
        rowCount: null,
        total: null,
        returned: null,
        limit: null,
      });
    });
  });
});
