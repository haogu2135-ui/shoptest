import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { adminApi } from '../api/admin';
import LogManagement from './LogManagement';

const mockMessageSuccess = jest.fn();
const mockMessageWarning = jest.fn();
const mockMessageError = jest.fn();

jest.mock('../api/admin', () => ({
  adminApi: {
    getLogManagementStatus: jest.fn(),
    getMyPermissions: jest.fn(),
    setDebugLogging: jest.fn(),
    downloadLogs: jest.fn(),
    previewLogs: jest.fn(),
  },
}));

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
}));

jest.mock('../components/ShopMessage', () => ({
  __esModule: true,
  default: {
    success: (...args: unknown[]) => mockMessageSuccess(...args),
    warning: (...args: unknown[]) => mockMessageWarning(...args),
    error: (...args: unknown[]) => mockMessageError(...args),
  },
}));

jest.mock('../i18n', () => {
  const en = require('../locales/en.json');
  const resolveKey = (key: string) => key.split('.').reduce<unknown>(
    (acc, part) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[part] : undefined),
    en,
  );
  const t = (key: string, params?: Record<string, string | number>) => {
    const template = resolveKey(key);
    if (typeof template !== 'string') return key;
    if (!params) return template;
    return template.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? ''));
  };
  return {
    useLanguage: () => ({ language: 'en', t }),
  };
});

describe('LogManagement inline log preview', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (adminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: ['logs', 'logs:download', 'logs:debug'] },
    });
    (adminApi.getLogManagementStatus as jest.Mock).mockResolvedValue({
      data: {
        loggerName: 'com.example.shop',
        effectiveLevel: 'INFO',
        configuredLevel: 'INFO',
        debugEnabled: false,
        logDirectory: '/var/log/shop',
        logFileName: 'shop.log',
        availableFiles: ['shop.log'],
      },
    });
  });

  it('loads inline preview lines, displays truncation notice, and copies preview output', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    (adminApi.previewLogs as jest.Mock).mockResolvedValueOnce({
      data: {
        start: '2026-12-01T00:00:00Z',
        end: '2026-12-01T01:00:00Z',
        level: 'ERROR',
        keyword: 'timeout',
        limit: 200,
        matchedLines: 250,
        truncated: true,
        lines: [
          '2026-12-01 00:12:00 ERROR OrderService - Payment timeout',
          '2026-12-01 00:13:00 ERROR RefundService - Gateway timeout',
        ],
      },
    });

    render(
      <MemoryRouter>
        <LogManagement />
      </MemoryRouter>,
    );

    const previewPanel = await screen.findByTestId('log-preview-panel');
    expect(within(previewPanel).getByText('No log lines matched the selected time range and filters.')).toBeInTheDocument();

    const previewButtons = screen.getAllByRole('button', { name: /Preview Logs/i });
    fireEvent.click(previewButtons[0]);

    await waitFor(() => {
      expect(adminApi.previewLogs).toHaveBeenCalledWith(
        expect.objectContaining({ limit: 200 }),
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });

    const viewer = await screen.findByTestId('log-preview-viewer');
    expect(viewer).toHaveTextContent('Payment timeout');
    expect(viewer).toHaveTextContent('Gateway timeout');
    expect(screen.getByText('Showing 250 matching line(s)')).toBeInTheDocument();
    expect(screen.getByText('Output truncated at 200 lines — narrow your filters or download the full log.')).toBeInTheDocument();

    const copyButton = screen.getByRole('button', { name: /Copy lines/i });
    fireEvent.click(copyButton);
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(
        '2026-12-01 00:12:00 ERROR OrderService - Payment timeout\n2026-12-01 00:13:00 ERROR RefundService - Gateway timeout',
      );
    });
    expect(mockMessageSuccess).toHaveBeenCalledWith('Preview lines copied to clipboard');
  });

  it('downloads logs via downloadBlob with deferred object URL revocation and recovers permissions on retry', async () => {
    (adminApi.getMyPermissions as jest.Mock)
      .mockRejectedValueOnce(new Error('Permissions temporarily unavailable'))
      .mockResolvedValueOnce({
        data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: ['logs', 'logs:download', 'logs:debug'] },
      });
    (adminApi.downloadLogs as jest.Mock).mockResolvedValueOnce({
      data: '2026-12-01 INFO boot ok\n',
    });

    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = jest.fn(() => 'blob:log-export');
    URL.revokeObjectURL = jest.fn();
    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    try {
      render(
        <MemoryRouter>
          <LogManagement />
        </MemoryRouter>,
      );

      expect(await screen.findByText('Could not verify admin permissions. Some actions are temporarily locked.')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Retry permissions' }));

      await waitFor(() => {
        expect(screen.queryByText('Could not verify admin permissions. Some actions are temporarily locked.')).not.toBeInTheDocument();
      });

      const downloadBtn = await screen.findByRole('button', { name: /Download logs: Logger name/i });
      fireEvent.click(downloadBtn);

      await waitFor(() => {
        expect(adminApi.downloadLogs).toHaveBeenCalledTimes(1);
        expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
        expect(mockMessageSuccess).toHaveBeenCalledWith('Log download started');
      });
      await waitFor(() => {
        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:log-export');
      }, { timeout: 2500 });
    } finally {
      clickSpy.mockRestore();
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
    }
  });
});
