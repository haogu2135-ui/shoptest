import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LanguageProvider } from '../i18n';
import Cart from './Cart';
import CartDrawer from '../components/CartDrawer';
import Checkout from './Checkout';
import { ProductDetailSummary, ProductLoyaltyContext } from './productDetailSummary';
import { doesProductFitPet, ProductListActivePetContext, ProductListCard } from './productListCard';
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
import type { CartItem, PetProfile, ProductPublic as Product } from '../types';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { getProductOptionGroups } from '../utils/productOptions';

jest.setTimeout(20000);

const mockNavigate = jest.fn();

jest.mock('react-router-dom', () => {
  const actual = jest.requireActual('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
  addressApi: { getByUser: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
  appConfigApi: { get: jest.fn() },
  cartApi: {
    getItems: jest.fn(),
    addItem: jest.fn(),
    updateQuantity: jest.fn(),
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

const dogPet: PetProfile = {
  id: 7,
  name: 'Mochi',
  petType: 'DOG',
  breed: 'Shiba Inu',
  weight: 10,
};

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

describe('Round 9 Cart, CartDrawer, Checkout, PDP, and PLP upgrades', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.localStorage.setItem('shop-language', 'en');
    (cartApi.getItems as jest.Mock).mockResolvedValue({ data: [] });
    (cartApi.listSaved as jest.Mock).mockResolvedValue({ data: [] });
    (addressApi.getByUser as jest.Mock).mockResolvedValue({ data: [] });
    (appConfigApi.get as jest.Mock).mockResolvedValue({ data: {} });
    (paymentApi.getChannels as jest.Mock).mockResolvedValue({ data: [] });
    (petProfileApi.getMine as jest.Mock).mockResolvedValue({ data: [] });
    (productApi.getByIds as jest.Mock).mockResolvedValue({ data: [] });
    (productApi.getAddOnCandidates as jest.Mock).mockResolvedValue({ data: [] });
    (productApi.getPersonalizedRecommendations as jest.Mock).mockResolvedValue({ data: [] });
    (productApi.getRecommendations as jest.Mock).mockResolvedValue({ data: [] });
    (loyaltyApi.getMyLoyalty as jest.Mock).mockResolvedValue({
      data: { tierMultiplier: 1, pointsBalance: 0, rewardCatalog: [] },
    });
    (couponApi.quote as jest.Mock).mockResolvedValue({
      data: { subtotal: 400, discountAmount: 0, shippingFee: 0, payableAmount: 400, availableCoupons: [] },
    });
  });

  it('U1: quotes guest promo live in Cart, persists pending promo to sessionStorage, and auto-applies & clears it in Checkout', async () => {
    const guestCartItem: CartItem = {
      id: -101,
      productId: 501,
      quantity: 1,
      productName: 'Reflective Dog Harness',
      imageUrl: '/harness.jpg',
      price: 400,
      stock: 10,
      productStatus: 'ACTIVE',
      selectedSpecs: JSON.stringify({ Size: 'S', Color: 'Teal', _variantSku: 'HRN-S-TL' }),
    };
    window.localStorage.setItem('shop-guest-cart', JSON.stringify([guestCartItem]));
    (productApi.getByIds as jest.Mock).mockResolvedValue({ data: [variantProduct] });
    (couponApi.quoteGuestPromoCode as jest.Mock).mockResolvedValue({
      data: {
        valid: true,
        code: 'PAWS15',
        couponName: 'Paws 15%',
        subtotal: 400,
        discountAmount: 60,
        finalAmount: 340,
        reason: null,
      },
    });

    const cartView = renderWithProviders(<Cart />, ['/cart']);
    const promoInput = await screen.findByPlaceholderText('Enter promo code');
    fireEvent.change(promoInput, { target: { value: 'paws15' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    await waitFor(() => {
      expect(couponApi.quoteGuestPromoCode).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'PAWS15' }),
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });
    expect(await screen.findByText(/Applied automatically at checkout/i)).toBeInTheDocument();
    expect(window.sessionStorage.getItem(PENDING_CHECKOUT_PROMO_KEY)).toBe('PAWS15');

    cartView.unmount();

    (couponApi.quoteGuestPromoCode as jest.Mock).mockClear();
    renderWithProviders(<Checkout />, ['/checkout']);

    await waitFor(() => {
      expect(couponApi.quoteGuestPromoCode).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'PAWS15' }),
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });
    expect(window.sessionStorage.getItem(PENDING_CHECKOUT_PROMO_KEY)).toBeNull();
  });

  it('U1: renders CartDrawer 1-line wallet/promo pill and quotes promo code live', async () => {
    window.localStorage.setItem('token', 'member-token');
    window.localStorage.setItem('userId', '42');
    const authCartItem: CartItem = {
      id: 301,
      productId: 501,
      quantity: 1,
      productName: 'Reflective Dog Harness',
      imageUrl: '/harness.jpg',
      price: 400,
      stock: 10,
      productStatus: 'ACTIVE',
    };
    (cartApi.getItems as jest.Mock).mockResolvedValue({ data: [authCartItem] });
    (couponApi.quote as jest.Mock)
      .mockResolvedValueOnce({
        data: {
          subtotal: 400,
          discountAmount: 0,
          payableAmount: 400,
          availableCoupons: [{ id: 88, code: 'VIP50', couponName: 'VIP 50', status: 'UNUSED' }],
        },
      })
      .mockResolvedValueOnce({
        data: {
          subtotal: 400,
          discountAmount: 50,
          payableAmount: 350,
          selectedUserCouponId: 88,
          availableCoupons: [{ id: 88, code: 'VIP50', couponName: 'VIP 50', status: 'UNUSED' }],
        },
      });

    renderWithProviders(<CartDrawer initialOpenRequest={{ id: 1, items: [authCartItem] }} />, ['/products']);

    const pillButton = await screen.findByRole('button', { name: /1 wallet coupons ready/i });
    fireEvent.click(pillButton);

    const drawerInput = screen.getByPlaceholderText('Enter promo code');
    fireEvent.change(drawerInput, { target: { value: 'VIP50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    await waitFor(() => {
      expect(window.sessionStorage.getItem(PENDING_CHECKOUT_PROMO_KEY)).toBe('VIP50');
    });
    expect(await screen.findByText(/Code VIP50 saves/i)).toBeInTheDocument();
  });

  it('U3: swaps cart item variant in place via Change option modal for guest cart', async () => {
    const guestCartItem: CartItem = {
      id: -202,
      productId: 501,
      quantity: 1,
      productName: 'Reflective Dog Harness',
      imageUrl: '/harness-s.jpg',
      price: 380,
      stock: 6,
      productStatus: 'ACTIVE',
      selectedSpecs: JSON.stringify({ Size: 'S', Color: 'Teal', _variantSku: 'HRN-S-TL' }),
    };
    window.localStorage.setItem('shop-guest-cart', JSON.stringify([guestCartItem]));
    (productApi.getByIds as jest.Mock).mockResolvedValue({ data: [variantProduct] });
    (productApi.getById as jest.Mock).mockResolvedValue({ data: variantProduct });

    renderWithProviders(<Cart />, ['/cart']);

    const changeButtons = await screen.findAllByRole('button', { name: /Change option: Reflective Dog Harness/i });
    fireEvent.click(changeButtons[0]);

    await waitFor(() => {
      expect(productApi.getById).toHaveBeenCalledWith(501, expect.objectContaining({ signal: expect.any(AbortSignal) }));
    });

    const sizeMButton = await screen.findByRole('button', { name: 'M' });
    fireEvent.click(sizeMButton);

    fireEvent.click(screen.getByRole('button', { name: 'Save option' }));

    await waitFor(() => {
      expect(announceAccessibleMessage).toHaveBeenCalledWith('Item option updated', 'success');
    });
    const storedGuest = JSON.parse(window.localStorage.getItem('shop-guest-cart') || '[]');
    expect(storedGuest).toHaveLength(1);
    expect(storedGuest[0].selectedSpecs).toContain('"Size":"M"');
    expect(storedGuest[0].selectedSpecs).toContain('"HRN-M-TL"');
    expect(storedGuest[0].price).toBe(400);
  });

  it('U4: renders PDP 1-click pet-fit apply chip in options header and above-the-fold Commerce Confidence Strip', () => {
    const selectOptionValue = jest.fn();
    const normalizedOptionGroups = getProductOptionGroups(variantProduct);
    renderWithProviders(
      <ProductLoyaltyContext.Provider
        value={{
          tierMultiplier: 2,
          savedPetProfile: dogPet,
          pets: [dogPet],
          setActivePetId: jest.fn(),
        }}
      >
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
          navigate={mockNavigate}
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
          sizeCalculatorBreed="Shiba Inu"
          sizeCalculatorWeight="10"
          sizeGuideActionLabel="Size guide"
          sizeOptionGroup={normalizedOptionGroups[0]}
          sizeWeightInputLabel="Weight"
          stockAlertActionLabel="Alert"
          stockLabel={15}
          t={(key, params) => {
            const map: Record<string, string> = {
              'pages.productDetail.applyPetSizeChip': `Apply recommended ${params?.size} for ${params?.pet}`,
              'pages.productDetail.petSizeApplied': `Selected ${params?.size} for ${params?.pet}`,
              'pages.productDetail.confidenceDelivery': `Estimated delivery: ${params?.window}`,
              'pages.productDetail.confidenceFreeShippingUnlocked': 'Free shipping unlocked',
              'pages.productDetail.confidenceFreeShippingAway': `Add ${params?.amount} more for free shipping`,
              'pages.productDetail.confidenceReturns': '30-day easy returns',
              'pages.productDetail.confidencePoints': `Earn ~${params?.points} loyalty pts`,
              'pages.productDetail.service': 'Service',
              'pages.productDetail.sizeGuide': 'Size guide',
            };
            return map[key] || key;
          }}
          trustBadges={[]}
          useRecommendedPathActionLabel="Use"
          variants={variantProduct.variants || []}
        />
      </ProductLoyaltyContext.Provider>,
    );

    const confidenceStrip = screen.getByTestId('product-confidence-strip');
    expect(confidenceStrip).toHaveTextContent('Estimated delivery: 2–4 business days');
    expect(confidenceStrip).toHaveTextContent('30-day easy returns');
    expect(confidenceStrip).toHaveTextContent(/Earn ~400 loyalty pts/);

    const petSizeChip = screen.getByRole('button', { name: 'Apply recommended M for Mochi' });
    fireEvent.click(petSizeChip);

    expect(selectOptionValue).toHaveBeenCalledWith('Size', 'M');
    expect(announceAccessibleMessage).toHaveBeenCalledWith('Selected M for Mochi', 'success');
  });

  it('U2: shows Fits [Pet Name] confidence badge only on matching PLP product cards', () => {
    const catProduct: Product = {
      ...variantProduct,
      id: 502,
      name: 'Deluxe Cat Scratcher Tower',
      description: 'Sisal scratching post for indoor cats and kittens',
    };

    expect(doesProductFitPet(variantProduct, dogPet)).toBe(true);
    expect(doesProductFitPet(catProduct, dogPet)).toBe(false);

    const baseCardProps = {
      index: 0,
      currentPage: 1,
      wishlisted: false,
      stockAlerted: false,
      compared: false,
      t: (key: string, params?: Record<string, string | number>) => (
        key === 'pages.productList.fitsPetBadge' ? `Fits ${params?.pet}` : key
      ),
      formatMoney: (amount?: number | null) => `$${Number(amount || 0).toFixed(2)}`,
      renderSavingsText: (amount: number) => `$${amount}`,
      onPrefetch: jest.fn(),
      onPreview: jest.fn(),
      onQuickAdd: jest.fn(),
      onStockAlert: jest.fn(),
      onWishlistToggle: jest.fn(),
      onCompare: jest.fn(),
    };

    const { rerender } = renderWithProviders(
      <ProductListActivePetContext.Provider value={dogPet}>
        <ProductListCard {...baseCardProps} product={variantProduct} productName={variantProduct.name} />
      </ProductListActivePetContext.Provider>,
    );
    expect(screen.getByText('Fits Mochi')).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <LanguageProvider>
          <ProductListActivePetContext.Provider value={dogPet}>
            <ProductListCard {...baseCardProps} product={catProduct} productName={catProduct.name} />
          </ProductListActivePetContext.Provider>
        </LanguageProvider>
      </MemoryRouter>,
    );
    expect(screen.queryByText('Fits Mochi')).not.toBeInTheDocument();
  });
});
