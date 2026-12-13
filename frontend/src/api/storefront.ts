import { cachedGet, cachedTypedGet, setBoundedMapEntry, setTimedCacheEntry, withAbortSignal } from './cache';
import type { AxiosResponse } from 'axios';
import type {
  AdminPayment,
  AppNotification,
  BoughtTogetherResponse,
  Brand,
  BrandPublic,
  BrowsingHistoryItemResponse,
  CartItem,
  CartMergeItemPayload,
  CartMergeResponse,
  CartSpecsUpdateResponse,
  CartSummaryResponse,
  CartUnavailableClearResponse,
  CatalogFacetsResponse,
  Category,
  CategoryPublic,
  CategoryTreeNode,
  ClaimableGuestOrdersResponse,
  CouponPublic,
  CouponQuote,
  OrderMilestoneEvent,
  CustomerQuestionPage,
  CustomerQuestionItem,
  CustomerReviewPage,
  GuestOrderClaimRequest,
  GuestOrderClaimResponse,
  GuestOrderCredentials,
  GuestPromoQuoteRequest,
  GuestPromoQuoteResponse,
  LogisticsCarrier,
  LogisticsTrackResponse,
  LoyaltyLedgerPage,
  LoyaltyRedeemResponse,
  LoyaltySummary,
  NotificationSummaryResponse,
  Order,
  OrderCancelResponse,
  OrderCustomer,
  OrderInvoicePayload,
  OrderItemCustomer,
  OrderMySummary,
  OrderReceiptResponse,
  OrderReorderPreviewResponse,
  OrderReorderResponse,
  OrderReturnItemSelection,
  OrderReturnRequestPayload,
  OrderShippingAddressUpdatePayload,
  OrderTrackResult,
  PaymentChannel,
  PaymentCustomer,
  PetGalleryPhotoPublic,
  PetGalleryQuota,
  PetProfile,
  Product,
  ProductPublic,
  ProductPublicPage,
  ProductQuestionPublic,
  PublicReview,
  ReturnPreviewResponse,
  ReviewHelpfulToggleResponse,
  ReviewReportResponse,
  ReviewSortOption,
  ReviewStatsSummary,
  ReviewUpdatePayload,
  ReviewableOrder,
  SavedCartItem,
  SavedCartItemPayload,
  SavedCartClearResponse,
  SavedCartMoveAllResponse,
  SavedCartMoveResponse,
  SearchSuggestResponse,
  SearchTrendingResponse,
  SeckillCampaign,
  StockAlert,
  StockAlertCheckResponse,
  StockAlertClearNotifiedResponse,
  StockAlertSummaryResponse,
  StockAlertSyncResponse,
  SupportMessageCustomer,
  SupportSessionCustomer,
  SupportWebSocketTicket,
  UserAddress,
  UserCoupon,
  WishlistClearResponse,
  WishlistItem,
  WishlistMoveToCartResponse,
  WishlistSummaryResponse,
} from '../types';
import {
  ADDRESS_CACHE_MS,
  BRAND_CACHE_MS,
  CATEGORY_CACHE_MS,
  COUPON_CACHE_MS,
  LOGISTICS_CARRIER_CACHE_MS,
  LOGISTICS_TRACK_CACHE_MS,
  MAX_COUPON_CODE_LENGTH,
  MAX_CUSTOMER_NOTE_LENGTH,
  MAX_PRODUCT_QUESTION_LENGTH,
  MAX_REVIEW_COMMENT_LENGTH,
  normalizeSelectedSpecsParam,
  NOTIFICATION_CACHE_MS,
  ORDER_ITEMS_CACHE_MS,
  ORDER_TRACK_CACHE_MS,
  PAYMENT_CHANNEL_CACHE_MS,
  PERSONALIZED_RECOMMENDATION_CACHE_MS,
  PET_GALLERY_CACHE_MS,
  PET_PROFILE_CACHE_MS,
  PRODUCT_ADD_ON_CACHE_MS,
  PRODUCT_DETAIL_CACHE_MS,
  PRODUCT_LIST_CACHE_MS,
  QUESTION_CACHE_MS,
  REVIEW_CACHE_MS,
  addressCache,
  addressRequests,
  anonymousGetConfig,
  anonymousRequestConfig,
  api,
  brandCache,
  brandRequests,
  cacheLoaderOptions,
  cacheProductDetailFromList,
  cacheProductListResponse,
  cacheProductPageResponse,
  categoryCache,
  categoryRequests,
  checkoutIdempotencyConfig,
  clearAddressCache,
  clearBrandCache,
  clearCategoryCache,
  clearCouponCache,
  clearLogisticsCarrierCache,
  clearNotificationCache,
  clearOrderTrackCache,
  clearPersonalizedRecommendationCache,
  clearPetGalleryCache,
  clearPetProfileCache,
  clearProductCache,
  clearQuestionCache,
  clearReviewCache,
  currentUserCacheKey,
  getStoredItem,
  guestOrderPath,
  guestParams,
  guestRequestConfig,
  hasGuestCredentials,
  logisticsCarrierCache,
  logisticsCarrierRequests,
  logisticsTrackCache,
  logisticsTrackRequests,
  normalizeAddressPayload,
  normalizeBoundedPositiveInt,
  normalizeBrandPayload,
  normalizeCategoryPayload,
  normalizeCustomerOrderPageResponse,
  normalizeEmailParam,
  normalizeGuestCheckoutItems,
  normalizeImageListParam,
  normalizeLogisticsCarrierPayload,
  normalizeNonNegativeIntParam,
  normalizeNonNegativeNumberParam,
  normalizePriceRange,
  normalizeOrderTrackingNumber,
  normalizePetProfilePayload,
  normalizePositiveInt,
  normalizePositiveIntList,
  normalizeProductPayload,
  normalizeProductPublicPageResponse,
  normalizeQuantityParam,
  normalizeReturnImageApiPath,
  normalizeStringListParam,
  normalizeSupportMessageContent,
  normalizeSupportMessageParams,
  normalizeSupportSessionParams,
  normalizeTextParam,
  notificationCache,
  notificationRequests,
  optionalAnonymousGetConfig,
  orderItemsCache,
  orderItemsRequests,
  orderTrackCache,
  orderTrackRequests,
  paymentChannelRuntime,
  personalizedRecommendationCache,
  personalizedRecommendationRequests,
  petGalleryCache,
  petGalleryRequests,
  petProfileCache,
  petProfileRequests,
  productAddOnCache,
  productAddOnRequests,
  productByIdsCache,
  productByIdsRequests,
  productDetailCache,
  productDetailRequests,
  productListCache,
  productListRequests,
  productPageCache,
  productPageRequests,
  productRecommendationsCache,
  productRecommendationsRequests,
  publicCouponCache,
  publicCouponRequests,
  questionCache,
  questionRequests,
  reviewCache,
  reviewRequests,
  toPathId,
  userCouponCache,
  userCouponRequests,
  withArrayData,
  withCountData,
  withProductArrayData,
  withRequestOptions,
} from './core';
import type {
  ApiRequestOptions,
  AuthRetryConfig,
  CheckoutRequestOptions,
  CustomerOrderPage,
  LogisticsCarrierWritePayload,
  ProductListFilters,
  ProductReviewSummary,
  SupportMessageQuery,
  SupportSessionQuery,
} from './core';

export type StorefrontProductListFilters = ProductListFilters & {
    petType?: string;
    lifeStage?: string;
};

const VALID_CATALOG_PET_TYPES = new Set(['DOG', 'CAT', 'SMALL_PET']);
const VALID_CATALOG_LIFE_STAGES = new Set(['JUNIOR', 'ADULT', 'SENIOR']);

const appendProductListFilterParams = (
    params: URLSearchParams,
    filters?: StorefrontProductListFilters,
) => {
    const normalizedBrand = normalizeTextParam(filters?.brand, 120);
    const normalizedInStockOnly = filters?.inStockOnly === true ? true : undefined;
    const rawMinRating = filters?.minRating == null ? undefined : Number(filters.minRating);
    const normalizedMinRating = rawMinRating !== undefined && Number.isFinite(rawMinRating) && rawMinRating > 0
        ? Math.min(5, Math.max(0, rawMinRating))
        : undefined;
    const normalizedPetSizes = normalizeStringListParam(filters?.petSizes, 12, 40);
    const normalizedMaterials = normalizeStringListParam(filters?.materials, 12, 40);
    const normalizedColors = normalizeStringListParam(filters?.colors, 12, 40);
    const rawPetType = normalizeTextParam(filters?.petType, 24).toUpperCase();
    const normalizedPetType = VALID_CATALOG_PET_TYPES.has(rawPetType) ? rawPetType : '';
    const rawLifeStage = normalizeTextParam(filters?.lifeStage, 24).toUpperCase();
    const normalizedLifeStage = VALID_CATALOG_LIFE_STAGES.has(rawLifeStage) ? rawLifeStage : '';
    const normalizedCollection = normalizeTextParam(filters?.collection, 40);
    const normalizedIncludeChildren = typeof filters?.includeChildren === 'boolean' ? filters.includeChildren : undefined;
    const { minPrice: normalizedMinPrice, maxPrice: normalizedMaxPrice } = normalizePriceRange(filters?.minPrice, filters?.maxPrice);
    const normalizedSort = normalizeTextParam(filters?.sort, 80);
    if (normalizedIncludeChildren !== undefined) params.append('includeChildren', String(normalizedIncludeChildren));
    if (normalizedBrand) params.append('brand', normalizedBrand);
    if (normalizedInStockOnly) params.append('inStockOnly', 'true');
    if (normalizedMinRating !== undefined) params.append('minRating', String(normalizedMinRating));
    if (normalizedMinPrice !== undefined) params.append('minPrice', String(normalizedMinPrice));
    if (normalizedMaxPrice !== undefined) params.append('maxPrice', String(normalizedMaxPrice));
    normalizedPetSizes.forEach((value) => params.append('petSize', value));
    normalizedMaterials.forEach((value) => params.append('material', value));
    normalizedColors.forEach((value) => params.append('color', value));
    if (normalizedPetType) params.append('petType', normalizedPetType);
    if (normalizedLifeStage) params.append('lifeStage', normalizedLifeStage);
    if (normalizedCollection) params.append('collection', normalizedCollection);
    if (normalizedSort) params.append('sort', normalizedSort);
};

