import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LanguageProvider } from '../i18n';
import { addAppScrollListener, getAppScrollMetrics, scrollAppToTop } from '../utils/nativeScroll';
import BackToTopButton from './BackToTopButton';

jest.mock('../utils/nativeScroll', () => ({
  addAppScrollListener: jest.fn(),
  getAppScrollMetrics: jest.fn(),
  scrollAppToTop: jest.fn(),
}));

describe('BackToTopButton', () => {
  let scrollHandler: (() => void) | null = null;
  let metrics = { scrollTop: 0, scrollHeight: 2400, viewportHeight: 800 };

  beforeEach(() => {
    jest.clearAllMocks();
    scrollHandler = null;
    metrics = { scrollTop: 0, scrollHeight: 2400, viewportHeight: 800 };
    (getAppScrollMetrics as jest.Mock).mockImplementation(() => metrics);
    (addAppScrollListener as jest.Mock).mockImplementation((listener: () => void) => {
      scrollHandler = listener;
      return () => {
        if (scrollHandler === listener) scrollHandler = null;
      };
    });
  });

  const renderButton = (route = '/') => render(
    <MemoryRouter initialEntries={[route]}>
      <LanguageProvider>
        <BackToTopButton />
      </LanguageProvider>
    </MemoryRouter>,
  );

  it('stays hidden near the top, appears after deep scrolling, and scrolls smoothly to top', () => {
    renderButton('/');
    expect(screen.queryByTestId('global-back-to-top')).not.toBeInTheDocument();

    metrics = { scrollTop: 720, scrollHeight: 2400, viewportHeight: 800 };
    act(() => {
      scrollHandler?.();
    });

    const btn = screen.getByTestId('global-back-to-top');
    expect(btn).toBeInTheDocument();

    fireEvent.click(btn);
    expect(scrollAppToTop).toHaveBeenCalledWith('smooth');
    expect(screen.queryByTestId('global-back-to-top')).not.toBeInTheDocument();
  });

  it('does not render on /products where ProductList owns the back-to-top control', () => {
    metrics = { scrollTop: 900, scrollHeight: 2400, viewportHeight: 800 };
    renderButton('/products');
    expect(screen.queryByTestId('global-back-to-top')).not.toBeInTheDocument();
  });
});
