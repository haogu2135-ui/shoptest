const mockGet = jest.fn();
const mockPost = jest.fn();
const mockPut = jest.fn();
const mockDelete = jest.fn();
const mockRequest = jest.fn();

type MockApiHeaders = Record<string, unknown> & {
  Accept?: unknown;
  Authorization?: unknown;
};

type MockApiRequestConfig = {
  url?: string;
  headers?: MockApiHeaders;
  _authRetry?: boolean;
  [key: string]: unknown;
};

type MockApiError = {
  response?: {
    status?: number;
    data?: unknown;
  };
  config?: MockApiRequestConfig;
  code?: string;
  message?: string;
  [key: string]: unknown;
};

type MockRequestInterceptor = (config: MockApiRequestConfig) => MockApiRequestConfig | Promise<MockApiRequestConfig>;
type MockResponseInterceptor = (response: unknown) => unknown;
type MockResponseErrorInterceptor = (error: MockApiError) => Promise<unknown>;

let mockRequestInterceptorFulfilled: MockRequestInterceptor | undefined;
let mockResponseInterceptorRejected: MockResponseErrorInterceptor | undefined;

export {};

const originalApiBaseUrl = process.env.REACT_APP_API_BASE_URL;
const originalSupportWebSocketUrl = process.env.REACT_APP_SUPPORT_WEBSOCKET_URL;
const originalLocalStorageDescriptor = Object.getOwnPropertyDescriptor(window, 'localStorage');

const restoreLocalStorage = () => {
  if (originalLocalStorageDescriptor) {
    Object.defineProperty(window, 'localStorage', originalLocalStorageDescriptor);
  }
};

const clearLocalStorage = () => {
  try {
    window.localStorage.clear();
  } catch (error) {
    void error;
  }
};

const base64UrlEncode = (value: string) => window.btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');

const createJwt = (expiresAtSeconds: number) => [
  base64UrlEncode(JSON.stringify({ alg: 'none', typ: 'JWT' })),
  base64UrlEncode(JSON.stringify({ exp: expiresAtSeconds })),
  'signature',
].join('.');

const readApiSource = (fileName?: string) => {
  const fs = require('fs') as typeof import('fs');
  const path = require('path') as typeof import('path');
  if (fileName) {
    return fs.readFileSync(path.join(__dirname, fileName), 'utf8');
  }
  return ['core.ts', 'storefront.ts', 'admin.ts', 'index.ts']
    .map((name) => fs.readFileSync(path.join(__dirname, name), 'utf8'))
    .join('\n');
};

jest.mock('axios', () => ({
  __esModule: true,
  default: {
    create: jest.fn((config?: { baseURL?: string }) => ({
      get: mockGet,
      post: mockPost,
      put: mockPut,
      delete: mockDelete,
      request: mockRequest,
      defaults: { baseURL: config?.baseURL || 'https://api.example.com' },
      interceptors: {
        request: {
          use: jest.fn((fulfilled: MockRequestInterceptor) => {
            mockRequestInterceptorFulfilled = fulfilled;
          }),
        },
        response: {
          use: jest.fn((_fulfilled: MockResponseInterceptor, rejected: MockResponseErrorInterceptor) => {
            mockResponseInterceptorRejected = rejected;
          }),
        },
      },
    })),
  },
}));