export const productApi = {
    getAll: (keyword?: string, categoryId?: number, discount?: boolean, filters?: StorefrontProductListFilters, options?: ApiRequestOptions) => {
        const normalizedKeyword = normalizeTextParam(keyword, 120);
        const normalizedCategoryId = normalizePositiveInt(categoryId);
        const normalizedPage = filters?.page == null ? undefined : normalizeNonNegativeIntParam(filters.page, 0, 1_000_000);
        const normalizedSize = filters?.size == null ? undefined : normalizeBoundedPositiveInt(filters.size, 50, 100);
        const params = new URLSearchParams();
        if (normalizedKeyword) params.append('keyword', normalizedKeyword);
        if (normalizedCategoryId) params.append('categoryId', normalizedCategoryId.toString());
        if (discount) params.append('discount', 'true');
        appendProductListFilterParams(params, filters);
        if (normalizedPage !== undefined) params.append('page', String(normalizedPage));
        if (normalizedSize !== undefined) params.append('size', String(normalizedSize));
        const query = params.toString();
        const cacheKey = query || '__all__';
        return cachedTypedGet(productListCache, productListRequests, cacheKey, () =>
            api.get<ProductPublicPage | ProductPublic[]>('/products', anonymousGetConfig({
                params,
            }, cacheLoaderOptions(options)))
                .then((response) => {
                    const normalized = withProductArrayData(response);
                    if (!options?.bypassCache) cacheProductListResponse(cacheKey, normalized);
                    return normalized;
                }), options);
    },
    getPage: (keyword?: string, categoryId?: number, discount?: boolean, filters?: StorefrontProductListFilters, options?: ApiRequestOptions) => {
        const normalizedKeyword = normalizeTextParam(keyword, 120);
        const normalizedCategoryId = normalizePositiveInt(categoryId);
        const normalizedPage = filters?.page == null ? 0 : normalizeNonNegativeIntParam(filters.page, 0, 1_000_000);
        const normalizedSize = filters?.size == null ? 12 : normalizeBoundedPositiveInt(filters.size, 12, 100);
        const params = new URLSearchParams();
        if (normalizedKeyword) params.append('keyword', normalizedKeyword);
        if (normalizedCategoryId) params.append('categoryId', normalizedCategoryId.toString());
        if (discount) params.append('discount', 'true');
        appendProductListFilterParams(params, filters);
        params.append('page', String(normalizedPage));
        params.append('size', String(normalizedSize));
        const cacheKey = params.toString();
        return cachedTypedGet(productPageCache, productPageRequests, cacheKey, () =>
            api.get<ProductPublicPage | ProductPublic[]>('/products', anonymousGetConfig({
                params,
            }, cacheLoaderOptions(options)))
                .then((response) => {
                    const normalized = normalizeProductPublicPageResponse(response);
                    if (!options?.bypassCache) cacheProductPageResponse(cacheKey, normalized);
                    return normalized;
                }), options);
    },
    getFacets: (keyword?: string, categoryId?: number, discount?: boolean, filters?: StorefrontProductListFilters, options?: ApiRequestOptions) => {
        const normalizedKeyword = normalizeTextParam(keyword, 120);
        const normalizedCategoryId = normalizePositiveInt(categoryId);
        const params = new URLSearchParams();
        if (normalizedKeyword) params.append('keyword', normalizedKeyword);
        if (normalizedCategoryId) params.append('categoryId', normalizedCategoryId.toString());
        if (discount) params.append('discount', 'true');
        appendProductListFilterParams(params, filters);
        return api.get<CatalogFacetsResponse>('/products/facets', anonymousGetConfig({ params }, options));
    },
    getFinderCandidates: (keywords: string[] = [], limit = 36, options?: ApiRequestOptions) => {
        const normalizedKeywords = normalizeStringListParam(keywords, 12, 80);
        const normalizedLimit = normalizeBoundedPositiveInt(limit, 36, 60);
        const cacheKey = `finder:${normalizedKeywords.join(',')}:${normalizedLimit}`;
        const params = new URLSearchParams();
        normalizedKeywords.forEach((keyword) => params.append('keywords', keyword));
        params.append('limit', String(normalizedLimit));
        return cachedTypedGet(productListCache, productListRequests, cacheKey, () =>
            api.get<ProductPublic[]>('/products/finder-candidates', anonymousGetConfig({ params }, cacheLoaderOptions(options)))
                .then((response) => {
                    const normalized = withProductArrayData(response);
                    if (!options?.bypassCache) cacheProductListResponse(cacheKey, normalized);
                    return normalized;
                }), options);
    },
    getById: (id: number, options?: ApiRequestOptions) => {
        const productId = normalizePositiveInt(id);
        if (!productId) return Promise.reject(new Error('Invalid product id'));
        return cachedTypedGet(productDetailCache, productDetailRequests, productId, () =>
            api.get<ProductPublic>(`/products/${productId}`, anonymousGetConfig(undefined, cacheLoaderOptions(options)))
                .then((response) => {
                    if (!options?.bypassCache) {
                        setTimedCacheEntry(productDetailCache, productId, {
                            response,
                            expiresAt: Date.now() + PRODUCT_DETAIL_CACHE_MS,
                        });
                    }
                    return response;
                }), options);
    },
    prefetchById: (id: number, options?: ApiRequestOptions) => {
        const productId = normalizePositiveInt(id);
        if (!productId) return Promise.resolve();
        const cached = productDetailCache.get(productId);
        if (cached && cached.expiresAt > Date.now()) return Promise.resolve();
        return cachedTypedGet(productDetailCache, productDetailRequests, productId, () =>
            api.get<ProductPublic>(`/products/${productId}`, anonymousGetConfig(undefined, cacheLoaderOptions(options)))
                .then((response) => {
                    if (!options?.bypassCache) {
                        setTimedCacheEntry(productDetailCache, productId, {
                            response,
                            expiresAt: Date.now() + PRODUCT_DETAIL_CACHE_MS,
                        });
                    }
                    return response;
                }), options).then(() => undefined).catch(() => undefined);
    },
    getByIds: (ids: number[], options?: ApiRequestOptions) => {
        const uniqueIds = normalizePositiveIntList(ids, 40);
        if (uniqueIds.length === 0) {
            return Promise.resolve({ data: [] } as unknown as AxiosResponse<ProductPublic[]>);
        }
        const cacheKey = uniqueIds.join(',');
        const params = new URLSearchParams();
        uniqueIds.forEach((id) => params.append('ids', String(id)));
        return cachedTypedGet(productByIdsCache, productByIdsRequests, cacheKey, () =>
            api.get<ProductPublic[]>('/products/by-ids', anonymousGetConfig({ params }, cacheLoaderOptions(options)))
                .then((response) => {
                    // A valid empty list means unavailable products; an invalid response must not rewrite carts.
                    if (!Array.isArray(response.data) || response.data.some(item => !uniqueIds.includes(item?.id))
                        || new Set(response.data.map(item => item.id)).size !== response.data.length) {
                        throw new Error('Invalid product lookup response');
                    }
                    const normalized = withProductArrayData(response);
                    if (!options?.bypassCache) {
                        setTimedCacheEntry(productByIdsCache, cacheKey, {
                            response: normalized,
                            expiresAt: Date.now() + PRODUCT_DETAIL_CACHE_MS,
                        });
                        cacheProductDetailFromList(normalized);
                    }
                    return normalized;
                }), options);
    },
    getFeatured: (limitOrOptions?: number | ApiRequestOptions, maybeOptions?: ApiRequestOptions) => {
        const limit = typeof limitOrOptions === 'number'
            ? normalizeBoundedPositiveInt(limitOrOptions, 12, 36)
            : 12;
        const options = typeof limitOrOptions === 'number' ? maybeOptions : limitOrOptions;
        const cacheKey = `__featured__:${limit}`;
        return cachedTypedGet(productListCache, productListRequests, cacheKey, () =>
            api.get<ProductPublic[]>('/products/featured', anonymousGetConfig({ params: { limit } }, cacheLoaderOptions(options)))
                .then((response) => {
                    const normalized = withProductArrayData(response);
                    if (!options?.bypassCache) cacheProductListResponse(cacheKey, normalized);
                    return normalized;
                }), options);
    },
    getPersonalizedRecommendations: (options?: ApiRequestOptions) => {
        const cacheKey = `personalized:${currentUserCacheKey()}`;
        return cachedTypedGet(personalizedRecommendationCache, personalizedRecommendationRequests, cacheKey, () =>
            api.get<ProductPublic[]>('/products/personalized-recommendations', optionalAnonymousGetConfig(undefined, cacheLoaderOptions(options)))
                .then((response) => {
                    const normalized = withProductArrayData(response);
                    if (!options?.bypassCache) {
                        setTimedCacheEntry(personalizedRecommendationCache, cacheKey, {
                            response: normalized,
                            expiresAt: Date.now() + PERSONALIZED_RECOMMENDATION_CACHE_MS,
                        });
                        cacheProductDetailFromList(normalized);
                    }
                    return normalized;
                }), options);
    },
    getAddOnCandidates: (targetAmount: number, excludedIds: number[] = [], limit = 3, options?: ApiRequestOptions) => {
        const params = new URLSearchParams();
        const normalizedTargetAmount = Number(targetAmount);
        const normalizedLimit = Number(limit);
        params.append('targetAmount', String(Number.isFinite(normalizedTargetAmount) ? Math.max(0, normalizedTargetAmount) : 0));
        params.append('limit', String(Number.isFinite(normalizedLimit) ? Math.max(1, Math.min(Math.floor(normalizedLimit), 8)) : 3));
        normalizePositiveIntList(excludedIds, 40).forEach((id) => {
            params.append('excludedIds', String(id));
        });
        const cacheKey = params.toString();
        return cachedTypedGet(productAddOnCache, productAddOnRequests, cacheKey, () =>
            api.get<ProductPublic[]>('/products/add-on-candidates', anonymousGetConfig({ params }, cacheLoaderOptions(options)))
                .then((response) => {
                    const normalized = withProductArrayData(response);
                    if (!options?.bypassCache) {
                        setTimedCacheEntry(productAddOnCache, cacheKey, {
                            response: normalized,
                            expiresAt: Date.now() + PRODUCT_ADD_ON_CACHE_MS,
                        });
                        cacheProductDetailFromList(normalized);
                    }
                    return normalized;
                }), options);
    },
    create: (product: Partial<Product>, options?: ApiRequestOptions) => api.post<Product>('/products', normalizeProductPayload(product), withRequestOptions({}, options)).finally(() => clearProductCache()),
    update: (id: number, product: Partial<Product>, options?: ApiRequestOptions) => api.put<Product>(`/products/${toPathId(id)}`, normalizeProductPayload(product), withRequestOptions({}, options)).finally(() => clearProductCache(toPathId(id))),
    delete: (id: number, options?: ApiRequestOptions) => api.delete(`/products/${toPathId(id)}`, withRequestOptions({}, options)).finally(() => clearProductCache(toPathId(id))),
    getRecommendations: (id: number, options?: ApiRequestOptions) => {
        const productId = normalizePositiveInt(id);
        if (!productId) return Promise.resolve({ data: [] } as unknown as AxiosResponse<ProductPublic[]>);
        return cachedTypedGet(productRecommendationsCache, productRecommendationsRequests, productId, () =>
            api.get<ProductPublic[]>(`/products/${productId}/recommendations`, anonymousGetConfig(undefined, cacheLoaderOptions(options)))
                .then((response) => {
                    const normalized = withProductArrayData(response);
                    if (!options?.bypassCache) {
                        setTimedCacheEntry(productRecommendationsCache, productId, {
                            response: normalized,
                            expiresAt: Date.now() + PRODUCT_LIST_CACHE_MS,
                        });
                        cacheProductDetailFromList(normalized);
                    }
                    return normalized;
                }), options);
    },
    getBoughtTogether: (id: number, limit = 4, options?: ApiRequestOptions) => {
        const productId = normalizePositiveInt(id);
        if (!productId) {
            return Promise.resolve({
                data: { productId: 0, items: [] },
            } as unknown as AxiosResponse<BoughtTogetherResponse>);
        }
        const normalizedLimit = normalizeBoundedPositiveInt(limit, 4, 8);
        return api.get<BoughtTogetherResponse>(
            `/products/${productId}/bought-together`,
            anonymousGetConfig({ params: { limit: normalizedLimit } }, options),
        ).then((response) => {
            const raw = response?.data as Partial<BoughtTogetherResponse> | null | undefined;
            return {
                ...response,
                data: {
                    productId: Number(raw?.productId) || productId,
                    items: raw && Array.isArray(raw.items) ? raw.items : [],
                },
            } as AxiosResponse<BoughtTogetherResponse>;
        });
    },
};

export const searchApi = {
    suggest: (q: string, limit = 8, options?: ApiRequestOptions) => {
        const normalizedQuery = normalizeTextParam(q, 120);
        const normalizedLimit = normalizeBoundedPositiveInt(limit, 8, 20);
        if (!normalizedQuery) {
            return withAbortSignal(Promise.resolve({
                data: {
                    keywords: [],
                    categories: [],
                    products: [],
                },
            } as unknown as AxiosResponse<SearchSuggestResponse>), options?.signal);
        }
        return api.get<SearchSuggestResponse>('/search/suggest', anonymousGetConfig({
            params: {
                q: normalizedQuery,
                limit: normalizedLimit,
            },
        }, options));
    },
    search: (keyword?: string, categoryId?: number, discount?: boolean, filters?: StorefrontProductListFilters, options?: ApiRequestOptions) => {
        const normalizedKeyword = normalizeTextParam(keyword, 120);
        const normalizedCategoryId = normalizePositiveInt(categoryId);
        const normalizedPage = filters?.page == null ? 0 : normalizeNonNegativeIntParam(filters.page, 0, 1_000_000);
        const normalizedSize = filters?.size == null ? 12 : normalizeBoundedPositiveInt(filters.size, 12, 100);
        const params = new URLSearchParams();
        if (normalizedKeyword) params.append('q', normalizedKeyword);
        if (normalizedCategoryId) params.append('categoryId', normalizedCategoryId.toString());
        if (discount) params.append('discount', 'true');
        appendProductListFilterParams(params, filters);
        params.append('page', String(normalizedPage));
        params.append('size', String(normalizedSize));
        return api.get<ProductPublicPage | ProductPublic[]>('/search', anonymousGetConfig({ params }, options))
            .then((response) => normalizeProductPublicPageResponse(response));
    },
    getFacets: (keyword?: string, categoryId?: number, discount?: boolean, filters?: StorefrontProductListFilters, options?: ApiRequestOptions) => {
        const normalizedKeyword = normalizeTextParam(keyword, 120);
        const normalizedCategoryId = normalizePositiveInt(categoryId);
        const params = new URLSearchParams();
        if (normalizedKeyword) params.append('q', normalizedKeyword);
        if (normalizedCategoryId) params.append('categoryId', normalizedCategoryId.toString());
        if (discount) params.append('discount', 'true');
        appendProductListFilterParams(params, filters);
        return api.get<CatalogFacetsResponse>('/search/facets', anonymousGetConfig({ params }, options));
    },
    trending: (limit = 8, options?: ApiRequestOptions) => {
        const clampedLimit = Math.max(1, Math.min(12, Math.floor(Number(limit) || 8)));
        const params = new URLSearchParams({ limit: clampedLimit.toString() });
        return api.get<SearchTrendingResponse>('/search/trending', anonymousGetConfig({ params }, options));
    },
};

export const suggestSearch = searchApi.suggest;

export const seckillApi = {
    getCampaigns: (options?: ApiRequestOptions) => api.get<SeckillCampaign[]>('/seckill/campaigns', anonymousGetConfig(undefined, options)),
    getCampaign: (campaignId: number, options?: ApiRequestOptions) => api.get<SeckillCampaign>(`/seckill/campaigns/${toPathId(campaignId)}`, anonymousGetConfig(undefined, options)),
    purchase: (campaignId: number, payload: {
        itemId: number;
        quantity: number;
        selectedSpecs?: string;
        shippingAddress: string;
        recipientName: string;
        recipientPhone: string;
        contactEmail?: string;
        paymentMethod: string;
    }, idempotencyKey?: string, options?: ApiRequestOptions) => api.post<OrderCustomer>(
        `/seckill/campaigns/${toPathId(campaignId)}/purchase`,
        {
            itemId: toPathId(payload.itemId),
            quantity: normalizeQuantityParam(payload.quantity),
            selectedSpecs: normalizeSelectedSpecsParam(payload.selectedSpecs) || undefined,
            shippingAddress: normalizeTextParam(payload.shippingAddress, 500),
            recipientName: normalizeTextParam(payload.recipientName, 120),
            recipientPhone: normalizeTextParam(payload.recipientPhone, 40),
            contactEmail: normalizeEmailParam(payload.contactEmail) || undefined,
            paymentMethod: normalizeTextParam(payload.paymentMethod, 50),
        },
        {
            ...(checkoutIdempotencyConfig({ idempotencyKey }) || {}),
            ...(options?.signal ? { signal: options.signal } : {}),
            ...(options?.skipAuthRedirect ? { skipAuthRedirect: true } : {}),
        },
    ),
};

const MAX_CART_MERGE_ITEMS = 50;

const normalizeCartMergeItems = (items: CartMergeItemPayload[] = []): CartMergeItemPayload[] => {
    if (!Array.isArray(items)) return [];
    const normalized: CartMergeItemPayload[] = [];
    for (const item of items) {
        const productId = normalizePositiveInt(item?.productId);
        if (productId === null) continue;
        const selectedSpecs = item?.selectedSpecs
            ? normalizeSelectedSpecsParam(item.selectedSpecs)
            : '';
        const variantKey = item?.variantKey
            ? normalizeSelectedSpecsParam(item.variantKey)
            : '';
        const sku = item?.sku ? normalizeTextParam(item.sku, 120) : '';
        if (item.sourceLineId !== undefined && !Number.isSafeInteger(item.sourceLineId)) {
            throw new Error('Invalid cart source line ID');
        }
        normalized.push({
            ...(item.sourceLineId !== undefined ? { sourceLineId: item.sourceLineId } : {}),
            productId,
            quantity: normalizeQuantityParam(item?.quantity),
            ...(selectedSpecs ? { selectedSpecs } : {}),
            ...(variantKey ? { variantKey } : {}),
            ...(sku ? { sku } : {}),
        });
        if (normalized.length >= MAX_CART_MERGE_ITEMS) break;
    }
    return normalized;
};

const MAX_SAVED_CART_SYNC_ITEMS = 50;

const normalizeSavedCartItemPayload = (item: SavedCartItemPayload) => {
    const productId = toPathId(item?.productId);
    const selectedSpecs = item?.selectedSpecs
        ? normalizeSelectedSpecsParam(item.selectedSpecs)
        : '';
    return {
        productId,
        quantity: normalizeQuantityParam(item?.quantity ?? 1),
        ...(selectedSpecs ? { selectedSpecs } : {}),
    };
};

const normalizeSavedCartSyncItems = (items: SavedCartItemPayload[] = []) => {
    if (!Array.isArray(items)) return [];
    const normalized: Array<{ productId: number; quantity: number; selectedSpecs?: string }> = [];
    for (const item of items) {
        const productId = normalizePositiveInt(item?.productId);
        if (productId === null) continue;
        const selectedSpecs = item?.selectedSpecs
            ? normalizeSelectedSpecsParam(item.selectedSpecs)
            : '';
        normalized.push({
            productId,
            quantity: normalizeQuantityParam(item?.quantity ?? 1),
            ...(selectedSpecs ? { selectedSpecs } : {}),
        });
        if (normalized.length >= MAX_SAVED_CART_SYNC_ITEMS) break;
    }
    return normalized;
};

