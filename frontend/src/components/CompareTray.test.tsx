import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { productApi } from '../api';
import { LanguageProvider } from '../i18n';
import { addCompareProduct, clearCompareProducts } from '../utils/productCompare';
import CompareTray, { COMPARE_UPDATED_EVENT } from './CompareTray';

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
  productApi: {
    getByIds: jest.fn(),
  },
}));

const mockedGetByIds = productApi.getByIds as jest.Mock;

const renderTray = (initialPath = '/products') => render(
  <LanguageProvider>
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route path="/compare" element={<div data-testid="compare-page">Compare Page</div>} />
        <Route path="*" element={<div data-testid="storefront-page">Storefront</div>} />
      </Routes>
      <CompareTray />
    </MemoryRouter>
  </LanguageProvider>,
);

describe('CompareTray', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.localStorage.clear();
    window.localStorage.setItem('language', 'en');
  });

  it('stays hidden when compare list is empty and appears live when items are added', async () => {
    mockedGetByIds.mockResolvedValue({
      data: [
        { id: 10, name: 'Orthopedic Dog Bed', price: 499, imageUrl: '/uploads/bed.jpg' },
        { id: 20, name: 'Cat Scratching Tower', price: 799, imageUrl: '/uploads/tower.jpg' },
      ],
    });

    renderTray('/products');
    expect(screen.queryByTestId('compare-page')).toBeNull();
    expect(document.querySelector('[data-compare-tray="true"]')).toBeNull();

    act(() => {
      addCompareProduct({ id: 10 });
      addCompareProduct({ id: 20 });
    });

    await waitFor(() => {
      expect(document.querySelector('[data-compare-tray="true"]')).not.toBeNull();
      expect(screen.getByText('Orthopedic Dog Bed')).toBeTruthy();
      expect(screen.getByText('Cat Scratching Tower')).toBeTruthy();
    });

    expect(screen.getByText(/2\/4/)).toBeTruthy();

    // Remove one item via per-item remove button
    const removeButtons = document.querySelectorAll('.shop-compare-tray__remove');
    expect(removeButtons.length).toBe(2);
    fireEvent.click(removeButtons[0]);

    await waitFor(() => {
      expect(screen.queryByText('Orthopedic Dog Bed')).toBeNull();
      expect(screen.getByText('Cat Scratching Tower')).toBeTruthy();
      expect(screen.getByText(/1\/4/)).toBeTruthy();
    });

    // Navigate via Compare Now
    const compareNowButton = document.querySelector('.shop-compare-tray__btn--primary') as HTMLButtonElement;
    fireEvent.click(compareNowButton);

    await waitFor(() => {
      expect(screen.getByTestId('compare-page')).toBeTruthy();
      // Tray hides on /compare
      expect(document.querySelector('[data-compare-tray="true"]')).toBeNull();
    });
  });

  it('hides on checkout, payment, cart, auth, order tracking, compare, and admin routes even when compare items exist', () => {
    addCompareProduct({ id: 30 });
    for (const hiddenRoute of [
      '/compare',
      '/admin/orders',
      '/checkout',
      '/payment',
      '/payment/order-123',
      '/cart',
      '/login',
      '/register',
      '/forgot-password',
      '/track-order',
      '/track-order/ORD-9',
    ]) {
      const { unmount } = renderTray(hiddenRoute);
      expect(document.querySelector('[data-compare-tray="true"]')).toBeNull();
      unmount();
    }
  });

  it('applies PDP clearance modifier on product detail routes and keeps cookie-consent & 44px mobile touch-target CSS', async () => {
    mockedGetByIds.mockResolvedValue({
      data: [{ id: 55, name: 'Orthopedic Bed', price: 399 }],
    });
    addCompareProduct({ id: 55 });

    renderTray('/products/55');

    await waitFor(() => {
      const tray = document.querySelector('[data-compare-tray="true"]');
      expect(tray).not.toBeNull();
      expect(tray).toHaveClass('shop-compare-tray--pdp');
    });

    const fs = require('fs') as typeof import('fs');
    const path = require('path') as typeof import('path');
    const appCss = fs.readFileSync(path.resolve(__dirname, '../App.css'), 'utf8');
    expect(appCss).toContain('body.shop-cookie-consent-visible .shop-compare-tray');
    expect(appCss).toContain('--shop-cookie-consent-clearance');
    expect(appCss).toContain('.shop-compare-tray--pdp');
    expect(appCss).toMatch(/@media \(max-width:\s*768px\)[\s\S]*?\.shop-compare-tray__remove\s*\{[\s\S]*?min-width:\s*44px;[\s\S]*?min-height:\s*44px;/);
  });

  it('clears all items via Clear button and syncs on storage events', async () => {
    mockedGetByIds.mockResolvedValue({
      data: [{ id: 42, name: 'Dental Chews', price: 180 }],
    });

    renderTray('/');
    act(() => {
      window.localStorage.setItem('shop-product-compare', JSON.stringify([42]));
      window.dispatchEvent(new StorageEvent('storage', { key: 'shop-product-compare' }));
    });

    await waitFor(() => {
      expect(screen.getByText('Dental Chews')).toBeTruthy();
    });

    const clearButton = document.querySelector('.shop-compare-tray__btn--ghost') as HTMLButtonElement;
    fireEvent.click(clearButton);

    await waitFor(() => {
      expect(document.querySelector('[data-compare-tray="true"]')).toBeNull();
    });

    // Sanity check exported event constant
    expect(COMPARE_UPDATED_EVENT).toBe('shop:compare-updated');
    act(() => {
      clearCompareProducts();
    });
  });
});
