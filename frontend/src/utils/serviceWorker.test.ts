import fs from 'fs';
import path from 'path';
import {
  SERVICE_WORKER_PATH,
  registerServiceWorker,
  shouldRegisterServiceWorker,
  unregisterServiceWorkers,
} from './serviceWorker';
import { reportNonBlockingError } from './nonBlockingError';

jest.mock('./nonBlockingError', () => ({
  reportNonBlockingError: jest.fn(),
}));

describe('serviceWorker registration helper & sw.js safety contract', () => {
  const originalServiceWorker = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');

  const setNavigatorServiceWorker = (value: unknown) => {
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      writable: true,
      value,
    });
  };

  beforeEach(() => {
    jest.clearAllMocks();
    document.body.classList.remove('shop-mobile-app');
  });

  afterEach(() => {
    if (originalServiceWorker) {
      Object.defineProperty(navigator, 'serviceWorker', originalServiceWorker);
    } else {
      delete (navigator as unknown as Record<string, unknown>).serviceWorker;
    }
  });

  it('skips registration outside production or when serviceWorker API is unavailable', async () => {
    const register = jest.fn();
    setNavigatorServiceWorker({ register });

    expect(shouldRegisterServiceWorker({ nodeEnv: 'development' })).toBe(false);
    expect(shouldRegisterServiceWorker({ nodeEnv: 'test' })).toBe(false);
    expect(await registerServiceWorker({ nodeEnv: 'test', immediate: true })).toBeNull();
    expect(register).not.toHaveBeenCalled();

    delete (navigator as unknown as Record<string, unknown>).serviceWorker;
    expect(shouldRegisterServiceWorker({ nodeEnv: 'production' })).toBe(false);
  });

  it('skips registration inside embedded native mobile WebView shell', () => {
    setNavigatorServiceWorker({ register: jest.fn() });
    document.body.classList.add('shop-mobile-app');
    expect(shouldRegisterServiceWorker({ nodeEnv: 'production' })).toBe(false);
  });

  it('registers /sw.js in production on localhost/https and reports registration errors safely', async () => {
    const fakeRegistration = { scope: '/' } as ServiceWorkerRegistration;
    const register = jest.fn().mockResolvedValueOnce(fakeRegistration);
    setNavigatorServiceWorker({ register });

    const registration = await registerServiceWorker({ nodeEnv: 'production', immediate: true });
    expect(registration).toBe(fakeRegistration);
    expect(register).toHaveBeenCalledWith(SERVICE_WORKER_PATH, { scope: '/' });

    const error = new Error('SW blocked');
    register.mockRejectedValueOnce(error);
    const failed = await registerServiceWorker({ nodeEnv: 'production', immediate: true });
    expect(failed).toBeNull();
    expect(reportNonBlockingError).toHaveBeenCalledWith('serviceWorker.register', error);
  });

  it('unregisters active service workers cleanly', async () => {
    const unregister = jest.fn().mockResolvedValue(true);
    setNavigatorServiceWorker({
      getRegistrations: jest.fn().mockResolvedValue([{ unregister }]),
    });

    const result = await unregisterServiceWorkers();
    expect(result).toBe(true);
    expect(unregister).toHaveBeenCalledTimes(1);
  });

  it('keeps public/sw.js shell precaching and sensitive-route exclusions intact', () => {
    const swSource = fs.readFileSync(path.resolve(__dirname, '../../public/sw.js'), 'utf8');

    expect(swSource).toContain("const SHELL_URLS = ['/', '/manifest.json'];");
    expect(swSource).toContain("request.method !== 'GET'");
    expect(swSource).toContain("pathname.startsWith('/static/')");
    expect(swSource).toContain("request.mode === 'navigate'");
    expect(swSource).toContain("caches.match('/')");
    ['/api/', '/auth/', '/orders/', '/payments/', '/admin/', '/loyalty/'].forEach((prefix) => {
      expect(swSource).toContain(`'${prefix}'`);
    });
  });
});