// 购物车相关 API
export const cartApi = {
    getItems: (_userId: number, options?: ApiRequestOptions) => api.get<CartItem[]>('/cart/me', withRequestOptions({}, options)).then(withArrayData),
    getSummary: (options?: ApiRequestOptions) => api.get<CartSummaryResponse>('/cart/me/summary', withRequestOptions({}, options)),
    addItem: (_userId: number, productId: number, quantity: number, selectedSpecs?: string, options?: ApiRequestOptions) =>
        api.post('/cart/me/add', null, withRequestOptions({
            params: {
                productId: toPathId(productId),
                quantity: normalizeQuantityParam(quantity),
                selectedSpecs: selectedSpecs ? normalizeSelectedSpecsParam(selectedSpecs) : undefined,
            },
        }, options)),
    merge: (items: CartMergeItemPayload[], options?: ApiRequestOptions) => {
        const normalizedItems = normalizeCartMergeItems(items);
        if (normalizedItems.length === 0) {
            return withAbortSignal(Promise.resolve({
                data: {
                    requested: 0,
                    merged: 0,
                    failed: 0,
                    failures: [],
                    items: [],
                },
            } as unknown as AxiosResponse<CartMergeResponse>), options?.signal);
        }
        return api.post<CartMergeResponse>(
            '/cart/me/merge',
            { items: normalizedItems },
            withRequestOptions({}, options),
        );
    },
    updateQuantity: (cartItemId: number, quantity: number, options?: ApiRequestOptions) =>
        api.put('/cart/update', null, withRequestOptions({ params: { cartItemId: toPathId(cartItemId), quantity: normalizeQuantityParam(quantity) } }, options)),
    updateSpecs: (cartItemId: number, selectedSpecs: string | null, quantity?: number, options?: ApiRequestOptions) => {
        const normalizedSpecs = selectedSpecs ? normalizeSelectedSpecsParam(selectedSpecs) : '';
        const body: { selectedSpecs: string | null; quantity?: number } = {
            selectedSpecs: normalizedSpecs || null,
        };
        if (quantity !== undefined) {
            body.quantity = normalizeQuantityParam(quantity);
        }
        return api.put<CartSpecsUpdateResponse>(
            `/cart/me/${toPathId(cartItemId)}/specs`,
            body,
            withRequestOptions({}, options),
        );
    },
    removeItem: (cartItemId: number, options?: ApiRequestOptions) => options
        ? api.delete(`/cart/remove/${toPathId(cartItemId)}`, withRequestOptions({}, options))
        : api.delete(`/cart/remove/${toPathId(cartItemId)}`),
    removeItems: (cartItemIds: number[], options?: ApiRequestOptions) => {
        const params = new URLSearchParams();
        normalizePositiveIntList(cartItemIds, 100).forEach((id) => params.append('cartItemIds', String(id)));
        return api.delete('/cart/remove', withRequestOptions({ params }, options));
    },
    clearUnavailable: (options?: ApiRequestOptions) =>
        api.delete<CartUnavailableClearResponse>('/cart/me/unavailable', withRequestOptions({}, options)),
    clear: (_userId: number, options?: ApiRequestOptions) => options
        ? api.delete('/cart/me/clear', withRequestOptions({}, options))
        : api.delete('/cart/me/clear'),
    listSaved: (options?: ApiRequestOptions) =>
        api.get<SavedCartItem[]>('/cart/me/saved', withRequestOptions({}, options)).then(withArrayData),
    saveForLater: (payload: SavedCartItemPayload, options?: ApiRequestOptions) =>
        api.post<SavedCartItem>('/cart/me/saved', normalizeSavedCartItemPayload(payload), withRequestOptions({}, options)),
    syncSaved: (items: SavedCartItemPayload[], options?: ApiRequestOptions) =>
        api.post<SavedCartItem[]>(
            '/cart/me/saved/sync',
            { items: normalizeSavedCartSyncItems(items) },
            withRequestOptions({}, options),
        ).then(withArrayData),
    moveSavedToCart: (id: number, options?: ApiRequestOptions) =>
        api.post<SavedCartMoveResponse>(`/cart/me/saved/${toPathId(id)}/move-to-cart`, null, withRequestOptions({}, options)),
    moveAllSavedToCart: (options?: ApiRequestOptions) =>
        api.post<SavedCartMoveAllResponse>('/cart/me/saved/move-all-to-cart', null, withRequestOptions({}, options)),
    removeSaved: (id: number, options?: ApiRequestOptions) => options
        ? api.delete(`/cart/me/saved/${toPathId(id)}`, withRequestOptions({}, options))
        : api.delete(`/cart/me/saved/${toPathId(id)}`),
    clearSaved: (options?: ApiRequestOptions) =>
        api.delete<SavedCartClearResponse>('/cart/me/saved', withRequestOptions({}, options)),
};

type OrderPaymentPayload = {
    transactionId?: string | null;
};

type OrderShipmentPayload = {
    trackingNumber: string;
    trackingCarrierCode?: string | null;
};

const normalizeOrderPaymentBody = (payload?: string | OrderPaymentPayload) => ({
    transactionId: normalizeTextParam(typeof payload === 'string' ? payload : payload?.transactionId, 120) || undefined,
});

const normalizeOrderShipmentBody = (payload: string | OrderShipmentPayload, trackingCarrierCode?: string | null) => {
    const trackingNumber = normalizeTextParam(typeof payload === 'string' ? payload : payload?.trackingNumber, 120);
    if (!trackingNumber) {
        throw new Error('Tracking number is required');
    }
    return {
        trackingNumber,
        trackingCarrierCode: normalizeTextParam(typeof payload === 'string' ? trackingCarrierCode : payload?.trackingCarrierCode, 40) || undefined,
    };
};

const normalizeOrderInvoiceBody = (payload: OrderInvoicePayload) => {
    const invoiceRequested = Boolean(payload?.invoiceRequested);
    if (!invoiceRequested) {
        return {
            invoiceRequested: false,
            taxRfc: null,
            taxLegalName: null,
            taxCfdiUse: null,
            taxPostalCode: null,
            taxRegime: null,
        };
    }
    const taxRfc = normalizeTextParam(payload?.taxRfc, 13).toUpperCase() || null;
    const taxLegalName = normalizeTextParam(payload?.taxLegalName, 200) || null;
    const taxCfdiUse = normalizeTextParam(payload?.taxCfdiUse, 10).toUpperCase() || null;
    const taxPostalCode = normalizeTextParam(payload?.taxPostalCode, 10) || null;
    const taxRegime = normalizeTextParam(payload?.taxRegime, 10) || null;
    return {
        invoiceRequested: true,
        taxRfc,
        taxLegalName,
        taxCfdiUse,
        taxPostalCode,
        taxRegime,
    };
};

const normalizeOptionalCheckoutInvoiceFields = (payload?: Partial<OrderInvoicePayload>) => {
    if (!payload || payload.invoiceRequested === undefined) return {};
    return normalizeOrderInvoiceBody({
        invoiceRequested: Boolean(payload.invoiceRequested),
        taxRfc: payload.taxRfc,
        taxLegalName: payload.taxLegalName,
        taxCfdiUse: payload.taxCfdiUse,
        taxPostalCode: payload.taxPostalCode,
        taxRegime: payload.taxRegime,
    });
};

const resolveGuestOrderAuth = (creds?: GuestOrderCredentials, options?: ApiRequestOptions) => {
    const email = normalizeEmailParam(creds?.email || creds?.guestEmail);
    const orderNo = normalizeOrderTrackingNumber(creds?.orderNo || '');
    const explicitToken = normalizeTextParam(creds?.guestAccessToken, 512);
    if (explicitToken && orderNo) {
        return {
            body: { guestAccessToken: explicitToken, orderNo },
            config: anonymousRequestConfig(withRequestOptions({
                headers: { 'X-Guest-Access-Token': explicitToken },
            }, options)),
        };
    }
    const credentials = guestParams(email, orderNo);
    if (!credentials) return null;
    return {
        body: credentials,
        config: guestRequestConfig(email, orderNo, withRequestOptions({}, options)),
    };
};

const normalizeReturnImageUrls = (values?: unknown): string[] => {
    if (!Array.isArray(values)) return [];
    const normalized: string[] = [];
    const seen = new Set<string>();
    for (const raw of values) {
        const text = normalizeTextParam(raw, 2048);
        if (!text) continue;
        let accepted = '';
        if (/^(?:\/api)?\/orders\/(?:(?:\d+|guest\/\d+)\/)?return-images\/[A-Za-z0-9._-]+$/.test(text)) {
            accepted = text;
        } else {
            const persistent = normalizeImageListParam([text], 1, 2048);
            if (persistent.length > 0) accepted = persistent[0];
        }
        if (!accepted || seen.has(accepted)) continue;
        seen.add(accepted);
        normalized.push(accepted);
        if (normalized.length >= 4) break;
    }
    return normalized;
};

const normalizeReturnItems = (items?: OrderReturnItemSelection[]): OrderReturnItemSelection[] => {
    // Only omission means a full return. Never drop invalid lines from a partial request.
    if (items === undefined) return [];
    if (!Array.isArray(items) || items.length < 1 || items.length > 100) throw new RangeError('Invalid return selection');
    const normalized: OrderReturnItemSelection[] = [];
    const seen = new Set<number>();
    for (const item of items) {
        const orderItemId = item?.orderItemId;
        const quantity = item?.quantity;
        if (!Number.isSafeInteger(orderItemId) || orderItemId <= 0 || seen.has(orderItemId)
            || !Number.isSafeInteger(quantity) || quantity <= 0 || quantity > 2147483647) {
            throw new RangeError('Invalid return selection');
        }
        seen.add(orderItemId);
        normalized.push({ orderItemId, quantity });
    }
    return normalized;
};

