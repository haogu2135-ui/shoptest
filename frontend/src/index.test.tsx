import React, { useEffect } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { LanguageProvider } from './i18n';
import { createLazyConfigProvider, LocalizedApp } from './index';

describe('index LocalizedApp mount stability', () => {
  it('mounts App once without unmounting/remounting when ConfigProvider resolves', async () => {
    let mountCount = 0;
    let unmountCount = 0;

    const SpyApp: React.FC = () => {
      useEffect(() => {
        mountCount += 1;
        return () => {
          unmountCount += 1;
        };
      }, []);
      return <div data-testid="stable-app">Stable App</div>;
    };

    const MockConfigProvider: React.FC<{ children?: React.ReactNode }> = ({ children }) => (
      <div data-testid="mock-config-provider">{children}</div>
    );

    const DeferredConfigProvider = createLazyConfigProvider(
      () => new Promise((resolve) => window.setTimeout(() => resolve(MockConfigProvider), 10)),
      () => Promise.resolve(),
    );

    render(
      <LanguageProvider>
        <LocalizedApp ConfigProviderComponent={DeferredConfigProvider} AppComponent={SpyApp} />
      </LanguageProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('stable-app')).toBeInTheDocument();
    });

    expect(screen.getByTestId('mock-config-provider')).toBeInTheDocument();
    expect(mountCount).toBe(1);
    expect(unmountCount).toBe(0);
  });

  it('falls back cleanly to passthrough provider when ConfigProvider chunk fails', async () => {
    const SpyApp: React.FC = () => <div data-testid="fallback-app">Fallback App</div>;
    const FailingConfigProvider = createLazyConfigProvider(
      () => Promise.reject(new Error('chunk failed')),
      () => Promise.resolve(),
    );

    render(
      <LanguageProvider>
        <LocalizedApp ConfigProviderComponent={FailingConfigProvider} AppComponent={SpyApp} />
      </LanguageProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('fallback-app')).toBeInTheDocument();
    });
  });
});
