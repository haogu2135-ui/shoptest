import fs from 'fs';
import path from 'path';
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { LanguageProvider } from '../i18n';
import Cart from './Cart';
import CartDrawer from '../components/CartDrawer';
import { ProductDetailSummary, ProductLoyaltyContext } from './productDetailSummary';
import { PENDING_CHECKOUT_PROMO_KEY } from './cartConversionPanels';
import {
  addressApi,
  appConfigApi,
  cartApi,
  couponApi,
  loyaltyApi,
  orderApi,
  paymentApi,
  petProfileApi,
  productApi,
  wishlistApi,
} from '../api';
import type { CartItem, ProductPublic as Product } from '../types';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { getProductOptionGroups } from '../utils/productOptions';

jest.setTimeout(20000);

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
  addressApi: { getByUser: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
  appConfigApi: { get: jest.fn() },
  cartApi: {
    getItems: jest.fn(),
    addItem: jest.fn(),
    updateQuantity: jest.fn(),
    updateSpecs: jest.fn(),
    removeItem: jest.fn(),
    removeItems: jest.fn(),
    listSaved: jest.fn(),
    saveForLater: jest.fn(),
    syncSaved: jest.fn(),
    moveSavedToCart: jest.fn(),
    removeSaved: jest.fn(),
  },
  couponApi: {
    quote: jest.fn(),
    redeemCode: jest.fn(),
    quoteGuestPromoCode: jest.fn(),
  },
  loyaltyApi: {
    getMyLoyalty: jest.fn(),
    redeemReward: jest.fn(),
  },
  orderApi: {
    checkout: jest.fn(),
    guestCheckout: jest.fn(),
    getById: jest.fn(),
    cancel: jest.fn(),
  },
  paymentApi: {
    getChannels: jest.fn(),
    create: jest.fn(),
    getById: jest.fn(),
    getByOrder: jest.fn(),
  },
  petProfileApi: {
    getMine: jest.fn(),
  },
  productApi: {
    getById: jest.fn(),
    getByIds: jest.fn(),
    getAddOnCandidates: jest.fn(),
    getPersonalizedRecommendations: jest.fn(),
    getRecommendations: jest.fn(),
    prefetchById: jest.fn(),
  },
  wishlistApi: {
    add: jest.fn(),
    toggle: jest.fn(),
  },
  clearStoredAuthSession: jest.fn(),
}));

jest.mock('../utils/accessibleMessage', () => ({
  announceAccessibleMessage: jest.fn(),
}));

const renderWithProviders = (ui: React.ReactElement, initialEntries: string[] = ['/']) =>
  render(
    <MemoryRouter initialEntries={initialEntries}>
      <LanguageProvider>{ui}</LanguageProvider>
    </MemoryRouter>,
  );

const variantProduct: Product = {
  id: 501,
  name: 'Reflective Dog Harness',
  description: 'Breathable padded dog harness for daily walks',
  price: 400,
  effectivePrice: 400,
  stock: 15,
  categoryId: 1,
  brand: 'PawCraft',
  imageUrl: '/harness.jpg',
  status: 'ACTIVE',
  optionGroups: [
    { name: 'Size', options: ['S', 'M', 'L'], values: ['S', 'M', 'L'] },
    { name: 'Color', options: ['Teal', 'Red'], values: ['Teal', 'Red'] },
  ],
  variants: [
    { sku: 'HRN-S-TL', options: { Size: 'S', Color: 'Teal' }, price: 380, stock: 6, imageUrl: '/harness-s.jpg' },
    { sku: 'HRN-M-TL', options: { Size: 'M', Color: 'Teal' }, price: 400, stock: 8, imageUrl: '/harness-m.jpg' },
    { sku: 'HRN-L-RD', options: { Size: 'L', Color: 'Red' }, price: 420, stock: 4, imageUrl: '/harness-l.jpg' },
  ],
} as Product;

const RouteTrigger: React.FC<{ to: string }> = ({ to }) => {
  const navigate = useNavigate();
  return (
    <button type="button" data-testid="trigger-route-nav" onClick={() => navigate(to)}>
      Navigate
    </button>
  );
};