// 订单相关 API
export const orderApi = {
    getAll: (options?: ApiRequestOptions) => api.get<Order[]>('/orders', withRequestOptions({}, options)).then(withArrayData),
    getById: (id: number, guestEmail?: string, orderNo?: string, options?: ApiRequestOptions) => {
        const normalizedId = toPathId(id);
        const credentials = guestParams(guestEmail, orderNo);
        return credentials
            ? api.post<OrderCustomer>(`/orders/guest/${normalizedId}`, credentials, guestRequestConfig(guestEmail, orderNo, withRequestOptions({}, options)))
            : api.get<OrderCustomer>(`/orders/${normalizedId}`, withRequestOptions({}, options));
    },
    getByUser: (_userId: number, options?: ApiRequestOptions) => api.get<OrderCustomer[]>('/orders/me', withRequestOptions({}, options)).then(withArrayData),
    getMine: (options?: ApiRequestOptions) => api.get<OrderCustomer[]>('/orders/me', withRequestOptions({}, options)).then(withArrayData),
    getMinePage: (params?: { page?: number; size?: number; status?: string; keyword?: string }, options?: ApiRequestOptions) => {
        const page = normalizeNonNegativeIntParam(params?.page, 0, 100_000);
        const size = normalizeBoundedPositiveInt(params?.size, 20, 100);
        const status = normalizeTextParam(params?.status, 40).toUpperCase();
        const keyword = normalizeTextParam(params?.keyword, 120);
        return api.get<CustomerOrderPage | OrderCustomer[]>(
            '/orders/me',
            withRequestOptions({
                params: {
                    page,
                    size,
                    ...(status ? { status } : {}),
                    ...(keyword ? { keyword } : {}),
                },
            }, options),
        ).then((response) => normalizeCustomerOrderPageResponse(response, page, size));
    },
    getMySummary: (options?: ApiRequestOptions) =>
        api.get<OrderMySummary>('/orders/me/summary', withRequestOptions({}, options)),
    getMineByOrderNo: (orderNo: string, options?: ApiRequestOptions) => {
        const normalizedOrderNo = normalizeOrderTrackingNumber(orderNo);
        if (!normalizedOrderNo) {
            return Promise.reject(new Error('Order number is required'));
        }
        return api.get<OrderCustomer>(
            `/orders/me/by-number/${encodeURIComponent(normalizedOrderNo)}`,
            withRequestOptions({}, options),
        );
    },
    getClaimableGuestOrders: (options?: ApiRequestOptions) =>
        api.get<ClaimableGuestOrdersResponse>('/orders/me/claimable-guest-orders', withRequestOptions({}, options)),
    claimGuestOrder: (payload: GuestOrderClaimRequest, options?: ApiRequestOptions) => {
        const normalizedOrderNo = normalizeOrderTrackingNumber(payload?.orderNo || '');
        const claimAll = Boolean(payload?.claimAll);
        if (!normalizedOrderNo && !claimAll) {
            return Promise.reject(new Error('Order number or claimAll is required'));
        }
        const body: GuestOrderClaimRequest = {
            ...(normalizedOrderNo ? { orderNo: normalizedOrderNo } : {}),
            ...(claimAll ? { claimAll: true } : {}),
        };
        return api.post<GuestOrderClaimResponse>(
            '/orders/me/claim-guest-order',
            body,
            withRequestOptions({}, options),
        ).finally(clearOrderTrackCache);
    },
    track: (orderNo: string, email = '', options?: ApiRequestOptions) => {
        const normalizedOrderNo = normalizeOrderTrackingNumber(orderNo);
        const normalizedEmail = normalizeEmailParam(email) || '';
        const credentials = guestParams(normalizedEmail, normalizedOrderNo);
        if (!normalizedOrderNo || !credentials) {
            return Promise.reject(new Error('Order number and email are required'));
        }
        const guestAccessToken = (credentials as { guestAccessToken?: string }).guestAccessToken;
        const trackCredentials = guestAccessToken
            ? { orderNo: normalizedOrderNo, guestAccessToken }
            : { orderNo: normalizedOrderNo, email: normalizedEmail };
        const cacheKey = `${normalizedOrderNo}:${guestAccessToken ? 'token' : normalizedEmail}`;
        if (!options?.bypassCache && !options?.signal) {
            const cached = orderTrackCache.get(cacheKey);
            if (cached && cached.expiresAt > Date.now()) {
                return Promise.resolve(cached.response);
            }
            const pending = orderTrackRequests.get(cacheKey);
            if (pending) return pending;
        }
        const request = api.post<OrderTrackResult>('/orders/track', trackCredentials, anonymousRequestConfig(undefined, options))
            .then((response) => {
                if (!options?.bypassCache) {
                    setTimedCacheEntry(orderTrackCache, cacheKey, {
                        response,
                        expiresAt: Date.now() + ORDER_TRACK_CACHE_MS,
                    });
                }
                return response;
            })
            .finally(() => {
                if (orderTrackRequests.get(cacheKey) === request) orderTrackRequests.delete(cacheKey);
            });
        if (!options?.bypassCache && !options?.signal) {
            setBoundedMapEntry(orderTrackRequests, cacheKey, request);
        }
        return request;
    },
    checkout: (payload: {
        expectedTotalAmount?: number;
        cartItemIds: number[];
        shippingAddress: string;
        paymentMethod: string;
        userCouponId?: number | null;
        couponCode?: string | null;
        autoSelectCoupon?: boolean;
        recipientName?: string;
        recipientPhone?: string;
        contactEmail?: string;
        customerNote?: string | null;
        invoiceRequested?: boolean;
        taxRfc?: string | null;
        taxLegalName?: string | null;
        taxCfdiUse?: string | null;
        taxPostalCode?: string | null;
        taxRegime?: string | null;
    }, options?: CheckoutRequestOptions) => {
        const normalizedCustomerNote = normalizeTextParam(payload.customerNote, MAX_CUSTOMER_NOTE_LENGTH);
        const normalizedCouponCode = normalizeTextParam(payload.couponCode, MAX_COUPON_CODE_LENGTH).toUpperCase();
        return api.post<OrderCustomer>('/orders/checkout/me', {
            expectedTotalAmount: payload.expectedTotalAmount,
            cartItemIds: normalizePositiveIntList(payload.cartItemIds, 100),
            shippingAddress: normalizeTextParam(payload.shippingAddress, 500),
            recipientName: normalizeTextParam(payload.recipientName, 120),
            recipientPhone: normalizeTextParam(payload.recipientPhone, 60),
            contactEmail: normalizeEmailParam(payload.contactEmail),
            paymentMethod: normalizeTextParam(payload.paymentMethod, 40),
            userCouponId: normalizedCouponCode ? null : (normalizePositiveInt(payload.userCouponId) || null),
            ...(normalizedCouponCode ? { couponCode: normalizedCouponCode } : {}),
            ...(payload.autoSelectCoupon !== undefined ? { autoSelectCoupon: Boolean(payload.autoSelectCoupon) } : {}),
            ...(normalizedCustomerNote ? { customerNote: normalizedCustomerNote } : {}),
            ...normalizeOptionalCheckoutInvoiceFields(payload),
        }, checkoutIdempotencyConfig(options)).finally(clearCouponCache);
    },
    guestCheckout: (payload: {
        expectedTotalAmount?: number;
        guestEmail: string;
        guestName: string;
        guestPhone: string;
        shippingAddress: string;
        paymentMethod: string;
        couponCode?: string | null;
        customerNote?: string | null;
        invoiceRequested?: boolean;
        taxRfc?: string | null;
        taxLegalName?: string | null;
        taxCfdiUse?: string | null;
        taxPostalCode?: string | null;
        taxRegime?: string | null;
        items: Array<{ productId: number; quantity: number; selectedSpecs?: string }>;
    }, options?: CheckoutRequestOptions) => {
        const guestEmail = normalizeEmailParam(payload.guestEmail);
        if (!guestEmail) {
            return Promise.reject(new Error('Guest email is required'));
        }
        const normalizedCustomerNote = normalizeTextParam(payload.customerNote, MAX_CUSTOMER_NOTE_LENGTH);
        const normalizedCouponCode = normalizeTextParam(payload.couponCode, MAX_COUPON_CODE_LENGTH).toUpperCase();
        return api.post<OrderCustomer>('/orders/checkout/guest', {
            expectedTotalAmount: payload.expectedTotalAmount,
            guestEmail,
            guestName: normalizeTextParam(payload.guestName, 120),
            guestPhone: normalizeTextParam(payload.guestPhone, 60),
            shippingAddress: normalizeTextParam(payload.shippingAddress, 500),
            paymentMethod: normalizeTextParam(payload.paymentMethod, 40),
            ...(normalizedCouponCode ? { couponCode: normalizedCouponCode } : {}),
            ...(normalizedCustomerNote ? { customerNote: normalizedCustomerNote } : {}),
            ...normalizeOptionalCheckoutInvoiceFields(payload),
            items: normalizeGuestCheckoutItems(payload.items),
        }, checkoutIdempotencyConfig(options));
    },
    cancelPending: (id: number, guestEmail?: string, orderNo?: string) =>
        api.post<OrderCancelResponse>(`${guestOrderPath(id, guestEmail, orderNo)}/cancel-pending`, guestParams(guestEmail, orderNo), guestRequestConfig(guestEmail, orderNo, {}))
            .finally(() => {
                clearOrderTrackCache();
                clearCouponCache();
            }),
    cancel: (id: number, guestEmail?: string, orderNo?: string, options?: ApiRequestOptions) =>
        api.post<OrderCancelResponse>(`${guestOrderPath(id, guestEmail, orderNo)}/cancel`, guestParams(guestEmail, orderNo), guestRequestConfig(guestEmail, orderNo, withRequestOptions({}, options)))
            .finally(() => {
                clearOrderTrackCache();
                clearCouponCache();
            }),
    cancelOrder: (id: number, payload?: { reason?: string }, options?: ApiRequestOptions) => {
        const reason = normalizeTextParam(payload?.reason, 500);
        return api.post<OrderCancelResponse>(
            `/orders/${toPathId(id)}/cancel`,
            reason ? { reason } : {},
            withRequestOptions({}, options),
        ).finally(() => {
            clearOrderTrackCache();
            clearCouponCache();
        });
    },
    cancelGuestOrder: (id: number, payload: GuestOrderCredentials & { reason?: string }, options?: ApiRequestOptions) => {
        const guestAuth = resolveGuestOrderAuth(payload, options);
        if (!guestAuth) {
            return Promise.reject(new Error('Order number and email are required'));
        }
        const reason = normalizeTextParam(payload?.reason, 500);
        return api.post<OrderCancelResponse>(
            `/orders/guest/${toPathId(id)}/cancel`,
            {
                ...guestAuth.body,
                ...(reason ? { reason } : {}),
            },
            guestAuth.config,
        ).finally(() => {
            clearOrderTrackCache();
            clearCouponCache();
        });
    },
    updateShippingAddress: (id: number, payload: OrderShippingAddressUpdatePayload, options?: ApiRequestOptions) => {
        const shippingAddress = normalizeTextParam(payload?.shippingAddress, 500);
        const recipientName = normalizeTextParam(payload?.recipientName, 120);
        const recipientPhone = normalizeTextParam(payload?.recipientPhone, 60);
        const hasCustomerNote = payload?.customerNote !== undefined;
        const customerNote = hasCustomerNote ? normalizeTextParam(payload?.customerNote, MAX_CUSTOMER_NOTE_LENGTH) : undefined;
        return api.put<OrderCustomer>(
            `/orders/${toPathId(id)}/shipping-address`,
            {
                shippingAddress,
                ...(recipientName ? { recipientName } : {}),
                ...(recipientPhone ? { recipientPhone } : {}),
                ...(hasCustomerNote ? { customerNote: customerNote || null } : {}),
            },
            withRequestOptions({}, options),
        ).finally(clearOrderTrackCache);
    },
    updateGuestShippingAddress: (id: number, payload: OrderShippingAddressUpdatePayload & GuestOrderCredentials, options?: ApiRequestOptions) => {
        const guestAuth = resolveGuestOrderAuth(payload, options);
        if (!guestAuth) {
            return Promise.reject(new Error('Order number and email are required'));
        }
        const shippingAddress = normalizeTextParam(payload?.shippingAddress, 500);
        const recipientName = normalizeTextParam(payload?.recipientName, 120);
        const recipientPhone = normalizeTextParam(payload?.recipientPhone, 60);
        const hasCustomerNote = payload?.customerNote !== undefined;
        const customerNote = hasCustomerNote ? normalizeTextParam(payload?.customerNote, MAX_CUSTOMER_NOTE_LENGTH) : undefined;
        return api.post<OrderCustomer>(
            `/orders/guest/${toPathId(id)}/shipping-address`,
            {
                ...guestAuth.body,
                shippingAddress,
                ...(recipientName ? { recipientName } : {}),
                ...(recipientPhone ? { recipientPhone } : {}),
                ...(hasCustomerNote ? { customerNote: customerNote || null } : {}),
            },
            guestAuth.config,
        ).finally(clearOrderTrackCache);
    },
    updatePaymentMethod: (id: number, paymentMethod: string, guestCreds?: GuestOrderCredentials, options?: ApiRequestOptions) => {
        const normalizedMethod = normalizeTextParam(paymentMethod, 32).toUpperCase();
        if (!normalizedMethod) {
            return Promise.reject(new Error('Payment method is required'));
        }
        if (guestCreds) {
            const guestAuth = resolveGuestOrderAuth(guestCreds, options);
            if (!guestAuth) {
                return Promise.reject(new Error('Order number and email are required'));
            }
            return api.post<OrderCustomer>(
                `/orders/guest/${toPathId(id)}/payment-method`,
                {
                    ...guestAuth.body,
                    paymentMethod: normalizedMethod,
                },
                guestAuth.config,
            ).finally(clearOrderTrackCache);
        }
        return api.put<OrderCustomer>(
            `/orders/${toPathId(id)}/payment-method`,
            { paymentMethod: normalizedMethod },
            withRequestOptions({}, options),
        ).finally(clearOrderTrackCache);
    },
    confirm: (id: number, guestEmail?: string, orderNo?: string, options?: ApiRequestOptions) =>
        api.post(`${guestOrderPath(id, guestEmail, orderNo)}/confirm`, guestParams(guestEmail, orderNo), guestRequestConfig(guestEmail, orderNo, withRequestOptions({}, options)))
            .finally(clearOrderTrackCache),
    uploadReturnImage: (file: File, options?: ApiRequestOptions) => {
        const formData = new FormData();
        formData.append('file', file);
        return options
            ? api.post<{ imageUrl: string }>('/orders/return-images', formData, withRequestOptions({}, options))
            : api.post<{ imageUrl: string }>('/orders/return-images', formData);
    },
    uploadGuestReturnImage: (file: File, creds: GuestOrderCredentials, options?: ApiRequestOptions) => {
        const guestAuth = resolveGuestOrderAuth(creds, options);
        if (!guestAuth) {
            return Promise.reject(new Error('Order number and email are required'));
        }
        const formData = new FormData();
        formData.append('file', file);
        Object.entries(guestAuth.body).forEach(([key, value]) => {
            if (value) formData.append(key, String(value));
        });
        return api.post<{ imageUrl: string }>('/orders/guest/return-images', formData, guestAuth.config);
    },
    fetchReturnImageBlob: (urlOrPath: string, options?: ApiRequestOptions) =>
        api.get<Blob>(normalizeReturnImageApiPath(urlOrPath, 'auth'), withRequestOptions({
            responseType: 'blob',
        }, options)),
    fetchGuestReturnImageBlob: (urlOrPath: string, creds: GuestOrderCredentials, options?: ApiRequestOptions) => {
        const guestAuth = resolveGuestOrderAuth(creds, options);
        if (!guestAuth) {
            return Promise.reject(new Error('Order number and email are required'));
        }
        return api.post<Blob>(
            normalizeReturnImageApiPath(urlOrPath, 'guest'),
            guestAuth.body,
            {
                ...guestAuth.config,
                responseType: 'blob',
            },
        );
    },
    reorder: (id: number, options?: ApiRequestOptions) =>
        api.post<OrderReorderResponse>(`/orders/${toPathId(id)}/reorder`, null, withRequestOptions({}, options)),
    previewReorder: (id: number, options?: ApiRequestOptions) =>
        api.post<OrderReorderPreviewResponse>(`/orders/${toPathId(id)}/reorder-preview`, null, withRequestOptions({}, options)),
    previewReturn: async (
        orderId: number,
        items?: OrderReturnItemSelection[],
        options?: ApiRequestOptions,
    ) => {
        const normalizedItems = normalizeReturnItems(items);
        const body = normalizedItems.length > 0 ? { items: normalizedItems } : {};
        return api.post<ReturnPreviewResponse>(
            `/orders/${toPathId(orderId)}/return-preview`,
            body,
            withRequestOptions({}, options),
        );
    },
    previewGuestReturn: async (
        orderId: number,
        payload: {
            items?: OrderReturnItemSelection[];
            guestEmail?: string;
            orderNo?: string;
            guestAccessToken?: string;
        },
        options?: ApiRequestOptions,
    ) => {
        const guestAuth = resolveGuestOrderAuth(payload, options);
        const explicitToken = normalizeTextParam(payload?.guestAccessToken, 512);
        const resolvedAuth = guestAuth || (explicitToken
            ? {
                body: { guestAccessToken: explicitToken },
                config: anonymousRequestConfig(withRequestOptions({
                    headers: { 'X-Guest-Access-Token': explicitToken },
                }, options)),
            }
            : null);
        if (!resolvedAuth) {
            return Promise.reject(new Error('Order number and email are required'));
        }
        const normalizedItems = normalizeReturnItems(payload?.items);
        const body = {
            ...resolvedAuth.body,
            ...(normalizedItems.length > 0 ? { items: normalizedItems } : {}),
        };
        return api.post<ReturnPreviewResponse>(
            `/orders/guest/${toPathId(orderId)}/return-preview`,
            body,
            resolvedAuth.config,
        );
    },
    requestReturn: async (
        id: number,
        payload: OrderReturnRequestPayload,
        guestCreds?: GuestOrderCredentials,
        options?: ApiRequestOptions,
    ) => {
        const guestAuth = guestCreds ? resolveGuestOrderAuth(guestCreds, options) : null;
        const imageUrls = normalizeReturnImageUrls(payload?.imageUrls);
        const items = normalizeReturnItems(payload?.items);
        const body = {
            reason: normalizeTextParam(payload?.reason, 500),
            ...(imageUrls.length > 0 ? { imageUrls } : {}),
            ...(items.length > 0 ? { items } : {}),
            ...(guestAuth ? guestAuth.body : {}),
        };
        const path = guestAuth ? `/orders/guest/${toPathId(id)}/return` : `/orders/${toPathId(id)}/return`;
        const config = guestAuth ? guestAuth.config : withRequestOptions({}, options);
        return api.post<OrderCustomer>(path, body, config).finally(clearOrderTrackCache);
    },
    returnOrder: (id: number, reason?: string, guestEmail?: string, orderNo?: string, options?: ApiRequestOptions) => {
        const credentials = guestParams(guestEmail, orderNo);
        return api.post(`${guestOrderPath(id, guestEmail, orderNo)}/return`, {
            reason: normalizeTextParam(reason, 500),
            ...(credentials || {}),
        }, guestRequestConfig(guestEmail, orderNo, withRequestOptions({}, options))).finally(clearOrderTrackCache);
    },
    cancelReturn: (id: number, guestCreds?: GuestOrderCredentials, options?: ApiRequestOptions) => {
        const guestAuth = guestCreds ? resolveGuestOrderAuth(guestCreds, options) : null;
        const path = guestAuth ? `/orders/guest/${toPathId(id)}/return-cancel` : `/orders/${toPathId(id)}/return-cancel`;
        const body = guestAuth ? guestAuth.body : undefined;
        const config = guestAuth ? guestAuth.config : withRequestOptions({}, options);
        return api.post<OrderCustomer>(path, body, config).finally(clearOrderTrackCache);
    },
    getTimeline: (id: number, guestCreds?: GuestOrderCredentials, options?: ApiRequestOptions) => {
        const guestAuth = guestCreds ? resolveGuestOrderAuth(guestCreds, options) : null;
        if (guestAuth) {
            return api.post<OrderMilestoneEvent[]>(
                `/orders/guest/${toPathId(id)}/timeline`,
                guestAuth.body,
                guestAuth.config,
            ).then(withArrayData);
        }
        return api.get<OrderMilestoneEvent[]>(
            `/orders/${toPathId(id)}/timeline`,
            withRequestOptions({}, options),
        ).then(withArrayData);
    },
    getReceipt: (id: number, guestCreds?: GuestOrderCredentials, options?: ApiRequestOptions) => {
        const guestAuth = guestCreds ? resolveGuestOrderAuth(guestCreds, options) : null;
        if (guestAuth) {
            return api.post<OrderReceiptResponse>(
                `/orders/guest/${toPathId(id)}/receipt`,
                guestAuth.body,
                guestAuth.config,
            );
        }
        return api.get<OrderReceiptResponse>(
            `/orders/${toPathId(id)}/receipt`,
            withRequestOptions({}, options),
        );
    },
    updateInvoice: (id: number, payload: OrderInvoicePayload, options?: ApiRequestOptions) =>
        api.put<OrderCustomer>(
            `/orders/${toPathId(id)}/invoice`,
            normalizeOrderInvoiceBody(payload),
            withRequestOptions({}, options),
        ).finally(clearOrderTrackCache),
    updateGuestInvoice: (id: number, payload: OrderInvoicePayload & GuestOrderCredentials, options?: ApiRequestOptions) => {
        const guestAuth = resolveGuestOrderAuth(payload, options);
        if (!guestAuth) {
            return Promise.reject(new Error('Order number and email are required'));
        }
        return api.post<OrderCustomer>(
            `/orders/guest/${toPathId(id)}/invoice`,
            {
                ...guestAuth.body,
                ...normalizeOrderInvoiceBody(payload),
            },
            guestAuth.config,
        ).finally(clearOrderTrackCache);
    },
    submitReturnShipment: (id: number, returnTrackingNumber: string, guestEmail?: string, orderNo?: string, options?: ApiRequestOptions) => {
        const credentials = guestParams(guestEmail, orderNo);
        return api.post(`${guestOrderPath(id, guestEmail, orderNo)}/return-shipment`, {
            returnTrackingNumber: normalizeTextParam(returnTrackingNumber, 120),
            ...(credentials || {}),
        }, guestRequestConfig(guestEmail, orderNo, withRequestOptions({}, options))).finally(clearOrderTrackCache);
    },
    pay: (id: number, payload?: string | OrderPaymentPayload, options?: ApiRequestOptions) => api.post(`/orders/${toPathId(id)}/pay`, normalizeOrderPaymentBody(payload), withRequestOptions({}, options)),
    ship: (id: number, payload: string | OrderShipmentPayload, trackingCarrierCode?: string, options?: ApiRequestOptions) =>
        api.post(`/orders/${toPathId(id)}/ship`, normalizeOrderShipmentBody(payload, trackingCarrierCode), withRequestOptions({}, options)),
    getItems: (orderId: number, guestEmail?: string, orderNo?: string, options?: ApiRequestOptions) => {
        const normalizedOrderId = normalizePositiveInt(orderId);
        if (!normalizedOrderId) return Promise.resolve({ data: [] } as unknown as AxiosResponse<OrderItemCustomer[]>);
        const guestKey = hasGuestCredentials(guestEmail, orderNo) ? `guest:${normalizeEmailParam(guestEmail)}:${normalizeOrderTrackingNumber(orderNo || '')}` : `auth:${currentUserCacheKey()}`;
        const cacheKey = `${normalizedOrderId}:${guestKey}`;
        const canShare = !options?.bypassCache && !options?.signal;
        if (canShare) {
            const cached = orderItemsCache.get(cacheKey);
            if (cached && cached.expiresAt > Date.now()) return Promise.resolve(cached.response);
            const pending = orderItemsRequests.get(cacheKey);
            if (pending) return pending;
        }
        const credentials = guestParams(guestEmail, orderNo);
        const requestOptions = options?.signal ? options : cacheLoaderOptions(options);
        const rawRequest = credentials
            ? api.post<OrderItemCustomer[]>(`/orders/guest/${normalizedOrderId}/items`, credentials, guestRequestConfig(guestEmail, orderNo, withRequestOptions({}, requestOptions)))
            : api.get<OrderItemCustomer[]>(`/orders/${normalizedOrderId}/items`, withRequestOptions({}, requestOptions));
        const request = rawRequest
            .then((response) => {
                const normalized = withArrayData(response);
                if (!options?.bypassCache) {
                    setTimedCacheEntry(orderItemsCache, cacheKey, {
                        response: normalized,
                        expiresAt: Date.now() + ORDER_ITEMS_CACHE_MS,
                    });
                }
                return normalized;
            })
            .finally(() => {
                if (orderItemsRequests.get(cacheKey) === request) orderItemsRequests.delete(cacheKey);
            });
        if (canShare) setBoundedMapEntry(orderItemsRequests, cacheKey, request);
        return withAbortSignal(request, options?.signal);
    },
};

