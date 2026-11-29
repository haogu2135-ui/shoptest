import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { CartLineItems, type CartLineItemsProps } from './cartLineItems';

const props: CartLineItemsProps = {
  allSelected: false,
  cartItems: [],
  checkoutSubmitting: false,
  formatMoney: (value) => String(value),
  getCartItemName: (item) => item.productName,
  hasStaleCartData: false,
  language: 'en',
  loading: false,
  quantityDrafts: {},
  removingItemIds: [],
  saveForLater: jest.fn(),
  selectedIds: [],
  selectedPurchasableCount: 0,
  setQuantityDrafts: jest.fn(),
  t: (key) => key === 'pages.cart.scrollHint' ? 'Swipe to see all details' : key,
  toggleAll: jest.fn(),
  toggleOne: jest.fn(),
  updateQuantity: jest.fn(),
  updatingItemIds: [],
  removeItem: jest.fn(),
};

describe('cart table overflow guidance', () => {
  it('shows a keyboard-focusable scroll region and hides guidance after scrolling', () => {
    const clientWidth = jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(600);
    const scrollWidth = jest.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(850);
    const { unmount } = render(<MemoryRouter><CartLineItems {...props} /></MemoryRouter>);
    const table = screen.getByRole('table', { name: 'pages.cart.title' });
    expect(table).toHaveAttribute('tabindex', '0');
    expect(screen.getByText('Swipe to see all details')).toBeInTheDocument();

    fireEvent.scroll(table, { target: { scrollLeft: 80 } });
    expect(screen.queryByText('Swipe to see all details')).not.toBeInTheDocument();
    fireEvent.scroll(table, { target: { scrollLeft: 0 } });
    expect(screen.getByText('Swipe to see all details')).toBeInTheDocument();

    unmount();
    clientWidth.mockRestore();
    scrollWidth.mockRestore();
  });

  it('does not add guidance or a tab stop when the table fits', () => {
    const clientWidth = jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(900);
    const scrollWidth = jest.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(900);
    const { unmount } = render(<MemoryRouter><CartLineItems {...props} /></MemoryRouter>);
    expect(screen.getByRole('table', { name: 'pages.cart.title' })).not.toHaveAttribute('tabindex');
    expect(screen.queryByText('Swipe to see all details')).not.toBeInTheDocument();
    unmount();
    clientWidth.mockRestore();
    scrollWidth.mockRestore();
  });
});
