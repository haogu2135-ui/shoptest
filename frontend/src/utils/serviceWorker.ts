import { reportNonBlockingError } from './nonBlockingError';

export const SERVICE_WORKER_PATH = '/sw.js';

type ServiceWorkerEnvOptions = {
  nodeEnv?: string;
  scriptUrl?: string;
  scope?: string;
  immediate?: boolean;
};

const isLocalhost = (hostname: string) => (
  hostname === 'localhost'
  || hostname === '127.0.0.1'
  || hostname === '[::1]'
);

const isEmbeddedNativeWebView = (): boolean => {
  if (typeof window === 'undefined') return false;
  const protocol = window.location?.protocol || '';
  if (protocol !== 'https:' && protocol !== 'http:') {
    return true;
  }
  const win = window as Window & {
    Capacitor?: { isNativePlatform?: () => boolean };
    ShopTestAndroidApp?: unknown;
  };
  if (win.Capacitor?.isNativePlatform?.() || Boolean(win.ShopTestAndroidApp)) {
    return true;
  }
  if (typeof document !== 'undefined' && document.body?.classList?.contains('shop-mobile-app')) {
    return true;
  }
  return false;
};

export const shouldRegisterServiceWorker = (options?: ServiceWorkerEnvOptions): boolean => {
  const env = options?.nodeEnv ?? process.env.NODE_ENV;
  if (env !== 'production') {
    return false;
  }
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }
  if (!('serviceWorker' in navigator) || typeof navigator.serviceWorker?.register !== 'function') {
    return false;
  }
  if (isEmbeddedNativeWebView()) {
    return false;
  }
  const protocol = window.location?.protocol || '';
  const hostname = window.location?.hostname || '';
  if (protocol !== 'https:' && !isLocalhost(hostname)) {
    return false;
  }
  return true;
};

export const registerServiceWorker = (
  options?: ServiceWorkerEnvOptions,
): Promise<ServiceWorkerRegistration | null> => {
  if (!shouldRegisterServiceWorker(options)) {
    return Promise.resolve(null);
  }

  const scriptUrl = options?.scriptUrl || SERVICE_WORKER_PATH;
  const scope = options?.scope || '/';

  const doRegister = (): Promise<ServiceWorkerRegistration | null> => (
    navigator.serviceWorker
      .register(scriptUrl, { scope })
      .catch((error) => {
        reportNonBlockingError('serviceWorker.register', error);
        return null;
      })
  );

  if (options?.immediate || (typeof document !== 'undefined' && document.readyState === 'complete')) {
    return doRegister();
  }

  return new Promise((resolve) => {
    const onLoad = () => {
      window.removeEventListener('load', onLoad);
      void doRegister().then(resolve);
    };
    window.addEventListener('load', onLoad, { once: true });
  });
};

export const unregisterServiceWorkers = async (): Promise<boolean> => {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return false;
  }
  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.map((registration) => registration.unregister()));
    return true;
  } catch (error) {
    reportNonBlockingError('serviceWorker.unregister', error);
    return false;
  }
};