export const couponApi = {
    getPublic: (options?: ApiRequestOptions) => cachedGet(publicCouponCache, publicCouponRequests, 'public', COUPON_CACHE_MS, () => api.get<CouponPublic[]>('/coupons/public', anonymousGetConfig(undefined, cacheLoaderOptions(options))).then(withArrayData), options),
    claim: (couponId: number, _userId: number, options?: ApiRequestOptions) => (options
        ? api.post<UserCoupon>(`/coupons/me/${toPathId(couponId)}/claim`, null, withRequestOptions({}, options))
        : api.post<UserCoupon>(`/coupons/me/${toPathId(couponId)}/claim`)).finally(clearCouponCache),
    redeemCode: (code: string, options?: ApiRequestOptions) => {
        const normalizedCode = normalizeTextParam(code, MAX_COUPON_CODE_LENGTH).toUpperCase();
        if (!normalizedCode) {
            return Promise.reject(new Error('Coupon code is required'));
        }
        return (options
            ? api.post<UserCoupon>('/coupons/me/redeem-code', { code: normalizedCode }, withRequestOptions({}, options))
            : api.post<UserCoupon>('/coupons/me/redeem-code', { code: normalizedCode })
        ).finally(clearCouponCache);
    },
    getByUser: (_userId: number, options?: ApiRequestOptions) => cachedGet(userCouponCache, userCouponRequests, `mine:${currentUserCacheKey()}`, COUPON_CACHE_MS, () => api.get<UserCoupon[]>('/coupons/me', withRequestOptions({}, cacheLoaderOptions(options))).then(withArrayData), options),
    getAvailableByUser: (_userId: number, options?: ApiRequestOptions) => cachedGet(userCouponCache, userCouponRequests, `available:${currentUserCacheKey()}`, COUPON_CACHE_MS, () => api.get<UserCoupon[]>('/coupons/me/available', withRequestOptions({}, cacheLoaderOptions(options))).then(withArrayData), options),
    quote: (payload: { cartItemIds: number[]; userCouponId?: number | null; couponCode?: string | null; autoSelectCoupon?: boolean }, options?: ApiRequestOptions) => {
        const normalizedCouponCode = normalizeTextParam(payload.couponCode, MAX_COUPON_CODE_LENGTH).toUpperCase();
        const body = {
            cartItemIds: normalizePositiveIntList(payload.cartItemIds, 100),
            userCouponId: normalizedCouponCode ? null : (normalizePositiveInt(payload.userCouponId) || null),
            ...(normalizedCouponCode ? { couponCode: normalizedCouponCode } : {}),
            ...(payload.autoSelectCoupon !== undefined ? { autoSelectCoupon: Boolean(payload.autoSelectCoupon) } : {}),
        };
        return options
            ? api.post<CouponQuote>('/coupons/me/quote', body, withRequestOptions({}, options))
            : api.post<CouponQuote>('/coupons/me/quote', body);
    },
    quoteGuestPromoCode: (payload: GuestPromoQuoteRequest, options?: ApiRequestOptions) => {
        const code = normalizeTextParam(payload.code, MAX_COUPON_CODE_LENGTH).toUpperCase();
        const subtotal = normalizeNonNegativeNumberParam(payload.subtotal);
        const shippingFee = normalizeNonNegativeNumberParam(payload.shippingFee);
        const items = Array.isArray(payload.items)
            ? payload.items
                .map((item) => {
                    const productId = normalizePositiveInt(item?.productId);
                    if (!productId) return null;
                    const quantity = normalizeBoundedPositiveInt(item?.quantity, 1, 999);
                    const unitPrice = normalizeNonNegativeNumberParam(item?.unitPrice);
                    const selectedSpecs = normalizeSelectedSpecsParam(item?.selectedSpecs);
                    return {
                        productId,
                        quantity,
                        ...(unitPrice !== undefined ? { unitPrice } : {}),
                        ...(selectedSpecs ? { selectedSpecs } : {}),
                    };
                })
                .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
            : undefined;
        const body = {
            code,
            ...(subtotal !== undefined ? { subtotal } : {}),
            ...(shippingFee !== undefined ? { shippingFee } : {}),
            ...(items && items.length > 0 ? { items } : {}),
        };
        return api.post<GuestPromoQuoteResponse>(
            '/coupons/guest-quote',
            body,
            anonymousRequestConfig(withRequestOptions({}, options)),
        );
    },
};

export const redeemCouponCode = couponApi.redeemCode;
export const quoteGuestPromoCode = couponApi.quoteGuestPromoCode;

export const paymentApi = {
    getInfo: (options?: ApiRequestOptions) => api.get<{ status: string; channels: PaymentChannel[]; endpoints: Record<string, string> }>('/payments', anonymousGetConfig(undefined, options)),
    getChannels: (options?: ApiRequestOptions) => {
        const canShare = !options?.bypassCache;
        // Share the underlying catalogue request even when a page supplies an
        // AbortSignal. withAbortSignal below cancels only that caller's wait,
        // so another mounted surface can reuse the response.
        const loadOptions = cacheLoaderOptions(options);
        const load = () => api.get<PaymentChannel[]>('/payments/channels', anonymousGetConfig(undefined, loadOptions))
            .then(withArrayData);
        if (!canShare) {
            // A user-triggered refresh must replace the shared session snapshot
            // so later checkout surfaces do not immediately read stale channels.
            const requestSeq = paymentChannelRuntime.requestSeq + 1;
            paymentChannelRuntime.requestSeq = requestSeq;
            paymentChannelRuntime.request = null;
            paymentChannelRuntime.cache = null;
            const refreshed = load().then((response) => {
                if (paymentChannelRuntime.requestSeq === requestSeq) {
                    paymentChannelRuntime.cache = { response, expiresAt: Date.now() + PAYMENT_CHANNEL_CACHE_MS };
                }
                return response;
            });
            return withAbortSignal(refreshed, options?.signal);
        }
        if (paymentChannelRuntime.cache && paymentChannelRuntime.cache.expiresAt > Date.now()) {
            return withAbortSignal(Promise.resolve(paymentChannelRuntime.cache.response), options?.signal);
        }
        if (paymentChannelRuntime.request) return withAbortSignal(paymentChannelRuntime.request, options?.signal);
        const requestSeq = paymentChannelRuntime.requestSeq + 1;
        paymentChannelRuntime.requestSeq = requestSeq;
        const request = load()
            .then((response) => {
                if (paymentChannelRuntime.requestSeq === requestSeq) {
                    paymentChannelRuntime.cache = { response, expiresAt: Date.now() + PAYMENT_CHANNEL_CACHE_MS };
                }
                return response;
            })
            .finally(() => {
                if (paymentChannelRuntime.request === request) paymentChannelRuntime.request = null;
            });
        paymentChannelRuntime.request = request;
        return withAbortSignal(request, options?.signal);
    },
    create: (orderId: number, channel: string, guestEmail?: string, orderNo?: string, options?: ApiRequestOptions) => api.post<PaymentCustomer>('/payments', {
        orderId: toPathId(orderId),
        channel: normalizeTextParam(channel, 40).toUpperCase(),
        ...(hasGuestCredentials(guestEmail, orderNo) ? guestParams(guestEmail, orderNo) : {}),
    }, guestRequestConfig(guestEmail, orderNo, withRequestOptions({}, options))),
    simulatePaid: (paymentId: number, options?: ApiRequestOptions) => options
        ? api.post<AdminPayment>(`/payments/${toPathId(paymentId)}/simulate-paid`, null, withRequestOptions({}, options))
        : api.post<AdminPayment>(`/payments/${toPathId(paymentId)}/simulate-paid`),
    simulateCallback: (paymentId: number, options?: ApiRequestOptions) => options
        ? api.post<AdminPayment>(`/payments/${toPathId(paymentId)}/simulate-callback`, null, withRequestOptions({}, options))
        : api.post<AdminPayment>(`/payments/${toPathId(paymentId)}/simulate-callback`),
    sync: (paymentId: number, guestEmail?: string, orderNo?: string, options?: ApiRequestOptions) => api.post<PaymentCustomer>(`/payments/${toPathId(paymentId)}/sync`, guestParams(guestEmail, orderNo), guestRequestConfig(guestEmail, orderNo, withRequestOptions({}, options))),
    syncByOrder: (orderId: number, options?: ApiRequestOptions) => api.post<PaymentCustomer[]>(`/payments/order/${toPathId(orderId)}/sync`, {}, withRequestOptions({}, options)).then(withArrayData),
    syncGuestOrderPayment: (orderId: number, creds: GuestOrderCredentials, options?: ApiRequestOptions) => {
        const guestAuth = resolveGuestOrderAuth(creds, options);
        if (!guestAuth) {
            return Promise.reject(new Error('Order number and email are required'));
        }
        return api.post<PaymentCustomer[]>(
            `/payments/guest/order/${toPathId(orderId)}/sync`,
            guestAuth.body,
            guestAuth.config,
        ).then(withArrayData);
    },
    callback: (payload: {
        orderNo: string;
        channel: string;
        transactionId: string;
        status: string;
        amount: number;
        callbackTimestamp: number;
        signature: string;
    }, options?: ApiRequestOptions) => options
        ? api.post<{ received: boolean }>('/payments/callback', payload, withRequestOptions({}, options))
        : api.post<{ received: boolean }>('/payments/callback', payload),
    getByOrder: (orderId: number, guestEmail?: string, orderNo?: string, options?: ApiRequestOptions) => {
        const normalizedId = toPathId(orderId);
        const credentials = guestParams(guestEmail, orderNo);
        return credentials
            ? api.post<PaymentCustomer[]>(`/payments/guest/order/${normalizedId}`, credentials, guestRequestConfig(guestEmail, orderNo, withRequestOptions({}, options))).then(withArrayData)
            : api.get<PaymentCustomer[]>(`/payments/order/${normalizedId}`, withRequestOptions({ params: undefined }, options)).then(withArrayData);
    },
    getLatestByOrder: (orderId: number, guestEmail?: string, orderNo?: string, options?: ApiRequestOptions) => {
        const normalizedId = toPathId(orderId);
        const credentials = guestParams(guestEmail, orderNo);
        return credentials
            ? api.post<PaymentCustomer>(`/payments/guest/order/${normalizedId}/latest`, credentials, guestRequestConfig(guestEmail, orderNo, withRequestOptions({}, options)))
            : api.get<PaymentCustomer>(`/payments/order/${normalizedId}/latest`, withRequestOptions({ params: undefined }, options));
    },
};

const ALLOWED_REVIEW_SORTS = new Set<ReviewSortOption>(['newest', 'highest', 'lowest', 'helpful']);

