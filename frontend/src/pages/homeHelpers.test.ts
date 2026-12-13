import {
  buildHomeConversionHighlightDescriptors,
  buildHomeMobileQuickActionDescriptors,
  buildHomeStoryCardDescriptors,
} from './homeHelpers';

describe('home promotion counts', () => {
  it.each([0, 2])('shows only the %i actual deals and routes the story accordingly', (promoProductsCount) => {
    const params = {
      promoProductsCount,
      t: (key: string, values?: Record<string, string | number>) => `${key}:${values?.count ?? ''}`,
      petGalleryLiveItemsCount: 0,
    };
    const highlights = buildHomeConversionHighlightDescriptors({ ...params, recommendationCount: 3 });
    expect(highlights.map(item => item.value)).toEqual([String(promoProductsCount), '3', '0']);
    expect(highlights[1].label).toBe('home.petRecommendations:');
    const [story] = buildHomeStoryCardDescriptors({ ...params, bestSellersCount: 5, freeShippingAmountText: '' });
    expect(story.intent).toBe(promoProductsCount ? 'deals' : 'catalog');
    expect(story.title).toBe(promoProductsCount ? 'home.flashOffers:' : 'home.bestSellers:');
    expect(story.summary).toBe(`home.productCount:${promoProductsCount || 5}`);
  });
});

describe('home mobile quick actions', () => {
  it('keeps flash sales discoverable without removing existing commerce actions', () => {
    const actions = buildHomeMobileQuickActionDescriptors({
      t: (key) => key,
      isAuthenticated: false,
    });

    expect(actions).toHaveLength(9);
    expect(actions.map((action) => action.key)).toEqual([
      'orders',
      'cart',
      'coupons',
      'seckill',
      'wishlist',
      'track',
      'support',
      'finder',
      'history',
    ]);
    expect(actions.find((action) => action.key === 'seckill')).toMatchObject({
      label: 'home.quick.flashDeals',
      iconKey: 'thunder',
      intent: 'seckill',
    });
  });
});