describe('Round 10 Cart, CartDrawer, and PDP fixes & upgrades', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.localStorage.setItem('shop-language', 'en');
    (cartApi.getItems as jest.Mock).mockResolvedValue({ data: [] });
    (cartApi.addItem as jest.Mock).mockResolvedValue({ data: {} });
    (cartApi.updateQuantity as jest.Mock).mockResolvedValue({ data: {} });
    (cartApi.removeItem as jest.Mock).mockResolvedValue({ data: {} });
    (cartApi.listSaved as jest.Mock).mockResolvedValue({ data: [] });
    (addressApi.getByUser as jest.Mock).mockResolvedValue({ data: [] });
    (appConfigApi.get as jest.Mock).mockResolvedValue({ data: {} });
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({ data: [] });
    (petProfileApi.getMine as jest.Mock).mockResolvedValue({ data: [] });
    (productApi.getByIds as jest.Mock).mockResolvedValue({ data: [] });
    (productApi.getById as jest.Mock).mockResolvedValue({ data: variantProduct });
    (productApi.getAddOnCandidates as jest.Mock).mockResolvedValue({ data: [] });
    (productApi.getPersonalizedRecommendations as jest.Mock).mockResolvedValue({ data: [] });
    (productApi.getRecommendations as jest.Mock).mockResolvedValue({ data: [] });
    (loyaltyApi.getMyLoyalty as jest.Mock).mockResolvedValue({
      data: { tierMultiplier: 1, pointsBalance: 0, rewardCatalog: [] },
    });
    (couponApi.quote as jest.Mock).mockResolvedValue({
      data: { subtotal: 400, discountAmount: 0, shippingFee: 0, payableAmount: 400, availableCoupons: [] },
    });
    (couponApi.quoteGuestPromoCode as jest.Mock).mockResolvedValue({
      data: { valid: false, code: '', couponName: null, subtotal: 0, discountAmount: 0, finalAmount: 0, reason: 'Invalid' },
    });
    (wishlistApi.toggle as jest.Mock).mockResolvedValue({ data: {} });
    (orderApi.checkout as jest.Mock).mockResolvedValue({ data: {} });
  });

  it('re-quotes active Cart promo preview when quantity changes and clears on ineligibility', async () => {
    const guestCartItem: CartItem = {
      id: -101,
      productId: 501,
      quantity: 1,
      productName: 'Reflective Dog Harness',
      imageUrl: '/harness.jpg',
      price: 400,
      stock: 10,
      productStatus: 'ACTIVE',
      selectedSpecs: JSON.stringify({ Size: 'M', Color: 'Teal', _variantSku: 'HRN-M-TL' }),
    };
    window.localStorage.setItem('shop-guest-cart', JSON.stringify([guestCartItem]));
    (productApi.getByIds as jest.Mock).mockResolvedValue({ data: [variantProduct] });
    (couponApi.quoteGuestPromoCode as jest.Mock)
      .mockResolvedValueOnce({
        data: { valid: true, code: 'PAWS15', couponName: 'Paws 15%', subtotal: 400, discountAmount: 60, finalAmount: 340, reason: null },
      })
      .mockResolvedValueOnce({
        data: { valid: true, code: 'PAWS15', couponName: 'Paws 15%', subtotal: 800, discountAmount: 120, finalAmount: 680, reason: null },
      })
      .mockResolvedValueOnce({
        data: { valid: false, code: 'PAWS15', couponName: null, subtotal: 400, discountAmount: 0, finalAmount: 400, reason: 'Minimum spend not met' },
      });

    renderWithProviders(<Cart />, ['/cart']);

    const promoInput = await screen.findByPlaceholderText('Enter promo code', {}, { timeout: 5000 });
    fireEvent.change(promoInput, { target: { value: 'PAWS15' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    await waitFor(() => {
      expect(document.querySelector('[data-cart-promo-applied="PAWS15"]')).toHaveTextContent(/Code PAWS15 saves \$60\.00/i);
    });

    const increaseButtons = screen.getAllByRole('button', { name: /Increase quantity: Reflective Dog Harness/i });
    fireEvent.click(increaseButtons[0]);

    await waitFor(() => {
      expect(couponApi.quoteGuestPromoCode).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'PAWS15', subtotal: 800 }),
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });
    await waitFor(() => {
      expect(document.querySelector('[data-cart-promo-applied="PAWS15"]')).toHaveTextContent(/Code PAWS15 saves \$120\.00/i);
    });

    const decreaseButtons = screen.getAllByRole('button', { name: /Decrease quantity: Reflective Dog Harness/i });
    fireEvent.click(decreaseButtons[0]);

    await waitFor(() => {
      expect(document.querySelector('[data-cart-promo-applied="PAWS15"]')).toBeNull();
    });
    expect(await screen.findByText('Minimum spend not met')).toBeInTheDocument();
    expect(window.sessionStorage.getItem(PENDING_CHECKOUT_PROMO_KEY)).toBeNull();
  });

  it('surfaces top-2 wallet coupon chips in Cart and applies with 1 tap into sessionStorage', async () => {
    window.localStorage.setItem('token', 'member-token');
    window.localStorage.setItem('userId', '42');
    const authItem: CartItem = {
      id: 301,
      productId: 501,
      quantity: 1,
      productName: 'Reflective Dog Harness',
      imageUrl: '/harness.jpg',
      price: 400,
      stock: 10,
      productStatus: 'ACTIVE',
    };
    const walletCoupons = [
      { id: 11, couponId: 11, code: 'VIP50', couponName: 'VIP 50', couponType: 'FULL_REDUCTION', status: 'UNUSED' },
      { id: 12, couponId: 12, code: 'SAVE10', couponName: 'Save 10%', couponType: 'DISCOUNT', status: 'UNUSED' },
      { id: 13, couponId: 13, code: 'EXTRA5', couponName: 'Extra 5%', couponType: 'DISCOUNT', status: 'UNUSED' },
    ];
    (cartApi.getItems as jest.Mock).mockResolvedValue({ data: [authItem] });
    (couponApi.quote as jest.Mock)
      .mockResolvedValueOnce({
        data: { subtotal: 400, discountAmount: 0, payableAmount: 400, availableCoupons: walletCoupons },
      })
      .mockResolvedValueOnce({
        data: { subtotal: 400, discountAmount: 50, payableAmount: 350, selectedUserCouponId: 11, availableCoupons: walletCoupons },
      });

    renderWithProviders(<Cart />, ['/cart']);

    const vipChip = await screen.findByRole('button', { name: 'Apply VIP50' }, { timeout: 5000 });
    expect(screen.getByRole('button', { name: 'Apply SAVE10' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apply EXTRA5' })).not.toBeInTheDocument();

    fireEvent.click(vipChip);

    await waitFor(() => {
      expect(window.sessionStorage.getItem(PENDING_CHECKOUT_PROMO_KEY)).toBe('VIP50');
    });
    await waitFor(() => {
      expect(document.querySelector('[data-cart-promo-applied="VIP50"]')).toHaveTextContent(/Code VIP50 saves \$50\.00/i);
    });
  });

  it('uses atomic updateSpecs for authenticated Change option and unlocks modal on failure without partial mutation', async () => {
    window.localStorage.setItem('token', 'member-token');
    window.localStorage.setItem('userId', '42');
    const sizeSItem: CartItem = {
      id: 101,
      productId: 501,
      quantity: 1,
      productName: 'Reflective Dog Harness',
      imageUrl: '/harness-s.jpg',
      price: 380,
      stock: 6,
      productStatus: 'ACTIVE',
      selectedSpecs: JSON.stringify({ Size: 'S', Color: 'Teal', _variantSku: 'HRN-S-TL' }),
    };
    const existingSizeMItem: CartItem = {
      id: 102,
      productId: 501,
      quantity: 2,
      productName: 'Reflective Dog Harness',
      imageUrl: '/harness-m.jpg',
      price: 400,
      stock: 8,
      productStatus: 'ACTIVE',
      selectedSpecs: JSON.stringify({ Size: 'M', Color: 'Teal', _variantSku: 'HRN-M-TL' }),
    };

    (cartApi.getItems as jest.Mock).mockResolvedValueOnce({ data: [sizeSItem, existingSizeMItem] });
    (cartApi.updateSpecs as jest.Mock).mockRejectedValueOnce({
      response: { data: { error: 'Insufficient stock for merged option' } },
    });

    renderWithProviders(<Cart />, ['/cart']);

    await waitFor(() => {
      expect(document.querySelector('[data-cart-change-option="101"]')).not.toBeNull();
    });
    const changeBtn = document.querySelector('[data-cart-change-option="101"]') as HTMLButtonElement;
    fireEvent.click(changeBtn);

    const sizeMButton = await screen.findByRole('button', { name: 'M' });
    fireEvent.click(sizeMButton);
    fireEvent.click(screen.getByRole('button', { name: 'Save option' }));

    await waitFor(() => {
      expect(cartApi.updateSpecs).toHaveBeenCalledWith(
        101,
        JSON.stringify({ Size: 'M', Color: 'Teal', _variantSku: 'HRN-M-TL' }),
        1,
      );
    });
    expect(await screen.findByText('Insufficient stock for merged option')).toBeInTheDocument();
    expect(cartApi.addItem).not.toHaveBeenCalled();
    expect(cartApi.removeItem).not.toHaveBeenCalled();
    expect(cartApi.updateQuantity).not.toHaveBeenCalled();

    // Clicking Cancel must close the modal cleanly (not locked open)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Save option' })).not.toBeInTheDocument();
    });
  });

  it('fetches wallet coupons in CartDrawer before guest fallback, shows post-discount header & MXN disclosure, and supports 1-tap chips', async () => {
    window.localStorage.setItem('token', 'member-token');
    window.localStorage.setItem('userId', '42');
    window.localStorage.setItem('currency', 'USD');
    const authItem: CartItem = {
      id: 301,
      productId: 501,
      quantity: 1,
      productName: 'Reflective Dog Harness',
      imageUrl: '/harness.jpg',
      price: 400,
      stock: 10,
      productStatus: 'ACTIVE',
    };
    const memberWallet = [
      { id: 77, couponId: 77, code: 'MEMBER75', couponName: 'Member 75', couponType: 'FULL_REDUCTION', status: 'UNUSED' },
    ];
    let resolveInitialLoad!: (value: unknown) => void;
    const initialWalletPromise = new Promise((resolve) => {
      resolveInitialLoad = resolve;
    });
    (couponApi.quote as jest.Mock)
      .mockReturnValueOnce(initialWalletPromise)
      .mockResolvedValueOnce({
        data: { subtotal: 400, discountAmount: 0, payableAmount: 400, availableCoupons: memberWallet },
      })
      .mockResolvedValueOnce({
        data: { subtotal: 400, discountAmount: 75, payableAmount: 325, selectedUserCouponId: 77, availableCoupons: memberWallet },
      });

    renderWithProviders(<CartDrawer initialOpenRequest={{ id: 1, items: [authItem] }} />, ['/products']);

    const pillButton = await screen.findByRole('button', { name: /Coupon & promo preview/i });
    fireEvent.click(pillButton);

    const drawerInput = screen.getByPlaceholderText('Enter promo code');
    fireEvent.change(drawerInput, { target: { value: 'MEMBER75' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    await waitFor(() => {
      expect(window.sessionStorage.getItem(PENDING_CHECKOUT_PROMO_KEY)).toBe('MEMBER75');
    });
    expect(couponApi.quoteGuestPromoCode).not.toHaveBeenCalled();

    const mxnDisclosure = document.querySelector('[data-cart-drawer-mxn-disclosure="true"]');
    expect(mxnDisclosure).not.toBeNull();
    expect(mxnDisclosure?.textContent).toContain('325.00');

    const headerTotal = document.querySelector('[data-cart-drawer-header-total="true"]');
    expect(headerTotal).not.toBeNull();
    expect(headerTotal?.textContent).not.toBe('');

    act(() => {
      resolveInitialLoad({ data: { subtotal: 400, discountAmount: 0, payableAmount: 400, availableCoupons: memberWallet } });
    });
  });

  it('applies CartDrawer 1-tap wallet coupon chip and re-quotes when CartDrawer quantity changes', async () => {
    window.localStorage.setItem('token', 'member-token');
    window.localStorage.setItem('userId', '42');
    const authItem: CartItem = {
      id: 401,
      productId: 501,
      quantity: 1,
      productName: 'Reflective Dog Harness',
      imageUrl: '/harness.jpg',
      price: 400,
      stock: 10,
      productStatus: 'ACTIVE',
    };
    const walletCoupons = [
      { id: 91, couponId: 91, code: 'DRAWER20', couponName: 'Drawer 20', couponType: 'FULL_REDUCTION', status: 'UNUSED' },
      { id: 92, couponId: 92, code: 'DRAWER10', couponName: 'Drawer 10', couponType: 'FULL_REDUCTION', status: 'UNUSED' },
      { id: 93, couponId: 93, code: 'DRAWER05', couponName: 'Drawer 5', couponType: 'FULL_REDUCTION', status: 'UNUSED' },
    ];
    let currentDiscount = 20;
    (couponApi.quote as jest.Mock).mockImplementation((payload: { userCouponId?: number }) => {
      if (payload?.userCouponId === 91) {
        return Promise.resolve({
          data: {
            subtotal: currentDiscount === 20 ? 400 : 800,
            discountAmount: currentDiscount,
            payableAmount: (currentDiscount === 20 ? 400 : 800) - currentDiscount,
            selectedUserCouponId: 91,
            availableCoupons: walletCoupons,
          },
        });
      }
      return Promise.resolve({
        data: {
          subtotal: currentDiscount === 20 ? 400 : 800,
          discountAmount: 0,
          payableAmount: currentDiscount === 20 ? 400 : 800,
          availableCoupons: walletCoupons,
        },
      });
    });

    renderWithProviders(<CartDrawer initialOpenRequest={{ id: 9, items: [authItem] }} />, ['/products']);

    const chip = await screen.findByRole('button', { name: 'Apply DRAWER20' }, { timeout: 5000 });
    expect(screen.getByRole('button', { name: 'Apply DRAWER10' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apply DRAWER05' })).not.toBeInTheDocument();

    fireEvent.click(chip);

    await waitFor(() => {
      expect(window.sessionStorage.getItem(PENDING_CHECKOUT_PROMO_KEY)).toBe('DRAWER20');
      expect(document.querySelector('[data-cart-drawer-promo-applied="DRAWER20"]')).toHaveTextContent(/Code DRAWER20 saves \$20\.00/i);
    }, { timeout: 5000 });

    currentDiscount = 40;
    const qtyInput = screen.getByLabelText('Quantity: Reflective Dog Harness') as HTMLInputElement;
    fireEvent.change(qtyInput, { target: { value: '2' } });

    await waitFor(() => {
      expect(document.querySelector('[data-cart-drawer-promo-applied="DRAWER20"]')).toHaveTextContent(/Code DRAWER20 saves \$40\.00/i);
    }, { timeout: 5000 });
  });

  it('auto-closes CartDrawer on route navigation and supports in-place Change option inside CartDrawer', async () => {
    const guestItem: CartItem = {
      id: -205,
      productId: 501,
      quantity: 1,
      productName: 'Reflective Dog Harness',
      imageUrl: '/harness-s.jpg',
      price: 380,
      stock: 6,
      productStatus: 'ACTIVE',
      selectedSpecs: JSON.stringify({ Size: 'S', Color: 'Teal', _variantSku: 'HRN-S-TL' }),
    };
    window.localStorage.setItem('shop-guest-cart', JSON.stringify([guestItem]));
    (productApi.getByIds as jest.Mock).mockResolvedValue({ data: [variantProduct] });

    renderWithProviders(
      <>
        <RouteTrigger to="/products/501" />
        <CartDrawer initialOpenRequest={{ id: 2, items: [guestItem] }} />
      </>,
      ['/products'],
    );

    const drawerChangeBtn = await screen.findByRole('button', { name: /Change option: Reflective Dog Harness/i });
    fireEvent.click(drawerChangeBtn);

    const sizeMButton = await screen.findByRole('button', { name: 'M' });
    fireEvent.click(sizeMButton);
    fireEvent.click(screen.getByRole('button', { name: 'Save option' }));

    await waitFor(() => {
      expect(announceAccessibleMessage).toHaveBeenCalledWith('Item option updated', 'success');
    });
    const storedGuest = JSON.parse(window.localStorage.getItem('shop-guest-cart') || '[]');
    expect(storedGuest[0].selectedSpecs).toContain('"Size":"M"');

    // Now simulate navigation from AddOnAssistant/PetPersonalizedAssistant
    fireEvent.click(screen.getByTestId('trigger-route-nav'));
    await waitFor(() => {
      expect(document.querySelector('.cart-drawer__root--open')).toBeNull();
    });
  });

  it('supports PDP radiogroup roving tabIndex & Arrow-key navigation and consolidates duplicate delivery strips', () => {
    const selectOptionValue = jest.fn();
    const normalizedOptionGroups = getProductOptionGroups(variantProduct);
    const { container } = renderWithProviders(
      <ProductLoyaltyContext.Provider value={{ tierMultiplier: 1, savedPetProfile: null, pets: [] }}>
        <ProductDetailSummary
          addToCartActionLabel="Add to Cart"
          addToCartBlocked={false}
          bundleInfo={null}
          bundleSavings={0}
          buyNowBlocked={false}
          buyNowBlockedReason=""
          compareActionLabel="Compare"
          completeSetItems={[]}
          decisionChecklist={[]}
          decreaseQuantityLabel="Decrease"
          deliveryPromise={{ enabled: true, shipsToday: true, cutoffHour: 16, windowText: '2–4 business days' }}
          detailProductName={(item) => item.name}
          displayPrice={400}
          displayedRating={4.9}
          favoriteActionLabel="Favorite"
          fitConfidenceText="Fits medium dogs"
          formatCountdown={() => '01:00:00'}
          formatMoney={(amount) => `$${Number(amount || 0).toFixed(2)}`}
          handleAddRecommendationToCart={jest.fn()}
          handleAddToCart={jest.fn()}
          handleBuyNow={jest.fn()}
          handleCompare={jest.fn()}
          handleFavorite={jest.fn()}
          handleQuantityChange={jest.fn()}
          handleStockAlert={jest.fn()}
          hasCompleteOptions={false}
          hasUnavailableSelectedVariant={false}
          homeActionLabel="Home"
          increaseQuantityLabel="Increase"
          isAlerted={false}
          isCompared={false}
          isLowStock={false}
          isOutOfStock={false}
          isWishlisted={false}
          language="en"
          limitedTimePromoActive={false}
          limitedTimeRemaining={0}
          lowStockCount={null}
          lowStockUrgencyLabel=""
          mobileAddToCartBlocked={false}
          mobileBuybarPrice="$400.00"
          mobileBuybarStatus="In stock"
          mobileCartBlockedReason=""
          navigate={jest.fn()}
          optionGroups={normalizedOptionGroups}
          optionsSectionRef={{ current: null }}
          priceSavingsAmount={0}
          priceSavingsPercent={0}
          product={variantProduct}
          productFreeShippingText="Free shipping over $599"
          productName={variantProduct.name}
          productShippingText="Standard shipping"
          purchaseMode="once"
          purchaseModeActionLabel="Mode"
          purchaseModeLabel="One-time"
          purchaseReadinessItems={[]}
          purchaseSavings={0}
          purchaseSelectionBlocked={false}
          purchaseSubmitting={null}
          purchaseSubtotal={400}
          quantity={1}
          quantityValueLabel="1"
          recommendationAddingId={null}
          recommendedPathText=""
          recommendedPathTitle=""
          recommendedPurchaseMode="once"
          recommendedSize="M"
          recommendedSizeLabel="M"
          recommendedSizeValue="M"
          renderProductDetailAmountText={(label) => label}
          resetSelectedOptionsActionLabel="Reset"
          selectOptionValue={selectOptionValue}
          selectedOptionTags={[]}
          selectedOptions={{}}
          selectedStock={15}
          selectedVariant={null}
          setPurchaseMode={jest.fn()}
          setSelectedOptions={jest.fn()}
          setSizeCalculatorBreed={jest.fn()}
          setSizeCalculatorWeight={jest.fn()}
          setSizeGuideOpen={jest.fn()}
          shouldShowDecisionChecklist={false}
          sizeBreedInputLabel="Breed"
          sizeCalculatorBreed=""
          sizeCalculatorWeight=""
          sizeGuideActionLabel="Size guide"
          sizeOptionGroup={normalizedOptionGroups[0]}
          sizeWeightInputLabel="Weight"
          stockAlertActionLabel="Alert"
          stockLabel={15}
          t={(key, params) => {
            const map: Record<string, string> = {
              'pages.productDetail.confidenceDelivery': `Estimated delivery: ${params?.window}`,
              'pages.productDetail.confidenceFreeShippingUnlocked': 'Free shipping unlocked',
              'pages.productDetail.confidenceFreeShippingAway': `Add ${params?.amount} more for free shipping`,
              'pages.productDetail.confidenceReturns': '30-day easy returns',
              'pages.productDetail.confidencePoints': `Earn ~${params?.points} loyalty pts`,
              'pages.productDetail.service': 'Service',
            };
            return map[key] || key;
          }}
          trustBadges={[]}
          useRecommendedPathActionLabel="Use"
          variants={variantProduct.variants || []}
        />
      </ProductLoyaltyContext.Provider>,
    );

    // Duplicate delivery strips consolidated when no flash countdown is active
    expect(container.querySelector('.product-price-delivery')).toBeNull();
    expect(container.querySelector('.product-mobile-promo')).toBeNull();
    const deliveryAnchor = screen.getByTestId('product-confidence-delivery-anchor');
    expect(deliveryAnchor).toHaveAttribute('href', '#product-cp-estimator');
    expect(deliveryAnchor).toHaveTextContent('Estimated delivery: 2–4 business days');

    // Roving tabIndex & Arrow-key navigation on role="radiogroup"
    const sizeRadios = screen.getAllByRole('radio').slice(0, 3);
    expect(sizeRadios[0]).toHaveAttribute('tabindex', '0');
    expect(sizeRadios[1]).toHaveAttribute('tabindex', '-1');
    expect(sizeRadios[2]).toHaveAttribute('tabindex', '-1');

    fireEvent.keyDown(sizeRadios[0], { key: 'ArrowRight' });
    expect(selectOptionValue).toHaveBeenCalledWith('Size', 'M');

    fireEvent.keyDown(sizeRadios[0], { key: 'ArrowLeft' });
    expect(selectOptionValue).toHaveBeenCalledWith('Size', 'L');
  });

  it('enforces mobile >=44px touch targets and 16px anti-zoom promo inputs across Cart, CartDrawer, and PDP CSS', () => {
    const cartCss = fs.readFileSync(path.resolve(__dirname, 'Cart.css'), 'utf8');
    const drawerCss = fs.readFileSync(path.resolve(__dirname, '../components/CartDrawer.css'), 'utf8');
    const pdpCss = fs.readFileSync(path.resolve(__dirname, 'ProductDetail.css'), 'utf8');

    expect(cartCss).toMatch(/\.cart-page__promoInput\s*\{[^}]*font-size:\s*16px;/);
    expect(cartCss).toMatch(/@media \(max-width:\s*768px\)[\s\S]*?\.cart-page__changeOptionBtn\s*\{[^}]*min-height:\s*44px;/);
    expect(cartCss).toMatch(/@media \(max-width:\s*768px\)[\s\S]*?\.cart-page__optionPill\s*\{[^}]*min-height:\s*44px;/);
    expect(cartCss).toMatch(/@media \(max-width:\s*768px\)[\s\S]*?\.cart-page__promoInput\s*\{[^}]*min-height:\s*44px;[^}]*font-size:\s*16px;/);

    expect(drawerCss).toMatch(/\.cart-drawer__promoInput\s*\{[^}]*font-size:\s*16px;/);
    expect(drawerCss).toMatch(/@media \(max-width:\s*768px\)[\s\S]*?\.cart-drawer__promoPill\s*\{[^}]*min-height:\s*44px;/);
    expect(drawerCss).toMatch(/@media \(max-width:\s*768px\)[\s\S]*?\.cart-drawer__promoInput\s*\{[^}]*min-height:\s*44px;[^}]*font-size:\s*16px;/);

    expect(pdpCss).toMatch(/@media \(max-width:\s*768px\)[\s\S]*?\.product-pet-size-chip\s*\{[^}]*min-height:\s*44px;/);
  });

  it('localizes quote.reasonCode via pages.checkout.promoReasonCodes in Spanish & Chinese on Cart and CartDrawer', async () => {
    window.localStorage.setItem('shop-language', 'es');
    const guestCartItem: CartItem = {
      id: -301,
      productId: 501,
      quantity: 1,
      productName: 'Reflective Dog Harness',
      imageUrl: '/harness.jpg',
      price: 400,
      stock: 10,
      productStatus: 'ACTIVE',
      selectedSpecs: JSON.stringify({ Size: 'M', Color: 'Teal', _variantSku: 'HRN-M-TL' }),
    };
    window.localStorage.setItem('shop-guest-cart', JSON.stringify([guestCartItem]));
    (productApi.getByIds as jest.Mock).mockResolvedValue({ data: [variantProduct] });
    (couponApi.quoteGuestPromoCode as jest.Mock).mockResolvedValue({
      data: {
        valid: false,
        code: 'MIN500',
        couponName: null,
        subtotal: 400,
        discountAmount: 0,
        finalAmount: 400,
        reasonCode: 'MIN_SPEND_NOT_MET',
        reason: 'Order amount does not meet minimum spend of 500.00',
      },
    });

    const cartRender = renderWithProviders(<Cart />, ['/cart']);
    await waitFor(() => {
      expect(document.querySelector('.cart-page__promoInput')).not.toBeNull();
    }, { timeout: 5000 });
    const cartPromoInput = document.querySelector('.cart-page__promoInput') as HTMLInputElement;
    fireEvent.change(cartPromoInput, { target: { value: 'MIN500' } });
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }));

    expect(await screen.findByText(/El subtotal de tu carrito no alcanza el monto mínimo/i)).toBeInTheDocument();
    expect(screen.queryByText(/Order amount does not meet minimum spend/i)).not.toBeInTheDocument();
    cartRender.unmount();

    window.localStorage.setItem('shop-language', 'zh');
    (couponApi.quoteGuestPromoCode as jest.Mock).mockResolvedValueOnce({
      data: {
        valid: false,
        code: 'EXPIRED10',
        couponName: null,
        subtotal: 400,
        discountAmount: 0,
        finalAmount: 400,
        reasonCode: 'COUPON_EXPIRED',
        reason: 'Coupon has expired',
      },
    });

    renderWithProviders(<CartDrawer initialOpenRequest={{ id: 41, items: [guestCartItem] }} />, ['/products']);
    await waitFor(() => {
      expect(document.querySelector('.cart-drawer__promoPill')).not.toBeNull();
    }, { timeout: 5000 });
    fireEvent.click(document.querySelector('.cart-drawer__promoPill') as HTMLButtonElement);
    const drawerInput = document.querySelector('.cart-drawer__promoInput') as HTMLInputElement;
    fireEvent.change(drawerInput, { target: { value: 'EXPIRED10' } });
    fireEvent.click(document.querySelector('.cart-drawer__promoForm button[type="submit"]') as HTMLButtonElement);

    expect(await screen.findByText('该优惠码已过期。')).toBeInTheDocument();
    expect(screen.queryByText('Coupon has expired')).not.toBeInTheDocument();
  });

  it('syncs CartDrawer appliedPromoPreview with sessionStorage on open, clear, and cross-route update', async () => {
    const guestItem: CartItem = {
      id: -401,
      productId: 501,
      quantity: 1,
      productName: 'Reflective Dog Harness',
      imageUrl: '/harness.jpg',
      price: 400,
      stock: 10,
      productStatus: 'ACTIVE',
      selectedSpecs: JSON.stringify({ Size: 'M', Color: 'Teal', _variantSku: 'HRN-M-TL' }),
    };
    window.localStorage.setItem('shop-guest-cart', JSON.stringify([guestItem]));
    (productApi.getByIds as jest.Mock).mockResolvedValue({ data: [variantProduct] });
    (couponApi.quoteGuestPromoCode as jest.Mock)
      .mockResolvedValueOnce({
        data: { valid: true, code: 'SAVE10', couponName: 'Save 10', subtotal: 400, discountAmount: 40, finalAmount: 360, reason: null },
      })
      .mockResolvedValueOnce({
        data: { valid: true, code: 'CART25', couponName: 'Cart 25', subtotal: 400, discountAmount: 100, finalAmount: 300, reason: null },
      });

    renderWithProviders(<CartDrawer initialOpenRequest={{ id: 51, items: [guestItem] }} />, ['/products']);

    const pillButton = await screen.findByRole('button', { name: /Coupon & promo preview/i });
    fireEvent.click(pillButton);
    fireEvent.change(screen.getByPlaceholderText('Enter promo code'), { target: { value: 'SAVE10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    await waitFor(() => {
      expect(document.querySelector('[data-cart-drawer-promo-applied="SAVE10"]')).toHaveTextContent(/Code SAVE10 saves \$40\.00/i);
    });

    // Simulate checkout consuming or /cart clearing PENDING_CHECKOUT_PROMO_KEY while drawer is closed
    const closeBtn = document.querySelector('.shop-drawer__close') as HTMLButtonElement;
    expect(closeBtn).not.toBeNull();
    fireEvent.click(closeBtn);
    window.sessionStorage.removeItem(PENDING_CHECKOUT_PROMO_KEY);

    act(() => {
      window.dispatchEvent(new CustomEvent('shop:open-cart', { detail: { items: [guestItem] } }));
    });

    await waitFor(() => {
      expect(document.querySelector('[data-cart-drawer-promo-applied="SAVE10"]')).toBeNull();
    });

    // Simulate /cart applying a different code CART25 and emitting sync event
    window.sessionStorage.setItem(PENDING_CHECKOUT_PROMO_KEY, 'CART25');
    act(() => {
      window.dispatchEvent(new CustomEvent('shop:pending-promo-updated', { detail: { code: 'CART25' } }));
    });

    await waitFor(() => {
      expect(document.querySelector('[data-cart-drawer-promo-applied="CART25"]')).toHaveTextContent(/Code CART25 saves \$100\.00/i);
    });
  });

  it('uses atomic updateSpecs for duplicate merge delta and skips updateSpecs when target is at cap in Cart and CartDrawer', async () => {
    window.localStorage.setItem('token', 'member-token');
    window.localStorage.setItem('userId', '42');
    const cappedProduct: Product = {
      ...variantProduct,
      variants: [
        { sku: 'HRN-S-TL', options: { Size: 'S', Color: 'Teal' }, price: 380, stock: 6, imageUrl: '/harness-s.jpg' },
        { sku: 'HRN-M-TL', options: { Size: 'M', Color: 'Teal' }, price: 400, stock: 5, imageUrl: '/harness-m.jpg' },
      ],
    } as Product;
    (productApi.getById as jest.Mock).mockResolvedValue({ data: cappedProduct });

    // 1) Cart.tsx partial delta cap: source qty 4 + target qty 2 with stock 5 => atomic updateSpecs sends delta 3
    const sourceLine: CartItem = {
      id: 701,
      productId: 501,
      quantity: 4,
      productName: 'Reflective Dog Harness',
      imageUrl: '/harness-s.jpg',
      price: 380,
      stock: 6,
      productStatus: 'ACTIVE',
      selectedSpecs: JSON.stringify({ Size: 'S', Color: 'Teal', _variantSku: 'HRN-S-TL' }),
    };
    const existingTargetPartial: CartItem = {
      id: 702,
      productId: 501,
      quantity: 2,
      productName: 'Reflective Dog Harness',
      imageUrl: '/harness-m.jpg',
      price: 400,
      stock: 5,
      productStatus: 'ACTIVE',
      selectedSpecs: JSON.stringify({ Size: 'M', Color: 'Teal', _variantSku: 'HRN-M-TL' }),
    };
    const mergedTargetLine: CartItem = { ...existingTargetPartial, quantity: 5 };
    (cartApi.getItems as jest.Mock).mockResolvedValueOnce({ data: [sourceLine, existingTargetPartial] });
    (cartApi.updateSpecs as jest.Mock).mockResolvedValueOnce({
      data: { item: mergedTargetLine, items: [mergedTargetLine], merged: true },
    });

    const cartRender = renderWithProviders(<Cart />, ['/cart']);
    await waitFor(() => {
      expect(document.querySelector('[data-cart-change-option="701"]')).not.toBeNull();
    });
    fireEvent.click(document.querySelector('[data-cart-change-option="701"]') as HTMLButtonElement);
    fireEvent.click(await screen.findByRole('button', { name: 'M' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save option' }));

    await waitFor(() => {
      expect(cartApi.updateSpecs).toHaveBeenCalledWith(
        701,
        JSON.stringify({ Size: 'M', Color: 'Teal', _variantSku: 'HRN-M-TL' }),
        3,
      );
    });
    expect(cartApi.addItem).not.toHaveBeenCalled();
    expect(cartApi.removeItem).not.toHaveBeenCalled();
    cartRender.unmount();

    // 2) CartDrawer.tsx zero-delta cap: source qty 2 + target qty 5 with stock 5 => skip updateSpecs/addItem, directly removeItem(801)
    jest.clearAllMocks();
    (productApi.getById as jest.Mock).mockResolvedValue({ data: cappedProduct });
    (couponApi.quote as jest.Mock).mockResolvedValue({
      data: { subtotal: 400, discountAmount: 0, shippingFee: 0, payableAmount: 400, availableCoupons: [] },
    });
    const drawerSource: CartItem = { ...sourceLine, id: 801, quantity: 2 };
    const drawerTargetAtCap: CartItem = { ...existingTargetPartial, id: 802, quantity: 5 };
    (cartApi.getItems as jest.Mock).mockResolvedValue({ data: [drawerTargetAtCap] });

    renderWithProviders(
      <CartDrawer initialOpenRequest={{ id: 88, items: [drawerSource, drawerTargetAtCap] }} />,
      ['/products'],
    );
    await waitFor(() => {
      expect(document.querySelector('[data-cart-drawer-change-option="801"]')).not.toBeNull();
    });
    fireEvent.click(document.querySelector('[data-cart-drawer-change-option="801"]') as HTMLButtonElement);
    fireEvent.click(await screen.findByRole('button', { name: 'M' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save option' }));

    await waitFor(() => {
      expect(cartApi.removeItem).toHaveBeenCalledWith(801);
    });
    expect(cartApi.updateSpecs).not.toHaveBeenCalled();
    expect(cartApi.addItem).not.toHaveBeenCalled();

    // 3) CartDrawer.tsx in-place option switch uses atomic updateSpecs without addItem/removeItem
    jest.clearAllMocks();
    (productApi.getById as jest.Mock).mockResolvedValue({ data: cappedProduct });
    (couponApi.quote as jest.Mock).mockResolvedValue({
      data: { subtotal: 400, discountAmount: 0, shippingFee: 0, payableAmount: 400, availableCoupons: [] },
    });
    const standaloneSource: CartItem = { ...sourceLine, id: 901, quantity: 2 };
    const updatedStandalone: CartItem = {
      ...standaloneSource,
      price: 400,
      stock: 5,
      imageUrl: '/harness-m.jpg',
      selectedSpecs: JSON.stringify({ Size: 'M', Color: 'Teal', _variantSku: 'HRN-M-TL' }),
    };
    (cartApi.updateSpecs as jest.Mock).mockResolvedValueOnce({
      data: { item: updatedStandalone, items: [updatedStandalone], merged: false },
    });

    renderWithProviders(
      <CartDrawer initialOpenRequest={{ id: 89, items: [standaloneSource] }} />,
      ['/products'],
    );
    await waitFor(() => {
      expect(document.querySelector('[data-cart-drawer-change-option="901"]')).not.toBeNull();
    });
    fireEvent.click(document.querySelector('[data-cart-drawer-change-option="901"]') as HTMLButtonElement);
    fireEvent.click(await screen.findByRole('button', { name: 'M' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save option' }));

    await waitFor(() => {
      expect(cartApi.updateSpecs).toHaveBeenCalledWith(
        901,
        JSON.stringify({ Size: 'M', Color: 'Teal', _variantSku: 'HRN-M-TL' }),
        2,
      );
    });
    expect(cartApi.addItem).not.toHaveBeenCalled();
    expect(cartApi.removeItem).not.toHaveBeenCalled();
  });
});