// 评价相关 API
export const reviewApi = {
    getAll: (
        productId: number,
        options?: ApiRequestOptions & {
            page?: number;
            size?: number;
            rating?: number;
            withPhotos?: boolean;
            sort?: ReviewSortOption;
        },
    ) => {
        const normalizedProductId = normalizePositiveInt(productId);
        const hasPaginationParams = options?.page !== undefined || options?.size !== undefined;
        const normalizedPage = hasPaginationParams ? normalizeNonNegativeIntParam(options?.page, 0, 100_000) : undefined;
        const normalizedSize = hasPaginationParams ? normalizeBoundedPositiveInt(options?.size, 20, 100) : undefined;
        const rawRating = options?.rating == null ? undefined : Math.floor(Number(options.rating));
        const normalizedRating = rawRating !== undefined && rawRating >= 1 && rawRating <= 5 ? rawRating : undefined;
        const normalizedWithPhotos = options?.withPhotos === true ? true : undefined;
        const rawSort = normalizeTextParam(options?.sort, 20).toLowerCase() as ReviewSortOption;
        const normalizedSort = rawSort && ALLOWED_REVIEW_SORTS.has(rawSort) ? rawSort : undefined;
        const hasFilterParams = normalizedRating !== undefined || normalizedWithPhotos !== undefined || normalizedSort !== undefined;
        if (!normalizedProductId) {
            return withAbortSignal(Promise.resolve({
                data: {
                    reviews: [],
                    averageRating: 0,
                    total: 0,
                    ...(normalizedPage !== undefined ? { page: normalizedPage } : {}),
                    ...(normalizedSize !== undefined ? { size: normalizedSize } : {}),
                },
            } as unknown as AxiosResponse<ProductReviewSummary>), options?.signal);
        }
        const requestParams = (hasPaginationParams || hasFilterParams)
            ? {
                params: {
                    ...(normalizedPage !== undefined ? { page: normalizedPage } : {}),
                    ...(normalizedSize !== undefined ? { size: normalizedSize } : {}),
                    ...(normalizedRating !== undefined ? { rating: normalizedRating } : {}),
                    ...(normalizedWithPhotos !== undefined ? { withPhotos: normalizedWithPhotos } : {}),
                    ...(normalizedSort !== undefined ? { sort: normalizedSort } : {}),
                },
            }
            : undefined;
        const hasToken = Boolean(getStoredItem('token'));
        const canCache = !hasToken && !options?.bypassCache;
        const cacheKey = (hasPaginationParams || hasFilterParams)
            ? `${normalizedProductId}:${normalizedPage ?? 0}:${normalizedSize ?? 20}:${normalizedRating ?? 'all'}:${normalizedWithPhotos ? 'photos' : 'all'}:${normalizedSort ?? 'newest'}`
            : `${normalizedProductId}:default`;
        if (hasToken) {
            return api.get<ProductReviewSummary>(`/reviews/product/${normalizedProductId}`, optionalAnonymousGetConfig(requestParams, options));
        }
        if (canCache) {
            const cached = reviewCache.get(cacheKey);
            if (cached && cached.expiresAt > Date.now()) return withAbortSignal(Promise.resolve(cached.response), options?.signal);
            const pending = reviewRequests.get(cacheKey);
            if (pending) return withAbortSignal(pending, options?.signal);
        }
        const request = api.get<ProductReviewSummary>(
            `/reviews/product/${normalizedProductId}`,
            anonymousGetConfig(requestParams, cacheLoaderOptions(options)),
        )
            .then((response) => {
                if (canCache) {
                    setTimedCacheEntry(reviewCache, cacheKey, { response, expiresAt: Date.now() + REVIEW_CACHE_MS });
                }
                return response;
            })
            .finally(() => {
                if (reviewRequests.get(cacheKey) === request) reviewRequests.delete(cacheKey);
            });
        if (canCache) setBoundedMapEntry(reviewRequests, cacheKey, request);
        return withAbortSignal(request, options?.signal);
    },
    getSummary: (productId: number, options?: ApiRequestOptions) => {
        const normalizedProductId = normalizePositiveInt(productId);
        if (!normalizedProductId) {
            return withAbortSignal(Promise.resolve({
                data: {
                    productId: 0,
                    totalCount: 0,
                    averageRating: 0,
                    withPhotosCount: 0,
                    distribution: { '5': 0, '4': 0, '3': 0, '2': 0, '1': 0 },
                },
            } as unknown as AxiosResponse<ReviewStatsSummary>), options?.signal);
        }
        return api.get<ReviewStatsSummary>(
            `/reviews/product/${normalizedProductId}/summary`,
            anonymousGetConfig(undefined, options),
        );
    },
    toggleHelpful: (reviewId: number, options?: ApiRequestOptions) => (options
        ? api.post<ReviewHelpfulToggleResponse>(`/reviews/${toPathId(reviewId)}/helpful`, null, withRequestOptions({}, options))
        : api.post<ReviewHelpfulToggleResponse>(`/reviews/${toPathId(reviewId)}/helpful`, null)
    ).finally(() => clearReviewCache()),
    getReviewableOrders: (productId: number, options?: ApiRequestOptions) => api.get<ReviewableOrder[]>(
        `/reviews/product/${toPathId(productId)}/reviewable-orders`,
        withRequestOptions({}, options),
    ).then(withArrayData),
    uploadImage: (file: File, options?: ApiRequestOptions) => {
        const formData = new FormData();
        formData.append('file', file);
        return options
            ? api.post<{ imageUrl: string }>('/reviews/images', formData, withRequestOptions({}, options))
            : api.post<{ imageUrl: string }>('/reviews/images', formData);
    },
    create: (productId: number, orderId: number, rating: number, comment: string, imageUrls: string[] = [], options?: ApiRequestOptions) => {
        const normalizedImageUrls = normalizeImageListParam(imageUrls, 4, 2048);
        const body = {
            orderId: toPathId(orderId),
            rating: Math.max(1, Math.min(5, Math.floor(Number(rating) || 0))),
            comment: normalizeTextParam(comment, MAX_REVIEW_COMMENT_LENGTH),
            ...(normalizedImageUrls.length > 0 ? { imageUrls: normalizedImageUrls } : {}),
        };
        return (options
            ? api.post<PublicReview>(`/reviews/product/${toPathId(productId)}`, body, withRequestOptions({}, options))
            : api.post<PublicReview>(`/reviews/product/${toPathId(productId)}`, body)
        ).finally(() => clearReviewCache(toPathId(productId)));
    },
    updateReview: (id: number, payload: ReviewUpdatePayload, options?: ApiRequestOptions) => {
        const hasImages = payload?.imageUrls !== undefined;
        const normalizedImageUrls = hasImages ? normalizeImageListParam(payload.imageUrls, 4, 2048) : undefined;
        const body = {
            rating: Math.max(1, Math.min(5, Math.floor(Number(payload?.rating) || 0))),
            comment: normalizeTextParam(payload?.comment, MAX_REVIEW_COMMENT_LENGTH),
            ...(hasImages ? { imageUrls: normalizedImageUrls } : {}),
        };
        return (options
            ? api.put<PublicReview>(`/reviews/${toPathId(id)}`, body, withRequestOptions({}, options))
            : api.put<PublicReview>(`/reviews/${toPathId(id)}`, body)
        ).finally(() => {
            clearReviewCache();
            clearProductCache();
        });
    },
    deleteReview: (id: number, options?: ApiRequestOptions) => (options
        ? api.delete(`/reviews/${toPathId(id)}`, withRequestOptions({}, options))
        : api.delete(`/reviews/${toPathId(id)}`)
    ).finally(() => {
        clearReviewCache();
        clearProductCache();
    }),
    report: (reviewId: number, reason?: string, options?: ApiRequestOptions) => {
        const normalizedReason = normalizeTextParam(reason, 300);
        const body = normalizedReason ? { reason: normalizedReason } : {};
        return (options
            ? api.post<ReviewReportResponse>(`/reviews/${toPathId(reviewId)}/report`, body, withRequestOptions({}, options))
            : api.post<ReviewReportResponse>(`/reviews/${toPathId(reviewId)}/report`, body)
        ).finally(() => clearReviewCache());
    },
    getMine: (params?: { page?: number; size?: number }, options?: ApiRequestOptions) => {
        const page = normalizeNonNegativeIntParam(params?.page, 0, 100_000);
        const size = normalizeBoundedPositiveInt(params?.size, 20, 100);
        return api.get<CustomerReviewPage>(
            '/reviews/me',
            withRequestOptions({ params: { page, size } }, options),
        );
    },
};

export const stockAlertApi = {
    list: (options?: ApiRequestOptions) =>
        api.get<StockAlert[]>('/stock-alerts/me', withRequestOptions({}, options)).then(withArrayData),
    check: (productId: number, options?: ApiRequestOptions) =>
        api.get<StockAlertCheckResponse>('/stock-alerts/me/check', withRequestOptions({
            params: { productId: toPathId(productId) },
        }, options)),
    create: (productId: number, options?: ApiRequestOptions) =>
        api.post<StockAlert>('/stock-alerts/me', { productId: toPathId(productId) }, withRequestOptions({}, options)),
    remove: (productId: number, options?: ApiRequestOptions) => (options
        ? api.delete(`/stock-alerts/me/${toPathId(productId)}`, withRequestOptions({}, options))
        : api.delete(`/stock-alerts/me/${toPathId(productId)}`)),
    sync: (productIds: number[], options?: ApiRequestOptions) =>
        api.post<StockAlertSyncResponse>(
            '/stock-alerts/me/sync',
            { productIds: normalizePositiveIntList(productIds, 50) },
            withRequestOptions({}, options),
        ).then(withArrayData),
    getSummary: (options?: ApiRequestOptions) =>
        api.get<StockAlertSummaryResponse>('/stock-alerts/me/summary', withRequestOptions({}, options)),
    clearNotified: (options?: ApiRequestOptions) => (options
        ? api.delete<StockAlertClearNotifiedResponse>('/stock-alerts/me/notified', withRequestOptions({}, options))
        : api.delete<StockAlertClearNotifiedResponse>('/stock-alerts/me/notified')),
};

export const questionApi = {
    getByProduct: (
        productId: number,
        paramsOrOptions?: ApiRequestOptions | { sort?: 'newest' | 'helpful'; search?: string; signal?: AbortSignal },
        maybeOptions?: ApiRequestOptions,
    ) => {
        const normalizedProductId = normalizePositiveInt(productId);
        const isQueryObject = Boolean(
            paramsOrOptions
            && ('sort' in paramsOrOptions || 'search' in paramsOrOptions),
        );
        const query = isQueryObject ? (paramsOrOptions as { sort?: 'newest' | 'helpful'; search?: string; signal?: AbortSignal }) : undefined;
        const options: ApiRequestOptions | undefined = isQueryObject
            ? (maybeOptions || (query?.signal ? { signal: query.signal } : undefined))
            : (paramsOrOptions as ApiRequestOptions | undefined);
        const sort = query?.sort === 'helpful' ? 'helpful' : undefined;
        const search = normalizeTextParam(query?.search, 100) || undefined;
        if (!normalizedProductId) return withAbortSignal(Promise.resolve({ data: [] } as unknown as AxiosResponse<ProductQuestionPublic[]>), options?.signal);
        if (!sort && !search) {
            return cachedGet(questionCache, questionRequests, normalizedProductId, QUESTION_CACHE_MS, () => api.get<ProductQuestionPublic[]>(
                `/product-questions/product/${normalizedProductId}`,
                anonymousGetConfig(undefined, cacheLoaderOptions(options)),
            ).then(withArrayData), options);
        }
        return api.get<ProductQuestionPublic[]>(
            `/product-questions/product/${normalizedProductId}`,
            anonymousGetConfig({ params: { ...(sort ? { sort } : {}), ...(search ? { search } : {}) } }, options),
        ).then(withArrayData);
    },
    ask: (productId: number, question: string, options?: ApiRequestOptions) =>
        api.post<ProductQuestionPublic>(`/product-questions/product/${toPathId(productId)}`, { question: normalizeTextParam(question, MAX_PRODUCT_QUESTION_LENGTH) }, withRequestOptions({}, options))
            .finally(() => clearQuestionCache(toPathId(productId))),
    toggleHelpful: (questionId: number, options?: ApiRequestOptions) =>
        api.post<{ questionId: number; helpfulCount: number; helpful: boolean }>(
            `/product-questions/${toPathId(questionId)}/helpful`,
            null,
            withRequestOptions({}, options),
        ).finally(() => clearQuestionCache()),
    getMine: (params?: { page?: number; size?: number }, options?: ApiRequestOptions) => {
        const page = normalizeNonNegativeIntParam(params?.page, 0, 100_000);
        const size = normalizeBoundedPositiveInt(params?.size, 20, 100);
        return api.get<CustomerQuestionPage>(
            '/product-questions/me',
            withRequestOptions({ params: { page, size } }, options),
        );
    },
    updateMine: (questionId: number, question: string, options?: ApiRequestOptions) =>
        api.put<CustomerQuestionItem>(
            `/product-questions/me/${toPathId(questionId)}`,
            { question: normalizeTextParam(question, MAX_PRODUCT_QUESTION_LENGTH) },
            withRequestOptions({}, options),
        ).finally(() => clearQuestionCache()),
    deleteMine: (questionId: number, options?: ApiRequestOptions) =>
        api.delete<{ message: string; questionId: number }>(
            `/product-questions/me/${toPathId(questionId)}`,
            withRequestOptions({}, options),
        ).finally(() => clearQuestionCache()),
};

export const categoryApi = {
    getAll: (params?: { parentId?: number; level?: number }, options?: ApiRequestOptions) => {
        const normalizedParams = params ? {
            parentId: normalizePositiveInt(params.parentId) || undefined,
            level: normalizePositiveInt(params.level) || undefined,
        } : undefined;
        const cacheKey = `all:${normalizedParams?.parentId || ''}:${normalizedParams?.level || ''}`;
        return cachedGet(categoryCache, categoryRequests, cacheKey, CATEGORY_CACHE_MS, () => api.get<CategoryPublic[]>('/categories', anonymousGetConfig({ params: normalizedParams }, cacheLoaderOptions(options))).then(withArrayData), options);
    },
    getTopLevel: (options?: ApiRequestOptions) => cachedGet(categoryCache, categoryRequests, 'top', CATEGORY_CACHE_MS, () => api.get<CategoryPublic[]>('/categories', anonymousGetConfig({ params: { level: 1 } }, cacheLoaderOptions(options))).then(withArrayData), options),
    getTree: (options?: ApiRequestOptions) => cachedGet(categoryCache, categoryRequests, 'tree', CATEGORY_CACHE_MS, () => api.get<CategoryTreeNode[]>('/categories/tree', anonymousGetConfig(undefined, cacheLoaderOptions(options))).then(withArrayData), options),
    getChildren: (parentId: number, options?: ApiRequestOptions) => {
        const normalizedParentId = normalizePositiveInt(parentId);
        if (!normalizedParentId) return withAbortSignal(Promise.resolve({ data: [] } as unknown as AxiosResponse<CategoryPublic[]>), options?.signal);
        return cachedGet(categoryCache, categoryRequests, `children:${normalizedParentId}`, CATEGORY_CACHE_MS, () =>
            api.get<CategoryPublic[]>('/categories', anonymousGetConfig({ params: { parentId: normalizedParentId } }, cacheLoaderOptions(options))).then(withArrayData), options);
    },
    getById: (id: number, options?: ApiRequestOptions) => api.get<CategoryPublic>(`/categories/${toPathId(id)}`, anonymousGetConfig(undefined, options)),
    create: (category: Partial<Category>, options?: ApiRequestOptions) => api.post<Category>('/categories', normalizeCategoryPayload(category), withRequestOptions({}, options)).finally(() => {
        clearCategoryCache();
        clearProductCache();
    }),
    update: (id: number, category: Partial<Category>, options?: ApiRequestOptions) => api.put<Category>(`/categories/${toPathId(id)}`, normalizeCategoryPayload(category), withRequestOptions({}, options)).finally(() => {
        clearCategoryCache();
        clearProductCache();
    }),
    delete: (id: number, options?: ApiRequestOptions) => api.delete(`/categories/${toPathId(id)}`, withRequestOptions({}, options)).finally(() => {
        clearCategoryCache();
        clearProductCache();
    })
};