describe('api parameter normalization', () => {
  beforeAll(() => {
    process.env.REACT_APP_API_BASE_URL = 'https://api.example.com';
  });

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.REACT_APP_API_BASE_URL = 'https://api.example.com';
    delete process.env.REACT_APP_SUPPORT_WEBSOCKET_URL;
    delete window.__SHOP_RUNTIME_CONFIG__;
    restoreLocalStorage();
    clearLocalStorage();
    mockRequestInterceptorFulfilled = undefined;
    mockResponseInterceptorRejected = undefined;
    mockGet.mockResolvedValue({ data: [] });
    mockPost.mockResolvedValue({ data: {} });
    mockPut.mockResolvedValue({ data: {} });
    mockDelete.mockResolvedValue({ data: {} });
    mockRequest.mockResolvedValue({ data: {} });
  });

  afterAll(() => {
    if (originalApiBaseUrl === undefined) {
      delete process.env.REACT_APP_API_BASE_URL;
    } else {
      process.env.REACT_APP_API_BASE_URL = originalApiBaseUrl;
    }
    if (originalSupportWebSocketUrl === undefined) {
      delete process.env.REACT_APP_SUPPORT_WEBSOCKET_URL;
    } else {
      process.env.REACT_APP_SUPPORT_WEBSOCKET_URL = originalSupportWebSocketUrl;
    }
    restoreLocalStorage();
  });

  it('builds support websocket URLs and ticket subprotocols', () => {
    const { supportApi, supportWebSocketProtocols, supportWebSocketUrl } = require('./index');

    expect(supportWebSocketUrl()).toBe('wss://api.example.com/ws/support');
    expect(supportWebSocketProtocols('  ws-ticket-1  ')).toEqual(['support.v1', 'ticket.ws-ticket-1']);
    expect(() => supportWebSocketProtocols('   ')).toThrow('Support websocket ticket is required');
    supportApi.createWebSocketTicket();
    expect(mockPost.mock.calls[0][0]).toBe('/support/websocket-ticket');
    expect(readApiSource()).toContain('ticket.${normalizedTicket}');
    expect(readApiSource()).not.toContain('auth.${encodedToken}');
  });

  it('keeps support websocket on the same-origin ws proxy when API uses the /api proxy', () => {
    jest.resetModules();
    process.env.REACT_APP_API_BASE_URL = '/api';
    delete window.__SHOP_RUNTIME_CONFIG__;

    const { supportWebSocketUrl } = require('./index');

    expect(supportWebSocketUrl()).toBe('ws://localhost/ws/support');
  });

  it('uses explicit runtime support websocket endpoint when provided', () => {
    jest.resetModules();
    process.env.REACT_APP_API_BASE_URL = '/api';
    window.__SHOP_RUNTIME_CONFIG__ = {
      supportWebSocketUrl: 'wss://support.example.com/ws/support/',
    };

    const { supportWebSocketUrl } = require('./index');

    expect(supportWebSocketUrl()).toBe('wss://support.example.com/ws/support');
  });

  it('normalizes email login payloads before sending', async () => {
    const { userApi } = require('./index');

    await userApi.login('  USER\u0000  Name  ', ' secret ');
    await userApi.sendEmailLoginCode('  USER@Example.COM  ');
    await userApi.emailLogin('  USER@Example.COM  ', ' 12a34 567 ');
    await userApi.logout('  refresh-token\n ');
    await userApi.forgotPassword({
      login: '  USER\u0000  Name  ',
      email: '  USER@Example.COM  ',
      code: ' 12a34 567 ',
      newPassword: ' new password ',
    });

    expect(mockPost.mock.calls[0]).toEqual([
      '/auth/login',
      { username: 'USERName', password: ' secret ' },
      expect.objectContaining({ skipAuthHeader: true, skipAuthRedirect: true }),
    ]);
    expect(mockPost.mock.calls[1]).toEqual([
      '/auth/email-code',
      { email: 'user@example.com' },
      expect.objectContaining({ skipAuthHeader: true, skipAuthRedirect: true }),
    ]);
    expect(mockPost.mock.calls[2]).toEqual([
      '/auth/email-login',
      { email: 'user@example.com', code: '123456' },
      expect.objectContaining({ skipAuthHeader: true, skipAuthRedirect: true }),
    ]);
    expect(mockPost.mock.calls[3]).toEqual([
      '/auth/logout',
      { refreshToken: 'refresh-token' },
    ]);
    expect(mockPost.mock.calls[4]).toEqual([
      '/auth/forgot-password',
      {
        login: 'USERName',
        email: 'user@example.com',
        code: '123456',
        newPassword: ' new password ',
      },
      expect.objectContaining({ skipAuthHeader: true, skipAuthRedirect: true }),
    ]);
  });

  it('rejects overlong password payloads before sending auth requests', () => {
    const { userApi } = require('./index');
    const overlongPassword = 'A'.repeat(129);

    expect(() => userApi.register({ username: 'mia', email: 'mia@example.com', password: overlongPassword })).toThrow('Password is too long');
    expect(() => userApi.login('mia', overlongPassword)).toThrow('Password is too long');
    expect(() => userApi.forgotPassword({
      login: 'mia',
      email: 'mia@example.com',
      code: '123456',
      newPassword: overlongPassword,
    })).toThrow('New password is too long');
    expect(() => userApi.updatePassword(overlongPassword, 'StrongPass123')).toThrow('Current password is too long');
    expect(() => userApi.updatePassword('Oldpass123', overlongPassword)).toThrow('New password is too long');

    expect(mockPost).not.toHaveBeenCalled();
    expect(mockPut).not.toHaveBeenCalled();
  });

  it('normalizes malformed numeric limits, text lengths, and reversed price ranges', () => {
    const {
      normalizePositiveIntList,
      normalizeNonNegativeIntParam,
      normalizeNonNegativeNumberParam,
      normalizeBoundedPositiveInt,
      normalizeTextParam,
      normalizePriceRange,
    } = require('./index');

    expect(normalizePositiveIntList(null as unknown as unknown[], -1)).toEqual([]);
    expect(normalizePositiveIntList([1, 2, 3], Number.NaN)).toEqual([1, 2, 3]);
    expect(normalizeNonNegativeIntParam(Number.NaN, -4, -2)).toBe(0);
    expect(normalizeNonNegativeNumberParam(Number.NaN, -4, -2)).toBe(0);
    expect(normalizeBoundedPositiveInt(Number.NaN, -4, -2)).toBe(1);
    expect(normalizeTextParam('safe value', Number.NaN)).toBe('safe value');
    expect(normalizePriceRange(90, 10)).toEqual({ minPrice: 10, maxPrice: 90 });
  });

  it('keeps question and tracking bypass reads out of their caches', async () => {
    jest.resetModules();
    mockGet.mockResolvedValueOnce({ data: [{ id: 1 }] }).mockResolvedValueOnce({ data: [{ id: 2 }] });
    mockPost.mockResolvedValue({ data: { status: 'IN_TRANSIT' } });
    const { questionApi, orderApi } = require('./index');

    await questionApi.getByProduct(901);
    await questionApi.getByProduct(901, { bypassCache: true });
    await questionApi.getByProduct(901);
    await orderApi.track('SO-CACHE-901', 'cache901@example.com');
    await orderApi.track('SO-CACHE-901', 'cache901@example.com', { bypassCache: true });
    await orderApi.track('SO-CACHE-901', 'cache901@example.com');

    expect(mockGet).toHaveBeenCalledTimes(2);
    expect(mockPost).toHaveBeenCalledTimes(2);
  });

  it('passes category, brand, and question lifecycle signals to requests', async () => {
    jest.resetModules();
    const controller = new AbortController();
    mockGet.mockResolvedValue({ data: [] });
    mockPost.mockResolvedValue({ data: {} });
    const { categoryApi, brandApi, questionApi } = require('./index');

    await categoryApi.getChildren(42, { signal: controller.signal });
    await categoryApi.getById(42, { signal: controller.signal });
    await brandApi.getAll({ activeOnly: false }, { signal: controller.signal });
    await questionApi.ask(42, 'Can it be washed?', { signal: controller.signal });

    expect(mockGet.mock.calls[0][1].signal).toBeUndefined();
    expect(mockGet.mock.calls[1][1].signal).toBe(controller.signal);
    expect(mockGet.mock.calls[2][1]).toEqual(expect.objectContaining({
      params: { activeOnly: false },
    }));
    expect(mockGet.mock.calls[2][1].signal).toBeUndefined();
    expect(mockPost.mock.calls[0][2].signal).toBe(controller.signal);
  });

  it('normalizes admin list envelopes and preserves explicit false filters', async () => {
    jest.resetModules();
    mockGet
      .mockResolvedValueOnce({ data: { items: [{ id: 1 }] } })
      .mockResolvedValueOnce({ data: { data: [{ id: 2 }] } })
      .mockResolvedValueOnce({ data: { records: [{ id: 3 }] } });
    const { adminApi } = require('./admin');

    await expect(adminApi.getBrands({ activeOnly: false })).resolves.toMatchObject({ data: [{ id: 1 }] });
    await expect(adminApi.getAlerts({ status: ' open ', limit: 9999 })).resolves.toMatchObject({ data: [{ id: 2 }] });
    await expect(adminApi.getIpBlacklist({ status: ' blocked ' })).resolves.toMatchObject({ data: [{ id: 3 }] });

    expect(mockGet.mock.calls[0][1].params).toEqual({ activeOnly: false, limit: 500 });
    expect(mockGet.mock.calls[1][1].params).toEqual({
      status: 'OPEN', severity: undefined, category: undefined, limit: 500,
    });
  });

  it('keeps module-level API caches bounded and TTL-based', () => {
    const source = readApiSource();
    const cacheSource = readApiSource('cache.ts');

    expect(cacheSource).toContain('export const MAX_API_CACHE_ENTRIES = 80;');
    expect(cacheSource).toContain('export const MAX_API_REQUEST_ENTRIES = 80;');
    expect(cacheSource).toContain('export const setTimedCacheEntry');
    expect(cacheSource).toContain('entry.expiresAt <= now');
    expect(cacheSource).toContain('trimMapToSize(map, MAX_API_CACHE_ENTRIES)');
    expect(cacheSource).toContain('export const setBoundedMapEntry');
    expect(cacheSource).toContain('trimMapToSize(map, maxEntries)');
    expect(cacheSource).toContain('if (requests.get(cacheKey) === request) requests.delete(cacheKey);');
    expect(cacheSource).toContain('const shouldTrackRequest = !options?.bypassCache;');
    expect(cacheSource).toContain('if (shouldTrackRequest) setBoundedMapEntry(requests, cacheKey, request);');
    expect(source).toContain('PRODUCT_DETAIL_CACHE_MS = 30_000');
    expect(source).toContain('PERSONALIZED_RECOMMENDATION_CACHE_MS = 45_000');
    expect(source).toContain('ADMIN_ORDER_CACHE_MS = 15_000');
    expect(source).toContain('setTimedCacheEntry(productDetailCache');
    expect(source).toContain('setTimedCacheEntry(personalizedRecommendationCache');
    expect(source).toContain('cachedGet(\n            adminOrderCache,\n            adminOrderRequests,');
    expect(source).toContain('cachedTypedGet(productDetailCache, productDetailRequests');
    expect(source).toContain('setBoundedMapEntry(orderTrackRequests');
  });

  it('reuses typed cache requests when callers pass abort signals', async () => {
    const { cachedTypedGet, setTimedCacheEntry } = require('./cache');
    const cache = new Map<string, { expiresAt: number; response: { data: { ok: boolean } } }>();
    const requests = new Map<string, Promise<{ data: { ok: boolean } }>>();
    const response = { data: { ok: true } };
    let resolveLoader: ((value: { data: { ok: boolean } }) => void) | undefined;
    const loader = jest.fn(() => new Promise<{ data: { ok: boolean } }>((resolve) => {
      resolveLoader = resolve;
    }).then((loadedResponse) => {
      setTimedCacheEntry(cache, 'product:42', {
        response: loadedResponse,
        expiresAt: Date.now() + 1_000,
      });
      return loadedResponse;
    }));
    const firstController = new AbortController();
    const secondController = new AbortController();

    const first = cachedTypedGet(cache, requests, 'product:42', loader, { signal: firstController.signal });
    const second = cachedTypedGet(cache, requests, 'product:42', loader, { signal: secondController.signal });

    expect(loader).toHaveBeenCalledTimes(1);
    resolveLoader!(response);
    await expect(Promise.all([first, second])).resolves.toEqual([response, response]);
    await expect(cachedTypedGet(cache, requests, 'product:42', loader, {
      signal: new AbortController().signal,
    })).resolves.toBe(response);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('keeps product API normalization free of broad any casts', () => {
    const source = readApiSource();
    const typesSource = readApiSource('../types.ts');
    const adminProductPageSource = typesSource.slice(
      typesSource.indexOf('export interface AdminProductPage'),
      typesSource.indexOf('export interface ProductPublic'),
    );
    const publicProductPageSource = typesSource.slice(
      typesSource.indexOf('export interface ProductPublicPage'),
      typesSource.indexOf('export interface ProductBundleConfig'),
    );

    expect(source).toContain('const isRecord = (value: unknown): value is Record<string, unknown>');
    expect(source).toContain('const productDetailResponseFromList = (');
    expect(source).toContain('): AxiosResponse<ProductPublic> => ({');
    expect(source).toContain('response: productDetailResponseFromList(response, product),');
    expect(source).not.toContain('as unknown as AxiosResponse<ProductPublic>');
    expect(source).not.toMatch(/\bany\b/);
    expect(adminProductPageSource).toContain('totalElements?: number;');
    expect(publicProductPageSource).toContain('totalElements?: number;');
  });

  it('refreshes the auth session and retries the original request after a 401', async () => {
    jest.resetModules();
    window.localStorage.setItem('refreshToken', 'refresh-old');
    mockPost.mockResolvedValueOnce({
      data: {
        token: 'access-new',
        refreshToken: 'refresh-new',
        id: 7,
        username: 'mia',
        role: 'ADMIN',
        roleCode: 'SUPER_ADMIN',
      },
    });
    mockRequest.mockResolvedValueOnce({ data: { ok: true } });

    require('./index');

    const originalRequest = { url: '/users/profile', headers: { Accept: 'application/json' } };
    const response = await mockResponseInterceptorRejected!({
      response: { status: 401 },
      config: originalRequest,
    });

    expect(response).toEqual({ data: { ok: true } });
    expect(mockPost).toHaveBeenCalledWith(
      '/auth/refresh',
      { refreshToken: 'refresh-old' },
      expect.objectContaining({ skipAuthRefresh: true }),
    );
    expect(mockRequest).toHaveBeenCalledWith(expect.objectContaining({
      url: '/users/profile',
      _authRetry: true,
      headers: expect.objectContaining({
        Accept: 'application/json',
        Authorization: 'Bearer access-new',
      }),
    }));
    expect(window.localStorage.getItem('token')).toBe('access-new');
    expect(window.localStorage.getItem('refreshToken')).toBe('refresh-new');
    expect(window.localStorage.getItem('userId')).toBe('7');
    expect(window.localStorage.getItem('username')).toBe('mia');
    expect(window.localStorage.getItem('email')).toBeNull();
    expect(window.localStorage.getItem('phone')).toBeNull();
    expect(window.localStorage.getItem('role')).toBe('SUPER_ADMIN');
  });

  it('does not treat contact details as part of the auth session response contract', () => {
    const source = readApiSource();
    const authSessionType = source.slice(
      source.indexOf('type AuthSessionResponse = {'),
      source.indexOf('type AuthRetryConfig ='),
    );
    const persistSession = source.slice(
      source.indexOf('export const persistAuthSession = (data: AuthSessionResponse) => {'),
      source.indexOf('const refreshAuthToken = () =>'),
    );

    expect(authSessionType).not.toContain('email?:');
    expect(authSessionType).not.toContain('phone?:');
    expect(persistSession).not.toContain('data.email');
    expect(persistSession).not.toContain('data.phone');
    expect(persistSession).not.toContain("setStoredItem('email'");
    expect(persistSession).not.toContain("setStoredItem('phone'");
  });

  it('retries token refresh once after a transient network failure', async () => {
    const immediateTimer = window.setTimeout(() => undefined, 0);
    window.clearTimeout(immediateTimer);
    const setTimeoutSpy = jest.spyOn(window, 'setTimeout').mockImplementation(((handler: TimerHandler, _timeout?: number, ...args: any[]) => {
      if (typeof handler === 'function') {
        handler(...args);
      }
      return immediateTimer;
    }) as any);
    try {
      jest.resetModules();
      window.localStorage.setItem('refreshToken', 'refresh-old');
      mockPost
        .mockRejectedValueOnce({ code: 'ERR_NETWORK', message: 'Network Error' })
        .mockResolvedValueOnce({
          data: {
            token: 'access-after-retry',
            refreshToken: 'refresh-after-retry',
            id: 7,
            username: 'mia',
            role: 'USER',
          },
        });
      mockRequest.mockResolvedValueOnce({ data: { ok: true } });

      require('./index');

      const originalRequest = { url: '/users/profile', headers: {} };
      const responsePromise = mockResponseInterceptorRejected!({
        response: { status: 401 },
        config: originalRequest,
      });

      await Promise.resolve();
      expect(mockPost).toHaveBeenCalledTimes(1);
      await Promise.resolve();
      await Promise.resolve();

      await expect(responsePromise).resolves.toEqual({ data: { ok: true } });
      expect(mockPost).toHaveBeenCalledTimes(2);
      expect(mockPost.mock.calls.map((call) => call[0])).toEqual(['/auth/refresh', '/auth/refresh']);
      expect(mockRequest).toHaveBeenCalledWith(expect.objectContaining({
        url: '/users/profile',
        headers: expect.objectContaining({
          Authorization: 'Bearer access-after-retry',
        }),
      }));
      expect(window.localStorage.getItem('token')).toBe('access-after-retry');
      expect(window.localStorage.getItem('refreshToken')).toBe('refresh-after-retry');
    } finally {
      setTimeoutSpy.mockRestore();
    }
  });

  it('does not retry token refresh when the refresh token is rejected', async () => {
    jest.resetModules();
    window.history.pushState({}, '', '/login');
    window.localStorage.setItem('token', 'access-old');
    window.localStorage.setItem('refreshToken', 'refresh-old');
    mockPost.mockRejectedValueOnce({
      response: { status: 401, data: { message: 'refresh expired' } },
    });

    require('./index');

    const error = {
      response: { status: 401 },
      config: { url: '/users/profile', headers: {} },
    };

    await expect(mockResponseInterceptorRejected!(error)).rejects.toBe(error);

    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockRequest).not.toHaveBeenCalled();
    expect(window.localStorage.getItem('token')).toBeNull();
    expect(window.localStorage.getItem('refreshToken')).toBeNull();
  });

  it('refreshes an expiring JWT before attaching the authorization header', async () => {
    jest.resetModules();
    window.localStorage.setItem('token', createJwt(Math.floor(Date.now() / 1000) + 5));
    window.localStorage.setItem('refreshToken', 'refresh-before-request');
    mockPost.mockResolvedValueOnce({
      data: {
        token: 'access-refreshed',
        refreshToken: 'refresh-refreshed',
        id: 8,
        username: 'sol',
        role: 'USER',
      },
    });

    require('./index');

    const config = await mockRequestInterceptorFulfilled!({ url: '/cart', headers: {} });

    expect(mockPost).toHaveBeenCalledWith(
      '/auth/refresh',
      { refreshToken: 'refresh-before-request' },
      expect.objectContaining({ skipAuthRefresh: true, skipAuthHeader: true }),
    );
    expect(config.headers).toEqual(expect.objectContaining({
      Authorization: 'Bearer access-refreshed',
    }));
    expect(window.localStorage.getItem('token')).toBe('access-refreshed');
    expect(window.localStorage.getItem('refreshToken')).toBe('refresh-refreshed');
  });

  it('does not attach an expired JWT when refresh fails before a request', async () => {
    jest.resetModules();
    window.localStorage.setItem('token', createJwt(Math.floor(Date.now() / 1000) - 60));
    window.localStorage.setItem('refreshToken', 'refresh-before-request');
    mockPost.mockRejectedValueOnce(new Error('refresh unavailable'));

    require('./index');

    const config = await mockRequestInterceptorFulfilled!({ url: '/cart', headers: {} });

    expect(mockPost).toHaveBeenCalledWith(
      '/auth/refresh',
      { refreshToken: 'refresh-before-request' },
      expect.objectContaining({ skipAuthRefresh: true, skipAuthHeader: true }),
    );
    expect(config.headers?.Authorization).toBeUndefined();
  });

  it('updates Accept-Language from the current shop-language for storefront locales', async () => {
    const cases: Array<[string | null, string]> = [
      ['zh', 'zh-CN'],
      ['es', 'es-MX'],
      ['en', 'en-US'],
      [null, 'en-US'],
      ['fr', 'en-US'],
    ];
    jest.resetModules();
    mockRequestInterceptorFulfilled = undefined;
    clearLocalStorage();
    require('./index');

    for (const [language, expected] of cases) {
      clearLocalStorage();
      if (language) {
        window.localStorage.setItem('shop-language', language);
      }
      expect(window.localStorage.getItem('shop-language')).toBe(language);

      const config = await mockRequestInterceptorFulfilled!({ url: '/orders', headers: { Accept: 'application/json' } });
      expect(config.headers).toEqual(expect.objectContaining({
        Accept: 'application/json',
        'Accept-Language': expected,
      }));
    }
  });

  it('keeps Accept-Language wiring in the request interceptor source contract', () => {
    const source = readApiSource();
    expect(source).toContain("const SHOP_LANGUAGE_STORAGE_KEY = 'shop-language'");
    expect(source).toContain('const resolveAcceptLanguageHeader');
    expect(source).toContain('const applyAcceptLanguageHeader');
    expect(source).toContain("setHeader.call(headers, 'Accept-Language', acceptLanguage)");
    expect(source).toContain("'Accept-Language': acceptLanguage");
    expect(source).toContain('applyAcceptLanguageHeader(authConfig)');
    expect(source).toContain("return 'zh-CN'");
    expect(source).toContain("return 'es-MX'");
    expect(source).toContain("return 'en-US'");
  });

  it('clears auth storage when a 401 cannot be refreshed', async () => {
    jest.resetModules();
    window.history.pushState({}, '', '/profile?tab=orders#latest');
    window.localStorage.setItem('token', 'access-old');
    window.localStorage.setItem('refreshToken', 'refresh-old');
    window.localStorage.setItem('userId', '7');
    window.localStorage.setItem('email', 'buyer@example.com');
    window.localStorage.setItem('phone', '5550100');
    window.localStorage.setItem('shop-product-view-preferences', JSON.stringify({
      categories: { food: 2 },
      brands: { Acme: 1 },
      tags: { puppy: 1 },
      recent: [5],
      recentEntries: [{ productId: 5, viewedAt: 1 }],
    }));
    window.localStorage.setItem('shop-product-compare', JSON.stringify([5]));
    window.localStorage.setItem('shop-stock-alerts', JSON.stringify([
      { productId: 5, productName: 'Harness', createdAt: '2026-01-01T00:00:00.000Z' },
    ]));
    window.localStorage.setItem('shop-save-for-later', JSON.stringify([
      { id: 10, productId: 5, quantity: 1, productName: 'Harness', price: 12, savedAt: 1 },
    ]));
    window.localStorage.setItem('shop-guest-support-context', JSON.stringify({
      orderNo: 'ORD-1',
      email: 'buyer@example.com',
      savedAt: Date.now(),
    }));
    window.localStorage.setItem('shop-pet-gallery-local-likes', JSON.stringify([3]));
    window.localStorage.setItem('shop-guest-cart', JSON.stringify([{ productId: 99, quantity: 1 }]));
    window.sessionStorage.setItem('checkoutCartItemIds:auth:7', JSON.stringify([22]));
    window.sessionStorage.setItem('checkoutPaymentMethod', 'OXXO');
    window.sessionStorage.setItem('checkoutGuestDraft', JSON.stringify({ email: 'buyer@example.com' }));
    mockPost.mockRejectedValueOnce(new Error('refresh expired'));
    const popstateListener = jest.fn();
    const authRedirectListener = jest.fn();
    window.addEventListener('popstate', popstateListener);
    window.addEventListener('shop:auth-redirect', authRedirectListener);

    try {
      require('./index');

      const error = {
        response: { status: 401 },
        config: { url: '/users/profile', headers: {} },
      };

      await expect(mockResponseInterceptorRejected!(error)).rejects.toBe(error);

      expect(mockPost).toHaveBeenCalledWith(
        '/auth/refresh',
        { refreshToken: 'refresh-old' },
        expect.objectContaining({ skipAuthRefresh: true }),
      );
      expect(mockRequest).not.toHaveBeenCalled();
      expect(window.location.pathname).toBe('/login');
      expect(window.location.search).toBe('?redirect=%2Fprofile%3Ftab%3Dorders%23latest');
      expect(popstateListener).toHaveBeenCalledTimes(1);
      expect(authRedirectListener).toHaveBeenCalledTimes(1);
      expect((authRedirectListener.mock.calls[0][0] as CustomEvent).detail).toEqual({
        to: '/login?redirect=%2Fprofile%3Ftab%3Dorders%23latest',
      });
      expect(window.localStorage.getItem('token')).toBeNull();
      expect(window.localStorage.getItem('refreshToken')).toBeNull();
      expect(window.localStorage.getItem('userId')).toBeNull();
      expect(window.localStorage.getItem('email')).toBeNull();
      expect(window.localStorage.getItem('phone')).toBeNull();
      expect(JSON.parse(window.localStorage.getItem('shop-product-view-preferences') || '{}')).toMatchObject({
        categories: {},
        brands: {},
        tags: {},
        recent: [],
        recentEntries: [],
      });
      expect(window.localStorage.getItem('shop-product-compare')).toBe('[]');
      expect(window.localStorage.getItem('shop-stock-alerts')).toBe('[]');
      expect(window.localStorage.getItem('shop-save-for-later')).toBe('[]');
      expect(window.localStorage.getItem('shop-guest-support-context')).toBeNull();
      expect(window.localStorage.getItem('shop-pet-gallery-local-likes')).toBeNull();
      expect(window.localStorage.getItem('shop-guest-cart')).toBe(JSON.stringify([{ productId: 99, quantity: 1 }]));
      expect(window.sessionStorage.getItem('checkoutCartItemIds:auth:7')).toBeNull();
      expect(window.sessionStorage.getItem('checkoutPaymentMethod')).toBeNull();
      expect(window.sessionStorage.getItem('checkoutGuestDraft')).toBeNull();
    } finally {
      window.removeEventListener('popstate', popstateListener);
      window.removeEventListener('shop:auth-redirect', authRedirectListener);
    }
  });

  it('clears stale auth credentials without clearing local browsing state', () => {
    jest.resetModules();
    window.localStorage.setItem('token', 'access-old');
    window.localStorage.setItem('refreshToken', 'refresh-old');
    window.localStorage.setItem('userId', '7');
    window.localStorage.setItem('email', 'buyer@example.com');
    window.localStorage.setItem('role', 'USER');
    window.localStorage.setItem('adminDefaultPath', '/admin/dashboard');
    const viewPreferences = JSON.stringify({
      categories: { food: 2 },
      brands: { Acme: 1 },
      tags: { puppy: 1 },
      recent: [5],
      recentEntries: [{ productId: 5, viewedAt: 1 }],
    });
    const compareProducts = JSON.stringify([5]);
    const stockAlerts = JSON.stringify([
      { productId: 5, productName: 'Harness', createdAt: '2026-01-01T00:00:00.000Z' },
    ]);
    const savedForLater = JSON.stringify([
      { id: 10, productId: 5, quantity: 1, productName: 'Harness', price: 12, savedAt: 1 },
    ]);
    window.localStorage.setItem('shop-product-view-preferences', viewPreferences);
    window.localStorage.setItem('shop-product-compare', compareProducts);
    window.localStorage.setItem('shop-stock-alerts', stockAlerts);
    window.localStorage.setItem('shop-save-for-later', savedForLater);
    window.sessionStorage.setItem('checkoutGuestDraft', JSON.stringify({ email: 'buyer@example.com' }));
    const authSessionChangedListener = jest.fn();
    window.addEventListener('auth-session-changed', authSessionChangedListener);

    try {
      const { clearStoredAuthCredentials } = require('./index');

      clearStoredAuthCredentials();

      expect(window.localStorage.getItem('token')).toBeNull();
      expect(window.localStorage.getItem('refreshToken')).toBeNull();
      expect(window.localStorage.getItem('userId')).toBeNull();
      expect(window.localStorage.getItem('email')).toBeNull();
      expect(window.localStorage.getItem('role')).toBeNull();
      expect(window.localStorage.getItem('adminDefaultPath')).toBeNull();
      expect(window.localStorage.getItem('shop-product-view-preferences')).toBe(viewPreferences);
      expect(window.localStorage.getItem('shop-product-compare')).toBe(compareProducts);
      expect(window.localStorage.getItem('shop-stock-alerts')).toBe(stockAlerts);
      expect(window.localStorage.getItem('shop-save-for-later')).toBe(savedForLater);
      expect(window.sessionStorage.getItem('checkoutGuestDraft')).toBe(JSON.stringify({ email: 'buyer@example.com' }));
      expect(authSessionChangedListener).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('auth-session-changed', authSessionChangedListener);
    }
  });

  it('keeps auth interceptor login redirects inside the SPA', () => {
    const source = readApiSource();
    const redirectBlock = source.slice(source.indexOf('const redirectToLogin = () => {'), source.indexOf('export const persistAuthSession'));

    expect(redirectBlock).toContain('window.history.replaceState');
    expect(redirectBlock).toContain("window.dispatchEvent(new PopStateEvent('popstate'");
    expect(redirectBlock).toContain("dispatchDomEvent('shop:auth-redirect'");
    expect(redirectBlock).not.toContain('window.location.href');
  });

  it('deduplicates concurrent profile requests while preserving startup auth options', async () => {
    jest.resetModules();
    const profileResponse = { data: { id: 7, username: 'mia' } };
    let resolveProfile: (value: typeof profileResponse) => void = () => undefined;
    mockGet.mockReturnValueOnce(new Promise((resolve) => {
      resolveProfile = resolve;
    }));

    const { userApi } = require('./index');

    const firstProfile = userApi.getProfile({ skipAuthRedirect: true });
    const secondProfile = userApi.getProfile({ skipAuthRedirect: true });

    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(mockGet.mock.calls[0]).toEqual([
      '/users/profile',
      expect.objectContaining({ skipAuthRedirect: true }),
    ]);

    resolveProfile(profileResponse);

    await expect(firstProfile).resolves.toBe(profileResponse);
    await expect(secondProfile).resolves.toBe(profileResponse);

    mockGet.mockResolvedValueOnce({ data: { id: 8, username: 'sol' } });
    await userApi.getProfile({ skipAuthRedirect: true });

    expect(mockGet).toHaveBeenCalledTimes(2);
  });

  it('passes abort signals through uncached admin permission checks and caches signal-bearing calls', async () => {
    jest.resetModules();
    const firstController = new AbortController();
    const secondController = new AbortController();
    const thirdController = new AbortController();
    mockGet
      .mockResolvedValueOnce({ data: { permissions: ['dashboard'] } })
      .mockResolvedValueOnce({ data: { permissions: ['orders'] } });

    const { adminApi } = require('./admin');

    await adminApi.getMyPermissions({ bypassCache: true, signal: firstController.signal });
    const cachedFirst = await adminApi.getMyPermissions({ signal: secondController.signal });
    const cachedSecond = await adminApi.getMyPermissions({ signal: thirdController.signal });

    expect(mockGet).toHaveBeenCalledTimes(2);
    expect(mockGet.mock.calls[0]).toEqual([
      '/admin/me/permissions',
      expect.objectContaining({ signal: firstController.signal }),
    ]);
    expect(mockGet.mock.calls[1][0]).toBe('/admin/me/permissions');
    expect(mockGet.mock.calls[1][1]?.signal).toBeUndefined();
    expect(cachedFirst.data.permissions).toEqual(['orders']);
    expect(cachedSecond.data.permissions).toEqual(['orders']);
  });

  it('sends only normalized contact fields when updating a profile', async () => {
    const { userApi } = require('./index');

    await userApi.updateProfile({
      email: '  USER@Example.COM  ',
      phone: '  555\t0100  ext-too-long  ',
      emailCode: ' 12a34 567 ',
      role: 'ADMIN',
      status: 'BANNED',
    });

    expect(mockPut.mock.calls[0]).toEqual([
      '/users/profile',
      {
        email: 'user@example.com',
        phone: '5550100',
        emailCode: '123456',
      },
    ]);
  });

  it('keeps cached API helpers usable when browser storage is unavailable', async () => {
    const originalStorage = window.localStorage;
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: jest.fn(() => {
          throw new Error('storage unavailable');
        }),
        removeItem: jest.fn(() => {
          throw new Error('storage unavailable');
        }),
      },
    });

    try {
      const { productApi, notificationApi, petProfileApi } = require('./index');

      await productApi.getPersonalizedRecommendations();
      await notificationApi.getByUser();
      await notificationApi.getUnreadCount();
      await petProfileApi.getMine();

      expect(mockGet.mock.calls.map((call) => call[0])).toEqual([
        '/products/personalized-recommendations',
        '/notifications/me',
        '/notifications/me/unread-count',
        '/pet-profiles',
      ]);
      expect(mockGet.mock.calls[1][1]).toEqual({ params: { page: 1, size: 50 } });
    } finally {
      Object.defineProperty(window, 'localStorage', {
        configurable: true,
        value: originalStorage,
      });
    }
  });

  it('filters product id lists to safe positive integers', async () => {
    const { productApi } = require('./index');
    mockGet.mockResolvedValueOnce({ data: [] });

    await productApi.getByIds([1, '2', 2.5, -3, Number.MAX_SAFE_INTEGER + 1, 1] as unknown as number[]);

    const params = mockGet.mock.calls[0][1].params as URLSearchParams;
    expect(mockGet.mock.calls[0][0]).toBe('/products/by-ids');
    expect(params.getAll('ids')).toEqual(['1', '2']);
  });

  it('normalizes product list query params before caching and requesting', async () => {
    const { productApi } = require('./index');

    await productApi.getAll('  leash\u0000   kit  ', -2, true, { includeChildren: false });

    expect(mockGet.mock.calls[0][0]).toBe('/products');
    const params = mockGet.mock.calls[0][1].params as URLSearchParams;
    expect(params.get('keyword')).toBe('leash kit');
    expect(params.get('discount')).toBe('true');
    expect(params.has('categoryId')).toBe(false);
    expect(params.get('includeChildren')).toBe('false');
    expect(mockGet.mock.calls[0][1]).toEqual(expect.objectContaining({
      skipAuthHeader: true,
      skipAuthRedirect: true,
    }));
  });

  it('passes exact product category scope through page requests', async () => {
    const { productApi } = require('./index');

    await productApi.getPage(undefined, 7, undefined, { includeChildren: false, page: 0, size: 12 });

    expect(mockGet.mock.calls[0][0]).toBe('/products');
    const params = mockGet.mock.calls[0][1].params as URLSearchParams;
    expect(params.get('categoryId')).toBe('7');
    expect(params.get('includeChildren')).toBe('false');
    expect(params.get('page')).toBe('0');
    expect(params.get('size')).toBe('12');
  });

  it('does not cache invalid product lookups as unavailable cart items', async () => {
    const { productApi } = require('./index');
    for (const data of [null, {}, '<html>', [{ id: 99 }], [null], [{ id: 21 }, { id: 21 }]]) {
      mockGet.mockResolvedValueOnce({ data });
      await expect(productApi.getByIds([21])).rejects.toThrow('Invalid product lookup response');
    }
    mockGet.mockResolvedValueOnce({ data: [] });
    await expect(productApi.getByIds([21])).resolves.toMatchObject({ data: [] });
  });

  it('reuses cached product id list responses for repeated normalized requests', async () => {
    const { productApi } = require('./index');

    mockGet.mockResolvedValueOnce({ data: [{ id: 21, name: 'Harness' }] });
    await productApi.getByIds([21, 22, 21]);
    await productApi.getByIds([21, 22, 21]);

    expect(mockGet).toHaveBeenCalledTimes(1);
  });

  it('scopes personalized recommendation cache to the active auth session', async () => {
    const { productApi } = require('./index');

    window.localStorage.setItem('userId', '101');
    window.localStorage.setItem('token', 'token-user-101');
    mockGet.mockResolvedValueOnce({ data: [{ id: 31, name: 'User 101 pick' }] });
    await productApi.getPersonalizedRecommendations();
    await productApi.getPersonalizedRecommendations();

    window.localStorage.setItem('userId', '202');
    window.localStorage.setItem('token', 'token-user-202');
    mockGet.mockResolvedValueOnce({ data: [{ id: 42, name: 'User 202 pick' }] });
    await productApi.getPersonalizedRecommendations();

    expect(mockGet.mock.calls.map((call) => call[0])).toEqual([
      '/products/personalized-recommendations',
      '/products/personalized-recommendations',
    ]);
  });

  it('rejects invalid product detail ids before making a request', async () => {
    const { productApi } = require('./index');

    await expect(productApi.getById(Number.NaN)).rejects.toThrow('Invalid product id');
    expect(mockGet).not.toHaveBeenCalled();
  });

  it('normalizes add-on candidate query params', async () => {
    const { productApi } = require('./index');

    await productApi.getAddOnCandidates(Infinity, [1, 1.5, 2, -5], 12.8);

    const params = mockGet.mock.calls[0][1].params as URLSearchParams;
    expect(params.get('targetAmount')).toBe('0');
    expect(params.get('limit')).toBe('8');
    expect(params.getAll('excludedIds')).toEqual(['1', '2']);
  });

  it('normalizes cart mutation params', async () => {
    const { cartApi } = require('./index');

    await cartApi.addItem(0, 8, Number.NaN, '  Size=S   Color=Blue  ');
    await cartApi.updateSpecs(19, '  Size=M   Color=Teal  ', 3);
    await cartApi.updateSpecs(20, '   ');
    await cartApi.removeItems([1, '2', 2, 3.4, -1] as unknown as number[]);

    expect(mockPost.mock.calls[0][2].params).toEqual({
      productId: 8,
      quantity: 1,
      selectedSpecs: 'Size=S Color=Blue',
    });
    expect(mockPut.mock.calls[0]).toEqual([
      '/cart/me/19/specs',
      { selectedSpecs: 'Size=M Color=Teal', quantity: 3 },
      {},
    ]);
    expect(mockPut.mock.calls[1]).toEqual([
      '/cart/me/20/specs',
      { selectedSpecs: null },
      {},
    ]);
    expect((mockDelete.mock.calls[0][1].params as URLSearchParams).getAll('cartItemIds')).toEqual(['1', '2']);
  });

  it('normalizes and caps cart merge payloads and short-circuits empty merges', async () => {
    const { cartApi } = require('./index');
    const oversizedSpecs = 'x'.repeat(1200);

    const emptyResponse = await cartApi.merge([
      { productId: 0, quantity: 2 },
      { productId: -3, quantity: 1 },
    ]);
    expect(emptyResponse.data).toEqual({
      requested: 0,
      merged: 0,
      failed: 0,
      failures: [],
      items: [],
    });
    expect(mockPost).not.toHaveBeenCalled();

    const oversizedBatch = Array.from({ length: 55 }, (_, index) => ({
      sourceLineId: index === 0 ? -1000000000001 : undefined,
      productId: index + 1,
      quantity: index === 0 ? Number.NaN : 2,
      selectedSpecs: index === 0 ? `  ${oversizedSpecs}  ` : undefined,
    }));

    await cartApi.merge(oversizedBatch);

    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockPost.mock.calls[0][0]).toBe('/cart/me/merge');
    const sentItems = mockPost.mock.calls[0][1].items;
    expect(sentItems).toHaveLength(50);
    expect(sentItems[0]).toEqual({
      sourceLineId: -1000000000001,
      productId: 1,
      quantity: 1,
      selectedSpecs: 'x'.repeat(1000),
    });
    expect(sentItems[1]).toEqual({
      productId: 2,
      quantity: 2,
    });
  });

  it('never truncates bundle JSON or rewrites spaces in option values', async () => {
    const { cartApi } = require('./index');
    const specs = JSON.stringify({ Size: 'Extra  Large', _purchaseMode: 'bundle' });
    await cartApi.addItem(0, 5, 1, specs);
    expect(mockPost.mock.calls[0][2].params.selectedSpecs).toBe(specs);
    expect(() => cartApi.addItem(0, 5, 1, specs.slice(0, -1))).toThrow('Invalid product options');
    const oversized = JSON.stringify({ _purchaseMode: 'bundle', _bundleItems: 'x'.repeat(1000) });
    expect(() => cartApi.merge([{ productId: 5, quantity: 1, selectedSpecs: oversized }])).toThrow('Selected options are too large');
    expect(mockPost).toHaveBeenCalledTimes(1);
  });

  it('coalesces identical in-flight cart mutations from rapid repeated clicks', async () => {
    const { cartApi } = require('./index');
    let resolveAdd: (value: unknown) => void = () => undefined;
    const response = { data: { ok: true } };
    mockPost.mockReturnValueOnce(new Promise((resolve) => {
      resolveAdd = resolve;
    }));

    const first = cartApi.addItem(0, 8, 2, 'Size=S');
    const second = cartApi.addItem(0, 8, 2, 'Size=S');

    expect(mockPost).toHaveBeenCalledTimes(1);
    resolveAdd(response);
    const [firstResponse, secondResponse] = await Promise.all([first, second]);
    expect(firstResponse).toBe(response);
    expect(secondResponse).toBe(response);

    mockPost.mockResolvedValueOnce({ data: { ok: true, retry: true } });
    await cartApi.addItem(0, 8, 2, 'Size=S');
    expect(mockPost).toHaveBeenCalledTimes(2);
  });

  it('keeps different in-flight mutation payloads independent', async () => {
    const { cartApi } = require('./index');
    const resolvers: Array<(value: unknown) => void> = [];
    mockPost.mockImplementation(() => new Promise((resolve) => {
      resolvers.push(resolve);
    }));

    const first = cartApi.addItem(0, 8, 2, 'Size=S');
    const second = cartApi.addItem(0, 8, 3, 'Size=S');

    expect(mockPost).toHaveBeenCalledTimes(2);
    resolvers[0]({ data: { quantity: 2 } });
    resolvers[1]({ data: { quantity: 3 } });
    const [firstResponse, secondResponse] = await Promise.all([first, second]);
    expect(firstResponse.data).toEqual({ quantity: 2 });
    expect(secondResponse.data).toEqual({ quantity: 3 });
  });

  it('normalizes coupon quote payloads', async () => {
    const { couponApi } = require('./index');

    await couponApi.quote({ cartItemIds: [4, 4, 5.5, -2], userCouponId: 9.1 });

    expect(mockPost.mock.calls[0][1]).toEqual({ cartItemIds: [4], userCouponId: null });
  });

  it('caches coupon lists until a claim invalidates them', async () => {
    const { couponApi } = require('./index');

    await couponApi.getPublic();
    await couponApi.getPublic();
    await couponApi.getAvailableByUser(0);
    await couponApi.getAvailableByUser(0);
    await couponApi.claim(5, 0);
    await couponApi.getPublic();

    expect(mockGet.mock.calls.map((call) => call[0])).toEqual([
      '/coupons/public',
      '/coupons/me/available',
      '/coupons/public',
    ]);
    expect(mockGet.mock.calls[0][1]).toEqual(expect.objectContaining({ skipAuthHeader: true, skipAuthRedirect: true }));
    expect(mockGet.mock.calls[2][1]).toEqual(expect.objectContaining({ skipAuthHeader: true, skipAuthRedirect: true }));
  });

  it('normalizes payment payloads and guest emails', async () => {
    const { paymentApi } = require('./index');

    await paymentApi.create(7, ' stripe ', ' USER@Example.COM ', ' so202605260001 ');
    await paymentApi.getByOrder(7, 'bad-email', ' so202605260001 ');
    await paymentApi.getByOrder(7, ' USER@Example.COM ', ' so202605260001 ');
    await paymentApi.sync(7, ' USER@Example.COM ', ' so202605260001 ');
    await paymentApi.syncByOrder(7);

    expect(mockPost.mock.calls[0][1]).toEqual({ orderId: 7, channel: 'STRIPE', guestEmail: 'user@example.com', orderNo: 'SO202605260001' });
    expect(mockGet.mock.calls[0][0]).toBe('/payments/order/7');
    expect(mockGet.mock.calls[0][1]).toEqual({ params: undefined });
    expect(mockPost.mock.calls[1][0]).toBe('/payments/guest/order/7');
    expect(mockPost.mock.calls[1][1]).toEqual({ guestEmail: 'user@example.com', orderNo: 'SO202605260001' });
    expect(mockPost.mock.calls[1][2]).toEqual(expect.objectContaining({
      skipAuthHeader: true,
      skipAuthRedirect: true,
    }));
    expect(mockPost.mock.calls[2][0]).toBe('/payments/7/sync');
    expect(mockPost.mock.calls[2][1]).toEqual({ guestEmail: 'user@example.com', orderNo: 'SO202605260001' });
    expect(mockPost.mock.calls[2][2]).toEqual(expect.objectContaining({
      skipAuthHeader: true,
      skipAuthRedirect: true,
    }));
    expect(mockPost.mock.calls[3][0]).toBe('/payments/order/7/sync');
    expect(mockPost.mock.calls[3][1]).toEqual({});
  });

  it('covers payment info, latest, simulation, callback, and admin payment routes', async () => {
    const { paymentApi } = require('./index');
const { adminApi } = require('./admin');
    const callbackPayload = {
      orderNo: 'SO202605260001',
      channel: 'STRIPE',
      transactionId: 'txn-1',
      status: 'PAID',
      amount: 25,
      callbackTimestamp: 1716710400000,
      signature: 'sig',
    };

    await paymentApi.getInfo();
    await paymentApi.getLatestByOrder(7);
    await paymentApi.getLatestByOrder(7, ' USER@Example.COM ', ' so202605260001 ');
    await paymentApi.simulatePaid('8' as unknown as number);
    await paymentApi.simulateCallback('9' as unknown as number);
    await paymentApi.callback(callbackPayload);
    await adminApi.getOrderPayments('7' as unknown as number);
    await adminApi.syncOrderPayment('8' as unknown as number);

    expect(mockGet.mock.calls[0]).toEqual([
      '/payments',
      expect.objectContaining({ skipAuthHeader: true, skipAuthRedirect: true }),
    ]);
    expect(mockGet.mock.calls[1]).toEqual([
      '/payments/order/7/latest',
      { params: undefined },
    ]);
    expect(mockPost.mock.calls[0]).toEqual([
      '/payments/guest/order/7/latest',
      { guestEmail: 'user@example.com', orderNo: 'SO202605260001' },
      expect.objectContaining({
        skipAuthHeader: true,
        skipAuthRedirect: true,
      }),
    ]);
    expect(mockGet.mock.calls[2][0]).toBe('/admin/orders/7/payments');
    expect(mockPost.mock.calls[1][0]).toBe('/payments/8/simulate-paid');
    expect(mockPost.mock.calls[2][0]).toBe('/payments/9/simulate-callback');
    expect(mockPost.mock.calls[3]).toEqual(['/payments/callback', callbackPayload]);
    expect(mockPost.mock.calls[4][0]).toBe('/admin/orders/payments/8/sync');
  });

  it('uses anonymous configs for public storefront bootstrap endpoints', async () => {
    const { appConfigApi, announcementApi } = require('./index');

    await appConfigApi.get();
    await announcementApi.getActive(999);

    expect(mockGet.mock.calls[0]).toEqual([
      '/app/config',
      expect.objectContaining({ skipAuthHeader: true, skipAuthRedirect: true }),
    ]);
    expect(mockGet.mock.calls[1]).toEqual([
      '/announcements/active',
      expect.objectContaining({
        params: { limit: 10 },
        skipAuthHeader: true,
        skipAuthRedirect: true,
      }),
    ]);
  });

  it('honors bypassCache when refreshing app configuration', async () => {
    jest.resetModules();
    mockGet
      .mockResolvedValueOnce({ data: { version: 'cached' } })
      .mockResolvedValueOnce({ data: { version: 'fresh' } });

    const { appConfigApi } = require('./index');
    const first = await appConfigApi.get();
    const cached = await appConfigApi.get();
    const refreshed = await appConfigApi.get({ bypassCache: true });

    expect(first.data.version).toBe('cached');
    expect(cached.data.version).toBe('cached');
    expect(refreshed.data.version).toBe('fresh');
    expect(mockGet).toHaveBeenCalledTimes(2);
  });

  it('does not let an older app configuration request replace a bypass refresh', async () => {
    jest.resetModules();
    let resolveInitial!: (value: unknown) => void;
    let resolveBypass!: (value: unknown) => void;
    mockGet
      .mockImplementationOnce(() => new Promise((resolve) => { resolveInitial = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveBypass = resolve; }));

    const { appConfigApi } = require('./index');
    const initial = appConfigApi.get();
    const bypass = appConfigApi.get({ bypassCache: true });

    resolveBypass({ data: { version: 'fresh' } });
    await expect(bypass).resolves.toEqual({ data: { version: 'fresh' } });
    resolveInitial({ data: { version: 'stale' } });
    await expect(initial).resolves.toEqual({ data: { version: 'stale' } });

    const cached = await appConfigApi.get();
    expect(cached.data.version).toBe('fresh');
    expect(mockGet).toHaveBeenCalledTimes(2);
  });

  it('caches active announcements until admin announcement mutations', async () => {
    const { announcementApi } = require('./index');
const { adminApi } = require('./admin');

    await announcementApi.getActive(8);
    await announcementApi.getActive(8);
    await adminApi.updateAnnouncement(3, { title: 'Sale', content: 'Details' });
    await announcementApi.getActive(8);

    expect(mockGet.mock.calls.map((call) => call[0])).toEqual([
      '/announcements/active',
      '/announcements/active',
    ]);
    expect(mockGet.mock.calls[0][1]).toEqual(expect.objectContaining({
      params: { limit: 8 },
      skipAuthHeader: true,
      skipAuthRedirect: true,
    }));
    expect(mockPut.mock.calls[0][0]).toBe('/admin/announcements/3');
  });

  it('caches payment channels for repeated checkout renders', async () => {
    const { paymentApi } = require('./index');

    await paymentApi.getChannels();
    await paymentApi.getChannels();

    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(mockGet.mock.calls[0][0]).toBe('/payments/channels');
    expect(mockGet.mock.calls[0][1]).toEqual(expect.objectContaining({
      skipAuthHeader: true,
      skipAuthRedirect: true,
    }));
  });

  it('shares payment channels across abortable callers without forwarding a caller signal', async () => {
    jest.resetModules();
    let resolveRequest!: (value: unknown) => void;
    mockGet.mockImplementationOnce(() => new Promise((resolve) => {
      resolveRequest = resolve;
    }));
    const { paymentApi } = require('./index');
    const firstController = new AbortController();
    const secondController = new AbortController();
    const firstRequest = paymentApi.getChannels({ signal: firstController.signal });
    const secondRequest = paymentApi.getChannels({ signal: secondController.signal });

    firstController.abort();
    resolveRequest({ data: [{ code: 'STRIPE', displayName: 'Stripe' }] });

    await expect(firstRequest).rejects.toMatchObject({ name: 'AbortError' });
    await expect(secondRequest).resolves.toEqual({
      data: [{ code: 'STRIPE', displayName: 'Stripe' }],
    });
    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(mockGet.mock.calls[0][1]).not.toHaveProperty('signal');
  });

  it('writes bypassed payment channel refreshes back to the shared cache', async () => {
    jest.resetModules();
    mockGet
      .mockResolvedValueOnce({ data: [{ code: 'STRIPE', displayName: 'Stripe' }] })
      .mockResolvedValueOnce({ data: [{ code: 'PAYPAL', displayName: 'PayPal' }] });
    const { paymentApi } = require('./index');

    await paymentApi.getChannels();
    await paymentApi.getChannels({ bypassCache: true });
    await paymentApi.getChannels();

    expect(mockGet).toHaveBeenCalledTimes(2);
    expect((await paymentApi.getChannels()).data).toEqual([{ code: 'PAYPAL', displayName: 'PayPal' }]);
  });

  it('does not let an older shared channel request overwrite a bypass refresh', async () => {
    jest.resetModules();
    let resolveShared!: (value: unknown) => void;
    let resolveRefresh!: (value: unknown) => void;
    mockGet
      .mockImplementationOnce(() => new Promise((resolve) => { resolveShared = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveRefresh = resolve; }));
    const { paymentApi } = require('./index');

    const sharedRequest = paymentApi.getChannels();
    const refreshRequest = paymentApi.getChannels({ bypassCache: true });
    resolveRefresh({ data: [{ code: 'PAYPAL', displayName: 'PayPal' }] });
    await expect(refreshRequest).resolves.toEqual({ data: [{ code: 'PAYPAL', displayName: 'PayPal' }] });
    resolveShared({ data: [{ code: 'STRIPE', displayName: 'Stripe' }] });
    await expect(sharedRequest).resolves.toEqual({ data: [{ code: 'STRIPE', displayName: 'Stripe' }] });

    await expect(paymentApi.getChannels()).resolves.toEqual({
      data: [{ code: 'PAYPAL', displayName: 'PayPal' }],
    });
    expect(mockGet).toHaveBeenCalledTimes(2);
  });

  it('does not serve the old channel cache while a bypass refresh is pending', async () => {
    jest.resetModules();
    let resolveRefresh!: (value: unknown) => void;
    let resolveLatest!: (value: unknown) => void;
    mockGet
      .mockResolvedValueOnce({ data: [{ code: 'STRIPE', displayName: 'Stripe' }] })
      .mockImplementationOnce(() => new Promise((resolve) => { resolveRefresh = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveLatest = resolve; }));
    const { paymentApi } = require('./index');

    await paymentApi.getChannels();
    const refreshRequest = paymentApi.getChannels({ bypassCache: true });
    const latestRequest = paymentApi.getChannels();

    expect(mockGet).toHaveBeenCalledTimes(3);
    resolveRefresh({ data: [{ code: 'PAYPAL', displayName: 'PayPal' }] });
    resolveLatest({ data: [{ code: 'PAYPAL', displayName: 'PayPal' }] });
    await expect(refreshRequest).resolves.toEqual({ data: [{ code: 'PAYPAL', displayName: 'PayPal' }] });
    await expect(latestRequest).resolves.toEqual({ data: [{ code: 'PAYPAL', displayName: 'PayPal' }] });
  });

  it('unwraps paged payment channel response envelopes before caching', async () => {
    jest.resetModules();
    mockGet.mockResolvedValueOnce({
      data: {
        data: {
          items: [{ code: 'STRIPE', displayName: 'Stripe' }],
        },
      },
    });
    const { paymentApi } = require('./index');

    const response = await paymentApi.getChannels();

    expect(response.data).toEqual([{ code: 'STRIPE', displayName: 'Stripe' }]);
    expect(mockGet).toHaveBeenCalledWith('/payments/channels', expect.objectContaining({
      skipAuthHeader: true,
      skipAuthRedirect: true,
    }));
  });

  it('unwraps direct payment channel item envelopes before caching', async () => {
    jest.resetModules();
    mockGet.mockResolvedValueOnce({
      data: {
        items: [{ code: 'PAYPAL', displayName: 'PayPal' }],
      },
    });
    const { paymentApi } = require('./index');

    const response = await paymentApi.getChannels();

    expect(response.data).toEqual([{ code: 'PAYPAL', displayName: 'PayPal' }]);
  });

  it('normalizes support session path params and optional session payloads', async () => {
    const { supportApi } = require('./index');
const { adminSupportApi } = require('./admin');

    await supportApi.createSession();
    await supportApi.getMessages('9' as unknown as number);
    await supportApi.markRead('11' as unknown as number);
    await supportApi.sendMessage('hello', -4);
    await adminSupportApi.reopenSession(12);
    await adminSupportApi.sendMessage(8, 'reply');

    expect(mockPost.mock.calls[0][0]).toBe('/support/session');
    expect(mockGet.mock.calls[0][0]).toBe('/support/sessions/9/messages');
    expect(mockPut.mock.calls[0][0]).toBe('/support/sessions/11/read');
    expect(mockPost.mock.calls[1][0]).toBe('/support/messages');
    expect(mockPost.mock.calls[1][1]).toEqual({ content: 'hello', sessionId: undefined });
    expect(mockPut.mock.calls[1][0]).toBe('/admin/support/sessions/12/reopen');
    expect(mockPost.mock.calls[2][0]).toBe('/admin/support/sessions/8/messages');
  });

  it('normalizes support message content before REST sends', async () => {
    const { supportApi } = require('./index');
const { adminSupportApi } = require('./admin');

    await supportApi.sendMessage('  hello\u0000   there\r\nline\t two  ', 12);
    await supportApi.sendGuestMessage('  guest\u0007   text\r\nnext\t line  ', ' so-42 ', ' GUEST@Example.COM ', 15);
    await adminSupportApi.sendMessage(8, '  admin\u0000   reply  ');

    expect(mockPost.mock.calls[0]).toEqual([
      '/support/messages',
      { content: 'hello there\nline two', sessionId: 12 },
    ]);
    expect(mockPost.mock.calls[1]).toEqual([
      '/support/guest/messages',
      {
        content: 'guest text\nnext line',
        sessionId: 15,
        orderNo: 'SO-42',
        guestEmail: 'guest@example.com',
      },
      expect.objectContaining({ skipAuthHeader: true, skipAuthRedirect: true }),
    ]);
    expect(mockPost.mock.calls[2]).toEqual([
      '/admin/support/sessions/8/messages',
      { content: 'admin reply' },
    ]);
    const source = readApiSource();
    expect(source).toContain('const normalizeSupportMessageContent = (value: unknown)');
    expect(source).toContain('content: normalizeSupportMessageContent(content)');
    expect(source).not.toContain("content: String(content || '').slice(0, 4000)");
  });

  it('requests admin support summary for queue health panels', async () => {
    const { adminSupportApi } = require('./admin');

    await adminSupportApi.getSummary();

    expect(mockGet.mock.calls[0][0]).toBe('/admin/support/summary');
  });

  it('strips internal support session context keys from admin session pages', async () => {
    const { adminSupportApi } = require('./admin');
    mockGet.mockResolvedValueOnce({
      data: {
        items: [{
          id: 55,
          userId: 42,
          username: 'Guest Buyer',
          contextKey: 'guest-order:so202606030001',
          status: 'OPEN',
          unreadByAdmin: 2,
        }],
        total: 1,
        page: 1,
        size: 20,
        totalPages: 1,
      },
    });

    const response = await adminSupportApi.getSessions({ status: 'OPEN' });

    expect(response.data.items[0]).toEqual(expect.objectContaining({
      id: 55,
      userId: 42,
      username: 'Guest Buyer',
      status: 'OPEN',
      unreadByAdmin: 2,
    }));
    expect(response.data.items[0]).not.toHaveProperty('contextKey');
  });

  it('normalizes product path params and short-circuits invalid recommendation requests', async () => {
    const { productApi } = require('./index');

    await productApi.update(2, { name: 'valid id' });
    await productApi.delete('4' as unknown as number);
    await productApi.getRecommendations(Number.NaN);

    expect(mockPut.mock.calls[0][0]).toBe('/products/2');
    expect(mockDelete.mock.calls[0][0]).toBe('/products/4');
    expect(mockGet).not.toHaveBeenCalled();
  });

  it('does not cache lightweight product list items as detail responses', async () => {
    const { productApi } = require('./index');
    mockGet
      .mockResolvedValueOnce({
        data: {
          items: [{ id: 12, name: 'Harness', price: 19.99, detailContent: undefined }],
          total: 1,
          page: 0,
          size: 12,
          totalPages: 1,
        },
      })
      .mockResolvedValueOnce({
        data: { id: 12, name: 'Harness', price: 19.99, detailContent: [{ type: 'text', content: 'Fit notes' }] },
      });

    await productApi.getPage(undefined, undefined, undefined, { page: 0, size: 12 });
    const detail = await productApi.getById(12);

    expect(mockGet.mock.calls.map((call) => call[0])).toEqual(['/products', '/products/12']);
    expect(detail.data.detailContent).toEqual([{ type: 'text', content: 'Fit notes' }]);
  });

  it('normalizes product page totalElements metadata and rich list fields', async () => {
    const { productApi } = require('./index');
const { adminApi } = require('./admin');
    mockGet
      .mockResolvedValueOnce({
        data: {
          content: [{
            id: 31,
            name: 'Travel harness',
            imageUrl: '',
            images: '["/uploads/products/harness-1.jpg","/uploads/products/harness-2.jpg"]',
            specifications: '{"material":"nylon"}',
            detailContent: '[{"type":"text","content":"Fit notes"}]',
            variants: '[{"sku":"HARNESS-S"}]',
            optionGroups: '[{"name":"Size","options":["S","M"]}]',
          }],
          totalElements: 42,
          page: 1,
          size: 12,
        },
      })
      .mockResolvedValueOnce({
        data: {
          items: [{ id: 44, name: 'Admin harness', imageUrl: '/uploads/products/admin-harness.jpg' }],
          totalElements: 7,
          page: 0,
          size: 20,
        },
      });

    const publicPage = await productApi.getPage('f962-total-elements', undefined, undefined, { page: 1, size: 12 });
    const adminPage = await adminApi.getProducts({ keyword: 'f962-total-elements', page: 0, size: 20 });

    expect(publicPage.data.total).toBe(42);
    expect(publicPage.data.totalElements).toBe(42);
    expect(publicPage.data.totalPages).toBe(4);
    expect(publicPage.data.items[0].images).toEqual(['/uploads/products/harness-1.jpg', '/uploads/products/harness-2.jpg']);
    expect(publicPage.data.items[0].specifications).toEqual({ material: 'nylon' });
    expect(publicPage.data.items[0].detailContent).toEqual([{ type: 'text', content: 'Fit notes' }]);
    expect(publicPage.data.items[0].variants).toEqual([{ sku: 'HARNESS-S' }]);
    expect(publicPage.data.items[0].optionGroups).toEqual([{ name: 'Size', values: ['S', 'M'], options: ['S', 'M'] }]);
    expect(adminPage.data.total).toBe(7);
    expect(adminPage.data.totalElements).toBe(7);
    expect(adminPage.data.totalPages).toBe(1);
  });

  it('normalizes product rich-detail media URLs to the backend media contract', async () => {
    const { adminApi } = require('./admin');

    await adminApi.createProduct({
      name: 'Harness',
      detailContent: [
        { type: 'text', content: '  Fit notes  ' },
        { type: 'image', url: '/uploads/products/harness.jpg', caption: ' Detail ' },
        { type: 'video', url: 'https://cdn.example.com/videos/demo.mp4' },
        { type: 'image', url: 'uploads/products/relative.jpg' },
        { type: 'image', url: '/assets/products/preview-only.jpg' },
        { type: 'image', url: 'http://localhost/local.jpg' },
        { type: 'image', url: 'https://192.168.1.10/private.jpg' },
        { type: 'image', url: 'https://[::ffff:192.168.1.10]/mapped-private.jpg' },
        { type: 'image', url: 'https://cdn.example.com:8443/private-port.jpg' },
      ],
    });

    expect(mockPost.mock.calls[0][0]).toBe('/admin/products');
    const detailContent = mockPost.mock.calls[0][1].detailContent;
    expect(detailContent).toHaveLength(4);
    expect(detailContent[0]).toEqual(expect.objectContaining({ type: 'text', content: 'Fit notes' }));
    expect(detailContent[1]).toEqual(expect.objectContaining({ type: 'image', url: '/uploads/products/harness.jpg', caption: 'Detail' }));
    expect(detailContent[2]).toEqual(expect.objectContaining({ type: 'video', url: 'https://cdn.example.com/videos/demo.mp4' }));
    expect(detailContent[3]).toEqual(expect.objectContaining({ type: 'image', url: '/uploads/products/relative.jpg' }));
    expect(JSON.stringify(detailContent)).not.toContain('localhost');
    expect(JSON.stringify(detailContent)).not.toContain('192.168.1.10');
    expect(JSON.stringify(detailContent)).not.toContain('::ffff');
    expect(JSON.stringify(detailContent)).not.toContain(':8443');
    expect(JSON.stringify(detailContent)).not.toContain('/assets/');
  });

  it('keeps admin product search unified on keyword instead of the legacy q alias', async () => {
    const { adminApi } = require('./admin');
    const source = readApiSource();

    await adminApi.getProducts({
      keyword: '  harness\u0000   kit  ',
      categoryId: 7,
      status: ' active ',
      page: 0,
      size: 20,
    });

    expect(mockGet.mock.calls[0][0]).toBe('/admin/products');
    expect(mockGet.mock.calls[0][1]).toEqual({
      params: {
        keyword: 'harness kit',
        categoryId: 7,
        status: 'ACTIVE',
        featured: undefined,
        discount: undefined,
        minPrice: undefined,
        maxPrice: undefined,
        page: 0,
        size: 20,
        sort: undefined,
      },
    });
    expect(source).toContain('getProducts: (params?: { keyword?: string; categoryId?: number;');
    expect(source).not.toContain('q?: string');
    expect(source).not.toContain('q: normalizeTextParam(params.q');
  });

  it('keeps admin product descriptions aligned to the backend entity limit', async () => {
    const { adminApi } = require('./admin');

    await adminApi.createProduct({
      name: 'Harness',
      description: 'x'.repeat(1200),
    });

    expect(mockPost.mock.calls[0][0]).toBe('/admin/products');
    expect(mockPost.mock.calls[0][1].description).toHaveLength(1000);
  });

  it('keeps admin product names aligned to the backend and schema limit', async () => {
    const { adminApi } = require('./admin');
    const source = readApiSource();

    await adminApi.createProduct({
      name: 'x'.repeat(220),
      description: 'Harness',
    });

    expect(mockPost.mock.calls[0][0]).toBe('/admin/products');
    expect(mockPost.mock.calls[0][1].name).toHaveLength(200);
    expect(source).toContain('const PRODUCT_NAME_MAX_LENGTH = 200;');
    expect(source).toContain('normalizeTextParam(value, PRODUCT_NAME_MAX_LENGTH)');
  });

  it('keeps admin product status payloads aligned to the backend entity limit', async () => {
    const { adminApi } = require('./admin');

    await adminApi.createProduct({
      name: 'Harness',
      status: 'custom-status-name-that-is-too-long',
    });
    await adminApi.updateProductStatus(7, 'custom-status-name-that-is-too-long');
    await adminApi.batchUpdateProductStatus([7, 8], 'custom-status-name-that-is-too-long');

    expect(mockPost.mock.calls[0][0]).toBe('/admin/products');
    expect(mockPost.mock.calls[0][1].status).toHaveLength(20);
    expect(mockPut.mock.calls[0][0]).toBe('/admin/products/7/status');
    expect(mockPut.mock.calls[0][1].status).toHaveLength(20);
    expect(mockPost.mock.calls[1][0]).toBe('/admin/products/batch-status');
    expect(mockPost.mock.calls[1][1].status).toHaveLength(20);
  });

  it('keeps admin product imageUrl aligned to the backend entity limit', async () => {
    const { adminApi } = require('./admin');

    await adminApi.createProduct({
      name: 'Harness',
      imageUrl: `https://cdn.example.com/${'p'.repeat(2100)}`,
    });

    expect(mockPost.mock.calls[0][0]).toBe('/admin/products');
    expect(mockPost.mock.calls[0][1].imageUrl).toHaveLength(2000);
  });

  it('normalizes persisted image payload fields to public asset URLs', async () => {
    const { adminApi } = require('./admin');

    await adminApi.createProduct({
      name: 'Harness',
      imageUrl: 'uploads/products/main.jpg',
      images: [
        '/uploads/products/alt.jpg',
        'uploads/products/legacy-alt.jpg',
        'https://cdn.example.com/gallery.jpg',
        'assets/products/local.jpg',
        'data:image/png;base64,abc',
        'blob:https://app.example.com/id',
      ],
      variants: [
        { options: { Size: 'S' }, price: 12, imageUrl: '/uploads/products/variant.jpg' },
        { options: { Size: 'M' }, price: 14, imageUrl: 'https://cdn.example.com/variant.jpg' },
        { options: { Size: 'L' }, price: 16, imageUrl: 'http://localhost/private.jpg' },
      ],
    });
    await adminApi.createCategory({ name: 'Beds', imageUrl: 'data:image/svg+xml,<svg></svg>' });
    await adminApi.createBrand({ name: 'PawCo', logoUrl: 'assets/brand.png' });
    await adminApi.createCategory({ name: 'Legacy beds', imageUrl: 'uploads/categories/beds.png' });
    await adminApi.createBrand({ name: 'Legacy PawCo', logoUrl: 'uploads/brands/pawco.png' });

    expect(mockPost.mock.calls[0][0]).toBe('/admin/products');
    expect(mockPost.mock.calls[0][1].imageUrl).toBe('/uploads/products/main.jpg');
    expect(mockPost.mock.calls[0][1].images).toEqual([
      '/uploads/products/alt.jpg',
      '/uploads/products/legacy-alt.jpg',
      'https://cdn.example.com/gallery.jpg',
    ]);
    expect(mockPost.mock.calls[0][1].variants).toEqual([
      expect.objectContaining({ imageUrl: '/uploads/products/variant.jpg' }),
      expect.objectContaining({ imageUrl: 'https://cdn.example.com/variant.jpg' }),
      expect.objectContaining({ imageUrl: undefined }),
    ]);
    expect(mockPost.mock.calls[1]).toEqual([
      '/admin/categories',
      expect.objectContaining({ imageUrl: null }),
    ]);
    expect(mockPost.mock.calls[2]).toEqual([
      '/admin/brands',
      expect.objectContaining({ logoUrl: null }),
    ]);
    expect(mockPost.mock.calls[3]).toEqual([
      '/admin/categories',
      expect.objectContaining({ imageUrl: '/uploads/categories/beds.png' }),
    ]);
    expect(mockPost.mock.calls[4]).toEqual([
      '/admin/brands',
      expect.objectContaining({ logoUrl: '/uploads/brands/pawco.png' }),
    ]);
  });

  it('uses pending-only rollback routes for members and guests', async () => {
    const { orderApi } = require('./index');
    await orderApi.cancelPending(8);
    await orderApi.cancelPending(9, ' Guest@example.com ', 'SO202605260001');
    expect(mockPost.mock.calls[0][0]).toBe('/orders/8/cancel-pending');
    expect(mockPost.mock.calls[1][0]).toBe('/orders/guest/9/cancel-pending');
    expect(mockPost.mock.calls[1][1]).toEqual({ guestEmail: 'guest@example.com', orderNo: 'SO202605260001' });
  });

  it('normalizes order paths, checkout ids, guest email, and return text fields', async () => {
    const { orderApi } = require('./index');

    await orderApi.checkout({
      cartItemIds: [1, 1, 2.8, -2],
      shippingAddress: 'addr',
      paymentMethod: 'card',
      userCouponId: 7.3,
      recipientName: ' Mia\tCat ',
      recipientPhone: ' 555\t0100 ',
      contactEmail: ' USER@Example.COM ',
    });
    await orderApi.cancel('8' as unknown as number, ' USER@Example.COM ', ' so202605260001 ');
    await orderApi.confirm(9, ' USER@Example.COM ', ' so202605260001 ');
    await orderApi.returnOrder(9, '  Too\t small  ', ' USER@Example.COM ', ' so202605260001 ');
    await orderApi.submitReturnShipment(11, '  TRACK   123  ', ' USER@Example.COM ', ' so202605260001 ');
    await orderApi.pay(12, '  txn\u0000   123  ');
    await orderApi.ship(13, { trackingNumber: '  SHIP\u0000   456  ', trackingCarrierCode: '  DHL ' });
    expect(() => orderApi.ship(14, '   ')).toThrow('Tracking number is required');
    await orderApi.getItems(10);

    expect(mockPost.mock.calls[0][0]).toBe('/orders/checkout/me');
    expect(mockPost.mock.calls[0][1]).toEqual({
      cartItemIds: [1],
      shippingAddress: 'addr',
      recipientName: 'Mia Cat',
      recipientPhone: '555 0100',
      contactEmail: 'user@example.com',
      paymentMethod: 'card',
      userCouponId: null,
    });
    expect(mockPost.mock.calls[1][0]).toBe('/orders/guest/8/cancel');
    expect(mockPost.mock.calls[1][1]).toEqual({ guestEmail: 'user@example.com', orderNo: 'SO202605260001' });
    expect(mockPost.mock.calls[2][0]).toBe('/orders/guest/9/confirm');
    expect(mockPost.mock.calls[2][1]).toEqual({ guestEmail: 'user@example.com', orderNo: 'SO202605260001' });
    expect(mockPost.mock.calls[3][0]).toBe('/orders/guest/9/return');
    expect(mockPost.mock.calls[3][1]).toEqual({ reason: 'Too small', guestEmail: 'user@example.com', orderNo: 'SO202605260001' });
    expect(mockPost.mock.calls[4][0]).toBe('/orders/guest/11/return-shipment');
    expect(mockPost.mock.calls[4][1]).toEqual({ returnTrackingNumber: 'TRACK 123', guestEmail: 'user@example.com', orderNo: 'SO202605260001' });
    expect(mockPost.mock.calls[5][0]).toBe('/orders/12/pay');
    expect(mockPost.mock.calls[5][1]).toEqual({ transactionId: 'txn 123' });
    expect(mockPost.mock.calls[6][0]).toBe('/orders/13/ship');
    expect(mockPost.mock.calls[6][1]).toEqual({ trackingNumber: 'SHIP 456', trackingCarrierCode: 'DHL' });
    expect(mockGet.mock.calls[0][0]).toBe('/orders/10/items');
  });

  it('does not expose legacy order mutations disabled by the backend', () => {
    const { orderApi } = require('./index');
    const source = readApiSource();
    const orderApiSource = source.slice(
      source.indexOf('export const orderApi = {'),
      source.indexOf('export const couponApi = {'),
    );

    expect(orderApi.create).toBeUndefined();
    expect(orderApi.update).toBeUndefined();
    expect(orderApi.delete).toBeUndefined();
    expect(orderApi.addItem).toBeUndefined();
    expect(orderApiSource).toContain("getAll: (options?: ApiRequestOptions) => api.get<Order[]>('/orders', withRequestOptions({}, options)).then(withArrayData)");
    expect(orderApiSource).not.toContain("getAll: () => api.get<OrderCustomer[]>('/orders').then(withArrayData)");
    expect(orderApiSource).toContain("api.post<OrderCustomer>('/orders/checkout/me'");
    expect(orderApiSource).toContain("api.post<OrderCustomer>('/orders/checkout/guest'");
    expect(orderApiSource).not.toContain("api.post<OrderCustomer>('/orders', order)");
    expect(orderApiSource).not.toContain('api.put<Order>(`/orders/${toPathId(id)}`');
    expect(orderApiSource).not.toContain('api.delete(`/orders/${toPathId(id)}`)');
    expect(orderApiSource).not.toContain('api.post(`/orders/${normalizedOrderId}/items`');
  });

  it('normalizes paged order list envelopes to arrays for existing storefront callers', async () => {
    const { orderApi } = require('./index');
    mockGet
      .mockResolvedValueOnce({
        data: {
          items: [{ id: 31, orderNo: 'SO31' }],
          content: [{ id: 31, orderNo: 'SO31' }],
          totalElements: 1,
          page: 1,
          number: 0,
          size: 20,
          totalPages: 1,
          hasNext: false,
        },
      })
      .mockResolvedValueOnce({
        data: {
          content: [{ id: 32, orderNo: 'SO32' }],
          totalElements: 1,
          page: 1,
          number: 0,
          size: 500,
          totalPages: 1,
          hasNext: false,
        },
      });

    const mine = await orderApi.getMine();
    const all = await orderApi.getAll();

    expect(mockGet.mock.calls[0][0]).toBe('/orders/me');
    expect(mockGet.mock.calls[1][0]).toBe('/orders');
    expect(mine.data).toEqual([{ id: 31, orderNo: 'SO31' }]);
    expect(all.data).toEqual([{ id: 32, orderNo: 'SO32' }]);
  });

  it('normalizes malformed admin page metadata before it reaches tables', async () => {
    jest.resetModules();
    mockGet
      .mockResolvedValueOnce({ data: { items: [{ id: 1 }], total: -4, page: Number.NaN, size: 0, totalPages: Number.NaN } })
      .mockResolvedValueOnce({ data: { items: [{ id: 2 }], total: 42.5, page: 2.5, size: 20.5, totalPages: 9.5 } })
      .mockResolvedValueOnce({ data: { items: [{ id: 3 }], total: 1, page: 1, size: 0, totalPages: Number.NaN } });

    const { adminApi, adminSupportApi } = require('./admin');
    const reviews = await adminApi.getReviews();
    const coupons = await adminApi.getCoupons();
    const sessions = await adminSupportApi.getSessions();

    expect(reviews.data).toEqual(expect.objectContaining({ total: 1, page: 1, size: 20, totalPages: 1 }));
    expect(coupons.data).toEqual(expect.objectContaining({ total: 1, page: 1, size: 20, totalPages: 1 }));
    expect(sessions.data).toEqual(expect.objectContaining({ total: 1, page: 1, size: 20, totalPages: 1 }));
    const { clearAdminReviewCache } = require('./core');
    clearAdminReviewCache();
  });

  it('rejects fractional public page metadata and malformed navigation flags', async () => {
    jest.resetModules();
    mockGet.mockResolvedValueOnce({
      data: {
        items: [{ id: 11, name: 'Harness' }],
        total: 42.5,
        page: 2.5,
        size: 20.5,
        totalPages: 9.5,
        hasNext: 'false',
        hasPrevious: 'true',
      },
    });

    const { productApi } = require('./index');
    const response = await productApi.getPage(undefined, undefined, undefined, { page: 0, size: 20 });

    expect(response.data).toEqual(expect.objectContaining({
      total: 1,
      totalElements: 1,
      page: 0,
      size: 1,
      totalPages: 1,
      hasNext: false,
      hasPrevious: false,
    }));
  });

  it('uses request bodies for guest order read credentials', async () => {
    const { orderApi } = require('./index');

    await orderApi.getById(8, ' USER@Example.COM ', ' so202605260001 ');
    await orderApi.getItems(9, ' USER@Example.COM ', ' so202605260001 ');

    expect(mockPost.mock.calls[0]).toEqual([
      '/orders/guest/8',
      { guestEmail: 'user@example.com', orderNo: 'SO202605260001' },
      expect.objectContaining({ skipAuthHeader: true, skipAuthRedirect: true }),
    ]);
    expect(mockPost.mock.calls[1]).toEqual([
      '/orders/guest/9/items',
      { guestEmail: 'user@example.com', orderNo: 'SO202605260001' },
      expect.objectContaining({ skipAuthHeader: true, skipAuthRedirect: true }),
    ]);
    expect(mockGet).not.toHaveBeenCalled();
  });

  it('preserves uppercase idempotency keys for registered and guest checkout headers', async () => {
    const { orderApi } = require('./index');

    await orderApi.checkout({
      expectedTotalAmount: 0,
      cartItemIds: [1],
      shippingAddress: 'addr',
      paymentMethod: 'card',
    }, { idempotencyKey: '  idem_MyKey-ABC123:Retry.01 /drop ' });

    await orderApi.guestCheckout({
      expectedTotalAmount: 150.25,
      guestEmail: 'guest@example.com',
      guestName: 'Guest',
      guestPhone: '5550100',
      shippingAddress: 'addr',
      paymentMethod: 'card',
      items: [{ productId: 2, quantity: 1 }],
    }, { idempotencyKey: 'ABC-DEF-123' });

    expect(mockPost.mock.calls[0][1].expectedTotalAmount).toBe(0);
    expect(mockPost.mock.calls[1][1].expectedTotalAmount).toBe(150.25);
    expect(mockPost.mock.calls[0][2]).toEqual({
      headers: { 'Idempotency-Key': 'idem_MyKey-ABC123:Retry.01drop' },
    });
    expect(mockPost.mock.calls[1][2]).toEqual({
      headers: { 'Idempotency-Key': 'ABC-DEF-123' },
    });
  });

  it('coalesces only checkout mutations that share the same idempotency key', async () => {
    const { orderApi } = require('./index');
    const resolvers: Array<(value: unknown) => void> = [];
    mockPost.mockImplementation(() => new Promise((resolve) => {
      resolvers.push(resolve);
    }));
    const payload = {
      cartItemIds: [1],
      shippingAddress: 'addr',
      paymentMethod: 'card',
    };

    const first = orderApi.checkout(payload, { idempotencyKey: 'checkout-1' });
    const second = orderApi.checkout(payload, { idempotencyKey: 'checkout-1' });
    const third = orderApi.checkout(payload, { idempotencyKey: 'checkout-2' });

    expect(mockPost).toHaveBeenCalledTimes(2);
    expect(mockPost.mock.calls[0][2]).toEqual({
      headers: { 'Idempotency-Key': 'checkout-1' },
    });
    expect(mockPost.mock.calls[1][2]).toEqual({
      headers: { 'Idempotency-Key': 'checkout-2' },
    });
    resolvers[0]({ data: { orderNo: 'A' } });
    resolvers[1]({ data: { orderNo: 'B' } });
    const [firstResponse, secondResponse, thirdResponse] = await Promise.all([first, second, third]);
    expect(firstResponse).toBe(secondResponse);
    expect(thirdResponse).not.toBe(firstResponse);
    expect(thirdResponse.data).toEqual({ orderNo: 'B' });
  });

  it('caches order item lookups and short-circuits invalid order item ids', async () => {
    const { orderApi } = require('./index');

    await orderApi.getItems(22);
    await orderApi.getItems(22);
    const invalidResponse = await orderApi.getItems(22.5);

    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(mockGet.mock.calls[0][0]).toBe('/orders/22/items');
    expect(invalidResponse.data).toEqual([]);
  });

  it('normalizes guest checkout items and validates tracking inputs', async () => {
    const { orderApi } = require('./index');

    await orderApi.guestCheckout({
      guestEmail: ' USER@Example.COM ',
      guestName: '  Jane   Doe  ',
      guestPhone: '  +52   555  ',
      shippingAddress: '  Calle   1  ',
      paymentMethod: ' stripe ',
      items: [
        { productId: 3.2, quantity: Number.NaN, selectedSpecs: '  Red   Large  ' },
        { productId: 4, quantity: 2.8 },
      ],
    });
    await expect(orderApi.track('   ', 'bad-email')).rejects.toThrow('Order number and email are required');
    await orderApi.track(' ORD  123#! ', ' USER@Example.COM ');

    expect(mockPost.mock.calls[0][0]).toBe('/orders/checkout/guest');
    expect(mockPost.mock.calls[0][1]).toEqual({
      guestEmail: 'user@example.com',
      guestName: 'Jane Doe',
      guestPhone: '+52 555',
      shippingAddress: 'Calle 1',
      paymentMethod: 'stripe',
      items: [{ productId: 4, quantity: 2, selectedSpecs: undefined }],
    });
    expect(mockPost.mock.calls[1][0]).toBe('/orders/track');
    expect(mockPost.mock.calls[1][1]).toEqual({ orderNo: 'ORD123', email: 'user@example.com' });
    expect(mockPost.mock.calls[1][2]).toEqual(expect.objectContaining({
      skipAuthHeader: true,
      skipAuthRedirect: true,
    }));
  });

  it('uses a current guest access token and falls back to email after token expiry', async () => {
    const { orderApi, paymentApi } = require('./index');
    const orderNo = 'SO202608160001';
    const currentToken = createJwt(Math.floor(Date.now() / 1000) + 120);
    window.localStorage.setItem('shop-guest-support-context', JSON.stringify({
      orderNo,
      email: 'guest@example.com',
      accessToken: currentToken,
      savedAt: Date.now(),
    }));

    await orderApi.track(orderNo, 'guest@example.com');
    await orderApi.cancel(8, 'guest@example.com', orderNo);
    await paymentApi.getByOrder(8, 'guest@example.com', orderNo);

    expect(mockPost.mock.calls[0][1]).toEqual({ orderNo, guestAccessToken: currentToken });
    expect(mockPost.mock.calls[1][1]).toEqual({ orderNo, guestAccessToken: currentToken });
    expect(mockPost.mock.calls[1][2]).toEqual(expect.objectContaining({
      headers: expect.objectContaining({ 'X-Guest-Access-Token': currentToken }),
      skipAuthHeader: true,
      skipAuthRedirect: true,
    }));
    expect(mockPost.mock.calls[2][1]).toEqual({ orderNo, guestAccessToken: currentToken });
    expect(mockPost.mock.calls[2][2]).toEqual(expect.objectContaining({
      headers: expect.objectContaining({ 'X-Guest-Access-Token': currentToken }),
    }));

    mockPost.mockClear();
    window.localStorage.setItem('shop-guest-support-context', JSON.stringify({
      orderNo,
      email: 'guest@example.com',
      accessToken: createJwt(Math.floor(Date.now() / 1000) - 60),
      savedAt: Date.now(),
    }));

    await orderApi.track(orderNo, 'guest@example.com', { bypassCache: true });

    expect(mockPost.mock.calls[0][1]).toEqual({ orderNo, email: 'guest@example.com' });
  });

  it('keeps cart specs, guest checkout items, and review comments within backend limits', async () => {
    const { cartApi, orderApi, reviewApi } = require('./index');
    const oversizedSpecs = 's'.repeat(1200);
    const oversizedComment = 'c'.repeat(1200);

    await cartApi.addItem(0, 5, 1, oversizedSpecs);
    await orderApi.guestCheckout({
      guestEmail: 'guest@example.com',
      guestName: 'Guest',
      guestPhone: '5550100',
      shippingAddress: 'Address',
      paymentMethod: 'stripe',
      items: Array.from({ length: 90 }, (_, index) => ({
        productId: index + 1,
        quantity: 1,
        selectedSpecs: oversizedSpecs,
      })),
    });
    await reviewApi.create(3, 9, 5, oversizedComment);

    expect(mockPost.mock.calls[0][0]).toBe('/cart/me/add');
    expect(mockPost.mock.calls[0][2].params.selectedSpecs).toHaveLength(1000);
    expect(mockPost.mock.calls[1][0]).toBe('/orders/checkout/guest');
    expect(mockPost.mock.calls[1][1].items).toHaveLength(80);
    expect(mockPost.mock.calls[1][1].items[0].selectedSpecs).toHaveLength(1000);
    expect(mockPost.mock.calls[2][0]).toBe('/reviews/product/3');
    expect(mockPost.mock.calls[2][1].comment).toHaveLength(1000);
  });

  it('normalizes admin coupon upsert payloads to the backend DTO contract', async () => {
    const { adminApi } = require('./admin');

    await adminApi.createCoupon({
      id: 99,
      name: '  Spring\u0000   Deal  ',
      couponType: ' discount ',
      scope: ' public ',
      status: ' active ',
      thresholdAmount: '100.50',
      reductionAmount: null,
      discountPercent: 150,
      maxDiscountAmount: '25.25',
      totalQuantity: 200000,
      startAt: ' 2026-06-09T10:00:00 ',
      endAt: ' 2026-06-10T10:00:00 ',
      description: 'd'.repeat(1200),
      claimedQuantity: 5,
      remainingQuantity: 10,
      createdAt: '2026-06-09T00:00:00',
    } as any);
    await adminApi.updateCoupon(7, {
      name: '  Full   cut  ',
      couponType: ' full_reduction ',
      reductionAmount: '30',
      maxDiscountAmount: undefined,
    } as any);

    expect(mockPost.mock.calls[0][0]).toBe('/admin/coupons');
    expect(mockPost.mock.calls[0][1]).toEqual({
      name: 'Spring Deal',
      couponType: 'DISCOUNT',
      scope: 'PUBLIC',
      status: 'ACTIVE',
      thresholdAmount: 100.5,
      reductionAmount: null,
      discountPercent: 99,
      maxDiscountAmount: 25.25,
      totalQuantity: 100000,
      startAt: '2026-06-09T10:00:00',
      endAt: '2026-06-10T10:00:00',
      description: 'd'.repeat(1000),
    });
    expect(mockPost.mock.calls[0][1]).not.toHaveProperty('id');
    expect(mockPost.mock.calls[0][1]).not.toHaveProperty('claimedQuantity');
    expect(mockPost.mock.calls[0][1]).not.toHaveProperty('remainingQuantity');
    expect(mockPost.mock.calls[0][1]).not.toHaveProperty('createdAt');
    expect(mockPut.mock.calls[0][0]).toBe('/admin/coupons/7');
    expect(mockPut.mock.calls[0][1]).toEqual({
      name: 'Full cut',
      couponType: 'FULL_REDUCTION',
      reductionAmount: 30,
      maxDiscountAmount: null,
    });
  });

  it('propagates lifecycle abort signals through coupon and support mutations', async () => {
    const { adminApi } = require('./admin');
    const { adminSupportApi } = require('./admin');
    const controller = new AbortController();
    const options = { signal: controller.signal };

    await adminApi.createCoupon({ name: 'Spring', couponType: 'FULL_REDUCTION' }, options);
    await adminApi.updateCoupon(7, { name: 'Spring', couponType: 'FULL_REDUCTION' }, options);
    await adminApi.deleteCoupon(7, options);
    await adminApi.grantCoupon(7, [11], 10, options);
    await adminApi.runPetBirthdayCoupons(options);
    await adminApi.updatePetBirthdayCouponConfig({ enabled: true }, options);
    await adminSupportApi.sendMessage(8, 'reply', options);
    await adminSupportApi.markRead(8, options);
    await adminSupportApi.closeSession(8, options);
    await adminSupportApi.assignSession(8, options);
    await adminSupportApi.reopenSession(8, options);
    await adminSupportApi.reissueBirthdayCoupons(8, options);
    await adminSupportApi.getUnreadCount(options);

    const callsWithSignal = [
      ...mockPost.mock.calls,
      ...mockPut.mock.calls,
      ...mockDelete.mock.calls,
      ...mockGet.mock.calls,
    ].filter((call: unknown[]) => call.some((value: unknown) => value && typeof value === 'object' && 'signal' in value && value.signal === controller.signal));

    expect(callsWithSignal).toHaveLength(13);
  });

  it('rejects admin coupon upsert payloads missing backend required fields', () => {
    const { adminApi } = require('./admin');

    expect(() => adminApi.createCoupon({ name: 'Spring' } as any)).toThrow('Coupon type is required');
    expect(() => adminApi.updateCoupon(7, { couponType: 'DISCOUNT' } as any)).toThrow('Coupon name is required');
    expect(() => adminApi.createCoupon({ name: '   ', couponType: '   ' } as any)).toThrow('Coupon name is required');
    expect(() => adminApi.updateCoupon(7, undefined as any)).toThrow('Coupon name is required');

    expect(mockPost).not.toHaveBeenCalled();
    expect(mockPut).not.toHaveBeenCalled();
  });

  it('clears order tracking cache when cancelling an order', async () => {
    const { orderApi } = require('./index');

    await orderApi.track(' CACHECANCEL730 ', ' USER@Example.COM ');
    await orderApi.track(' CACHECANCEL730 ', ' USER@Example.COM ');
    await orderApi.cancel(8, ' USER@Example.COM ', ' CACHECANCEL730 ');
    await orderApi.track(' CACHECANCEL730 ', ' USER@Example.COM ');

    const trackCalls = mockPost.mock.calls.filter((call) => call[0] === '/orders/track');
    expect(trackCalls).toHaveLength(2);
    expect(mockPost.mock.calls.some((call) => call[0] === '/orders/guest/8/cancel')).toBe(true);
  });

  it('normalizes review and question params and text payloads', async () => {
    const { reviewApi, questionApi } = require('./index');
const { adminApi } = require('./admin');

    await reviewApi.create(3, '9' as unknown as number, 9, '  Great   bowl  ');
    await questionApi.ask(4, '  Is   it washable?  ');
    await adminApi.answerQuestion('5' as unknown as number, '  Yes   it is  ');

    expect(mockPost.mock.calls[0][0]).toBe('/reviews/product/3');
    expect(mockPost.mock.calls[0][1]).toEqual({ orderId: 9, rating: 5, comment: 'Great bowl' });
    expect(mockPost.mock.calls[1][0]).toBe('/product-questions/product/4');
    expect(mockPost.mock.calls[1][1]).toEqual({ question: 'Is it washable?' });
    expect(mockPut.mock.calls[0][0]).toBe('/admin/questions/5/answer');
    expect(mockPut.mock.calls[0][1]).toEqual({ answer: 'Yes it is' });
  });

  it('caches product reviews and questions until content changes', async () => {
    const { reviewApi, questionApi } = require('./index');

    await reviewApi.getAll(777);
    await reviewApi.getAll(777);
    await questionApi.getByProduct(778);
    await questionApi.getByProduct(778);
    await reviewApi.create(777, 1, 5, '  Great  ');
    await questionApi.ask(778, '  Washable?  ');
    await reviewApi.getAll(777);
    await questionApi.getByProduct(778);

    expect(mockGet.mock.calls.map((call) => call[0])).toEqual([
      '/reviews/product/777',
      '/product-questions/product/778',
      '/reviews/product/777',
      '/product-questions/product/778',
    ]);
    expect(mockGet.mock.calls[1][1]).toEqual(expect.objectContaining({ skipAuthHeader: true, skipAuthRedirect: true }));
    expect(mockGet.mock.calls[3][1]).toEqual(expect.objectContaining({ skipAuthHeader: true, skipAuthRedirect: true }));
    expect(mockGet.mock.calls[0][1]).toEqual(expect.objectContaining({ skipAuthHeader: true, skipAuthRedirect: true }));
    expect(mockGet.mock.calls[2][1]).toEqual(expect.objectContaining({ skipAuthHeader: true, skipAuthRedirect: true }));
  });

  it('normalizes category, brand, address, and wishlist identifiers', async () => {
    const { categoryApi, brandApi, addressApi, wishlistApi } = require('./index');

    await categoryApi.getAll({ parentId: -2, level: 2.2 });
    await categoryApi.getChildren('6' as unknown as number);
    await brandApi.delete(5);
    await addressApi.setDefault(12);
    await wishlistApi.toggle(0, '14' as unknown as number);

    expect(mockGet.mock.calls[0][1]).toEqual(expect.objectContaining({ params: { parentId: undefined, level: undefined } }));
    expect(mockGet.mock.calls[1][1]).toEqual(expect.objectContaining({ params: { parentId: 6 } }));
    expect(mockGet.mock.calls[0][1]).toEqual(expect.objectContaining({ skipAuthHeader: true, skipAuthRedirect: true }));
    expect(mockGet.mock.calls[1][1]).toEqual(expect.objectContaining({ skipAuthHeader: true, skipAuthRedirect: true }));
    expect(mockDelete.mock.calls[0][0]).toBe('/brands/5');
    expect(mockPut.mock.calls[0][0]).toBe('/addresses/12/default');
    expect(mockPost.mock.calls[0][2]).toEqual({ params: { productId: 14 } });
  });

  it('caches category and brand lists until catalog metadata changes', async () => {
    const { categoryApi, brandApi } = require('./index');

    await categoryApi.create({ name: 'Cache reset' });
    await brandApi.create({ name: 'Cache reset' });
    mockGet.mockClear();
    mockPost.mockClear();

    await categoryApi.getAll({ parentId: -2, level: 2.2 });
    await categoryApi.getAll({ parentId: -2, level: 2.2 });
    await categoryApi.getChildren(6);
    await categoryApi.getChildren(6);
    await brandApi.getAll({ activeOnly: true });
    await brandApi.getAll({ activeOnly: true });
    await categoryApi.create({ name: 'Beds' });
    await brandApi.update(3, { name: 'Acme' });
    await categoryApi.getAll({ parentId: -2, level: 2.2 });
    await brandApi.getAll({ activeOnly: true });

    expect(mockGet.mock.calls.map((call) => call[0])).toEqual([
      '/categories',
      '/categories',
      '/brands',
      '/categories',
      '/brands',
    ]);
    mockGet.mock.calls.forEach((call) => {
      expect(call[1]).toEqual(expect.objectContaining({ skipAuthHeader: true, skipAuthRedirect: true }));
    });
  });

  it('caches address lookups until an address mutation invalidates them', async () => {
    const { addressApi } = require('./index');

    await addressApi.getByUser(0);
    await addressApi.getByUser(0);
    await addressApi.getDefault(0);
    await addressApi.getDefault(0);
    await addressApi.setDefault(3);
    await addressApi.getByUser(0);

    expect(mockGet.mock.calls.map((call) => call[0])).toEqual([
      '/addresses/me',
      '/addresses/me/default',
      '/addresses/me',
    ]);
  });

  it('clears storefront coupon caches after admin coupon changes', async () => {
    const { couponApi } = require('./index');
const { adminApi } = require('./admin');

    await couponApi.claim(99, 0);
    mockGet.mockClear();
    mockPost.mockClear();

    await couponApi.getPublic();
    await couponApi.getPublic();
    await adminApi.createCoupon({ name: 'Spring', couponType: 'FULL_REDUCTION' });
    await couponApi.getPublic();

    expect(mockGet.mock.calls.map((call) => call[0])).toEqual([
      '/coupons/public',
      '/coupons/public',
    ]);
    mockGet.mock.calls.forEach((call) => {
      expect(call[1]).toEqual(expect.objectContaining({ skipAuthHeader: true, skipAuthRedirect: true }));
    });
  });

  it('normalizes admin mutation and batch payload ids', async () => {
    const { adminApi } = require('./admin');

    await adminApi.updateOrderStatus(3, ' SHIPPED ', '  TN\u0000   1 ', '  DHL ');
    await adminApi.getOrdersPage({ status: ' PENDING_SHIPMENT ', search: '  TN\u0000   1 ', quick: ' SLA_OVERDUE ', page: 2, size: 200 });
    await adminApi.exportOrders(' REFUNDED ', '  order   9 ', ' REFUNDED ');
    await adminApi.batchShipOrders([1, '2', 2, -4, 5.5] as unknown as number[], '  PKG   ', '  UPS  ');
    await adminApi.batchUpdateProductStatus([7, 7, Infinity, 8] as unknown as number[], ' INACTIVE ');
    await adminApi.batchAdjustStock({
      productIds: [11, 11, '12', -3, 0] as unknown as number[],
      mode: ' increase ' as unknown as 'INCREASE',
      amount: 25.9,
    });
    await adminApi.exportInventory({ keyword: '  cat\u0000  food ', categoryId: 4, level: ' CRITICAL ' });
    await adminApi.grantCoupon(9, [10, 10, '11', -2] as unknown as number[]);
    await adminApi.getCouponSummary();
    await adminApi.grantCoupon(9, [1, 2, 3, 4], 2);

    expect(mockPut.mock.calls[0][0]).toBe('/admin/orders/3/status');
    expect(mockPut.mock.calls[0][1]).toEqual({ status: 'SHIPPED', trackingNumber: 'TN 1', trackingCarrierCode: 'DHL' });
    expect(mockGet.mock.calls[0][0]).toBe('/admin/orders/page');
    expect(mockGet.mock.calls[0][1]).toEqual({ params: { status: 'PENDING_SHIPMENT', search: 'TN 1', quick: 'SLA_OVERDUE', page: 2, size: 100 } });
    expect(mockGet.mock.calls[1][0]).toBe('/admin/orders/export');
    expect(mockGet.mock.calls[1][1]).toEqual({ params: { status: 'REFUNDED', search: 'order 9', quick: 'REFUNDED' }, responseType: 'blob' });
    expect(mockGet.mock.calls[2][0]).toBe('/admin/products/inventory/export');
    expect(mockGet.mock.calls[2][1]).toEqual({ params: { keyword: 'cat food', categoryId: 4, level: 'critical' }, responseType: 'blob' });
    expect(mockGet.mock.calls[3][0]).toBe('/admin/coupons/summary');
    expect(mockPost.mock.calls[0][1]).toEqual({ orderIds: [1, 2], trackingPrefix: 'PKG', trackingCarrierCode: 'UPS' });
    expect(mockPost.mock.calls[1][1]).toEqual({ productIds: [7, 8], status: 'INACTIVE' });
    expect(mockPost.mock.calls[2][0]).toBe('/admin/products/batch-stock');
    expect(mockPost.mock.calls[2][1]).toEqual({ productIds: [11, 12], mode: 'INCREASE', amount: 25 });
    expect(mockPost.mock.calls[3][0]).toBe('/admin/coupons/9/grant');
    expect(mockPost.mock.calls[3][1]).toEqual({ userIds: [10, 11] });
    expect(mockPost.mock.calls[4][0]).toBe('/admin/coupons/9/grant');
    expect(mockPost.mock.calls[4][1]).toEqual({ userIds: [1, 2] });
  });

  it('caps admin coupon page size to the table maximum', async () => {
    const { adminApi } = require('./admin');

    await adminApi.getCoupons({
      keyword: '  summer\u0000   sale  ',
      status: ' active ',
      scope: ' public ',
      page: 0,
      size: 5000,
    });

    expect(mockGet.mock.calls[0]).toEqual([
      '/admin/coupons',
      { params: { keyword: 'summer sale', status: 'ACTIVE', scope: 'PUBLIC', page: 1, size: 100 } },
    ]);
  });

  it('keeps admin bug list pagination zero-based like public product pages', async () => {
    const { adminApi } = require('./admin');

    await adminApi.getBugs({
      keyword: '  checkout\u0000   bug  ',
      status: ' open ',
      severity: ' high ',
      module: ' frontend ',
      page: -4,
      size: 5000,
      scanQueueOnly: true,
    });
    await adminApi.getBugs({ page: 2, size: 25 });

    expect(mockGet.mock.calls[0]).toEqual([
      '/admin/bugs',
      { params: { page: 0, size: 100, status: 'OPEN', severity: 'HIGH', module: 'FRONTEND', keyword: 'checkout bug', scanQueueOnly: true } },
    ]);
    expect(mockGet.mock.calls[1]).toEqual([
      '/admin/bugs',
      { params: { page: 2, size: 25, status: undefined, severity: undefined, module: undefined, keyword: undefined, scanQueueOnly: false } },
    ]);
  });

  it('normalizes system alert batch action and purge payloads', async () => {
    const { adminApi } = require('./admin');

    await adminApi.acknowledgeAlerts([4, '5', 5, 0, -2, 7.7] as unknown as number[], '  ack\u0000   note  ', 3);
    await adminApi.resolveAlerts([9, 9, Number.NaN, 10] as unknown as number[], '  resolve   note  ');
    await adminApi.purgeResolvedAlerts(99999);

    expect(mockPost.mock.calls[0]).toEqual([
      '/admin/alerts/batch/acknowledge',
      { ids: [4, 5], note: 'ack note' },
    ]);
    expect(mockPost.mock.calls[1]).toEqual([
      '/admin/alerts/batch/resolve',
      { ids: [9, 10], note: 'resolve note' },
    ]);
    expect(mockPost.mock.calls[2]).toEqual([
      '/admin/alerts/purge-resolved',
      null,
      { params: { retentionDays: 3650 } },
    ]);
  });

  it('normalizes IP blacklist filters and batch release payloads', async () => {
    const { adminApi } = require('./admin');

    await adminApi.getIpBlacklist({
      status: ' BLOCKED ',
      source: ' LOGIN ',
      ipAddress: ' 203.0.113.10\u0000 ',
      limit: 99999,
    });
    await adminApi.releaseIpBlacklistEntries([8, '9', 9, 0, -3, 10.5] as unknown as number[], '  release\u0000   note  ', 2);

    expect(mockGet.mock.calls[0]).toEqual([
      '/admin/ip-blacklist',
      { params: { status: 'BLOCKED', source: 'LOGIN', ipAddress: '203.0.113.10', limit: 1000 } },
    ]);
    expect(mockPost.mock.calls[0]).toEqual([
      '/admin/ip-blacklist/batch/release',
      { ids: [8, 9], note: 'release note' },
    ]);
  });

  it('passes cancellation signals through blacklist, review, and logistics mutations', async () => {
    const { logisticsApi, reviewApi } = require('./index');
    const { adminApi } = require('./admin');
    const signal = new AbortController().signal;

    await adminApi.blockIpAddress({ ipAddress: '203.0.113.20' }, { signal });
    await adminApi.releaseIpBlacklistEntry(8, { signal });
    await adminApi.releaseIpBlacklistEntries([8], 'release', 100, { signal });
    await reviewApi.uploadImage(new File(['image'], 'review.png', { type: 'image/png' }), { signal });
    await reviewApi.create(9, 8, 5, 'Helpful', [], { signal });
    await logisticsApi.track('4Z999', undefined, undefined, undefined, undefined, { signal, bypassCache: true });

    expect(mockPost.mock.calls[0][2]).toEqual({ signal });
    expect(mockPost.mock.calls[1][2]).toEqual({ signal });
    expect(mockPost.mock.calls[2][2]).toEqual({ signal });
    expect(mockPost.mock.calls[3][2]).toEqual({ signal });
    expect(mockPost.mock.calls[4][2]).toEqual({ signal });
    expect(mockGet.mock.calls[0][1]).toEqual(expect.objectContaining({ signal }));
  });

  it('normalizes audit log filters, summary params, export params, and purge retention', async () => {
    const { adminApi } = require('./admin');

    await adminApi.getAuditLogs({
      action: ' ORDER_EXPORT\u0000 ',
      result: ' SUCCESS ',
      actorUsername: ' admin\u0000 user ',
      resourceType: ' ORDER ',
      startAt: ' 2026-05-24T10:00:00 ',
      endAt: ' 2026-05-24T12:00:00 ',
      limit: 99999,
    });
    await adminApi.getAuditLogSummary({ action: ' LOGIN ', topLimit: 999 });
    await adminApi.exportAuditLogs({ result: ' FAILURE ', actorUsername: ' jane   doe ' });
    await adminApi.purgeAuditLogs(99999);

    expect(mockGet.mock.calls[0]).toEqual([
      '/admin/audit-logs',
      {
        params: {
          action: 'ORDER_EXPORT',
          result: 'SUCCESS',
          actorUsername: 'admin user',
          resourceType: 'ORDER',
          startAt: '2026-05-24T10:00:00',
          endAt: '2026-05-24T12:00:00',
          limit: 1000,
        },
      },
    ]);
    expect(mockGet.mock.calls[1]).toEqual([
      '/admin/audit-logs/summary',
      {
        params: {
          action: 'LOGIN',
          result: undefined,
          actorUsername: undefined,
          resourceType: undefined,
          startAt: undefined,
          endAt: undefined,
          topLimit: 50,
        },
      },
    ]);
    expect(mockGet.mock.calls[2]).toEqual([
      '/admin/audit-logs/export',
      {
        params: {
          action: undefined,
          result: 'FAILURE',
          actorUsername: 'jane doe',
          resourceType: undefined,
          startAt: undefined,
          endAt: undefined,
        },
        responseType: 'blob',
      },
    ]);
    expect(mockPost.mock.calls[0]).toEqual([
      '/admin/audit-logs/purge',
      null,
      { params: { retentionDays: 3650 } },
    ]);
  });

  it('requests admin announcement summary for CMS health panels', async () => {
    const { adminApi } = require('./admin');

    await adminApi.getAnnouncementSummary();
    await adminApi.getAnnouncements();

    expect(mockGet.mock.calls.map((call) => call[0])).toEqual([
      '/admin/announcements/summary',
      '/admin/announcements',
    ]);
  });

  it('caches admin dashboard and keeps operational health endpoints explicit', async () => {
    const { adminApi } = require('./admin');

    await adminApi.getDashboard();
    await adminApi.getDashboard();
    await adminApi.getAlertSummary();
    await adminApi.getIpBlacklistStatus();
    await adminApi.updateOrderStatus(10, 'SHIPPED');
    await adminApi.getDashboard();

    expect(mockGet.mock.calls.map((call) => call[0])).toEqual([
      '/admin/dashboard',
      '/admin/alerts/summary',
      '/admin/ip-blacklist/status',
      '/admin/dashboard',
    ]);
  });

  it('caches bounded admin order pages while normalizing filters until order mutations', async () => {
    const { adminApi } = require('./admin');

    await adminApi.getOrders(' PENDING ');
    await adminApi.getOrders('PENDING');
    await adminApi.getOrdersPage({ status: ' PAID ', search: '  order   7 ', quick: ' OVERDUE ', page: 1, size: 500 });
    await adminApi.getOrdersPage({ status: 'PAID', search: 'order 7', quick: 'OVERDUE', page: 1, size: 100 });
    await adminApi.batchShipOrders([1, 2], ' PKG ');
    await adminApi.getOrders('PENDING');

    expect(mockGet.mock.calls.map((call) => call[0])).toEqual([
      '/admin/orders/page',
      '/admin/orders/page',
      '/admin/orders/page',
    ]);
    expect(mockGet.mock.calls[1][1]).toEqual({
      params: { status: 'PAID', search: 'order 7', quick: 'OVERDUE', page: 1, size: 100 },
    });
  });

  it('caches admin reviews until review moderation changes', async () => {
    const { adminApi } = require('./admin');

    await adminApi.getReviews();
    await adminApi.getReviews();
    await adminApi.replyReview(5, '  Thanks   for sharing  ');
    await adminApi.getReviews();

    expect(mockGet.mock.calls.map((call) => call[0])).toEqual([
      '/admin/reviews',
      '/admin/reviews',
    ]);
    expect(mockPut.mock.calls[0][1]).toEqual({ reply: 'Thanks for sharing' });
  });

  it('requests admin question summary and normalizes queue filters', async () => {
    const { adminApi } = require('./admin');

    await adminApi.getQuestionSummary();
    await adminApi.getQuestions({ status: ' unanswered ', limit: 99999 });

    expect(mockGet.mock.calls[0][0]).toBe('/admin/questions/summary');
    expect(mockGet.mock.calls[1]).toEqual([
      '/admin/questions',
      { params: { status: 'UNANSWERED', limit: 1000 } },
    ]);
  });

  it('caches admin question queues until an answer invalidates them', async () => {
    const { adminApi } = require('./admin');

    await adminApi.getQuestions({ status: 'UNANSWERED', limit: 200 });
    await adminApi.getQuestions({ status: ' unanswered ', limit: 200 });
    await adminApi.answerQuestion(12, '  It   fits small dogs.  ');
    await adminApi.getQuestions({ status: 'UNANSWERED', limit: 200 });

    expect(mockGet.mock.calls.map((call) => call[0])).toEqual([
      '/admin/questions',
      '/admin/questions',
    ]);
    expect(mockPut.mock.calls[0]).toEqual([
      '/admin/questions/12/answer',
      { answer: 'It fits small dogs.' },
    ]);
  });

  it('caches admin users and roles while normalizing user filters', async () => {
    const { adminApi } = require('./admin');

    await adminApi.getUsers({ keyword: '  jane\u0000   doe ', role: ' ADMIN ', status: ' ACTIVE ' });
    await adminApi.getUsers({ keyword: 'jane doe', role: 'ADMIN', status: 'ACTIVE' });
    await adminApi.getRoles();
    await adminApi.getRoles();
    await adminApi.updateUser(9, {
      status: ' banned ',
      address: '  Operations   desk  ',
      email: 'attacker@example.com',
      phone: '5550100',
      role: 'SUPER_ADMIN',
      roleCode: 'OPS',
    } as any);
    await adminApi.getUsers({ keyword: 'jane doe', role: 'ADMIN', status: 'ACTIVE' });
    await adminApi.saveRole({ code: 'OPS' });
    await adminApi.getRoles();

    expect(mockGet.mock.calls.map((call) => call[0])).toEqual([
      '/admin/users',
      '/admin/roles',
      '/admin/users',
      '/admin/roles',
    ]);
    expect(mockGet.mock.calls[0][1]).toEqual({
      params: { keyword: 'jane doe', role: 'ADMIN', status: 'ACTIVE', page: 1, size: 100 },
    });
    expect(mockPut.mock.calls[0]).toEqual([
      '/admin/users/9',
      { address: 'Operations desk', status: 'BANNED' },
    ]);
  });

  it('keeps role-code cache invalidation on the dedicated role-code endpoint', () => {
    const source = readApiSource();
    const updateUserSource = source.slice(
      source.indexOf('updateUser: (id: number, user: AdminUserUpdatePayload, options?: ApiRequestOptions)'),
      source.indexOf('assignUserRole: (id: number, roleCode: string, options?: ApiRequestOptions)'),
    );
    const assignUserRoleSource = source.slice(
      source.indexOf('assignUserRole: (id: number, roleCode: string, options?: ApiRequestOptions)'),
      source.indexOf('getMyPermissions:', source.indexOf('assignUserRole: (id: number, roleCode: string, options?: ApiRequestOptions)')),
    );

    expect(updateUserSource).not.toContain('user.roleCode');
    expect(updateUserSource).not.toContain('roleCode');
    expect(assignUserRoleSource).toContain("api.put<User>(`/admin/users/${toPathId(id)}/role-code`");
    expect(assignUserRoleSource).toContain('clearAdminPermissionsCache();');
    expect(assignUserRoleSource).toContain('clearAdminRoleCache();');
    expect(assignUserRoleSource).toContain("dispatchDomEvent('shop:admin-permissions-updated')");
  });

  it('normalizes admin user summary filters for account health panels', async () => {
    const { adminApi } = require('./admin');

    await adminApi.getUserSummary({ keyword: '  jane\u0000   doe ', role: ' ADMIN ', status: ' ACTIVE ' });

    expect(mockGet.mock.calls[0]).toEqual([
      '/admin/users/summary',
      { params: { keyword: 'jane doe', role: 'ADMIN', status: 'ACTIVE' } },
    ]);
  });

  it('uses the role-code endpoint for user demotion requests', async () => {
    const { adminApi } = require('./admin');

    await adminApi.assignUserRole(9, ' USER ');

    expect(mockPut.mock.calls[0]).toEqual([
      '/admin/users/9/role-code',
      { roleCode: 'USER' },
    ]);
  });

  it('lets the browser set multipart upload boundaries', async () => {
    const { petGalleryApi } = require('./index');
const { adminApi } = require('./admin');
    const csvFile = new File(['id,name,description,price,stock,categoryId\n'], 'products.csv', { type: 'text/csv' });
    const imageFile = new File(['image'], 'pet.jpg', { type: 'image/jpeg' });
    const bugAttachment = new File(['screenshot'], 'bug.png', { type: 'image/png' });

    await adminApi.importProducts(csvFile);
    await adminApi.previewImportProducts(csvFile);
    await petGalleryApi.upload(imageFile);
    await adminApi.uploadBugAttachment(bugAttachment);

    expect(mockPost.mock.calls[0][0]).toBe('/admin/products/import');
    expect(mockPost.mock.calls[0][1]).toBeInstanceOf(FormData);
    expect(mockPost.mock.calls[0][2]).toBeUndefined();
    expect(mockPost.mock.calls[1][0]).toBe('/admin/products/import/preview');
    expect(mockPost.mock.calls[1][1]).toBeInstanceOf(FormData);
    expect(mockPost.mock.calls[1][2]).toBeUndefined();
    expect(mockPost.mock.calls[2][0]).toBe('/pet-gallery');
    expect(mockPost.mock.calls[2][1]).toBeInstanceOf(FormData);
    expect(mockPost.mock.calls[2][2]).toBeUndefined();
    expect(mockPost.mock.calls[3][0]).toBe('/admin/bugs/attachments');
    expect(mockPost.mock.calls[3][1]).toBeInstanceOf(FormData);
    expect(mockPost.mock.calls[3][2]).toBeUndefined();
  });

  it('does not coalesce multipart uploads', async () => {
    const { adminApi } = require('./admin');
    const csvFile = new File(['id,name,description,price,stock,categoryId\n'], 'products.csv', { type: 'text/csv' });
    const resolvers: Array<(value: unknown) => void> = [];
    mockPost.mockImplementation(() => new Promise((resolve) => {
      resolvers.push(resolve);
    }));

    const first = adminApi.importProducts(csvFile);
    const second = adminApi.importProducts(csvFile);

    expect(mockPost).toHaveBeenCalledTimes(2);
    resolvers[0]({ data: { imported: 1 } });
    resolvers[1]({ data: { imported: 2 } });
    await Promise.all([first, second]);
  });

  it('requests typed product import history with a bounded limit', async () => {
    const { adminApi } = require('./admin');

    await adminApi.getProductImportHistory(999);

    expect(mockGet.mock.calls[0]).toEqual([
      '/admin/products/import/history',
      { params: { limit: 20 } },
    ]);
  });

  it('normalizes product URL imports before requesting a preview', async () => {
    const { adminApi } = require('./admin');

    await adminApi.importProductFromUrl('  https://item.taobao.com/item.htm?id=123  ');

    expect(mockPost.mock.calls[0]).toEqual([
      '/admin/products/import-url',
      { url: 'https://item.taobao.com/item.htm?id=123' },
    ]);
  });

  it('covers notification self and explicit user route variants', async () => {
    const { notificationApi } = require('./index');
const { adminApi } = require('./admin');
    const broadcastPayload = {
      type: 'SYSTEM',
      title: 'Maintenance',
      message: 'Window starts soon',
      contentFormat: 'TEXT',
    };

    await notificationApi.getByUser(0, true, -5, 999);
    await notificationApi.getForUser('7' as unknown as number, -2, 999);
    await notificationApi.getUnreadCount(0, true);
    await notificationApi.getUnreadCountForUser('7' as unknown as number);
    await notificationApi.markAsRead('4' as unknown as number, 7);
    await notificationApi.markAllAsRead();
    await notificationApi.markAllAsReadForUser('7' as unknown as number);
    await notificationApi.delete('4' as unknown as number, 7);
    await adminApi.broadcastNotification(broadcastPayload);

    expect(mockGet.mock.calls[0]).toEqual([
      '/notifications/me',
      { params: { page: 1, size: 100 } },
    ]);
    expect(mockGet.mock.calls[1]).toEqual([
      '/notifications',
      { params: { userId: 7, page: 1, size: 100 } },
    ]);
    expect(mockGet.mock.calls[2][0]).toBe('/notifications/me/unread-count');
    expect(mockGet.mock.calls[3]).toEqual([
      '/notifications/unread-count',
      { params: { userId: 7 } },
    ]);
    expect(mockPut.mock.calls[0][0]).toBe('/notifications/4/read');
    expect(mockPut.mock.calls[1][0]).toBe('/notifications/me/read-all');
    expect(mockPut.mock.calls[2]).toEqual([
      '/notifications/read-all',
      null,
      { params: { userId: 7 } },
    ]);
    expect(mockDelete.mock.calls[0][0]).toBe('/notifications/4');
    expect(mockPost.mock.calls[0]).toEqual([
      '/admin/notifications/broadcast',
      broadcastPayload,
    ]);
  });

  it('passes notification abort signals through isolated requests', async () => {
    jest.resetModules();
    const firstController = new AbortController();
    const secondController = new AbortController();
    mockGet
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({ data: [] });

    const { notificationApi } = require('./index');

    await notificationApi.getByUser(0, false, 1, 50, { signal: firstController.signal });
    await notificationApi.getByUser(0, false, 1, 50, { signal: secondController.signal });

    expect(mockGet).toHaveBeenCalledTimes(2);
    expect(mockGet.mock.calls[0]).toEqual([
      '/notifications/me',
      expect.objectContaining({
        params: { page: 1, size: 50 },
        signal: firstController.signal,
      }),
    ]);
    expect(mockGet.mock.calls[1]).toEqual([
      '/notifications/me',
      expect.objectContaining({
        params: { page: 1, size: 50 },
        signal: secondController.signal,
      }),
    ]);
  });

  it('passes admin diagnostics abort signals through to the request config', async () => {
    jest.resetModules();
    const statusController = new AbortController();
    const registryController = new AbortController();
    mockGet
      .mockResolvedValueOnce({ data: {} })
      .mockResolvedValueOnce({ data: {} });

    const { adminApi } = require('./admin');

    await adminApi.getSystemStatus({ signal: statusController.signal });
    await adminApi.getRegistryStatus({ signal: registryController.signal });

    expect(mockGet.mock.calls[0]).toEqual([
      '/admin/system/status',
      expect.objectContaining({ signal: statusController.signal }),
    ]);
    expect(mockGet.mock.calls[1]).toEqual([
      '/admin/registry',
      expect.objectContaining({ signal: registryController.signal }),
    ]);
  });

  it('passes detail and support-message abort signals through to request configs', async () => {
    jest.resetModules();
    const detailController = new AbortController();
    const messageController = new AbortController();
    mockGet
      .mockResolvedValueOnce({ data: { id: 7 } })
      .mockResolvedValueOnce({ data: [] });

    const { adminApi, adminSupportApi } = require('./admin');

    await adminApi.getBug(7, { signal: detailController.signal });
    await adminApi.getOrder(9, { signal: detailController.signal });
    await adminSupportApi.getMessages(42, { limit: 80 }, { signal: messageController.signal });

    expect(mockGet.mock.calls[0]).toEqual([
      '/admin/bugs/7',
      expect.objectContaining({ signal: detailController.signal }),
    ]);
    expect(mockGet.mock.calls[1]).toEqual([
      '/admin/orders/9',
      expect.objectContaining({ signal: detailController.signal }),
    ]);
    expect(mockGet.mock.calls[2]).toEqual([
      '/admin/support/sessions/42/messages',
      expect.objectContaining({
        params: { limit: 80, afterId: undefined },
        signal: messageController.signal,
      }),
    ]);
  });

  it('passes abort signals through customer support mutations and order details', async () => {
    jest.resetModules();
    const controller = new AbortController();
    mockGet.mockResolvedValue({ data: [] });
    mockPost.mockResolvedValue({ data: {} });
    mockPut.mockResolvedValue({ data: {} });

    const { orderApi, supportApi } = require('./index');
    const options = { signal: controller.signal };

    await supportApi.sendMessage('reply', 12, options);
    await supportApi.sendGuestMessage('guest reply', 'SO-12', 'guest@example.com', 12, options);
    await supportApi.markRead(12, options);
    await supportApi.closeSession(12, options);
    await supportApi.markGuestRead(12, 'SO-12', 'guest@example.com', options);
    await orderApi.getById(12, undefined, undefined, options);
    await orderApi.getItems(12, undefined, undefined, options);

    expect(mockPost.mock.calls.some((call) => call[0] === '/support/messages' && call[2].signal === controller.signal)).toBe(true);
    expect(mockPost.mock.calls.some((call) => call[0] === '/support/guest/messages' && call[2].signal === controller.signal)).toBe(true);
    expect(mockPut.mock.calls.some((call) => call[0] === '/support/sessions/12/read' && call[2].signal === controller.signal)).toBe(true);
    expect(mockPut.mock.calls.some((call) => call[0] === '/support/sessions/12/close' && call[2].signal === controller.signal)).toBe(true);
    expect(mockPut.mock.calls.some((call) => call[0] === '/support/guest/sessions/12/read' && call[2].signal === controller.signal)).toBe(true);
    expect(mockGet.mock.calls.some((call) => call[0] === '/orders/12' && call[1].signal === controller.signal)).toBe(true);
    expect(mockGet.mock.calls.some((call) => call[0] === '/orders/12/items' && call[1].signal === controller.signal)).toBe(true);
  });

  it('passes abort signals through storefront mutation request configs', async () => {
    jest.resetModules();
    const controller = new AbortController();
    const { cartApi, orderApi, wishlistApi, notificationApi, petProfileApi, petGalleryApi, addressApi } = require('./index');

    await cartApi.addItem(0, 8, 1, undefined, { signal: controller.signal });
    await cartApi.removeItem(8, { signal: controller.signal });
    await orderApi.checkout({ cartItemIds: [8], shippingAddress: 'addr', paymentMethod: 'card' }, { signal: controller.signal });
    await wishlistApi.toggle(0, 8, { signal: controller.signal });
    await notificationApi.markAsRead(8, undefined, { signal: controller.signal });
    await petProfileApi.update(8, { name: 'Milo' }, { signal: controller.signal });
    await petGalleryApi.like(8, { signal: controller.signal });
    await addressApi.delete(8, { signal: controller.signal });

    expect(mockPost.mock.calls.some((call) => call[0] === '/cart/me/add' && call[2].signal === controller.signal)).toBe(true);
    expect(mockPost.mock.calls.some((call) => call[0] === '/orders/checkout/me' && call[2].signal === controller.signal)).toBe(true);
    expect(mockPost.mock.calls.some((call) => call[0] === '/wishlist/me/toggle' && call[2].signal === controller.signal)).toBe(true);
    expect(mockPut.mock.calls.some((call) => call[0] === '/notifications/8/read' && call[2].signal === controller.signal)).toBe(true);
    expect(mockPut.mock.calls.some((call) => call[0] === '/pet-profiles/8' && call[2].signal === controller.signal)).toBe(true);
    expect(mockPost.mock.calls.some((call) => call[0] === '/pet-gallery/8/like' && call[2].signal === controller.signal)).toBe(true);
    expect(mockDelete.mock.calls.some((call) => call[0] === '/cart/remove/8' && call[1].signal === controller.signal)).toBe(true);
    expect(mockDelete.mock.calls.some((call) => call[0] === '/addresses/8' && call[1].signal === controller.signal)).toBe(true);
  });

  it('passes abort signals through product and carrier mutations', async () => {
    jest.resetModules();
    const controller = new AbortController();
    const { productApi, logisticsCarrierApi } = require('./index');

    await productApi.create({ name: 'Harness' }, { signal: controller.signal });
    await productApi.update(8, { name: 'Updated harness' }, { signal: controller.signal });
    await productApi.delete(8, { signal: controller.signal });
    await logisticsCarrierApi.create({ code: 'DHL' }, { signal: controller.signal });
    await logisticsCarrierApi.update(9, { code: 'UPS' }, { signal: controller.signal });
    await logisticsCarrierApi.delete(9, { signal: controller.signal });

    expect(mockPost.mock.calls.some((call) => call[0] === '/products' && call[2].signal === controller.signal)).toBe(true);
    expect(mockPut.mock.calls.some((call) => call[0] === '/products/8' && call[2].signal === controller.signal)).toBe(true);
    expect(mockDelete.mock.calls.some((call) => call[0] === '/products/8' && call[1].signal === controller.signal)).toBe(true);
    expect(mockPost.mock.calls.some((call) => call[0] === '/admin/logistics-carriers' && call[2].signal === controller.signal)).toBe(true);
    expect(mockPut.mock.calls.some((call) => call[0] === '/admin/logistics-carriers/9' && call[2].signal === controller.signal)).toBe(true);
    expect(mockDelete.mock.calls.some((call) => call[0] === '/admin/logistics-carriers/9' && call[1].signal === controller.signal)).toBe(true);
  });

  it('keeps the shared admin role request alive when one caller aborts', async () => {
    jest.resetModules();
    const abortedController = new AbortController();
    mockGet.mockResolvedValueOnce({ data: [{ code: 'OPS' }] });

    const { adminApi } = require('./admin');

    // The pending role request is shared across callers, so a per-caller signal
    // must reject only that caller and never cancel the underlying fetch.
    const abortedRequest = adminApi.getRoles({ signal: abortedController.signal });
    const rejection = expect(abortedRequest).rejects.toMatchObject({ name: 'AbortError' });
    abortedController.abort();
    await rejection;

    // The shared in-flight request must not carry the aborting caller's signal.
    expect(mockGet.mock.calls[0][0]).toBe('/admin/roles');
    expect(mockGet.mock.calls[0][1]?.signal).toBeUndefined();

    const surviving = await adminApi.getRoles();
    expect(surviving.data).toEqual([{ code: 'OPS' }]);
    expect(mockGet).toHaveBeenCalledTimes(1);
  });

  it('normalizes notification, pet profile, pet gallery, and logistics params', async () => {
    const { notificationApi, petProfileApi, petGalleryApi, logisticsApi } = require('./index');

    await notificationApi.markAsRead(4);
    await petProfileApi.update('6' as unknown as number, { name: 'Milo' });
    await petGalleryApi.like(7);
    await logisticsApi.track('  1Z   999  ', '  UPS  ', 20);

    expect(mockPut.mock.calls[0][0]).toBe('/notifications/4/read');
    expect(mockPut.mock.calls[1][0]).toBe('/pet-profiles/6');
    expect(mockPost.mock.calls[0][0]).toBe('/pet-gallery/7/like');
    expect(mockGet.mock.calls[0][0]).toBe('/logistics/track');
    expect(mockGet.mock.calls[0][1]).toEqual(expect.objectContaining({ params: { trackingNumber: '1Z 999', carrier: 'UPS', orderId: 20 }, allowAnonymousRetry: false }));
  });

  it('caches logistics tracking and rejects empty tracking requests', async () => {
    const { logisticsApi } = require('./index');

    await expect(logisticsApi.track('   ')).rejects.toThrow('Tracking number or order id is required');
    await logisticsApi.track('  2Z   999  ', '  UPS  ');
    await logisticsApi.track('  2Z   999  ', '  UPS  ');

    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(mockGet.mock.calls[0][0]).toBe('/logistics/track');
    expect(mockGet.mock.calls[0][1]).toEqual(expect.objectContaining({ allowAnonymousRetry: false }));
    expect(mockGet.mock.calls[0][1]).not.toEqual(expect.objectContaining({ skipAuthHeader: true }));
  });

  it('uses a request body for guest logistics tracking credentials', async () => {
    const { logisticsApi } = require('./index');

    await logisticsApi.track('  3Z   999  ', '  UPS  ', 22, ' USER@Example.COM ', ' so202605260001 ');

    expect(mockPost.mock.calls[0]).toEqual([
      '/logistics/track',
      {
        trackingNumber: '3Z 999',
        carrier: 'UPS',
        orderId: 22,
        guestEmail: 'user@example.com',
        orderNo: 'SO202605260001',
      },
      expect.objectContaining({ skipAuthHeader: true, skipAuthRedirect: true }),
    ]);
    expect(mockGet).not.toHaveBeenCalled();
  });

  it('caches logistics carriers until carrier mutations invalidate them', async () => {
    const { logisticsCarrierApi } = require('./index');

    await logisticsCarrierApi.getAll(true);
    await logisticsCarrierApi.getAll(true);
    await logisticsCarrierApi.create({ code: 'DHL' });
    await logisticsCarrierApi.getAll(true);

    expect(mockGet.mock.calls.map((call) => call[0])).toEqual([
      '/admin/logistics-carriers',
      '/admin/logistics-carriers',
    ]);
    expect(mockGet.mock.calls[0][1]).not.toEqual(expect.objectContaining({ skipAuthHeader: true }));
    expect(mockGet.mock.calls[0][1]).toEqual(expect.objectContaining({ params: { activeOnly: true } }));
    expect(mockPost.mock.calls[0][0]).toBe('/admin/logistics-carriers');
  });

  it('clamps searchApi.search page size to the backend 100-item ceiling', async () => {
    const { searchApi } = require('./index');
    mockGet.mockResolvedValueOnce({ data: { items: [], total: 0, page: 0, size: 100, totalPages: 0 } });

    await searchApi.search('dog', undefined, undefined, { page: 0, size: 500 });

    const call = mockGet.mock.calls.find((entry) => entry[0] === '/search');
    expect(call).toBeDefined();
    expect(call[1]?.params?.get('size')).toBe('100');
  });

  it('preserves customer order pagination metadata in orderApi.getMinePage', async () => {
    const { orderApi } = require('./index');
    mockGet
      .mockResolvedValueOnce({
        data: {
          items: [{ id: 101, orderNo: 'SO101' }],
          total: 45,
          page: 2,
          number: 1,
          size: 20,
          totalPages: 3,
          hasNext: true,
        },
      })
      .mockResolvedValueOnce({
        data: [{ id: 102, orderNo: 'SO102' }],
      });

    const pageRes = await orderApi.getMinePage({ page: 1, size: 20 });
    const legacyRes = await orderApi.getMinePage({ page: 0, size: 20 });

    expect(mockGet.mock.calls[0][0]).toBe('/orders/me');
    expect(mockGet.mock.calls[0][1]).toEqual(expect.objectContaining({ params: { page: 1, size: 20 } }));
    expect(pageRes.data).toEqual({
      items: [{ id: 101, orderNo: 'SO101' }],
      total: 45,
      page: 1,
      size: 20,
      totalPages: 3,
      hasNext: true,
    });
    expect(legacyRes.data).toEqual({
      items: [{ id: 102, orderNo: 'SO102' }],
      total: 1,
      page: 0,
      size: 20,
      totalPages: 1,
      hasNext: false,
    });
  });

  it('supports paginated reviewApi.getAll requests and invalidates all pages on create', async () => {
    const { reviewApi } = require('./index');
    mockGet
      .mockResolvedValueOnce({ data: { reviews: [{ id: 1 }], averageRating: 4.8, total: 24, page: 0, size: 8 } })
      .mockResolvedValueOnce({ data: { reviews: [{ id: 9 }], averageRating: 4.8, total: 24, page: 1, size: 8 } })
      .mockResolvedValueOnce({ data: { reviews: [{ id: 10 }], averageRating: 4.9, total: 25, page: 0, size: 8 } });

    const page0 = await reviewApi.getAll(888, { page: 0, size: 8 });
    const page0Cached = await reviewApi.getAll(888, { page: 0, size: 8 });
    const page1 = await reviewApi.getAll(888, { page: 1, size: 8 });
    await reviewApi.create(888, 12, 5, 'Loved it');
    const page0Refreshed = await reviewApi.getAll(888, { page: 0, size: 8 });

    expect(mockGet).toHaveBeenCalledTimes(3);
    expect(mockGet.mock.calls[0][1]).toEqual(expect.objectContaining({ params: { page: 0, size: 8 } }));
    expect(mockGet.mock.calls[1][1]).toEqual(expect.objectContaining({ params: { page: 1, size: 8 } }));
    expect(page0.data.total).toBe(24);
    expect(page0Cached.data.reviews).toEqual([{ id: 1 }]);
    expect(page1.data.reviews).toEqual([{ id: 9 }]);
    expect(page0Refreshed.data.total).toBe(25);
  });

  it('attaches explicit Bearer token and skip-auth flags when userApi.logout receives an access token', async () => {
    const { userApi } = require('./index');

    await userApi.logout('  refresh-token  ', '  access-jwt  ');

    expect(mockPost).toHaveBeenCalledWith(
      '/auth/logout',
      { refreshToken: 'refresh-token' },
      expect.objectContaining({
        skipAuthHeader: true,
        skipAuthRefresh: true,
        skipAuthRedirect: true,
        headers: { Authorization: 'Bearer access-jwt' },
      }),
    );
  });

  it('still refreshes an expired session on 401 when skipAuthRedirect is true', async () => {
    jest.resetModules();
    window.localStorage.setItem('refreshToken', 'refresh-bg');
    mockPost.mockResolvedValueOnce({
      data: {
        token: 'access-bg-new',
        refreshToken: 'refresh-bg-new',
        id: 11,
        username: 'mia',
        role: 'USER',
      },
    });
    mockRequest.mockResolvedValueOnce({ data: { id: 11, username: 'mia' } });

    require('./index');

    const originalRequest = { url: '/users/profile', headers: {}, skipAuthRedirect: true };
    const response = await mockResponseInterceptorRejected!({
      response: { status: 401 },
      config: originalRequest,
    });

    expect(response).toEqual({ data: { id: 11, username: 'mia' } });
    expect(mockPost).toHaveBeenCalledWith(
      '/auth/refresh',
      { refreshToken: 'refresh-bg' },
      expect.objectContaining({ skipAuthRefresh: true }),
    );
    expect(mockRequest).toHaveBeenCalledWith(expect.objectContaining({
      url: '/users/profile',
      headers: expect.objectContaining({ Authorization: 'Bearer access-bg-new' }),
    }));
  });

  it('supports direct orderApi.getMineByOrderNo and forwards explicit autoSelectCoupon opt-out flags', async () => {
    const { couponApi, orderApi } = require('./index');
    mockGet.mockResolvedValueOnce({ data: { id: 55, orderNo: 'SO20260601001' } });

    const direct = await orderApi.getMineByOrderNo(' so20260601001 ');
    await expect(orderApi.getMineByOrderNo('   ')).rejects.toThrow('Order number is required');

    await couponApi.quote({ cartItemIds: [7], userCouponId: null, autoSelectCoupon: false });
    await orderApi.checkout({
      cartItemIds: [7],
      shippingAddress: 'addr',
      paymentMethod: 'STRIPE',
      userCouponId: null,
      autoSelectCoupon: false,
    });

    expect(direct.data).toEqual({ id: 55, orderNo: 'SO20260601001' });
    expect(mockGet).toHaveBeenCalledWith('/orders/me/by-number/SO20260601001', {});
    expect(mockPost.mock.calls[0]).toEqual([
      '/coupons/me/quote',
      { cartItemIds: [7], userCouponId: null, autoSelectCoupon: false },
    ]);
    expect(mockPost.mock.calls[1][0]).toBe('/orders/checkout/me');
    expect(mockPost.mock.calls[1][1]).toEqual(expect.objectContaining({
      cartItemIds: [7],
      userCouponId: null,
      autoSelectCoupon: false,
    }));
  });

  it('invalidates productPageCache on admin product mutations', async () => {
    jest.resetModules();
    const { productApi } = require('./index');
    const { adminApi } = require('./admin');
    mockGet
      .mockResolvedValueOnce({ data: { items: [{ id: 1, name: 'Old Kibble', price: 20 }], page: 0, size: 12, total: 1, totalPages: 1 } })
      .mockResolvedValueOnce({ data: { items: [{ id: 1, name: 'New Kibble', price: 18 }], page: 0, size: 12, total: 1, totalPages: 1 } });
    mockPut.mockResolvedValueOnce({ data: { id: 1, name: 'New Kibble', price: 18 } });

    const first = await productApi.getPage({ page: 0, size: 12 });
    const cached = await productApi.getPage({ page: 0, size: 12 });
    expect(first.data.items[0].name).toBe('Old Kibble');
    expect(cached.data.items[0].name).toBe('Old Kibble');
    expect(mockGet).toHaveBeenCalledTimes(1);

    await adminApi.updateProduct(1, { name: 'New Kibble', price: 18 });
    const afterMutation = await productApi.getPage({ page: 0, size: 12 });
    expect(afterMutation.data.items[0].name).toBe('New Kibble');
    expect(mockGet).toHaveBeenCalledTimes(2);
  });

  it('invalidates user coupon cache after order checkout and order cancellation', async () => {
    jest.resetModules();
    window.localStorage.setItem('user', JSON.stringify({ id: 7 }));
    const { couponApi, orderApi } = require('./index');
    mockGet
      .mockResolvedValueOnce({ data: [{ id: 10, status: 'UNUSED' }] })
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({ data: [{ id: 10, status: 'UNUSED' }] });
    mockPost.mockResolvedValue({ data: { id: 99, status: 'PENDING_PAYMENT' } });

    const initial = await couponApi.getAvailableByUser(0);
    expect(initial.data).toHaveLength(1);
    expect(mockGet).toHaveBeenCalledTimes(1);

    await orderApi.checkout({
      cartItemIds: [1],
      shippingAddress: '123 Pet St',
      paymentMethod: 'STRIPE',
      userCouponId: 10,
      autoSelectCoupon: false,
    });
    const afterCheckout = await couponApi.getAvailableByUser(0);
    expect(afterCheckout.data).toHaveLength(0);
    expect(mockGet).toHaveBeenCalledTimes(2);

    await orderApi.cancel(99);
    const afterCancel = await couponApi.getAvailableByUser(0);
    expect(afterCancel.data).toHaveLength(1);
    expect(mockGet).toHaveBeenCalledTimes(3);
  });

  it('evicts paginated notification list cache entries when clearing a specific userId', async () => {
    jest.resetModules();
    window.localStorage.setItem('userId', '7');
    const { notificationApi } = require('./index');
    mockGet
      .mockResolvedValueOnce({ data: [{ id: 1, isRead: false }] })
      .mockResolvedValueOnce({ data: [{ id: 1, isRead: true }] });
    mockPut.mockResolvedValueOnce({ data: {} });

    const first = await notificationApi.getByUser(0, false, 1, 50);
    expect(first.data[0].isRead).toBe(false);
    expect(mockGet).toHaveBeenCalledTimes(1);

    await notificationApi.markAsRead(1, 7);
    const refreshed = await notificationApi.getByUser(0, false, 1, 50);
    expect(refreshed.data[0].isRead).toBe(true);
    expect(mockGet).toHaveBeenCalledTimes(2);
  });

  it('invalidates admin order, dashboard, and notification caches on admin sync/user/product/broadcast mutations', async () => {
    jest.resetModules();
    window.localStorage.setItem('user', JSON.stringify({ id: 1 }));
    const { notificationApi } = require('./index');
    const { adminApi } = require('./admin');

    mockGet
      .mockResolvedValueOnce({ data: { totalUsers: 10, totalOrders: 5, totalProducts: 3 } })
      .mockResolvedValueOnce({ data: { items: [{ id: 50, status: 'PENDING_PAYMENT' }], total: 1, page: 1, size: 20, totalPages: 1 } })
      .mockResolvedValueOnce({ data: { totalUsers: 10, totalOrders: 6, totalProducts: 3 } })
      .mockResolvedValueOnce({ data: { items: [{ id: 50, status: 'PENDING_SHIPMENT' }], total: 1, page: 1, size: 20, totalPages: 1 } })
      .mockResolvedValueOnce({ data: { totalUsers: 11, totalOrders: 6, totalProducts: 3 } })
      .mockResolvedValueOnce({ data: { totalUsers: 11, totalOrders: 6, totalProducts: 4 } })
      .mockResolvedValueOnce({ data: [{ id: 1, title: 'Old' }] })
      .mockResolvedValueOnce({ data: [{ id: 2, title: 'Broadcast' }] });
    mockPost.mockResolvedValue({ data: { id: 9, status: 'PAID', sent: 1 } });
    mockPut.mockResolvedValue({ data: { id: 2, status: 'ACTIVE' } });

    await adminApi.getDashboard();
    await adminApi.getOrdersPage({ page: 1, size: 20 });
    await adminApi.syncOrderPayment(9);
    const dashboardAfterSync = await adminApi.getDashboard();
    const ordersAfterSync = await adminApi.getOrdersPage({ page: 1, size: 20 });
    expect(dashboardAfterSync.data.totalOrders).toBe(6);
    expect(ordersAfterSync.data.items[0].status).toBe('PENDING_SHIPMENT');

    await adminApi.updateUser(2, { phone: '5551234567' });
    const dashboardAfterUser = await adminApi.getDashboard();
    expect(dashboardAfterUser.data.totalUsers).toBe(11);

    await adminApi.createProduct({ name: 'Fresh Toy', price: 15, stock: 5 });
    const dashboardAfterProduct = await adminApi.getDashboard();
    expect(dashboardAfterProduct.data.totalProducts).toBe(4);

    await notificationApi.getByUser(0, false, 1, 50);
    await adminApi.broadcastNotification({ type: 'SYSTEM', title: 'Broadcast', message: 'Hello', contentFormat: 'TEXT' });
    const notificationsAfterBroadcast = await notificationApi.getByUser(0, false, 1, 50);
    expect(notificationsAfterBroadcast.data[0].title).toBe('Broadcast');
  });

  it('supports Phase 1 commercial contracts: search suggest, catalog filters, review social proof, promo code redemption, customerNote, and dashboard days', async () => {
    const { searchApi, suggestSearch, productApi, reviewApi, couponApi, redeemCouponCode, orderApi } = require('./index');
    const { adminApi } = require('./admin');

    // Blank suggest short-circuits without network call
    const emptySuggest = await suggestSearch('   ');
    expect(emptySuggest.data).toEqual({ keywords: [], categories: [], products: [] });
    expect(mockGet).not.toHaveBeenCalled();

    // Live suggest
    mockGet.mockResolvedValueOnce({ data: { keywords: ['dog bed'], categories: [], products: [] } });
    const suggestRes = await searchApi.suggest('dog', 6);
    expect(suggestRes.data.keywords).toEqual(['dog bed']);
    expect(mockGet).toHaveBeenCalledWith(
      '/search/suggest',
      expect.objectContaining({ params: { q: 'dog', limit: 6 } }),
    );

    // Product filters: brand, inStockOnly, minRating
    mockGet.mockResolvedValueOnce({ data: { items: [], total: 0, page: 0, size: 12, totalPages: 0, hasNext: false } });
    await productApi.getPage('food', undefined, false, { brand: 'Purina', inStockOnly: true, minRating: 4 }, { bypassCache: true });
    const pageCallParams = mockGet.mock.calls[1][1].params as URLSearchParams;
    expect(pageCallParams.get('brand')).toBe('Purina');
    expect(pageCallParams.get('inStockOnly')).toBe('true');
    expect(pageCallParams.get('minRating')).toBe('4');

    // Review filters, summary, helpful vote
    mockGet.mockResolvedValueOnce({ data: { reviews: [], averageRating: 4.5, total: 2 } });
    await reviewApi.getAll(12, { rating: 5, withPhotos: true, sort: 'helpful', bypassCache: true });
    expect(mockGet).toHaveBeenLastCalledWith(
      '/reviews/product/12',
      expect.objectContaining({ params: { rating: 5, withPhotos: true, sort: 'helpful' } }),
    );

    mockGet.mockResolvedValueOnce({ data: { productId: 12, totalCount: 10, averageRating: 4.6, withPhotosCount: 3, distribution: { '5': 7, '4': 2, '3': 1, '2': 0, '1': 0 } } });
    const summaryRes = await reviewApi.getSummary(12);
    expect(summaryRes.data.totalCount).toBe(10);
    expect(mockGet).toHaveBeenLastCalledWith('/reviews/product/12/summary', expect.anything());

    mockPost.mockResolvedValueOnce({ data: { reviewId: 99, helpfulCount: 4, voted: true } });
    const helpfulRes = await reviewApi.toggleHelpful(99);
    expect(helpfulRes.data).toEqual({ reviewId: 99, helpfulCount: 4, voted: true });
    expect(mockPost).toHaveBeenLastCalledWith('/reviews/99/helpful', null);

    // Redeem promo code
    await expect(redeemCouponCode('   ')).rejects.toThrow('Coupon code is required');
    mockPost.mockResolvedValueOnce({ data: { id: 1, couponId: 5, code: 'PET10', status: 'AVAILABLE', couponName: 'Pet 10', couponType: 'DISCOUNT' } });
    const redeemed = await couponApi.redeemCode('  pet10  ');
    expect(redeemed.data.code).toBe('PET10');
    expect(mockPost).toHaveBeenLastCalledWith('/coupons/me/redeem-code', { code: 'PET10' });

    // Checkout & guest checkout customerNote
    mockPost.mockResolvedValueOnce({ data: { id: 100, totalAmount: 99, status: 'PENDING_PAYMENT', customerNote: 'Leave at reception' } });
    await orderApi.checkout({
      cartItemIds: [1],
      shippingAddress: 'CDMX 123',
      paymentMethod: 'STRIPE',
      customerNote: '  Leave at reception  ',
    });
    expect(mockPost).toHaveBeenLastCalledWith(
      '/orders/checkout/me',
      expect.objectContaining({ customerNote: 'Leave at reception' }),
    );

    mockPost.mockResolvedValueOnce({ data: { id: 101, totalAmount: 99, status: 'PENDING_PAYMENT', customerNote: 'Call before arrival' } });
    await orderApi.guestCheckout({
      guestEmail: 'guest@example.com',
      guestName: 'Ana',
      guestPhone: '5512345678',
      shippingAddress: 'CDMX 456',
      paymentMethod: 'OXXO',
      customerNote: '  Call before arrival ',
      items: [{ productId: 3, quantity: 1 }],
    });
    expect(mockPost).toHaveBeenLastCalledWith(
      '/orders/checkout/guest',
      expect.objectContaining({ customerNote: 'Call before arrival' }),
    );

    // Admin dashboard days param
    mockGet.mockResolvedValueOnce({ data: { totalProducts: 5, totalOrders: 12, totalUsers: 4, totalRevenue: 500, days: 14, recentOrders: [], orderStatusBreakdown: {} } });
    const dash14 = await adminApi.getDashboard({ days: 14 });
    expect(dash14.data.days).toBe(14);
    expect(mockGet).toHaveBeenLastCalledWith('/admin/dashboard', expect.objectContaining({ params: { days: 14 } }));
  });

  it('aligns frontend payload length/page-size caps with backend constraints and forwards guest couponCode & admin rejectionReason', async () => {
    const { orderApi, productApi, supportApi } = require('./storefront');
    const { adminApi } = require('./admin');

    mockGet.mockResolvedValueOnce({ data: [] });
    await productApi.getAll(undefined, undefined, undefined, { size: 500 });
    expect((mockGet.mock.calls[0][1].params as URLSearchParams).get('size')).toBe('100');

    mockGet.mockResolvedValueOnce({ data: { content: [], totalElements: 0, totalPages: 0, number: 0, size: 100 } });
    await productApi.getPage(undefined, undefined, undefined, { size: 500 });
    expect((mockGet.mock.calls[1][1].params as URLSearchParams).get('size')).toBe('100');

    mockPost.mockResolvedValueOnce({ data: { id: 1 } });
    await orderApi.checkout({
      cartItemIds: [1],
      shippingAddress: 'A'.repeat(800),
      paymentMethod: 'STRIPE',
    });
    expect(mockPost.mock.calls[0][1].shippingAddress).toHaveLength(500);

    mockPost.mockResolvedValueOnce({ data: { id: 2 } });
    await orderApi.guestCheckout({
      guestEmail: 'guest@example.com',
      guestName: 'Ana',
      guestPhone: '5512345678',
      shippingAddress: 'B'.repeat(800),
      paymentMethod: 'OXXO',
      couponCode: '  paws20  ',
      items: [{ productId: 3, quantity: 1 }],
    });
    expect(mockPost.mock.calls[1][1].shippingAddress).toHaveLength(500);
    expect(mockPost.mock.calls[1][1].couponCode).toBe('PAWS20');

    mockPost.mockResolvedValueOnce({ data: { id: 2 } });
    await orderApi.returnOrder(2, 'R'.repeat(800));
    expect(mockPost.mock.calls[2][1].reason).toHaveLength(500);

    mockPost.mockResolvedValueOnce({ data: { id: 3 } });
    await supportApi.sendMessage('M'.repeat(2000), 10);
    expect(mockPost.mock.calls[3][1].content).toHaveLength(1000);

    mockPut.mockResolvedValueOnce({ data: { id: 4 } });
    await adminApi.replyReview(4, 'X'.repeat(1500));
    expect(mockPut.mock.calls[0][1].reply).toHaveLength(1000);

    mockPut.mockResolvedValueOnce({ data: { id: 5 } });
    await adminApi.updateOrderStatus(5, 'COMPLETED', undefined, undefined, {
      rejectionReason: '  '.concat('Z'.repeat(600)),
    });
    expect(mockPut.mock.calls[1]).toEqual([
      '/admin/orders/5/status',
      {
        status: 'COMPLETED',
        trackingNumber: undefined,
        trackingCarrierCode: undefined,
        rejectionReason: 'Z'.repeat(500),
      },
    ]);
  });

  it('preserves full product specifications up to server limits and rejects lossy writes', () => {
    const { normalizeProductPayload } = require('./core');
    const specs = Object.fromEntries(Array.from({ length: 99 }, (_, i) => [`field${i}`, 'value']));
    specs['i18n.es.description'] = 'A  B'.repeat(250);
    expect(normalizeProductPayload({ specifications: specs }).specifications).toEqual(specs);
    for (const specifications of [{ ...specs, extra: 'x' }, { field: 'x'.repeat(1001) }, { ['a'.repeat(121)]: 'x' }]) {
      expect(() => normalizeProductPayload({ specifications })).toThrow('Product specifications are too large');
    }
    expect(() => normalizeProductPayload({ specifications: { key: 'one', ' key ': 'two' } })).toThrow('Invalid product specifications');
  });

  it('normalizes nullable product fields to null on undefined/empty instead of coercing to 0 or empty string', () => {
    const { normalizeProductPayload } = require('./core');

    const cleared = normalizeProductPayload({
      name: 'Cat Scratcher',
      price: 49.5,
      originalPrice: undefined,
      discount: '' as unknown as number,
      limitedTimePrice: undefined,
      freeShippingThreshold: '' as unknown as number,
      bestSellerRank: undefined,
      tag: '   ',
      brand: undefined,
    });
    expect(cleared).toEqual({
      name: 'Cat Scratcher',
      price: 49.5,
      originalPrice: null,
      discount: null,
      limitedTimePrice: null,
      freeShippingThreshold: null,
      bestSellerRank: null,
      tag: null,
      brand: null,
    });

    const untouched = normalizeProductPayload({ name: 'Minimal Update', price: undefined });
    expect(untouched).toEqual({ name: 'Minimal Update' });
    expect('originalPrice' in untouched).toBe(false);
    expect('price' in untouched).toBe(false);

    const populated = normalizeProductPayload({
      originalPrice: 89.9,
      discount: 15,
      limitedTimePrice: 39.9,
      freeShippingThreshold: 199,
      bestSellerRank: 2,
      tag: '  bestseller ',
      brand: ' PawsCo ',
    });
    expect(populated).toEqual({
      originalPrice: 89.9,
      discount: 15,
      limitedTimePrice: 39.9,
      freeShippingThreshold: 199,
      bestSellerRank: 2,
      tag: 'bestseller',
      brand: 'PawsCo',
    });
  });

  it('wires Round 2 storefront, account, payment, review, stock-alert and admin API contracts with aligned caps', async () => {
    const { orderApi, paymentApi, reviewApi, seckillApi, stockAlertApi } = require('./storefront');
    const { userApi } = require('./core');
    const { adminApi } = require('./admin');

    // Seckill shippingAddress cap aligned to 500
    mockPost.mockResolvedValueOnce({ data: { id: 10 } });
    await seckillApi.purchase(1, {
      itemId: 2,
      quantity: 1,
      shippingAddress: 'S'.repeat(900),
      recipientName: 'Ana',
      recipientPhone: '5511223344',
      paymentMethod: 'STRIPE',
    });
    expect(mockPost).toHaveBeenLastCalledWith(
      '/seckill/campaigns/1/purchase',
      expect.objectContaining({ shippingAddress: 'S'.repeat(500) }),
      expect.any(Object),
    );

    // Order self-service cancel & guest cancel
    mockPost.mockResolvedValueOnce({ data: { status: 'REFUNDED', refunded: true } });
    await orderApi.cancelOrder(12, { reason: 'C'.repeat(700) });
    expect(mockPost).toHaveBeenLastCalledWith('/orders/12/cancel', { reason: 'C'.repeat(500) }, {});

    mockPost.mockResolvedValueOnce({ data: { status: 'CANCELLED', refunded: false } });
    await orderApi.cancelGuestOrder(12, { orderNo: 'SO12', email: 'guest@example.com', reason: 'Changed mind' });
    expect(mockPost).toHaveBeenLastCalledWith(
      '/orders/guest/12/cancel',
      { guestEmail: 'guest@example.com', orderNo: 'SO12', reason: 'Changed mind' },
      expect.objectContaining({ skipAuthHeader: true }),
    );

    // Pre-shipment shipping address update (auth & guest)
    mockPut.mockResolvedValueOnce({ data: { id: 12 } });
    await orderApi.updateShippingAddress(12, {
      shippingAddress: 'A'.repeat(700),
      recipientName: 'Maria',
      recipientPhone: '5500112233',
      customerNote: 'Ring bell',
    });
    expect(mockPut).toHaveBeenLastCalledWith(
      '/orders/12/shipping-address',
      {
        shippingAddress: 'A'.repeat(500),
        recipientName: 'Maria',
        recipientPhone: '5500112233',
        customerNote: 'Ring bell',
      },
      {},
    );

    mockPost.mockResolvedValueOnce({ data: { id: 12 } });
    await orderApi.updateGuestShippingAddress(12, {
      orderNo: 'SO12',
      email: 'guest@example.com',
      shippingAddress: 'Reforma 100',
    });
    expect(mockPost).toHaveBeenLastCalledWith(
      '/orders/guest/12/shipping-address',
      {
        guestEmail: 'guest@example.com',
        orderNo: 'SO12',
        shippingAddress: 'Reforma 100',
      },
      expect.objectContaining({ skipAuthHeader: true }),
    );

    // Return image upload (auth & guest) & item-level return request
    const photoFile = new File(['img'], 'damage.jpg', { type: 'image/jpeg' });
    mockPost.mockResolvedValueOnce({ data: { imageUrl: '/orders/12/return-images/damage.jpg' } });
    await orderApi.uploadReturnImage(photoFile);
    expect(mockPost).toHaveBeenLastCalledWith('/orders/return-images', expect.any(FormData));

    mockPost.mockResolvedValueOnce({ data: { imageUrl: '/orders/guest/12/return-images/damage.jpg' } });
    await orderApi.uploadGuestReturnImage(photoFile, { orderNo: 'SO12', email: 'guest@example.com' });
    expect(mockPost).toHaveBeenLastCalledWith(
      '/orders/guest/return-images',
      expect.any(FormData),
      expect.objectContaining({ skipAuthHeader: true }),
    );

    mockPost.mockResolvedValueOnce({ data: { id: 12, status: 'RETURN_REQUESTED' } });
    await orderApi.requestReturn(12, {
      reason: 'Damaged zipper',
      imageUrls: ['/orders/12/return-images/damage.jpg', '/uploads/returns/box.jpg'],
      items: [{ orderItemId: 44, quantity: 1 }],
    });
    expect(mockPost).toHaveBeenLastCalledWith(
      '/orders/12/return',
      {
        reason: 'Damaged zipper',
        imageUrls: ['/orders/12/return-images/damage.jpg', '/uploads/returns/box.jpg'],
        items: [{ orderItemId: 44, quantity: 1 }],
      },
      {},
    );

    // CFDI / RFC invoice update (auth & guest)
    mockPut.mockResolvedValueOnce({ data: { id: 12, invoiceRequested: true } });
    await orderApi.updateInvoice(12, {
      invoiceRequested: true,
      taxRfc: 'xaxx010101000',
      taxLegalName: 'Mascotas MX',
      taxCfdiUse: 'g03',
      taxPostalCode: '06600',
      taxRegime: '601',
    });
    expect(mockPut).toHaveBeenLastCalledWith(
      '/orders/12/invoice',
      {
        invoiceRequested: true,
        taxRfc: 'XAXX010101000',
        taxLegalName: 'Mascotas MX',
        taxCfdiUse: 'G03',
        taxPostalCode: '06600',
        taxRegime: '601',
      },
      {},
    );

    mockPost.mockResolvedValueOnce({ data: { id: 12, invoiceRequested: true } });
    await orderApi.updateGuestInvoice(12, {
      orderNo: 'SO12',
      email: 'guest@example.com',
      invoiceRequested: true,
      taxRfc: 'XAXX010101000',
      taxLegalName: 'Guest Corp',
      taxCfdiUse: 'G03',
      taxPostalCode: '06600',
    });
    expect(mockPost).toHaveBeenLastCalledWith(
      '/orders/guest/12/invoice',
      expect.objectContaining({
        guestEmail: 'guest@example.com',
        orderNo: 'SO12',
        invoiceRequested: true,
        taxRfc: 'XAXX010101000',
      }),
      expect.objectContaining({ skipAuthHeader: true }),
    );

    // Guest payment sync
    mockPost.mockResolvedValueOnce({ data: [{ id: 7, status: 'PAID' }] });
    const syncedPayments = await paymentApi.syncGuestOrderPayment(12, { orderNo: 'SO12', email: 'guest@example.com' });
    expect(syncedPayments.data).toHaveLength(1);
    expect(mockPost).toHaveBeenLastCalledWith(
      '/payments/guest/order/12/sync',
      { guestEmail: 'guest@example.com', orderNo: 'SO12' },
      expect.objectContaining({ skipAuthHeader: true }),
    );

    // Stock alerts API
    mockGet.mockResolvedValueOnce({ data: [{ id: 1, productId: 5, status: 'ACTIVE' }] });
    const alerts = await stockAlertApi.list();
    expect(alerts.data).toHaveLength(1);
    expect(mockGet).toHaveBeenLastCalledWith('/stock-alerts/me', {});

    mockPost.mockResolvedValueOnce({ data: { id: 2, productId: 9, status: 'ACTIVE' } });
    await stockAlertApi.create(9);
    expect(mockPost).toHaveBeenLastCalledWith('/stock-alerts/me', { productId: 9 }, {});

    mockDelete.mockResolvedValueOnce({ data: {} });
    await stockAlertApi.remove(9);
    expect(mockDelete).toHaveBeenLastCalledWith('/stock-alerts/me/9');

    mockPost.mockResolvedValueOnce({ data: [{ id: 2, productId: 9, status: 'ACTIVE' }, { id: 3, productId: 10, status: 'ACTIVE' }] });
    const syncedAlerts = await stockAlertApi.sync([9, 10, 9]);
    expect(syncedAlerts.data).toHaveLength(2);
    expect(mockPost).toHaveBeenLastCalledWith('/stock-alerts/me/sync', { productIds: [9, 10] }, {});

    // Self-service review edit & delete
    mockPut.mockResolvedValueOnce({ data: { id: 33, rating: 4, comment: 'Updated' } });
    await reviewApi.updateReview(33, { rating: 4, comment: 'Updated', imageUrls: ['/uploads/reviews/r1.jpg'] });
    expect(mockPut).toHaveBeenLastCalledWith('/reviews/33', {
      rating: 4,
      comment: 'Updated',
      imageUrls: ['/uploads/reviews/r1.jpg'],
    });

    mockDelete.mockResolvedValueOnce({ data: {} });
    await reviewApi.deleteReview(33);
    expect(mockDelete).toHaveBeenLastCalledWith('/reviews/33');

    // User privacy export & deactivation
    mockGet.mockResolvedValueOnce({ data: { exportedAt: '2026-12-01T00:00:00Z' } });
    await userApi.exportMyData();
    expect(mockGet).toHaveBeenLastCalledWith('/users/me/export', {});

    mockPost.mockResolvedValueOnce({ data: { deactivated: true } });
    await userApi.deactivateAccount({ currentPassword: 'SecretPassword1!', refreshToken: 'rt-1' });
    expect(mockPost).toHaveBeenLastCalledWith('/users/me/deactivate', {
      currentPassword: 'SecretPassword1!',
      refreshToken: 'rt-1',
    }, {});

    // Admin refundOrder cap 500 + partial amount
    mockPost.mockResolvedValueOnce({ data: { message: 'ok', payment: { id: 1 } } });
    const beforeRefund = mockPost.mock.calls.length;
    for (const amount of [0, -1, NaN, Infinity, 25.555]) {
      await expect(adminApi.refundOrder(12, { amount })).rejects.toThrow(RangeError);
    }
    expect(mockPost).toHaveBeenCalledTimes(beforeRefund);
    await adminApi.refundOrder(12, { reason: 'R'.repeat(800), restock: true, amount: 25.56 });
    expect(mockPost).toHaveBeenLastCalledWith(
      '/admin/orders/12/refund',
      expect.objectContaining({
        reason: 'R'.repeat(500),
        restock: true,
        amount: 25.56,
      }),
    );

    // Admin dashboard custom date range + 365-day cap
    mockGet.mockResolvedValueOnce({ data: { totalProducts: 1, totalOrders: 1, totalUsers: 1, totalRevenue: 100, recentOrders: [], orderStatusBreakdown: {} } });
    await adminApi.getDashboard({ days: 500 });
    expect(mockGet).toHaveBeenLastCalledWith('/admin/dashboard', expect.objectContaining({ params: { days: 365 } }));

    mockGet.mockResolvedValueOnce({ data: { totalProducts: 1, totalOrders: 1, totalUsers: 1, totalRevenue: 100, recentOrders: [], orderStatusBreakdown: {} } });
    await adminApi.getDashboard({ startDate: '2026-01-01', endDate: '2026-03-31' });
    expect(mockGet).toHaveBeenLastCalledWith('/admin/dashboard', expect.objectContaining({
      params: { startDate: '2026-01-01', endDate: '2026-03-31' },
    }));

    // Admin coupon scoping & maxClaimsPerUser
    mockPost.mockResolvedValueOnce({ data: { id: 88 } });
    await adminApi.createCoupon({
      name: 'Cat Food Promo',
      couponType: 'FULL_REDUCTION',
      applicableScope: 'CATEGORY',
      applicableCategoryIds: [3, 5],
      applicableProductIds: [11],
      maxClaimsPerUser: 3,
    });
    expect(mockPost).toHaveBeenLastCalledWith(
      '/admin/coupons',
      expect.objectContaining({
        name: 'Cat Food Promo',
        couponType: 'FULL_REDUCTION',
        applicableScope: 'CATEGORY',
        applicableCategoryIds: [3, 5],
        applicableProductIds: [11],
        maxClaimsPerUser: 3,
      }),
    );
  });

  it('wires Round 3 return-image blob fetchers, reorder, saved-cart, CSV bulk ship, and aligned WC-6 caps', async () => {
    const { cartApi, orderApi } = require('./storefront');
    const { normalizeAnnouncementPayload, normalizeCouponPayload } = require('./core');
    const { adminApi } = require('./admin');

    // WC-6 aligned caps: announcement content <= 500, coupon maxClaimsPerUser <= 100
    expect(normalizeAnnouncementPayload({ title: 'Promo', content: 'A'.repeat(900) }).content).toHaveLength(500);
    expect(normalizeCouponPayload({
      name: 'N'.repeat(130),
      couponType: 'FULL_REDUCTION',
      maxClaimsPerUser: 999,
    })).toMatchObject({
      name: 'N'.repeat(120),
      maxClaimsPerUser: 100,
    });

    // WC-2 return evidence image blob fetchers (auth & guest)
    const blob = new Blob(['img-bytes'], { type: 'image/jpeg' });
    mockGet.mockResolvedValueOnce({ data: blob });
    await orderApi.fetchReturnImageBlob('/api/orders/12/return-images/550e8400-e29b-41d4-a716-446655440000.jpg');
    expect(mockGet).toHaveBeenLastCalledWith(
      '/orders/12/return-images/550e8400-e29b-41d4-a716-446655440000.jpg',
      expect.objectContaining({ responseType: 'blob' }),
    );
    expect(() => orderApi.fetchReturnImageBlob('/api/orders/return-images/no-order-id.jpg')).toThrow(TypeError);
    expect(() => orderApi.fetchReturnImageBlob('/api/orders/12/return-images/../secret.jpg')).toThrow(TypeError);

    mockPost.mockResolvedValueOnce({ data: blob });
    await orderApi.fetchGuestReturnImageBlob(
      '/api/orders/12/return-images/damage.jpg',
      { orderNo: 'SO12', email: 'guest@example.com' },
    );
    expect(mockPost).toHaveBeenLastCalledWith(
      '/orders/guest/12/return-images/damage.jpg',
      { guestEmail: 'guest@example.com', orderNo: 'SO12' },
      expect.objectContaining({ responseType: 'blob', skipAuthHeader: true }),
    );

    // Feature #3: 1-click reorder
    mockPost.mockResolvedValueOnce({
      data: {
        addedCount: 2,
        adjustedItems: [],
        unavailableItems: [],
        priceChanges: [],
        cartItems: [],
      },
    });
    await orderApi.reorder(12);
    expect(mockPost).toHaveBeenLastCalledWith('/orders/12/reorder', null, {});

    // Feature #2: Save-for-later backend APIs
    mockGet.mockResolvedValueOnce({ data: [{ id: 1, productId: 5, quantity: 2 }] });
    const savedList = await cartApi.listSaved();
    expect(savedList.data).toHaveLength(1);
    expect(mockGet).toHaveBeenLastCalledWith('/cart/me/saved', {});

    mockPost.mockResolvedValueOnce({ data: { id: 2, productId: 8, quantity: 1 } });
    await cartApi.saveForLater({ productId: 8, quantity: 1, selectedSpecs: ' size=M ' });
    expect(mockPost).toHaveBeenLastCalledWith(
      '/cart/me/saved',
      { productId: 8, quantity: 1, selectedSpecs: 'size=M' },
      {},
    );

    mockPost.mockResolvedValueOnce({ data: [{ id: 2, productId: 8, quantity: 1 }] });
    const oversizedSaved = Array.from({ length: 60 }, (_, idx) => ({ productId: idx + 1, quantity: 1 }));
    await cartApi.syncSaved(oversizedSaved);
    expect(mockPost).toHaveBeenLastCalledWith(
      '/cart/me/saved/sync',
      expect.objectContaining({ items: expect.any(Array) }),
      {},
    );
    const syncPayload = mockPost.mock.calls[mockPost.mock.calls.length - 1][1] as { items: unknown[] };
    expect(syncPayload.items).toHaveLength(50);

    mockPost.mockResolvedValueOnce({ data: { message: 'Moved to cart', cartItems: [], savedItems: [] } });
    await cartApi.moveSavedToCart(2);
    expect(mockPost).toHaveBeenLastCalledWith('/cart/me/saved/2/move-to-cart', null, {});

    mockDelete.mockResolvedValueOnce({ data: { message: 'Saved item removed' } });
    await cartApi.removeSaved(2);
    expect(mockDelete).toHaveBeenLastCalledWith('/cart/me/saved/2');

    // Feature #4a: Admin CSV bulk shipment import
    const csvFile = new File(['orderNo,trackingNumber,carrierCode\nSO1,TRK1,DHL'], 'ship.csv', { type: 'text/csv' });
    mockPost.mockResolvedValueOnce({ data: { totalRows: 1, preview: true, shipped: 1, failed: 0, rowErrors: [] } });
    await adminApi.batchShipOrdersCsv(csvFile, true);
    expect(mockPost).toHaveBeenLastCalledWith(
      '/admin/orders/batch-ship/csv',
      expect.any(FormData),
      expect.objectContaining({ params: { preview: true } }),
    );
  });

  it('wires Round 4 loyalty, bought-together, bulk ship template, and abandoned cart analytics APIs', async () => {
    const { loyaltyApi, productApi } = require('./storefront');
    const { adminApi } = require('./admin');

    // Loyalty summary & reward redemption
    mockGet.mockResolvedValueOnce({
      data: {
        pointsBalance: 1200,
        lifetimePoints: 2400,
        lifetimeSpend: 3500,
        tier: 'SILVER',
        tierMultiplier: 1.25,
        nextTier: 'GOLD',
        spendToNextTier: 2500,
        rewardCatalog: [],
        recentLedger: [],
      },
    });
    const loyaltySummary = await loyaltyApi.getMyLoyalty();
    expect(loyaltySummary.data.tier).toBe('SILVER');
    expect(mockGet).toHaveBeenLastCalledWith('/loyalty/me', {});

    mockPost.mockResolvedValueOnce({
      data: {
        pointsBalance: 700,
        coupon: { id: 9, name: 'Loyalty $50', couponType: 'FULL_REDUCTION' },
        userCoupon: { id: 99, couponId: 9, status: 'UNUSED', couponName: 'Loyalty $50', couponType: 'FULL_REDUCTION' },
      },
    });
    const redeemed = await loyaltyApi.redeemReward(' reward_50 ');
    expect(redeemed.data.pointsBalance).toBe(700);
    expect(mockPost).toHaveBeenLastCalledWith('/loyalty/me/redeem', { rewardCode: 'REWARD_50' }, {});
    await expect(loyaltyApi.redeemReward('   ')).rejects.toThrow('Reward code is required');

    // Frequently Bought Together
    mockGet.mockResolvedValueOnce({
      data: {
        productId: 42,
        items: [{ id: 101, name: 'Leash', price: 299, stock: 8, categoryId: 1, imageUrl: '/img.jpg', description: '', coPurchaseCount: 12, source: 'CO_PURCHASE' }],
      },
    });
    const fbt = await productApi.getBoughtTogether(42, 99);
    expect(fbt.data.productId).toBe(42);
    expect(fbt.data.items).toHaveLength(1);
    expect(mockGet).toHaveBeenLastCalledWith(
      '/products/42/bought-together',
      expect.objectContaining({ params: { limit: 8 }, skipAuthHeader: true }),
    );
    const invalidFbt = await productApi.getBoughtTogether(0, 4);
    expect(invalidFbt.data).toEqual({ productId: 0, items: [] });

    // Admin batch-ship CSV template download
    const templateBlob = new Blob(['orderNo,trackingNumber,carrierCode\n'], { type: 'text/csv' });
    mockGet.mockResolvedValueOnce({ data: templateBlob });
    await adminApi.downloadBatchShipTemplate(false);
    expect(mockGet).toHaveBeenLastCalledWith(
      '/admin/orders/batch-ship/template',
      expect.objectContaining({ params: { includePending: false }, responseType: 'blob' }),
    );

    // Admin abandoned carts BI analytics
    mockGet.mockResolvedValueOnce({
      data: {
        staleHours: 48,
        abandonedCartCount: 3,
        abandonedItemCount: 7,
        abandonedValue: 2150,
        topProducts: [],
      },
    });
    const abandoned = await adminApi.getAbandonedCarts(9999, 999);
    expect(abandoned.data.abandonedCartCount).toBe(3);
    expect(mockGet).toHaveBeenLastCalledWith(
      '/admin/analytics/abandoned-carts',
      expect.objectContaining({ params: { staleHours: 720, limit: 50 } }),
    );
  });

  it('supports Round 5 guest promo quotes, admin loyalty, abandoned-cart reminders, FBT preview, log preview, and filter/template metadata', async () => {
    const { adminApi } = await import('./admin');
    const { couponApi } = await import('./index');

    // Guest promo quote
    mockPost.mockResolvedValueOnce({
      data: {
        valid: true,
        code: 'SAVE10',
        couponName: '10% Off',
        subtotal: 240,
        discountAmount: 24,
        finalAmount: 216,
        reason: null,
      },
    });
    const guestQuote = await couponApi.quoteGuestPromoCode({
      code: '  save10 ',
      subtotal: 240,
      shippingFee: 0,
      items: [{ productId: 101, quantity: 2, unitPrice: 120, selectedSpecs: '{}' }],
    });
    expect(guestQuote.data.valid).toBe(true);
    expect(guestQuote.data.discountAmount).toBe(24);
    expect(mockPost).toHaveBeenLastCalledWith(
      '/coupons/guest-quote',
      {
        code: 'SAVE10',
        subtotal: 240,
        shippingFee: 0,
        items: [{ productId: 101, quantity: 2, unitPrice: 120, selectedSpecs: '{}' }],
      },
      expect.objectContaining({ skipAuthHeader: true }),
    );

    // Admin loyalty summary, accounts, user loyalty, and adjust
    mockGet.mockResolvedValueOnce({
      data: {
        totalAccounts: 12,
        tierCounts: { BRONZE: 8, SILVER: 2, GOLD: 1, PAW_VIP: 1 },
        activePointsTotal: 5400,
        lifetimePointsTotal: 9000,
        lifetimeIssuedPoints: 9000,
        lifetimeRedeemedPoints: 3600,
        lifetimeSpendTotal: 15000,
      },
    });
    const loyaltySummary = await adminApi.getLoyaltySummary();
    expect(loyaltySummary.data.totalAccounts).toBe(12);
    expect(mockGet).toHaveBeenLastCalledWith('/admin/loyalty/summary', expect.any(Object));

    mockGet.mockResolvedValueOnce({
      data: { items: [], page: 0, size: 20, total: 0, totalPages: 0 },
    });
    await adminApi.getLoyaltyAccounts({ page: 1, size: 25, tier: ' gold ', keyword: ' ana ' });
    expect(mockGet).toHaveBeenLastCalledWith(
      '/admin/loyalty/accounts',
      expect.objectContaining({ params: { page: 1, size: 25, tier: 'GOLD', keyword: 'ana' } }),
    );

    mockGet.mockResolvedValueOnce({
      data: {
        user: { id: 7, username: 'ana' },
        account: { userId: 7, pointsBalance: 300, lifetimePoints: 500, lifetimeSpend: 1000, tier: 'SILVER', tierMultiplier: 1.25, nextTier: 'GOLD', spendToNextTier: 1500 },
        ledger: { items: [], page: 0, size: 20, total: 0, totalPages: 0 },
      },
    });
    const userLoyalty = await adminApi.getUserLoyalty(7, { page: 0, size: 10 });
    expect(userLoyalty.data.account.pointsBalance).toBe(300);
    expect(mockGet).toHaveBeenLastCalledWith(
      '/admin/users/7/loyalty',
      expect.objectContaining({ params: { page: 0, size: 10 } }),
    );

    mockPost.mockResolvedValueOnce({
      data: {
        account: { userId: 7, pointsBalance: 550, lifetimePoints: 750, lifetimeSpend: 1000, tier: 'SILVER', tierMultiplier: 1.25, nextTier: 'GOLD', spendToNextTier: 1500 },
        ledgerEntry: { id: 99, deltaPoints: 250, balanceAfter: 550, eventType: 'ADMIN_ADJUST', createdAt: '2026-12-01T00:00:00Z' },
        idempotentReplay: false,
      },
    });
    const adjusted = await adminApi.adjustUserLoyalty(7, {
      pointsDelta: 250,
      reason: '  Goodwill credit  ',
      idempotencyKey: 'adj-7-1',
    });
    expect(adjusted.data.account.pointsBalance).toBe(550);
    expect(mockPost).toHaveBeenLastCalledWith(
      '/admin/users/7/loyalty/adjust',
      { pointsDelta: 250, reason: 'Goodwill credit', idempotencyKey: 'adj-7-1' },
    );

    // Abandoned cart remind
    mockPost.mockResolvedValueOnce({
      data: { staleHours: 72, limit: 30, dryRun: true, candidates: 4, eligibleCount: 3, sent: 0, skippedCooldown: 1, failed: 0, cooldownHours: 24 },
    });
    const remindRes = await adminApi.remindAbandonedCarts({ staleHours: 72, limit: 30, dryRun: true });
    expect(remindRes.data.eligibleCount).toBe(3);
    expect(mockPost).toHaveBeenLastCalledWith(
      '/admin/analytics/abandoned-carts/remind',
      { staleHours: 72, limit: 30, dryRun: true },
    );

    // Admin FBT preview
    mockGet.mockResolvedValueOnce({
      data: [{ id: 88, name: 'Collar', price: 199, stock: 5, categoryId: 2, imageUrl: '/c.jpg', description: '', coPurchaseCount: 4, source: 'CO_PURCHASE' }],
    });
    const adminFbt = await adminApi.getProductBoughtTogether(42, 99);
    expect(adminFbt.data).toHaveLength(1);
    expect(mockGet).toHaveBeenLastCalledWith(
      '/admin/products/42/bought-together',
      expect.objectContaining({ params: { limit: 12 } }),
    );

    // Log preview
    mockGet.mockResolvedValueOnce({
      data: { start: '2026-12-01T00:00:00', end: '2026-12-01T12:00:00', limit: 100, matchedLines: 2, truncated: false, lines: ['INFO line1', 'ERROR line2'] },
    });
    const logPreview = await adminApi.previewLogs({
      start: '2026-12-01T00:00:00',
      end: '2026-12-01T12:00:00',
      level: 'error',
      keyword: ' timeout ',
      limit: 100,
    });
    expect(logPreview.data.matchedLines).toBe(2);
    expect(mockGet).toHaveBeenLastCalledWith(
      '/admin/logs/preview',
      expect.objectContaining({
        params: {
          start: '2026-12-01T00:00:00',
          end: '2026-12-01T12:00:00',
          keyword: 'timeout',
          level: 'ERROR',
          limit: 100,
        },
      }),
    );

    // Products level, Reviews quick, Orders invoiceRequested, and template metadata headers
    mockGet.mockResolvedValueOnce({ data: { items: [], total: 0, page: 0, size: 20 } });
    await adminApi.getProducts({ level: 'CRITICAL', page: 0, size: 20 });
    expect(mockGet).toHaveBeenLastCalledWith(
      '/admin/products',
      expect.objectContaining({ params: expect.objectContaining({ level: 'critical' }) }),
    );

    mockGet.mockResolvedValueOnce({ data: { items: [], total: 0, page: 1, size: 20, totalPages: 0 } });
    await adminApi.getReviews({ quick: 'needs_reply', page: 1, size: 20 }, { bypassCache: true });
    expect(mockGet).toHaveBeenLastCalledWith(
      '/admin/reviews',
      expect.objectContaining({ params: expect.objectContaining({ quick: 'NEEDS_REPLY' }) }),
    );

    mockGet.mockResolvedValueOnce({ data: { items: [], total: 0, page: 1, size: 20, totalPages: 0 } });
    await adminApi.getOrdersPage({ status: 'COMPLETED', invoiceRequested: true, page: 1, size: 20 }, { bypassCache: true });
    expect(mockGet).toHaveBeenLastCalledWith(
      '/admin/orders/page',
      expect.objectContaining({ params: expect.objectContaining({ status: 'COMPLETED', invoiceRequested: true }) }),
    );

    mockGet.mockResolvedValueOnce({ data: new Blob(['csv']) });
    await adminApi.exportOrdersCsv({ status: 'PAID', invoiceRequested: true });
    expect(mockGet).toHaveBeenLastCalledWith(
      '/admin/orders/export',
      expect.objectContaining({ params: expect.objectContaining({ status: 'PAID', invoiceRequested: true }), responseType: 'blob' }),
    );

    const templateBlob = new Blob(['orderNo,trackingNumber,carrierCode\n'], { type: 'text/csv' });
    mockGet.mockResolvedValueOnce({
      data: templateBlob,
      headers: { 'x-template-sample': 'true', 'x-template-row-count': '1' },
    });
    const templateRes = await adminApi.downloadBatchShipTemplate(true);
    expect(templateRes.sampleFallback).toBe(true);
    expect(templateRes.rowCount).toBe(1);
    expect(templateRes.data).toBe(templateBlob);
  });

  it('wires Round 10 return preview endpoints for authenticated and guest orders', async () => {
    const { orderApi } = require('./storefront');
    const previewPayload = {
      estimatedRefundAmount: 199.5,
      remainingRefundable: 300,
      isFullReturn: false,
      withinReturnWindow: true,
      returnDeadline: '2026-12-20T00:00:00Z',
      willReleaseCoupon: false,
      estimatedLoyaltyClawbackPoints: 20,
      lineBreakdown: [
        {
          orderItemId: 44,
          productName: 'Premium Collar',
          maxReturnableQty: 2,
          requestedQty: 1,
          estimatedLineRefund: 199.5,
        },
      ],
    };

    mockPost.mockResolvedValueOnce({ data: previewPayload });
    const authRes = await orderApi.previewReturn(12, [{ orderItemId: 44, quantity: 1 }]);
    expect(authRes.data).toEqual(previewPayload);
    expect(mockPost).toHaveBeenLastCalledWith(
      '/orders/12/return-preview',
      { items: [{ orderItemId: 44, quantity: 1 }] },
      {},
    );

    mockPost.mockResolvedValueOnce({ data: previewPayload });
    await orderApi.previewReturn(12);
    expect(mockPost).toHaveBeenLastCalledWith('/orders/12/return-preview', {}, {});

    mockPost.mockResolvedValueOnce({ data: previewPayload });
    await orderApi.previewGuestReturn(12, {
      orderNo: 'SO12',
      guestAccessToken: 'guest-tok-99',
      items: [{ orderItemId: 44, quantity: 1 }],
    });
    expect(mockPost).toHaveBeenLastCalledWith(
      '/orders/guest/12/return-preview',
      {
        guestAccessToken: 'guest-tok-99',
        orderNo: 'SO12',
        items: [{ orderItemId: 44, quantity: 1 }],
      },
      expect.objectContaining({
        skipAuthHeader: true,
        headers: expect.objectContaining({ 'X-Guest-Access-Token': 'guest-tok-99' }),
      }),
    );

    mockPost.mockResolvedValueOnce({ data: previewPayload });
    await orderApi.previewGuestReturn(12, {
      orderNo: 'SO12',
      guestEmail: 'guest@example.com',
    });
    expect(mockPost).toHaveBeenLastCalledWith(
      '/orders/guest/12/return-preview',
      {
        guestEmail: 'guest@example.com',
        orderNo: 'SO12',
      },
      expect.objectContaining({ skipAuthHeader: true }),
    );

    await expect(orderApi.previewGuestReturn(12, {})).rejects.toThrow('Order number and email are required');
    const beforeInvalid = mockPost.mock.calls.length;
    const line = { orderItemId: 44, quantity: 1 };
    for (const items of [[], [line, line], [{ ...line, quantity: 0 }], [{ ...line, orderItemId: 1.5 }],
      [line, { orderItemId: 45, quantity: 2.2 }], Array.from({ length: 101 }, (_, i) => ({ orderItemId: i + 1, quantity: 1 }))]) {
      await expect(orderApi.previewReturn(12, items)).rejects.toThrow(RangeError);
      await expect(orderApi.previewGuestReturn(12, { guestAccessToken: 'guest-tok-99', items })).rejects.toThrow(RangeError);
      await expect(orderApi.requestReturn(12, { reason: 'Damaged', items })).rejects.toThrow(RangeError);
    }
    expect(mockPost).toHaveBeenCalledTimes(beforeInvalid);
  });

  it('fetches claimable guest orders and submits single or bulk guest-order claim requests', async () => {
    const { orderApi } = require('./index');
    const summaryPayload = {
      count: 2,
      totalEligibleSpend: 680.5,
      estimatedLoyaltyPoints: 680,
      orders: [
        {
          id: 91,
          orderNo: 'SO-GUEST-91',
          status: 'DELIVERED',
          totalAmount: 420.5,
          refundedAmount: 0,
          createdAt: '2026-11-20T10:00:00',
          itemCount: 2,
          eligibleForLoyalty: true,
          estimatedPoints: 420,
        },
      ],
    };
    mockGet.mockResolvedValueOnce({ data: summaryPayload });
    const summaryRes = await orderApi.getClaimableGuestOrders();
    expect(summaryRes.data).toEqual(summaryPayload);
    expect(mockGet).toHaveBeenLastCalledWith('/orders/me/claimable-guest-orders', {});

    const claimResponse = {
      claimedCount: 2,
      claimedOrderNos: ['SO-GUEST-91', 'SO-GUEST-92'],
      totalPointsAwarded: 680,
      newPointsBalance: 1180,
      tier: 'SILVER',
    };
    mockPost.mockResolvedValueOnce({ data: claimResponse });
    const claimAllRes = await orderApi.claimGuestOrder({ claimAll: true });
    expect(claimAllRes.data).toEqual(claimResponse);
    expect(mockPost).toHaveBeenLastCalledWith('/orders/me/claim-guest-order', { claimAll: true }, {});

    mockPost.mockResolvedValueOnce({ data: { ...claimResponse, claimedCount: 1, claimedOrderNos: ['SO-GUEST-91'] } });
    await orderApi.claimGuestOrder({ orderNo: ' so-guest-91 ' });
    expect(mockPost).toHaveBeenLastCalledWith('/orders/me/claim-guest-order', { orderNo: 'SO-GUEST-91' }, {});

    await expect(orderApi.claimGuestOrder({})).rejects.toThrow('Order number or claimAll is required');
  });

  it('covers Round 3 storefront endpoints (Q&A helpful/sort/search, return-cancel, timeline, notification summary/clear-read, loyalty ledger)', async () => {
    const { questionApi, orderApi, notificationApi, loyaltyApi } = require('./index');
    mockGet.mockResolvedValueOnce({ data: [{ id: 1, productId: 9, question: 'Waterproof?', helpfulCount: 3, userHasVotedHelpful: true, createdAt: '2026-12-01' }] });
    await questionApi.getByProduct(9, { sort: 'helpful', search: 'waterproof' });
    expect(mockGet).toHaveBeenLastCalledWith(
      '/product-questions/product/9',
      expect.objectContaining({ params: { sort: 'helpful', search: 'waterproof' } }),
    );

    mockPost.mockResolvedValueOnce({ data: { questionId: 1, helpfulCount: 4, helpful: true } });
    await questionApi.toggleHelpful(1);
    expect(mockPost).toHaveBeenLastCalledWith('/product-questions/1/helpful', null, {});

    mockPost.mockResolvedValueOnce({ data: { id: 44, status: 'COMPLETED' } });
    await orderApi.cancelReturn(44);
    expect(mockPost).toHaveBeenLastCalledWith('/orders/44/return-cancel', undefined, {});

    mockPost.mockResolvedValueOnce({ data: { id: 45, status: 'COMPLETED' } });
    await orderApi.cancelReturn(45, { email: 'guest@example.com', orderNo: 'SO-45' });
    expect(mockPost).toHaveBeenLastCalledWith(
      '/orders/guest/45/return-cancel',
      { guestEmail: 'guest@example.com', orderNo: 'SO-45' },
      expect.anything(),
    );

    mockGet.mockResolvedValueOnce({ data: [{ type: 'ORDER_CREATED', title: 'Created' }] });
    await orderApi.getTimeline(44);
    expect(mockGet).toHaveBeenLastCalledWith('/orders/44/timeline', {});

    mockPost.mockResolvedValueOnce({ data: [{ type: 'ORDER_CREATED', title: 'Created' }] });
    await orderApi.getTimeline(45, { email: 'guest@example.com', orderNo: 'SO-45' });
    expect(mockPost).toHaveBeenLastCalledWith(
      '/orders/guest/45/timeline',
      { guestEmail: 'guest@example.com', orderNo: 'SO-45' },
      expect.anything(),
    );

    mockGet.mockResolvedValueOnce({ data: [] });
    await notificationApi.getByUser(0, false, 1, 20, { type: 'ORDER', unreadOnly: true });
    expect(mockGet).toHaveBeenLastCalledWith(
      '/notifications/me',
      expect.objectContaining({ params: { page: 1, size: 20, type: 'ORDER', unreadOnly: true } }),
    );

    mockGet.mockResolvedValueOnce({ data: { total: 5, unread: 2, byType: { ORDER: 3 }, unreadByType: { ORDER: 1 } } });
    await notificationApi.getSummary();
    expect(mockGet).toHaveBeenLastCalledWith('/notifications/me/summary', {});

    mockDelete.mockResolvedValueOnce({ data: { deletedCount: 3 } });
    await notificationApi.clearRead();
    expect(mockDelete).toHaveBeenLastCalledWith('/notifications/me/read', {});

    mockGet.mockResolvedValueOnce({ data: { items: [], page: 0, size: 20, total: 0, totalPages: 0, hasNext: false } });
    await loyaltyApi.getLedger({ page: 0, size: 20, eventType: 'ORDER_EARN' });
    expect(mockGet).toHaveBeenLastCalledWith(
      '/loyalty/me/ledger',
      expect.objectContaining({ params: { page: 0, size: 20, eventType: 'ORDER_EARN' } }),
    );
  });

  it('wires Round 4 wishlist batch move-to-cart, receipts, support order context, pet recommendations, and gallery mineOnly', async () => {
    const {
      orderApi,
      petGalleryApi,
      petProfileApi,
      supportApi,
      wishlistApi,
    } = require('./storefront');

    mockPost.mockResolvedValueOnce({ data: { addedCount: 2, skippedItems: [] } });
    await wishlistApi.moveToCart([401, 402]);
    expect(mockPost).toHaveBeenLastCalledWith('/wishlist/me/move-to-cart', { productIds: [401, 402] });

    mockGet.mockResolvedValueOnce({ data: { id: 44, orderNo: 'SO-44', totalAmount: 90 } });
    await orderApi.getReceipt(44);
    expect(mockGet).toHaveBeenLastCalledWith('/orders/44/receipt', {});

    mockPost.mockResolvedValueOnce({ data: { id: 45, orderNo: 'SO-45', totalAmount: 95 } });
    await orderApi.getReceipt(45, { email: 'guest@example.com', orderNo: 'SO-45' });
    expect(mockPost).toHaveBeenLastCalledWith(
      '/orders/guest/45/receipt',
      { guestEmail: 'guest@example.com', orderNo: 'SO-45' },
      expect.anything(),
    );

    mockPost.mockResolvedValueOnce({ data: { id: 7, status: 'OPEN', orderNo: 'SO-12' } });
    await supportApi.createSession(undefined, { orderId: 12, orderNo: 'SO-12' });
    expect(mockPost).toHaveBeenLastCalledWith('/support/session', { orderId: 12, orderNo: 'SO-12' });

    mockPost.mockResolvedValueOnce({ data: { message: { id: 1 }, session: { id: 7, orderNo: 'SO-12' } } });
    await supportApi.sendMessage('Need update', 7, undefined, { orderId: 12, orderNo: 'SO-12' });
    expect(mockPost).toHaveBeenLastCalledWith('/support/messages', {
      content: 'Need update',
      sessionId: 7,
      orderId: 12,
      orderNo: 'SO-12',
    });

    mockGet.mockResolvedValueOnce({ data: [{ id: 101, name: 'Dog Toy' }] });
    await petProfileApi.getRecommendations(3, 8);
    expect(mockGet).toHaveBeenLastCalledWith(
      '/pet-profiles/3/recommendations',
      expect.objectContaining({ params: { limit: 8 } }),
    );

    localStorage.setItem('token', 'user-token');
    mockGet.mockResolvedValueOnce({ data: [] });
    await petGalleryApi.getAll(true, undefined, true);
    expect(mockGet).toHaveBeenLastCalledWith(
      '/pet-gallery',
      expect.objectContaining({ params: { mineOnly: true } }),
    );
  });

  it('wires Round 5 stock alerts summary/clearNotified, search trending, and order payment method switchers', async () => {
    const {
      orderApi,
      searchApi,
      stockAlertApi,
    } = require('./storefront');

    mockGet.mockResolvedValueOnce({ data: { total: 4, activeCount: 3, notifiedCount: 1, inStockCount: 2, maxAlerts: 100 } });
    const summaryRes = await stockAlertApi.getSummary();
    expect(summaryRes.data.notifiedCount).toBe(1);
    expect(mockGet).toHaveBeenLastCalledWith('/stock-alerts/me/summary', {});

    mockDelete.mockResolvedValueOnce({ data: { deleted: 1 } });
    const clearRes = await stockAlertApi.clearNotified();
    expect(clearRes.data.deleted).toBe(1);
    expect(mockDelete).toHaveBeenLastCalledWith('/stock-alerts/me/notified');

    mockGet.mockResolvedValueOnce({ data: { keywords: ['salmon kibble'], categories: [{ id: 3, name: 'Dogs', imageUrl: null, productCount: 12 }] } });
    await searchApi.trending(8);
    expect(mockGet).toHaveBeenLastCalledWith(
      '/search/trending',
      expect.objectContaining({
        params: expect.any(URLSearchParams),
      }),
    );
    const trendingCall = mockGet.mock.calls[mockGet.mock.calls.length - 1];
    expect((trendingCall[1].params as URLSearchParams).get('limit')).toBe('8');

    mockGet.mockResolvedValueOnce({ data: { keywords: [], categories: [] } });
    await searchApi.trending(99);
    const clampedCall = mockGet.mock.calls[mockGet.mock.calls.length - 1];
    expect((clampedCall[1].params as URLSearchParams).get('limit')).toBe('12');

    mockPut.mockResolvedValueOnce({ data: { id: 44, orderNo: 'SO-44', paymentMethod: 'SPEI' } });
    await orderApi.updatePaymentMethod(44, 'spei');
    expect(mockPut).toHaveBeenLastCalledWith('/orders/44/payment-method', { paymentMethod: 'SPEI' }, {});

    mockPost.mockResolvedValueOnce({ data: { id: 45, orderNo: 'SO-45', paymentMethod: 'OXXO' } });
    await orderApi.updatePaymentMethod(45, 'oxxo', { email: 'guest@example.com', orderNo: 'SO-45' });
    expect(mockPost).toHaveBeenLastCalledWith(
      '/orders/guest/45/payment-method',
      { guestEmail: 'guest@example.com', orderNo: 'SO-45', paymentMethod: 'OXXO' },
      expect.anything(),
    );
  });

  it('wires Round 6 browsingHistoryApi, cartApi.getSummary, and wishlistApi filters/summary/clear', async () => {
    const {
      browsingHistoryApi,
      cartApi,
      wishlistApi,
    } = require('./storefront');

    mockGet.mockResolvedValueOnce({ data: [{ productId: 501, productName: 'Salmon Kibble' }] });
    await browsingHistoryApi.getMine({ inStockOnly: true, keyword: 'kibble', limit: 20 });
    expect(mockGet).toHaveBeenLastCalledWith('/browsing-history/me', {
      params: { inStockOnly: true, keyword: 'kibble', limit: 20 },
    });

    mockPost.mockResolvedValueOnce({ data: { productId: 501, viewCount: 2 } });
    await browsingHistoryApi.record(501);
    expect(mockPost).toHaveBeenLastCalledWith('/browsing-history/me/501', null, {});

    mockPost.mockResolvedValueOnce({ data: [{ productId: 501 }, { productId: 502 }] });
    await browsingHistoryApi.sync([501, 502]);
    expect(mockPost).toHaveBeenLastCalledWith('/browsing-history/me/sync', { productIds: [501, 502] }, {});

    mockDelete.mockResolvedValueOnce({ data: { message: 'Removed' } });
    await browsingHistoryApi.remove(501);
    expect(mockDelete).toHaveBeenLastCalledWith('/browsing-history/me/501');

    mockDelete.mockResolvedValueOnce({ data: { message: 'Cleared', deleted: 2 } });
    await browsingHistoryApi.clear();
    expect(mockDelete).toHaveBeenLastCalledWith('/browsing-history/me');

    mockGet.mockResolvedValueOnce({ data: { itemCount: 3, subtotal: 450, freeShippingQualified: false } });
    await cartApi.getSummary();
    expect(mockGet).toHaveBeenLastCalledWith('/cart/me/summary', {});

    mockGet.mockResolvedValueOnce({ data: [{ id: 1, productId: 77 }] });
    await wishlistApi.getByUser(0, { inStockOnly: true, onSaleOnly: true, keyword: 'bed' });
    expect(mockGet).toHaveBeenLastCalledWith('/wishlist/me', {
      params: { inStockOnly: true, onSaleOnly: true, keyword: 'bed' },
    });

    mockGet.mockResolvedValueOnce({ data: { totalCount: 4, inStockCount: 3, outOfStockCount: 1, onSaleCount: 2, totalSavings: 45 } });
    const wishlistSummary = await wishlistApi.getSummary();
    expect(wishlistSummary.data.totalCount).toBe(4);
    expect(mockGet).toHaveBeenLastCalledWith('/wishlist/me/summary', {});

    mockDelete.mockResolvedValueOnce({ data: { deleted: 4 } });
    const clearedWishlist = await wishlistApi.clear();
    expect(clearedWishlist.data.deleted).toBe(4);
    expect(mockDelete).toHaveBeenLastCalledWith('/wishlist/me/clear');
  });

  it('wires Round 7 categoryApi.getTree, brandApi.getById, and orderApi.previewReorder', async () => {
    const {
      brandApi,
      categoryApi,
      orderApi,
    } = require('./storefront');

    mockGet.mockResolvedValueOnce({
      data: [{ id: 1, name: 'Dogs', productCount: 12, children: [{ id: 2, name: 'Food', parentId: 1, productCount: 8, children: [] }] }],
    });
    const treeRes = await categoryApi.getTree({ bypassCache: true });
    expect(treeRes.data[0].children).toHaveLength(1);
    expect(mockGet).toHaveBeenLastCalledWith('/categories/tree', expect.objectContaining({
      allowAnonymousRetry: true,
      skipAuthHeader: true,
      skipAuthRedirect: true,
    }));

    mockGet.mockResolvedValueOnce({
      data: { id: 5, name: 'PawPrime', productCount: 18 },
    });
    const brandRes = await brandApi.getById(5);
    expect(brandRes.data.productCount).toBe(18);
    expect(mockGet).toHaveBeenLastCalledWith('/brands/5', expect.objectContaining({
      allowAnonymousRetry: true,
      skipAuthHeader: true,
      skipAuthRedirect: true,
    }));

    mockPost.mockResolvedValueOnce({
      data: { orderId: 90, orderNo: 'ORD-90', totalItems: 2, purchasableCount: 1, purchasableItems: [], adjustedItems: [], unavailableItems: [], priceChanges: [], currentSubtotal: 120, canReorder: true },
    });
    const previewRes = await orderApi.previewReorder(90);
    expect(previewRes.data.canReorder).toBe(true);
    expect(mockPost).toHaveBeenLastCalledWith('/orders/90/reorder-preview', null, {});
  });

  it('wires Round 8 cartApi.clearUnavailable and stockAlertApi.check', async () => {
    const {
      cartApi,
      stockAlertApi,
    } = require('./storefront');

    mockDelete.mockResolvedValueOnce({
      data: { message: 'Removed 2 unavailable items', removedCount: 2, removedProductIds: [11, 22] },
    });
    const clearRes = await cartApi.clearUnavailable();
    expect(clearRes.data.removedCount).toBe(2);
    expect(mockDelete).toHaveBeenLastCalledWith('/cart/me/unavailable', {});

    mockGet.mockResolvedValueOnce({
      data: { productId: 55, subscribed: true, status: 'ACTIVE' },
    });
    const checkRes = await stockAlertApi.check(55);
    expect(checkRes.data.subscribed).toBe(true);
    expect(mockGet).toHaveBeenLastCalledWith('/stock-alerts/me/check', { params: { productId: 55 } });
  });

  it('wires Round 9 questionApi.deleteMine and logisticsCarrierApi.updateStatus', async () => {
    const {
      questionApi,
      logisticsCarrierApi,
    } = require('./storefront');

    mockDelete.mockResolvedValueOnce({
      data: { message: 'Question deleted', questionId: 99 },
    });
    const delQuestionRes = await questionApi.deleteMine(99);
    expect(delQuestionRes.data.questionId).toBe(99);
    expect(mockDelete).toHaveBeenLastCalledWith('/product-questions/me/99', {});

    mockPut.mockResolvedValueOnce({
      data: { id: 3, name: 'DHL', trackingCode: '100001', status: 'INACTIVE' },
    });
    const carrierStatusRes = await logisticsCarrierApi.updateStatus(3, 'INACTIVE');
    expect(carrierStatusRes.data.status).toBe('INACTIVE');
    expect(mockPut).toHaveBeenLastCalledWith('/admin/logistics-carriers/3/status', { status: 'INACTIVE' }, {});
  });

  it('wires Round 11 petType and lifeStage query params in productApi and searchApi', async () => {
    const { productApi, searchApi } = require('./storefront');

    mockGet.mockResolvedValueOnce({
      data: { items: [], total: 0, page: 0, size: 12, totalPages: 0 },
    });
    await productApi.getPage(undefined, undefined, undefined, { petType: 'CAT', lifeStage: 'SENIOR' });
    const pageConfig = mockGet.mock.calls[mockGet.mock.calls.length - 1][1] as { params: URLSearchParams };
    expect(pageConfig.params.get('petType')).toBe('CAT');
    expect(pageConfig.params.get('lifeStage')).toBe('SENIOR');

    mockGet.mockResolvedValueOnce({
      data: {
        totalMatching: 4,
        inStockCount: 4,
        discountCount: 1,
        brands: [],
        petSizes: [],
        materials: [],
        colors: [],
        petTypes: [{ value: 'CAT', count: 4 }],
        lifeStages: [{ value: 'SENIOR', count: 2 }],
        ratingThresholds: {},
      },
    });
    await searchApi.getFacets('kibble', undefined, undefined, { petType: 'CAT', lifeStage: 'SENIOR' });
    const facetsConfig = mockGet.mock.calls[mockGet.mock.calls.length - 1][1] as { params: URLSearchParams };
    expect(facetsConfig.params.get('q')).toBe('kibble');
    expect(facetsConfig.params.get('petType')).toBe('CAT');
    expect(facetsConfig.params.get('lifeStage')).toBe('SENIOR');
  });
});