export const brandApi = {
    getAll: (params?: { activeOnly?: boolean }, options?: ApiRequestOptions) => {
        const activeOnly = params?.activeOnly;
        const cacheKey = `public:${activeOnly === undefined ? 'default' : String(Boolean(activeOnly))}`;
        return cachedGet(brandCache, brandRequests, cacheKey, BRAND_CACHE_MS, () =>
            api.get<BrandPublic[]>('/brands', anonymousGetConfig({
                params: activeOnly === undefined ? undefined : { activeOnly: Boolean(activeOnly) },
            }, cacheLoaderOptions(options))).then(withArrayData), options);
    },
    getById: (id: number, options?: ApiRequestOptions) =>
        api.get<BrandPublic>(`/brands/${toPathId(id)}`, anonymousGetConfig(undefined, options)),
    create: (brand: Partial<Brand>, options?: ApiRequestOptions) => api.post<Brand>('/brands', normalizeBrandPayload(brand), withRequestOptions({}, options)).finally(() => {
        clearBrandCache();
        clearProductCache();
    }),
    update: (id: number, brand: Partial<Brand>, options?: ApiRequestOptions) => api.put<Brand>(`/brands/${toPathId(id)}`, normalizeBrandPayload(brand), withRequestOptions({}, options)).finally(() => {
        clearBrandCache();
        clearProductCache();
    }),
    delete: (id: number, options?: ApiRequestOptions) => api.delete(`/brands/${toPathId(id)}`, withRequestOptions({}, options)).finally(() => {
        clearBrandCache();
        clearProductCache();
    }),
};

export const logisticsCarrierApi = {
    getAll: (activeOnly?: boolean, options?: ApiRequestOptions) => {
        const cacheKey = activeOnly ? 'active' : 'all';
        return cachedGet(logisticsCarrierCache, logisticsCarrierRequests, cacheKey, LOGISTICS_CARRIER_CACHE_MS, () =>
            api.get<LogisticsCarrier[]>('/admin/logistics-carriers', withRequestOptions({ params: activeOnly ? { activeOnly: true } : undefined }, cacheLoaderOptions(options))).then(withArrayData), options);
    },
    create: (carrier: LogisticsCarrierWritePayload, options?: ApiRequestOptions) => api.post<LogisticsCarrier>('/admin/logistics-carriers', normalizeLogisticsCarrierPayload(carrier), withRequestOptions({}, options)).finally(clearLogisticsCarrierCache),
    update: (id: number, carrier: LogisticsCarrierWritePayload, options?: ApiRequestOptions) => api.put<LogisticsCarrier>(`/admin/logistics-carriers/${toPathId(id)}`, normalizeLogisticsCarrierPayload(carrier), withRequestOptions({}, options)).finally(clearLogisticsCarrierCache),
    updateStatus: (id: number, status: 'ACTIVE' | 'INACTIVE', options?: ApiRequestOptions) => api.put<LogisticsCarrier>(`/admin/logistics-carriers/${toPathId(id)}/status`, { status }, withRequestOptions({}, options)).finally(clearLogisticsCarrierCache),
    delete: (id: number, options?: ApiRequestOptions) => api.delete(`/admin/logistics-carriers/${toPathId(id)}`, withRequestOptions({}, options)).finally(clearLogisticsCarrierCache),
};

export const addressApi = {
    getByUser: (_userId: number, options?: ApiRequestOptions) =>
        cachedGet(addressCache as Map<string, { expiresAt: number; response: AxiosResponse<UserAddress[]> }>, addressRequests as Map<string, Promise<AxiosResponse<UserAddress[]>>>, `list:${currentUserCacheKey()}`, ADDRESS_CACHE_MS, () => api.get<UserAddress[]>('/addresses/me', withRequestOptions({}, cacheLoaderOptions(options))).then(withArrayData), options),
    getById: (id: number, options?: ApiRequestOptions) => api.get<UserAddress>(`/addresses/${toPathId(id)}`, withRequestOptions({}, options)),
    getDefault: (_userId: number, options?: ApiRequestOptions) =>
        cachedGet(addressCache as Map<string, { expiresAt: number; response: AxiosResponse<UserAddress> }>, addressRequests as Map<string, Promise<AxiosResponse<UserAddress>>>, `default:${currentUserCacheKey()}`, ADDRESS_CACHE_MS, () => api.get<UserAddress>('/addresses/me/default', withRequestOptions({}, cacheLoaderOptions(options))), options),
    create: (address: Partial<UserAddress>, options?: ApiRequestOptions) => (options
        ? api.post<UserAddress>('/addresses', normalizeAddressPayload(address), withRequestOptions({}, options))
        : api.post<UserAddress>('/addresses', normalizeAddressPayload(address))).finally(clearAddressCache),
    update: (id: number, address: Partial<UserAddress>, options?: ApiRequestOptions) => (options
        ? api.put<UserAddress>(`/addresses/${toPathId(id)}`, normalizeAddressPayload(address), withRequestOptions({}, options))
        : api.put<UserAddress>(`/addresses/${toPathId(id)}`, normalizeAddressPayload(address))).finally(clearAddressCache),
    delete: (id: number, options?: ApiRequestOptions) => (options
        ? api.delete(`/addresses/${toPathId(id)}`, withRequestOptions({}, options))
        : api.delete(`/addresses/${toPathId(id)}`)).finally(clearAddressCache),
    setDefault: (id: number, options?: ApiRequestOptions) => (options
        ? api.put(`/addresses/${toPathId(id)}/default`, null, withRequestOptions({}, options))
        : api.put(`/addresses/${toPathId(id)}/default`)).finally(clearAddressCache),
};

export const wishlistApi = {
    getByUser: (
        _userId: number,
        options?: ApiRequestOptions & { inStockOnly?: boolean; onSaleOnly?: boolean; keyword?: string },
    ) => {
        const keyword = normalizeTextParam(options?.keyword, 120);
        const params = {
            ...(options?.inStockOnly ? { inStockOnly: true } : {}),
            ...(options?.onSaleOnly ? { onSaleOnly: true } : {}),
            ...(keyword ? { keyword } : {}),
        };
        const hasFilters = Object.keys(params).length > 0;
        return api.get<WishlistItem[]>(
            '/wishlist/me',
            withRequestOptions(hasFilters ? { params } : {}, options),
        ).then(withArrayData);
    },
    getSummary: (options?: ApiRequestOptions) => api.get<WishlistSummaryResponse>('/wishlist/me/summary', withRequestOptions({}, options)),
    clear: (options?: ApiRequestOptions) => (options
        ? api.delete<WishlistClearResponse>('/wishlist/me/clear', withRequestOptions({}, options))
        : api.delete<WishlistClearResponse>('/wishlist/me/clear')),
    check: (_userId: number, productId: number, options?: ApiRequestOptions) =>
        api.get<{ wishlisted: boolean }>('/wishlist/me/check', withRequestOptions({ params: { productId: toPathId(productId) } }, options)),
    getCount: (_userId: number, options?: ApiRequestOptions) => (options
        ? api.get<{ count: number }>('/wishlist/me/count', withRequestOptions({}, options))
        : api.get<{ count: number }>('/wishlist/me/count')).then(withCountData),
    toggle: (_userId: number, productId: number, options?: ApiRequestOptions) =>
        api.post<{ wishlisted: boolean }>('/wishlist/me/toggle', null, withRequestOptions({ params: { productId: toPathId(productId) } }, options)),
    moveToCart: (productIds?: number[], options?: ApiRequestOptions) => {
        const normalizedIds = Array.isArray(productIds) && productIds.length > 0
            ? normalizePositiveIntList(productIds, 100)
            : undefined;
        const body = normalizedIds && normalizedIds.length > 0 ? { productIds: normalizedIds } : undefined;
        return options
            ? api.post<WishlistMoveToCartResponse>('/wishlist/me/move-to-cart', body, withRequestOptions({}, options))
            : api.post<WishlistMoveToCartResponse>('/wishlist/me/move-to-cart', body);
    },
    remove: (_userId: number, productId: number, options?: ApiRequestOptions) => api.delete('/wishlist/me', withRequestOptions({ params: { productId: toPathId(productId) } }, options)),
};

export const browsingHistoryApi = {
    getMine: (
        params?: { categoryId?: number; inStockOnly?: boolean; keyword?: string; limit?: number },
        options?: ApiRequestOptions,
    ) => {
        const categoryId = normalizePositiveInt(params?.categoryId);
        const keyword = normalizeTextParam(params?.keyword, 120);
        const limit = params?.limit == null ? undefined : normalizeBoundedPositiveInt(params.limit, 50, 100);
        const queryParams = {
            ...(categoryId ? { categoryId } : {}),
            ...(params?.inStockOnly ? { inStockOnly: true } : {}),
            ...(keyword ? { keyword } : {}),
            ...(limit !== undefined ? { limit } : {}),
        };
        return api.get<BrowsingHistoryItemResponse[]>(
            '/browsing-history/me',
            withRequestOptions(Object.keys(queryParams).length > 0 ? { params: queryParams } : {}, options),
        ).then(withArrayData);
    },
    record: (productId: number, options?: ApiRequestOptions) =>
        api.post<BrowsingHistoryItemResponse>(`/browsing-history/me/${toPathId(productId)}`, null, withRequestOptions({}, options)),
    sync: (productIds: number[], options?: ApiRequestOptions) =>
        api.post<BrowsingHistoryItemResponse[]>(
            '/browsing-history/me/sync',
            { productIds: normalizePositiveIntList(productIds, 100) },
            withRequestOptions({}, options),
        ).then(withArrayData),
    remove: (productId: number, options?: ApiRequestOptions) => (options
        ? api.delete<{ message?: string }>(`/browsing-history/me/${toPathId(productId)}`, withRequestOptions({}, options))
        : api.delete<{ message?: string }>(`/browsing-history/me/${toPathId(productId)}`)),
    clear: (options?: ApiRequestOptions) => (options
        ? api.delete<{ message?: string; deleted?: number }>('/browsing-history/me', withRequestOptions({}, options))
        : api.delete<{ message?: string; deleted?: number }>('/browsing-history/me')),
};

export const notificationApi = {
    getByUser: (
        _userId = 0,
        force = false,
        page = 1,
        size = 50,
        options?: ApiRequestOptions & { type?: string; unreadOnly?: boolean },
    ) => {
        const normalizedPage = Number.isSafeInteger(page) && page > 0 ? page : 1;
        const normalizedSize = Number.isSafeInteger(size) && size > 0 ? Math.min(size, 100) : 50;
        const normalizedType = normalizeTextParam(options?.type, 40).toUpperCase();
        const typeParam = normalizedType && normalizedType !== 'ALL' ? normalizedType : undefined;
        const unreadOnlyParam = options?.unreadOnly === true ? true : undefined;
        const cacheKey = `list:${currentUserCacheKey()}:${normalizedPage}:${normalizedSize}:${typeParam || 'ALL'}:${unreadOnlyParam ? '1' : '0'}`;
        const useSharedRequest = !force && !options?.bypassCache && !options?.signal;
        if (useSharedRequest) {
            const cached = notificationCache.get(cacheKey) as { expiresAt: number; response: AxiosResponse<AppNotification[]> } | undefined;
            if (cached && cached.expiresAt > Date.now()) return Promise.resolve(cached.response);
            const pending = notificationRequests.get(cacheKey) as Promise<AxiosResponse<AppNotification[]>> | undefined;
            if (pending) return pending;
        }
        const request = api.get<AppNotification[]>('/notifications/me', withRequestOptions({
            params: {
                page: normalizedPage,
                size: normalizedSize,
                ...(typeParam ? { type: typeParam } : {}),
                ...(unreadOnlyParam ? { unreadOnly: true } : {}),
            },
        }, options))
            .then((response) => {
                const normalized = withArrayData(response);
                if (!options?.bypassCache) {
                    setTimedCacheEntry(notificationCache, cacheKey, { response: normalized, expiresAt: Date.now() + NOTIFICATION_CACHE_MS });
                }
                return normalized;
            })
            .finally(() => {
                if (useSharedRequest && notificationRequests.get(cacheKey) === request) notificationRequests.delete(cacheKey);
            });
        if (useSharedRequest) setBoundedMapEntry(notificationRequests, cacheKey, request);
        return request;
    },
    getSummary: (options?: ApiRequestOptions) =>
        api.get<NotificationSummaryResponse>('/notifications/me/summary', withRequestOptions({}, options)),
    clearRead: (options?: ApiRequestOptions) =>
        api.delete<{ deletedCount: number; message?: string }>('/notifications/me/read', withRequestOptions({}, options))
            .finally(() => clearNotificationCache()),
    getForUser: (userId: number, page = 1, size = 50, options?: ApiRequestOptions) => api.get<AppNotification[]>('/notifications', withRequestOptions({
        params: {
            userId: toPathId(userId),
            page: Number.isSafeInteger(page) && page > 0 ? page : 1,
            size: Number.isSafeInteger(size) && size > 0 ? Math.min(size, 100) : 50,
        },
    }, options)).then(withArrayData),
    getUnreadCount: (_userId = 0, force = false, options?: ApiRequestOptions) => {
        const cacheKey = `unread:${currentUserCacheKey()}`;
        const useSharedRequest = !force && !options?.bypassCache && !options?.signal;
        if (useSharedRequest) {
            const cached = notificationCache.get(cacheKey) as { expiresAt: number; response: AxiosResponse<{ count: number }> } | undefined;
            if (cached && cached.expiresAt > Date.now()) return Promise.resolve(cached.response);
            const pending = notificationRequests.get(cacheKey) as Promise<AxiosResponse<{ count: number }>> | undefined;
            if (pending) return pending;
        }
        const request = (options
            ? api.get<{ count: number }>('/notifications/me/unread-count', withRequestOptions({}, options))
            : api.get<{ count: number }>('/notifications/me/unread-count'))
            .then((response) => {
                const normalized = withCountData(response);
                if (!options?.bypassCache) {
                    setTimedCacheEntry(notificationCache, cacheKey, { response: normalized, expiresAt: Date.now() + NOTIFICATION_CACHE_MS });
                }
                return normalized;
            })
            .finally(() => {
                if (notificationRequests.get(cacheKey) === request) notificationRequests.delete(cacheKey);
            });
        if (useSharedRequest) setBoundedMapEntry(notificationRequests, cacheKey, request);
        return request;
    },
    getUnreadCountForUser: (userId: number, options?: ApiRequestOptions) => api.get<{ count: number }>('/notifications/unread-count', withRequestOptions({
        params: { userId: toPathId(userId) },
    }, options)).then(withCountData),
    markAsRead: (id: number, userId?: number, options?: ApiRequestOptions) => (options
        ? api.put(`/notifications/${toPathId(id)}/read`, null, withRequestOptions({}, options))
        : api.put(`/notifications/${toPathId(id)}/read`)).finally(() => clearNotificationCache(userId)),
    markAllAsRead: (options?: ApiRequestOptions) => (options
        ? api.put('/notifications/me/read-all', null, withRequestOptions({}, options))
        : api.put('/notifications/me/read-all')).finally(() => clearNotificationCache()),
    markAllAsReadForUser: (userId: number, options?: ApiRequestOptions) => (options
        ? api.put('/notifications/read-all', null, withRequestOptions({ params: { userId: toPathId(userId) } }, options))
        : api.put('/notifications/read-all', null, { params: { userId: toPathId(userId) } })).finally(() => clearNotificationCache(userId)),
    delete: (id: number, userId?: number, options?: ApiRequestOptions) => (options
        ? api.delete(`/notifications/${toPathId(id)}`, withRequestOptions({}, options))
        : api.delete(`/notifications/${toPathId(id)}`)).finally(() => clearNotificationCache(userId)),
};

export const petProfileApi = {
    getMine: (options?: ApiRequestOptions) => {
        const cacheKey = currentUserCacheKey();
        const canShare = !options?.bypassCache && !options?.signal;
        if (canShare) {
            const cached = petProfileCache.get(cacheKey);
            if (cached && cached.expiresAt > Date.now()) return Promise.resolve(cached.response);
            const pending = petProfileRequests.get(cacheKey);
            if (pending) return pending;
        }
        const request = api.get<PetProfile[]>('/pet-profiles', withRequestOptions({}, cacheLoaderOptions(options)))
            .then((response) => {
                const normalized = withArrayData(response);
                if (!options?.bypassCache) {
                    setTimedCacheEntry(petProfileCache, cacheKey, {
                        response: normalized,
                        expiresAt: Date.now() + PET_PROFILE_CACHE_MS,
                    });
                }
                return normalized;
            })
            .finally(() => {
                if (petProfileRequests.get(cacheKey) === request) petProfileRequests.delete(cacheKey);
            });
        if (canShare) setBoundedMapEntry(petProfileRequests, cacheKey, request);
        return withAbortSignal(request, options?.signal);
    },
    create: (payload: Partial<PetProfile>, options?: ApiRequestOptions) => (options
        ? api.post<PetProfile>('/pet-profiles', normalizePetProfilePayload(payload), withRequestOptions({}, options))
        : api.post<PetProfile>('/pet-profiles', normalizePetProfilePayload(payload))).finally(() => {
        clearPetProfileCache();
        clearPersonalizedRecommendationCache();
    }),
    update: (id: number, payload: Partial<PetProfile>, options?: ApiRequestOptions) => (options
        ? api.put<PetProfile>(`/pet-profiles/${toPathId(id)}`, normalizePetProfilePayload(payload), withRequestOptions({}, options))
        : api.put<PetProfile>(`/pet-profiles/${toPathId(id)}`, normalizePetProfilePayload(payload))).finally(() => {
        clearPetProfileCache();
        clearPersonalizedRecommendationCache();
    }),
    delete: (id: number, options?: ApiRequestOptions) => (options
        ? api.delete(`/pet-profiles/${toPathId(id)}`, withRequestOptions({}, options))
        : api.delete(`/pet-profiles/${toPathId(id)}`)).finally(() => {
        clearPetProfileCache();
        clearPersonalizedRecommendationCache();
    }),
    getRecommendations: (id: number, limit = 8, options?: ApiRequestOptions) => {
        const normalizedLimit = normalizeBoundedPositiveInt(limit, 8, 24);
        return api.get<ProductPublic[]>(
            `/pet-profiles/${toPathId(id)}/recommendations`,
            withRequestOptions({ params: { limit: normalizedLimit } }, options),
        ).then(withArrayData);
    },
};

export const petGalleryApi = {
    getAll: (force = false, options?: ApiRequestOptions, mineOnly = false) => {
        const hasToken = Boolean(getStoredItem('token'));
        const useMineOnly = Boolean(mineOnly && hasToken);
        const cacheKey = hasToken
            ? `photos:auth:${currentUserCacheKey()}${useMineOnly ? ':mine' : ''}`
            : 'photos:anon';
        const canShare = !force && !options?.bypassCache && !options?.signal;
        if (canShare) {
            const cached = petGalleryCache.get(cacheKey) as { expiresAt: number; response: AxiosResponse<PetGalleryPhotoPublic[]> } | undefined;
            if (cached && cached.expiresAt > Date.now()) {
                return Promise.resolve(cached.response);
            }
            const pending = petGalleryRequests.get(cacheKey) as Promise<AxiosResponse<PetGalleryPhotoPublic[]>> | undefined;
            if (pending) return pending;
        }
        const queryConfig = useMineOnly ? { params: { mineOnly: true } } : undefined;
        const request = api.get<PetGalleryPhotoPublic[]>('/pet-gallery', hasToken
            ? optionalAnonymousGetConfig(queryConfig, options)
            : anonymousGetConfig(queryConfig, options))
            .then((response) => {
                const normalized = withArrayData(response);
                if (!options?.bypassCache) {
                    setTimedCacheEntry(petGalleryCache, cacheKey, {
                        response: normalized,
                        expiresAt: Date.now() + PET_GALLERY_CACHE_MS,
                    });
                }
                return normalized;
            })
            .finally(() => {
                if (petGalleryRequests.get(cacheKey) === request) petGalleryRequests.delete(cacheKey);
            });
        if (canShare) setBoundedMapEntry(petGalleryRequests, cacheKey, request);
        return withAbortSignal(request, options?.signal);
    },
    getQuota: (force = false, options?: ApiRequestOptions) => {
        const cacheKey = `quota:${currentUserCacheKey()}`;
        const canShare = !force && !options?.bypassCache && !options?.signal;
        if (canShare) {
            const cached = petGalleryCache.get(cacheKey) as { expiresAt: number; response: AxiosResponse<PetGalleryQuota> } | undefined;
            if (cached && cached.expiresAt > Date.now()) {
                return Promise.resolve(cached.response);
            }
            const pending = petGalleryRequests.get(cacheKey) as Promise<AxiosResponse<PetGalleryQuota>> | undefined;
            if (pending) return pending;
        }
        const request = api.get<PetGalleryQuota>('/pet-gallery/quota', withRequestOptions({}, options))
            .then((response) => {
                if (!options?.bypassCache) {
                    setTimedCacheEntry(petGalleryCache, cacheKey, {
                        response,
                        expiresAt: Date.now() + PET_GALLERY_CACHE_MS,
                    });
                }
                return response;
            })
            .finally(() => {
                if (petGalleryRequests.get(cacheKey) === request) petGalleryRequests.delete(cacheKey);
            });
        if (canShare) setBoundedMapEntry(petGalleryRequests, cacheKey, request);
        return withAbortSignal(request, options?.signal);
    },
    like: (id: number, options?: ApiRequestOptions) => (options
        ? api.post<PetGalleryPhotoPublic>(`/pet-gallery/${toPathId(id)}/like`, null, withRequestOptions({}, options))
        : api.post<PetGalleryPhotoPublic>(`/pet-gallery/${toPathId(id)}/like`)).finally(clearPetGalleryCache),
    delete: (id: number, options?: ApiRequestOptions) => (options
        ? api.delete(`/pet-gallery/${toPathId(id)}`, withRequestOptions({}, options))
        : api.delete(`/pet-gallery/${toPathId(id)}`)).finally(clearPetGalleryCache),
    upload: (file: File, options?: ApiRequestOptions) => {
        const formData = new FormData();
        formData.append('file', file);
        return (options
            ? api.post<PetGalleryPhotoPublic>('/pet-gallery', formData, withRequestOptions({}, options))
            : api.post<PetGalleryPhotoPublic>('/pet-gallery', formData)).finally(clearPetGalleryCache);
    },
};

export const logisticsApi = {
    track: (trackingNumber: string, carrier?: string, orderId?: number, guestEmail?: string, orderNo?: string, options?: ApiRequestOptions) => {
        const normalizedTrackingNumber = normalizeTextParam(trackingNumber, 120);
        const normalizedCarrier = normalizeTextParam(carrier, 40) || undefined;
        const normalizedOrderId = normalizePositiveInt(orderId) || undefined;
        if (!normalizedTrackingNumber && !normalizedOrderId) {
            return Promise.reject(new Error('Tracking number or order id is required'));
        }
        const credentials = guestParams(guestEmail, orderNo);
        const params = {
            trackingNumber: normalizedTrackingNumber,
            carrier: normalizedCarrier,
            orderId: normalizedOrderId,
            ...credentials,
        };
        const accessCacheKey = credentials
            ? `guest:${credentials.guestEmail}:${credentials.orderNo}`
            : normalizedOrderId
                ? `auth:${currentUserCacheKey()}`
                : `auth:${currentUserCacheKey()}`;
        const cacheKey = [
            params.trackingNumber,
            params.carrier || '',
            params.orderId || '',
            accessCacheKey,
        ].join(':');
        const requestConfig = withRequestOptions({ params, allowAnonymousRetry: false } as AuthRetryConfig, cacheLoaderOptions(options));
        return cachedGet(logisticsTrackCache, logisticsTrackRequests, cacheKey, LOGISTICS_TRACK_CACHE_MS, () =>
            credentials
                ? api.post<LogisticsTrackResponse>('/logistics/track', params, guestRequestConfig(guestEmail, orderNo, withRequestOptions({}, cacheLoaderOptions(options))))
                : api.get<LogisticsTrackResponse>('/logistics/track', requestConfig), options);
    },
};


const buildSupportOrderContextBody = (orderContext?: { orderId?: number; orderNo?: string }) => {
    const orderId = normalizePositiveInt(orderContext?.orderId);
    const orderNo = normalizeOrderTrackingNumber(orderContext?.orderNo || '');
    return {
        ...(orderId ? { orderId } : {}),
        ...(orderNo ? { orderNo } : {}),
    };
};

export const supportApi = {
    createWebSocketTicket: (options?: ApiRequestOptions) => options
        ? api.post<SupportWebSocketTicket>('/support/websocket-ticket', null, withRequestOptions({}, options))
        : api.post<SupportWebSocketTicket>('/support/websocket-ticket'),
    getSession: (options?: ApiRequestOptions) => options
        ? api.get<SupportSessionCustomer>('/support/session', withRequestOptions({}, options))
        : api.get<SupportSessionCustomer>('/support/session'),
    createSession: (options?: ApiRequestOptions, orderContext?: { orderId?: number; orderNo?: string }) => {
        const contextBody = buildSupportOrderContextBody(orderContext);
        const body = Object.keys(contextBody).length > 0 ? contextBody : null;
        return options
            ? api.post<SupportSessionCustomer>('/support/session', body, withRequestOptions({}, options))
            : api.post<SupportSessionCustomer>('/support/session', body);
    },
    getSessions: (options?: SupportSessionQuery) =>
        api.get<SupportSessionCustomer[]>('/support/sessions', withRequestOptions({ params: normalizeSupportSessionParams(options) }, options)),
    getMessages: (sessionId: number, options?: SupportMessageQuery) =>
        api.get<SupportMessageCustomer[]>(`/support/sessions/${toPathId(sessionId)}/messages`, withRequestOptions({ params: normalizeSupportMessageParams(options) }, options)),
    sendMessage: (content: string, sessionId?: number, options?: ApiRequestOptions, orderContext?: { orderId?: number; orderNo?: string }) => {
        const body = {
            content: normalizeSupportMessageContent(content),
            sessionId: normalizePositiveInt(sessionId) || undefined,
            ...buildSupportOrderContextBody(orderContext),
        };
        return options
            ? api.post<{ message: SupportMessageCustomer; session: SupportSessionCustomer }>('/support/messages', body, withRequestOptions({}, options))
            : api.post<{ message: SupportMessageCustomer; session: SupportSessionCustomer }>('/support/messages', body);
    },
    markRead: (sessionId: number, options?: ApiRequestOptions) => options
        ? api.put(`/support/sessions/${toPathId(sessionId)}/read`, null, withRequestOptions({}, options))
        : api.put(`/support/sessions/${toPathId(sessionId)}/read`),
    closeSession: (sessionId: number, options?: ApiRequestOptions) => options
        ? api.put<SupportSessionCustomer>(`/support/sessions/${toPathId(sessionId)}/close`, null, withRequestOptions({}, options))
        : api.put<SupportSessionCustomer>(`/support/sessions/${toPathId(sessionId)}/close`),
    getUnreadCount: (options?: ApiRequestOptions) => options
        ? api.get<{ count: number }>('/support/unread-count', withRequestOptions({}, options))
        : api.get<{ count: number }>('/support/unread-count'),
    getGuestSession: (orderNo: string, email: string, options?: ApiRequestOptions) => api.post<SupportSessionCustomer>('/support/guest/session/lookup', {
        ...(guestParams(email, orderNo) || { orderNo: normalizeOrderTrackingNumber(orderNo) }),
    }, guestRequestConfig(email, orderNo, withRequestOptions({}, options))),
    createGuestSession: (orderNo: string, email: string, options?: ApiRequestOptions) => api.post<SupportSessionCustomer>('/support/guest/session', {
        ...(guestParams(email, orderNo) || { orderNo: normalizeOrderTrackingNumber(orderNo) }),
    }, guestRequestConfig(email, orderNo, withRequestOptions({}, options))),
    getGuestMessages: (sessionId: number, orderNo: string, email: string, options?: SupportMessageQuery) =>
        api.post<SupportMessageCustomer[]>(`/support/guest/sessions/${toPathId(sessionId)}/messages`, {
            ...(guestParams(email, orderNo) || { orderNo: normalizeOrderTrackingNumber(orderNo) }),
            ...normalizeSupportMessageParams(options),
        }, guestRequestConfig(email, orderNo, withRequestOptions({}, options))),
    sendGuestMessage: (content: string, orderNo: string, email: string, sessionId?: number, options?: ApiRequestOptions) =>
        api.post<{ message: SupportMessageCustomer; session: SupportSessionCustomer }>('/support/guest/messages', {
            content: normalizeSupportMessageContent(content),
            sessionId: normalizePositiveInt(sessionId) || undefined,
            ...(guestParams(email, orderNo) || { orderNo: normalizeOrderTrackingNumber(orderNo) }),
        }, guestRequestConfig(email, orderNo, withRequestOptions({}, options))),
    markGuestRead: (sessionId: number, orderNo: string, email: string, options?: ApiRequestOptions) => api.put(`/support/guest/sessions/${toPathId(sessionId)}/read`, {
        ...(guestParams(email, orderNo) || { orderNo: normalizeOrderTrackingNumber(orderNo) }),
    }, guestRequestConfig(email, orderNo, withRequestOptions({}, options))),
};

export const loyaltyApi = {
    getMyLoyalty: (options?: ApiRequestOptions) =>
        api.get<LoyaltySummary>('/loyalty/me', withRequestOptions({}, options)),
    getLedger: (
        params?: { page?: number; size?: number; eventType?: string },
        options?: ApiRequestOptions,
    ) => {
        const page = normalizeNonNegativeIntParam(params?.page, 0, 100_000);
        const size = normalizeBoundedPositiveInt(params?.size, 20, 100);
        const normalizedEventType = normalizeTextParam(params?.eventType, 40).toUpperCase();
        const eventType = normalizedEventType && normalizedEventType !== 'ALL' ? normalizedEventType : undefined;
        return api.get<LoyaltyLedgerPage>('/loyalty/me/ledger', withRequestOptions({
            params: {
                page,
                size,
                ...(eventType ? { eventType } : {}),
            },
        }, options));
    },
    redeemReward: (rewardCode: string, options?: ApiRequestOptions & { idempotencyKey?: string }) => {
        const normalizedCode = normalizeTextParam(rewardCode, 64).toUpperCase();
        if (!normalizedCode) {
            return Promise.reject(new Error('Reward code is required'));
        }
        const normalizedIdempotencyKey = normalizeTextParam(options?.idempotencyKey, 80);
        const body = normalizedIdempotencyKey
            ? { rewardCode: normalizedCode, idempotencyKey: normalizedIdempotencyKey }
            : { rewardCode: normalizedCode };
        const requestConfig = normalizedIdempotencyKey
            ? withRequestOptions({ headers: { 'Idempotency-Key': normalizedIdempotencyKey } }, options)
            : withRequestOptions({}, options);
        return api.post<LoyaltyRedeemResponse>(
            '/loyalty/me/redeem',
            body,
            requestConfig,
        ).finally(clearCouponCache);
    },
};
