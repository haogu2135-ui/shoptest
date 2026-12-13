package com.example.shop.service.impl;

import com.example.shop.dto.AdminProductBatchStockRequest;
import com.example.shop.dto.AdminProductBatchStockResponse;
import com.example.shop.dto.BoughtTogetherProductResponse;
import com.example.shop.dto.PetProfileResponse;
import com.example.shop.dto.ProductFacetsResponse;
import com.example.shop.dto.ProductImportResult;
import com.example.shop.dto.ProductInventorySummaryResponse;
import com.example.shop.dto.ProductListQuery;
import com.example.shop.dto.SearchSuggestResponse;
import com.example.shop.dto.SearchTrendingResponse;
import com.example.shop.entity.Category;
import com.example.shop.entity.PetProfile;
import com.example.shop.entity.Product;
import com.example.shop.repository.CategoryRepository;
import com.example.shop.repository.OrderItemRepository;
import com.example.shop.repository.PetProfileMapper;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.ReviewRepository;
import com.example.shop.service.InventoryStockLedgerService;
import com.example.shop.service.ProductService;
import com.example.shop.service.RuntimeConfigService;
import com.example.shop.service.StockAlertService;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import com.example.shop.util.CsvUtils;
import com.example.shop.util.ImageUrlValidator;
import com.example.shop.util.ProductStatusUtils;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.context.i18n.LocaleContextHolder;
import org.springframework.transaction.NoTransactionException;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.interceptor.TransactionAspectSupport;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.multipart.MultipartFile;

import javax.persistence.criteria.CriteriaBuilder;
import javax.persistence.criteria.CriteriaQuery;
import javax.persistence.criteria.Expression;
import javax.persistence.criteria.Order;
import javax.persistence.criteria.Predicate;
import javax.persistence.criteria.Root;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.PushbackInputStream;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.URI;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.Normalizer;
import java.time.LocalDateTime;
import java.time.LocalDate;
import java.time.Period;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.LinkedList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

@Service
@Slf4j
public class ProductServiceImpl implements ProductService {
    private static final int MAX_IMPORT_IMAGE_URL_LENGTH = 2000;
    private static final int MAX_IMPORT_MONEY_SCALE = 2;
    private static final BigDecimal MAX_IMPORT_MONEY_AMOUNT = new BigDecimal("99999999.99");
    private static final BigDecimal ZERO_REVIEW_STAT = BigDecimal.ZERO.setScale(1);
    private static final int DEFAULT_FEATURED_PRODUCT_LIMIT = 12;
    private static final int MAX_FEATURED_PRODUCT_LIMIT = 36;
    private static final int DEFAULT_FBT_LIMIT = 4;
    private static final int MAX_FBT_LIMIT = 8;
    private static final String FBT_SOURCE_CO_PURCHASE = "CO_PURCHASE";
    private static final String FBT_SOURCE_CATEGORY_FALLBACK = "CATEGORY_FALLBACK";
    private static final List<String> CO_PURCHASE_PAID_STATUSES = List.of(
            "PENDING_SHIPMENT",
            "SHIPPED",
            "COMPLETED"
    );
    private static final int HARD_PUBLIC_PRODUCT_PAGE_SIZE_LIMIT = 100;
    private static final int HARD_ADMIN_PRODUCT_PAGE_SIZE_LIMIT = 500;
    private static final int HARD_ADMIN_INVENTORY_EXPORT_LIMIT = 50_000;
    private static final int HARD_ADMIN_BATCH_STOCK_LIMIT = 1_000;
    private static final int DEFAULT_ADMIN_BATCH_UPDATE_LIMIT = 100;
    private static final BigDecimal MIN_BATCH_UPDATE_PRICE = new BigDecimal("0.01");
    private static final BigDecimal MIN_BATCH_PERCENT_DELTA = new BigDecimal("-99.99");
    private static final BigDecimal MAX_BATCH_PERCENT_DELTA = new BigDecimal("1000");
    private static final Set<String> BATCH_STOCK_MODES = Set.of("SET", "INCREASE", "DECREASE");
    private static final Set<String> BATCH_UPDATE_MODES = Set.of(
            "SET_PRICE", "PRICE_PERCENT_DELTA", "SET_ORIGINAL_PRICE", "SET_CATEGORY", "SET_FEATURED", "SET_STATUS"
    );
    private static final Pattern DIACRITIC_MARKS_PATTERN = Pattern.compile("\\p{M}+");
    private static final Set<String> SEARCH_STOP_WORDS = Set.of(
            "para", "de", "con", "el", "la", "los", "las", "un", "una", "en", "y", "的"
    );
    private static final Set<String> CJK_SYNONYM_EXACT_KEYS = Set.of(
            "狗粮", "猫粮", "零食", "玩具", "床", "窝", "牵引绳", "项圈", "猫砂", "狗", "犬", "猫", "洗护", "碗", "宠物"
    );
    private static final List<String> CJK_PET_PREFIXES = List.of("宠物", "狗", "犬", "猫");
    private static final Set<String> INVENTORY_LEVELS = Set.of("out", "critical", "low", "healthy");
    private static final int HARD_LEGACY_PRODUCT_LIST_LIMIT = 500;
    private static final int HARD_FACET_SCAN_LIMIT = 1_000;
    private static final int MAX_FACET_VALUES_PER_GROUP = 20;
    private static final BigDecimal FACET_RATING_FOUR = new BigDecimal("4.0");
    private static final BigDecimal FACET_RATING_THREE = new BigDecimal("3.0");
    private static final Pattern FACET_VALUE_SPLIT_PATTERN = Pattern.compile("\\s*[,/;\\u3001]+\\s*");
    private static final int HARD_PRODUCT_IMPORT_CATEGORY_PAGE_SIZE = 1_000;
    private static final int MAX_CATEGORY_TREE_DEPTH = 10;
    private static final int HARD_PRODUCT_IMPORT_VARIANT_SCAN_ROWS = 5_000;
    private static final String SMART_DEVICES_COLLECTION = "smart-devices";
    private static final Pattern HTML_COMMENT_PATTERN = Pattern.compile("(?is)<!--.*?-->");
    private static final Pattern HTML_BLOCK_PATTERN = Pattern.compile("(?is)<(script|style|iframe|object|embed|svg|math)\\b[^>]*>.*?</\\1\\s*>");
    private static final Pattern HTML_TAG_PATTERN = Pattern.compile("(?is)<[^>]+>");
    private static final Set<Long> SMART_DEVICE_COLLECTION_CATEGORY_IDS = Set.of(10L, 11L);
    private static final List<String> SMART_DEVICE_COLLECTION_TERMS = List.of(
            "smart", "automatic", "feeder", "feeders", "fountain", "waterer", "waterers",
            "camera", "tracker", "sensor", "device", "connected"
    );
    private static final List<String> PET_SIZE_SPEC_KEYS = List.of(
            "pet size", "petsize", "pet_size", "size", "options.size", "options.pet size", "options.petsize"
    );
    private static final List<String> MATERIAL_SPEC_KEYS = List.of(
            "material", "materials", "options.material"
    );
    private static final List<String> COLOR_SPEC_KEYS = List.of(
            "color", "colour", "options.color", "options.colour"
    );
    private static final List<String> PET_TYPE_SPEC_KEYS = List.of(
            "pet type", "pettype", "pet_type", "species", "pet", "suitable for", "for", "animal"
    );
    private static final List<String> LIFE_STAGE_SPEC_KEYS = List.of(
            "life stage", "lifestage", "life_stage", "stage", "age", "age group"
    );
    private static final List<String> DOG_TERMS = List.of(
            "dog", "dogs", "puppy", "puppies", "canine", "perro"
    );
    private static final List<String> CAT_TERMS = List.of(
            "cat", "cats", "kitten", "kittens", "feline", "gato"
    );
    private static final List<String> SMALL_PET_TERMS = List.of(
            "small pet", "small pets", "small animal", "small-pet", "hamster", "rabbit", "bunny", "guinea pig"
    );
    private static final List<String> JUNIOR_TERMS = List.of(
            "junior", "puppy", "puppies", "kitten", "kittens", "starter", "growth", "all life stages"
    );
    private static final List<String> ADULT_TERMS = List.of(
            "adult", "adults", "all life stages"
    );
    private static final List<String> SENIOR_TERMS = List.of(
            "senior", "seniors", "aging", "elderly", "mature", "orthopedic", "all life stages"
    );
    private static final int LEGACY_IMPORT_COLUMN_COUNT = 24;
    private static final char LIKE_ESCAPE_CHAR = '!';
    private static final Set<String> REQUIRED_IMPORT_HEADERS = Set.of("name", "price", "stock", "categoryid");
    private static final Set<String> SUPPORTED_IMPORT_HEADERS = Set.of(
            "id", "name", "description", "price", "stock", "categoryid", "categoryname", "imageurl",
            "isfeatured", "brand", "originalprice", "discount", "limitedtimeprice", "limitedtimestartat",
            "limitedtimeendat", "tag", "images", "specifications", "detailcontent", "warranty",
            "shipping", "status", "freeshipping", "freeshippingthreshold", "bestsellerrank", "variants"
    );
    private static final List<String> FULL_IMPORT_UPDATE_FIELDS = List.of(
            "name", "description", "price", "stock", "categoryId", "imageUrl", "isFeatured",
            "brand", "originalPrice", "discount", "limitedTimePrice", "limitedTimeStartAt",
            "limitedTimeEndAt", "tag", "status", "images", "specifications", "detailContent",
            "variants", "warranty", "shipping", "freeShipping", "freeShippingThreshold", "bestSellerRank"
    );
    private static final Map<String, String> IMPORT_HEADER_UPDATE_FIELDS = Map.ofEntries(
            Map.entry("name", "name"),
            Map.entry("description", "description"),
            Map.entry("price", "price"),
            Map.entry("stock", "stock"),
            Map.entry("categoryid", "categoryId"),
            Map.entry("categoryname", "categoryId"),
            Map.entry("imageurl", "imageUrl"),
            Map.entry("isfeatured", "isFeatured"),
            Map.entry("brand", "brand"),
            Map.entry("originalprice", "originalPrice"),
            Map.entry("discount", "discount"),
            Map.entry("limitedtimeprice", "limitedTimePrice"),
            Map.entry("limitedtimestartat", "limitedTimeStartAt"),
            Map.entry("limitedtimeendat", "limitedTimeEndAt"),
            Map.entry("tag", "tag"),
            Map.entry("status", "status"),
            Map.entry("images", "images"),
            Map.entry("specifications", "specifications"),
            Map.entry("detailcontent", "detailContent"),
            Map.entry("variants", "variants"),
            Map.entry("warranty", "warranty"),
            Map.entry("shipping", "shipping"),
            Map.entry("freeshipping", "freeShipping"),
            Map.entry("freeshippingthreshold", "freeShippingThreshold"),
            Map.entry("bestsellerrank", "bestSellerRank")
    );
    private static final Map<String, String> IMPORT_HEADER_DISPLAY_NAMES = Map.ofEntries(
            Map.entry("categoryid", "categoryId"),
            Map.entry("categoryname", "categoryName"),
            Map.entry("imageurl", "imageUrl"),
            Map.entry("isfeatured", "isFeatured"),
            Map.entry("originalprice", "originalPrice"),
            Map.entry("limitedtimeprice", "limitedTimePrice"),
            Map.entry("limitedtimestartat", "limitedTimeStartAt"),
            Map.entry("limitedtimeendat", "limitedTimeEndAt"),
            Map.entry("detailcontent", "detailContent"),
            Map.entry("freeshipping", "freeShipping"),
            Map.entry("freeshippingthreshold", "freeShippingThreshold"),
            Map.entry("bestsellerrank", "bestSellerRank")
    );
    private static final Map<String, String> IMPORT_HEADER_ALIASES = Map.ofEntries(
            Map.entry("title", "name"),
            Map.entry("productname", "name"),
            Map.entry("producttitle", "name"),
            Map.entry("body", "description"),
            Map.entry("bodyhtml", "description"),
            Map.entry("productdescription", "description"),
            Map.entry("saleprice", "price"),
            Map.entry("sellingprice", "price"),
            Map.entry("inventory", "stock"),
            Map.entry("inventoryquantity", "stock"),
            Map.entry("quantity", "stock"),
            Map.entry("qty", "stock"),
            Map.entry("category", "categoryname"),
            Map.entry("categorypath", "categoryname"),
            Map.entry("collection", "categoryname"),
            Map.entry("collectionid", "categoryid"),
            Map.entry("mainimage", "imageurl"),
            Map.entry("image", "imageurl"),
            Map.entry("imageurl", "imageurl"),
            Map.entry("featured", "isfeatured"),
            Map.entry("compareatprice", "originalprice"),
            Map.entry("compareprice", "originalprice"),
            Map.entry("msrp", "originalprice"),
            Map.entry("limitedprice", "limitedtimeprice"),
            Map.entry("limitedstart", "limitedtimestartat"),
            Map.entry("limitedend", "limitedtimeendat"),
            Map.entry("detail", "detailcontent"),
            Map.entry("details", "detailcontent"),
            Map.entry("richdetail", "detailcontent"),
            Map.entry("freeshippingmin", "freeshippingthreshold"),
            Map.entry("shippingthreshold", "freeshippingthreshold"),
            Map.entry("bestseller", "bestsellerrank"),
            Map.entry("bestsellerrank", "bestsellerrank"),
            Map.entry("options", "variants")
    );
    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();

    @Autowired
    private ProductRepository productRepository;

    @Autowired
    private CategoryRepository categoryRepository;

    @Autowired(required = false)
    private ReviewRepository reviewRepository;

    @Autowired(required = false)
    private StockAlertService stockAlertService;

    @Autowired(required = false)
    private InventoryStockLedgerService inventoryStockLedgerService;

    @Autowired(required = false)
    private OrderItemRepository orderItemRepository;

    @Autowired
    private PetProfileMapper petProfileMapper;
    @Autowired
    private RuntimeConfigService runtimeConfig;

    @Autowired(required = false)
    private CacheManager cacheManager;

    private final ConcurrentMap<String, ProductSearchCacheEntry> productSearchCache = new ConcurrentHashMap<>();
    private final Object productSearchCacheLock = new Object();
    private final AtomicLong productSearchCacheEpoch = new AtomicLong(0L);
    private final ConcurrentMap<String, CompletableFuture<List<Product>>> inFlightProductLoads = new ConcurrentHashMap<>();
    private final ConcurrentMap<String, CompletableFuture<Page<Product>>> inFlightProductPageLoads = new ConcurrentHashMap<>();
    private final ConcurrentMap<String, CompletableFuture<ProductFacetsResponse>> inFlightProductFacetLoads = new ConcurrentHashMap<>();
    private final ConcurrentMap<String, CompletableFuture<SearchTrendingResponse>> inFlightTrendingLoads = new ConcurrentHashMap<>();
    private final ConcurrentMap<String, CompletableFuture<List<BoughtTogetherProductResponse>>> inFlightFbtLoads = new ConcurrentHashMap<>();

    @Override
    public List<Product> findAll() {
        int limit = legacyProductListLimit("product.legacy-list-max-rows", 500, HARD_LEGACY_PRODUCT_LIST_LIMIT);
        return getCachedProducts("all:limit=" + limit, () -> enrichReviewStats(productRepository
                .findAll(PageRequest.of(0, limit, Sort.by(Sort.Direction.DESC, "id")))
                .getContent()));
    }

    @Override
    public List<Product> findPublicProducts() {
        ProductListQuery query = new ProductListQuery();
        query.setPage(0);
        query.setSize(legacyProductListLimit(
                "product.public-legacy-list-max-rows",
                runtimeConfig.getInt("product.public-default-page-size", 20),
                HARD_PUBLIC_PRODUCT_PAGE_SIZE_LIMIT));
        query.setSort("id,asc");
        return findPublicProducts(query);
    }

    @Override
    public List<Product> findPublicProducts(ProductListQuery query) {
        ProductListQuery normalizedQuery = query == null ? new ProductListQuery() : query;
        String normalizedKeyword = normalizeSearchText(normalizedQuery.getKeyword());
        String cacheKey = productListCacheKey(normalizedQuery, normalizedKeyword);
        return getCachedProducts(cacheKey, () -> findPublicProductsUncached(normalizedQuery, normalizedKeyword));
    }

    private List<Product> findPublicProductsUncached(ProductListQuery query, String normalizedKeyword) {
        return findPublicProductPageUncached(query, normalizedKeyword).getContent();
    }

    @Override
    public Page<Product> findPublicProductPage(ProductListQuery query) {
        ProductListQuery normalizedQuery = query == null ? new ProductListQuery() : query;
        String normalizedKeyword = normalizeSearchText(normalizedQuery.getKeyword());
        String cacheKey = productPageCacheKey(normalizedQuery, normalizedKeyword);
        return getCachedProductPage(cacheKey, () -> findPublicProductPageUncached(normalizedQuery, normalizedKeyword));
    }

    @Override
    public ProductFacetsResponse getPublicProductFacets(ProductListQuery query) {
        ProductListQuery normalizedQuery = query == null ? new ProductListQuery() : query;
        String normalizedKeyword = normalizeSearchText(normalizedQuery.getKeyword());
        String cacheKey = productFacetsCacheKey(normalizedQuery, normalizedKeyword);
        return getCachedProductFacets(cacheKey, () -> computePublicProductFacets(normalizedQuery, normalizedKeyword));
    }

    private ProductFacetsResponse computePublicProductFacets(ProductListQuery normalizedQuery, String normalizedKeyword) {
        BigDecimal minPrice = normalizeMinPrice(normalizedQuery.getMinPrice());
        BigDecimal maxPrice = normalizeMaxPrice(normalizedQuery.getMaxPrice());
        if (minPrice != null && maxPrice != null && minPrice.compareTo(maxPrice) > 0) {
            return ProductFacetsResponse.empty();
        }
        Set<Long> categoryIds = selectedCategoryIds(normalizedQuery);
        KeywordSearchScope keywordSearchScope = resolveKeywordSearchScope(normalizedKeyword);
        String normalizedStatus = normalizePublicStatusFilter(normalizedQuery.getStatus());
        String normalizedCollection = normalizePublicCollection(normalizedQuery.getCollection());
        Set<Long> collectionCategoryIds = smartDeviceCollectionCategoryIds(normalizedCollection);
        ProductListQuery facetQuery = copyFilterQueryWithoutSort(normalizedQuery);
        Page<Product> matchedPage = productRepository.findAll(publicProductSpecification(
                facetQuery,
                keywordSearchScope,
                categoryIds,
                normalizedCollection,
                collectionCategoryIds,
                minPrice,
                maxPrice,
                normalizedStatus), PageRequest.of(0, HARD_FACET_SCAN_LIMIT, Sort.by(Sort.Direction.ASC, "id")));
        List<Product> products = matchedPage == null ? List.of() : matchedPage.getContent();
        long totalMatching = matchedPage == null ? 0L : matchedPage.getTotalElements();
        if (products.isEmpty()) {
            return new ProductFacetsResponse(
                    totalMatching,
                    null,
                    null,
                    0L,
                    0L,
                    List.of(),
                    List.of(),
                    List.of(),
                    List.of(),
                    ProductFacetsResponse.defaultRatingThresholds());
        }

        BigDecimal observedMinPrice = null;
        BigDecimal observedMaxPrice = null;
        long inStockCount = 0L;
        long discountCount = 0L;
        long rating4Plus = 0L;
        long rating3Plus = 0L;
        Map<String, FacetBucket> brandBuckets = new LinkedHashMap<>();
        Map<String, FacetBucket> petSizeBuckets = new LinkedHashMap<>();
        Map<String, FacetBucket> materialBuckets = new LinkedHashMap<>();
        Map<String, FacetBucket> colorBuckets = new LinkedHashMap<>();
        Map<String, FacetBucket> petTypeBuckets = new LinkedHashMap<>();
        Map<String, FacetBucket> lifeStageBuckets = new LinkedHashMap<>();
        Map<Long, Category> categoryLookup = loadCategoryLookupForProducts(products);

        for (Product product : products) {
            if (product == null) {
                continue;
            }
            BigDecimal effectivePrice = effectivePrice(product);
            if (effectivePrice != null && effectivePrice.compareTo(BigDecimal.ZERO) > 0) {
                if (observedMinPrice == null || effectivePrice.compareTo(observedMinPrice) < 0) {
                    observedMinPrice = effectivePrice;
                }
                if (observedMaxPrice == null || effectivePrice.compareTo(observedMaxPrice) > 0) {
                    observedMaxPrice = effectivePrice;
                }
            }
            if (product.getStock() != null && product.getStock() > 0) {
                inStockCount++;
            }
            if (hasActiveDiscount(product)) {
                discountCount++;
            }
            BigDecimal rating = product.getAverageRating() == null ? BigDecimal.ZERO : product.getAverageRating();
            if (rating.compareTo(FACET_RATING_FOUR) >= 0) {
                rating4Plus++;
            }
            if (rating.compareTo(FACET_RATING_THREE) >= 0) {
                rating3Plus++;
            }
            if (product.getBrand() != null && !product.getBrand().isBlank()) {
                addFacetBucket(brandBuckets, product.getBrand().trim());
            }
            Map<String, String> specs = product.getSpecificationsMap();
            if (specs != null && !specs.isEmpty()) {
                for (String value : extractFacetSpecValues(specs, PET_SIZE_SPEC_KEYS)) {
                    addFacetBucket(petSizeBuckets, value);
                }
                for (String value : extractFacetSpecValues(specs, MATERIAL_SPEC_KEYS)) {
                    addFacetBucket(materialBuckets, value);
                }
                for (String value : extractFacetSpecValues(specs, COLOR_SPEC_KEYS)) {
                    addFacetBucket(colorBuckets, value);
                }
            }
            String haystack = searchableText(product, categoryLookup);
            for (String petType : extractProductPetTypes(specs, haystack)) {
                addFacetBucket(petTypeBuckets, petType);
            }
            for (String lifeStage : extractProductLifeStages(specs, haystack)) {
                addFacetBucket(lifeStageBuckets, lifeStage);
            }
        }

        Map<String, Long> ratingThresholds = new LinkedHashMap<>();
        ratingThresholds.put("4", rating4Plus);
        ratingThresholds.put("3", rating3Plus);

        return new ProductFacetsResponse(
                totalMatching,
                observedMinPrice,
                observedMaxPrice,
                inStockCount,
                discountCount,
                toBrandFacetItems(brandBuckets),
                toValueFacetItems(petSizeBuckets),
                toValueFacetItems(materialBuckets),
                toValueFacetItems(colorBuckets),
                ratingThresholds,
                toValueFacetItems(petTypeBuckets),
                toValueFacetItems(lifeStageBuckets));
    }

    private Page<Product> findPublicProductPageUncached(ProductListQuery normalizedQuery, String normalizedKeyword) {
        int normalizedPage = normalizeProductPage(normalizedQuery.getPage());
        int normalizedSize = normalizeProductPageSize(normalizedQuery.getSize());
        BigDecimal minPrice = normalizeMinPrice(normalizedQuery.getMinPrice());
        BigDecimal maxPrice = normalizeMaxPrice(normalizedQuery.getMaxPrice());
        if (minPrice != null && maxPrice != null && minPrice.compareTo(maxPrice) > 0) {
            return new PageImpl<>(List.of(), PageRequest.of(normalizedPage, normalizedSize), 0);
        }
        Set<Long> categoryIds = selectedCategoryIds(normalizedQuery);
        KeywordSearchScope keywordSearchScope = resolveKeywordSearchScope(normalizedKeyword);
        String normalizedStatus = normalizePublicStatusFilter(normalizedQuery.getStatus());
        String normalizedCollection = normalizePublicCollection(normalizedQuery.getCollection());
        Set<Long> collectionCategoryIds = smartDeviceCollectionCategoryIds(normalizedCollection);
        PageRequest pageRequest = PageRequest.of(normalizedPage, normalizedSize, productPageSort(normalizedQuery.getSort()));
        Page<Product> page = productRepository.findAll(publicProductSpecification(
                normalizedQuery,
                keywordSearchScope,
                categoryIds,
                normalizedCollection,
                collectionCategoryIds,
                minPrice,
                maxPrice,
                normalizedStatus), pageRequest);
        return new PageImpl<>(enrichReviewStats(page.getContent()), page.getPageable(), page.getTotalElements());
    }

    private ProductListQuery copyFilterQueryWithoutSort(ProductListQuery source) {
        ProductListQuery copy = new ProductListQuery();
        copy.setKeyword(source.getKeyword());
        copy.setCategoryId(source.getCategoryId());
        copy.setIncludeChildren(source.getIncludeChildren());
        copy.setDiscount(source.getDiscount());
        copy.setFeatured(source.getFeatured());
        copy.setBrand(source.getBrand());
        copy.setInStockOnly(source.getInStockOnly());
        copy.setMinRating(source.getMinRating());
        copy.setMinPrice(source.getMinPrice());
        copy.setMaxPrice(source.getMaxPrice());
        copy.setPetSizes(source.getPetSizes());
        copy.setMaterials(source.getMaterials());
        copy.setColors(source.getColors());
        copy.setPetType(source.getPetType());
        copy.setLifeStage(source.getLifeStage());
        copy.setCollection(source.getCollection());
        copy.setStatus(source.getStatus());
        copy.setLevel(source.getLevel());
        return copy;
    }

    private Specification<Product> publicProductSpecification(ProductListQuery query,
                                                              KeywordSearchScope keywordSearchScope,
                                                              Set<Long> categoryIds,
                                                              String normalizedCollection,
                                                              Set<Long> collectionCategoryIds,
                                                              BigDecimal minPrice,
                                                              BigDecimal maxPrice,
                                                              String normalizedStatus) {
        return (root, criteriaQuery, criteriaBuilder) -> {
            List<Predicate> predicates = new ArrayList<>();
            predicates.add(criteriaBuilder.or(
                    criteriaBuilder.isNull(root.get("status")),
                    criteriaBuilder.equal(criteriaBuilder.upper(root.get("status")), "ACTIVE")));
            predicates.add(criteriaBuilder.isNotNull(root.get("name")));
            predicates.add(criteriaBuilder.notEqual(root.get("name"), ""));
            predicates.add(criteriaBuilder.isNotNull(root.get("price")));
            predicates.add(criteriaBuilder.greaterThan(root.get("price"), BigDecimal.ZERO));
            predicates.add(criteriaBuilder.isNotNull(root.get("categoryId")));
            predicates.add(criteriaBuilder.greaterThan(root.get("categoryId"), 0L));
            if (normalizedStatus != null && !"ACTIVE".equals(normalizedStatus)) {
                predicates.add(criteriaBuilder.disjunction());
            }
            if (categoryIds != null && !categoryIds.isEmpty()) {
                predicates.add(root.get("categoryId").in(categoryIds));
            }
            addCollectionPredicates(predicates, criteriaBuilder, root, normalizedCollection, collectionCategoryIds);
            if (query.getFeatured() != null) {
                predicates.add(criteriaBuilder.equal(root.get("isFeatured"), query.getFeatured()));
            }
            if (Boolean.TRUE.equals(query.getDiscount())) {
                predicates.add(activeDiscountPredicate(criteriaBuilder, root));
            }
            if (query.getBrand() != null && !query.getBrand().isBlank()) {
                predicates.add(criteriaBuilder.equal(
                        criteriaBuilder.lower(criteriaBuilder.trim(criteriaBuilder.coalesce(root.<String>get("brand"), ""))),
                        query.getBrand().trim().toLowerCase(Locale.ROOT)));
            }
            if (Boolean.TRUE.equals(query.getInStockOnly())) {
                predicates.add(criteriaBuilder.and(
                        criteriaBuilder.isNotNull(root.get("stock")),
                        criteriaBuilder.greaterThan(root.<Integer>get("stock"), 0)));
            }
            if (query.getMinRating() != null && query.getMinRating().compareTo(BigDecimal.ZERO) > 0) {
                Expression<BigDecimal> averageRating = criteriaBuilder.coalesce(root.<BigDecimal>get("averageRating"), BigDecimal.ZERO);
                predicates.add(criteriaBuilder.greaterThanOrEqualTo(averageRating, query.getMinRating()));
            }
            Expression<BigDecimal> effectivePrice = effectivePriceExpression(criteriaBuilder, root);
            if (minPrice != null) {
                predicates.add(criteriaBuilder.greaterThanOrEqualTo(effectivePrice, minPrice));
            }
            if (maxPrice != null) {
                predicates.add(criteriaBuilder.lessThanOrEqualTo(effectivePrice, maxPrice));
            }
            addSpecificationRefinementPredicates(predicates, criteriaBuilder, root.get("specifications"), query.getPetSizes(), PET_SIZE_SPEC_KEYS);
            addSpecificationRefinementPredicates(predicates, criteriaBuilder, root.get("specifications"), query.getMaterials(), MATERIAL_SPEC_KEYS);
            addColorPredicates(predicates, criteriaBuilder, root.get("name"), root.get("specifications"), query.getColors());
            addPetTypePredicates(predicates, criteriaBuilder, root, query.getPetType());
            addLifeStagePredicates(predicates, criteriaBuilder, root, query.getLifeStage());
            if (keywordSearchScope != null && !keywordSearchScope.isEmpty()) {
                predicates.add(publicKeywordPredicate(criteriaBuilder, root, keywordSearchScope));
            }
            applyProductPageRanking(criteriaQuery, criteriaBuilder, root, query.getSort());
            return criteriaBuilder.and(predicates.toArray(new Predicate[0]));
        };
    }

    private void applyProductPageRanking(CriteriaQuery<?> criteriaQuery,
                                         CriteriaBuilder criteriaBuilder,
                                         Root<Product> root,
                                         String sort) {
        SortSpec sortSpec = parseProductSort(sort);
        if (!sortSpec.requiresCriteriaRanking() || isCountQuery(criteriaQuery)) {
            return;
        }
        List<Order> orders = new ArrayList<>();
        if ("price".equals(sortSpec.field)) {
            Expression<BigDecimal> effectivePrice = effectivePriceExpression(criteriaBuilder, root);
            orders.add(sortSpec.descending ? criteriaBuilder.desc(effectivePrice) : criteriaBuilder.asc(effectivePrice));
            orders.add(criteriaBuilder.asc(root.<Long>get("id")));
            criteriaQuery.orderBy(orders);
            return;
        }
        if ("positiverate".equals(sortSpec.field)) {
            Expression<BigDecimal> positiveRate = criteriaBuilder.coalesce(root.<BigDecimal>get("positiveRate"), BigDecimal.ZERO);
            Expression<BigDecimal> averageRating = criteriaBuilder.coalesce(root.<BigDecimal>get("averageRating"), BigDecimal.ZERO);
            Expression<Integer> reviewCount = criteriaBuilder.coalesce(root.<Integer>get("reviewCount"), 0);
            orders.add(sortSpec.descending ? criteriaBuilder.desc(positiveRate) : criteriaBuilder.asc(positiveRate));
            orders.add(sortSpec.descending ? criteriaBuilder.desc(averageRating) : criteriaBuilder.asc(averageRating));
            orders.add(sortSpec.descending ? criteriaBuilder.desc(reviewCount) : criteriaBuilder.asc(reviewCount));
            orders.add(criteriaBuilder.asc(root.<Long>get("id")));
            criteriaQuery.orderBy(orders);
            return;
        }
        if ("rating".equals(sortSpec.field) || "averagerating".equals(sortSpec.field)) {
            Expression<BigDecimal> averageRating = criteriaBuilder.coalesce(root.<BigDecimal>get("averageRating"), BigDecimal.ZERO);
            Expression<Integer> reviewCount = criteriaBuilder.coalesce(root.<Integer>get("reviewCount"), 0);
            orders.add(sortSpec.descending ? criteriaBuilder.desc(averageRating) : criteriaBuilder.asc(averageRating));
            orders.add(sortSpec.descending ? criteriaBuilder.desc(reviewCount) : criteriaBuilder.asc(reviewCount));
            orders.add(criteriaBuilder.asc(root.<Long>get("id")));
            criteriaQuery.orderBy(orders);
            return;
        }
        if ("reviews".equals(sortSpec.field) || "reviewcount".equals(sortSpec.field)) {
            Expression<Integer> reviewCount = criteriaBuilder.coalesce(root.<Integer>get("reviewCount"), 0);
            Expression<BigDecimal> averageRating = criteriaBuilder.coalesce(root.<BigDecimal>get("averageRating"), BigDecimal.ZERO);
            orders.add(sortSpec.descending ? criteriaBuilder.desc(reviewCount) : criteriaBuilder.asc(reviewCount));
            orders.add(sortSpec.descending ? criteriaBuilder.desc(averageRating) : criteriaBuilder.asc(averageRating));
            orders.add(criteriaBuilder.asc(root.<Long>get("id")));
            criteriaQuery.orderBy(orders);
            return;
        }
        Expression<Integer> sellableRank = sellableRank(criteriaBuilder, root);
        Expression<Integer> quickAddRank = quickAddRank(criteriaBuilder, root);
        Expression<Integer> featuredRank = booleanRank(criteriaBuilder, root, "isFeatured");
        Expression<Integer> activeDiscountRank = activeDiscountRank(criteriaBuilder, root);
        Expression<Integer> freeShippingRank = booleanRank(criteriaBuilder, root, "freeShipping");
        Expression<Integer> lowStockRank = lowStockRank(criteriaBuilder, root);
        Expression<Integer> discountValue = criteriaBuilder.coalesce(root.<Integer>get("discount"), 0);
        Expression<BigDecimal> savingsValue = savingsValue(criteriaBuilder, root);

        if ("quickadd".equals(sortSpec.field)) {
            orders.add(criteriaBuilder.desc(quickAddRank));
            addConversionRanking(orders, criteriaBuilder, root, sellableRank, featuredRank, activeDiscountRank,
                    discountValue, freeShippingRank, savingsValue);
        } else if ("bestvalue".equals(sortSpec.field)) {
            orders.add(criteriaBuilder.desc(activeDiscountRank));
            orders.add(criteriaBuilder.desc(savingsValue));
            orders.add(criteriaBuilder.desc(discountValue));
            addConversionRanking(orders, criteriaBuilder, root, sellableRank, featuredRank, activeDiscountRank,
                    discountValue, freeShippingRank, savingsValue);
        } else if ("lowstock".equals(sortSpec.field)) {
            orders.add(criteriaBuilder.desc(lowStockRank));
            orders.add(criteriaBuilder.asc(root.<Integer>get("stock")));
            addConversionRanking(orders, criteriaBuilder, root, sellableRank, featuredRank, activeDiscountRank,
                    discountValue, freeShippingRank, savingsValue);
        } else {
            addConversionRanking(orders, criteriaBuilder, root, sellableRank, featuredRank, activeDiscountRank,
                    discountValue, freeShippingRank, savingsValue);
        }
        criteriaQuery.orderBy(orders);
    }

    private boolean isCountQuery(CriteriaQuery<?> criteriaQuery) {
        if (criteriaQuery == null || criteriaQuery.getResultType() == null) {
            return false;
        }
        Class<?> resultType = criteriaQuery.getResultType();
        return Long.class.equals(resultType) || long.class.equals(resultType);
    }

    private void addConversionRanking(List<Order> orders,
                                      CriteriaBuilder criteriaBuilder,
                                      Root<Product> root,
                                      Expression<Integer> sellableRank,
                                      Expression<Integer> featuredRank,
                                      Expression<Integer> activeDiscountRank,
                                      Expression<Integer> discountValue,
                                      Expression<Integer> freeShippingRank,
                                      Expression<BigDecimal> savingsValue) {
        orders.add(criteriaBuilder.desc(sellableRank));
        orders.add(criteriaBuilder.desc(featuredRank));
        orders.add(criteriaBuilder.desc(activeDiscountRank));
        orders.add(criteriaBuilder.desc(discountValue));
        orders.add(criteriaBuilder.desc(freeShippingRank));
        orders.add(criteriaBuilder.desc(savingsValue));
        orders.add(criteriaBuilder.asc(root.<Long>get("id")));
    }

    private Expression<Integer> sellableRank(CriteriaBuilder criteriaBuilder, Root<Product> root) {
        return criteriaBuilder.<Integer>selectCase()
                .when(criteriaBuilder.or(
                        criteriaBuilder.isNull(root.get("stock")),
                        criteriaBuilder.greaterThan(root.<Integer>get("stock"), 0)), 1)
                .otherwise(0);
    }

    private Expression<Integer> quickAddRank(CriteriaBuilder criteriaBuilder, Root<Product> root) {
        Predicate sellable = criteriaBuilder.or(
                criteriaBuilder.isNull(root.get("stock")),
                criteriaBuilder.greaterThan(root.<Integer>get("stock"), 0));
        Predicate noVariants = criteriaBuilder.or(
                criteriaBuilder.isNull(root.get("variants")),
                criteriaBuilder.equal(criteriaBuilder.trim(root.<String>get("variants")), ""));
        Predicate noOptions = criteriaBuilder.or(
                criteriaBuilder.isNull(root.get("specifications")),
                criteriaBuilder.notLike(criteriaBuilder.lower(root.<String>get("specifications")), "%options.%"));
        return criteriaBuilder.<Integer>selectCase()
                .when(criteriaBuilder.and(sellable, noVariants, noOptions), 1)
                .otherwise(0);
    }

    private Expression<Integer> booleanRank(CriteriaBuilder criteriaBuilder, Root<Product> root, String field) {
        return criteriaBuilder.<Integer>selectCase()
                .when(criteriaBuilder.equal(root.get(field), true), 1)
                .otherwise(0);
    }

    private Expression<Integer> activeDiscountRank(CriteriaBuilder criteriaBuilder, Root<Product> root) {
        return criteriaBuilder.<Integer>selectCase()
                .when(activeDiscountPredicate(criteriaBuilder, root), 1)
                .otherwise(0);
    }

    private Predicate activeDiscountPredicate(CriteriaBuilder criteriaBuilder, Root<Product> root) {
        return criteriaBuilder.or(
                criteriaBuilder.greaterThan(root.<Integer>get("discount"), 0),
                criteriaBuilder.and(
                        criteriaBuilder.isNotNull(root.get("originalPrice")),
                        criteriaBuilder.isNotNull(root.get("price")),
                        criteriaBuilder.greaterThan(root.<BigDecimal>get("originalPrice"), BigDecimal.ZERO),
                        criteriaBuilder.lessThan(root.<BigDecimal>get("price"), root.<BigDecimal>get("originalPrice"))),
                activeLimitedTimePricePredicate(criteriaBuilder, root));
    }

    private Predicate activeLimitedTimePricePredicate(CriteriaBuilder criteriaBuilder, Root<Product> root) {
        LocalDateTime now = LocalDateTime.now();
        return criteriaBuilder.and(
                criteriaBuilder.isNotNull(root.get("limitedTimePrice")),
                criteriaBuilder.isNotNull(root.get("limitedTimeEndAt")),
                criteriaBuilder.and(
                        criteriaBuilder.or(
                                criteriaBuilder.isNull(root.get("limitedTimeStartAt")),
                                criteriaBuilder.lessThanOrEqualTo(root.<LocalDateTime>get("limitedTimeStartAt"), now)),
                        criteriaBuilder.greaterThan(root.<LocalDateTime>get("limitedTimeEndAt"), now)));
    }

    private Expression<BigDecimal> effectivePriceExpression(CriteriaBuilder criteriaBuilder, Root<Product> root) {
        return criteriaBuilder.<BigDecimal>selectCase()
                .when(activeLimitedTimePricePredicate(criteriaBuilder, root), root.<BigDecimal>get("limitedTimePrice"))
                .otherwise(root.<BigDecimal>get("price"));
    }

    private Expression<Integer> lowStockRank(CriteriaBuilder criteriaBuilder, Root<Product> root) {
        return criteriaBuilder.<Integer>selectCase()
                .when(criteriaBuilder.and(
                        criteriaBuilder.isNotNull(root.get("stock")),
                        criteriaBuilder.greaterThan(root.<Integer>get("stock"), 0),
                        criteriaBuilder.lessThanOrEqualTo(root.<Integer>get("stock"), 5)), 1)
                .otherwise(0);
    }

    private Expression<BigDecimal> savingsValue(CriteriaBuilder criteriaBuilder, Root<Product> root) {
        Expression<BigDecimal> basePrice = criteriaBuilder.coalesce(root.<BigDecimal>get("originalPrice"), root.<BigDecimal>get("price"));
        return criteriaBuilder.diff(basePrice, effectivePriceExpression(criteriaBuilder, root));
    }

    private void addCollectionPredicates(List<Predicate> predicates,
                                         CriteriaBuilder criteriaBuilder,
                                         Root<Product> root,
                                         String normalizedCollection,
                                         Set<Long> collectionCategoryIds) {
        if (!SMART_DEVICES_COLLECTION.equals(normalizedCollection)) {
            return;
        }
        List<Predicate> collectionPredicates = new ArrayList<>();
        if (collectionCategoryIds != null && !collectionCategoryIds.isEmpty()) {
            collectionPredicates.add(root.get("categoryId").in(collectionCategoryIds));
        }
        SMART_DEVICE_COLLECTION_TERMS.forEach(term -> collectionPredicates.add(criteriaBuilder.or(
                criteriaBuilder.like(criteriaBuilder.lower(criteriaBuilder.coalesce(root.get("name"), "")), "%" + term + "%"),
                criteriaBuilder.like(criteriaBuilder.lower(criteriaBuilder.coalesce(root.get("description"), "")), "%" + term + "%"),
                criteriaBuilder.like(criteriaBuilder.lower(criteriaBuilder.coalesce(root.get("brand"), "")), "%" + term + "%"),
                criteriaBuilder.like(criteriaBuilder.lower(criteriaBuilder.coalesce(root.get("tag"), "")), "%" + term + "%"),
                criteriaBuilder.like(criteriaBuilder.lower(criteriaBuilder.coalesce(root.get("specifications"), "")), "%" + term + "%"))));
        predicates.add(collectionPredicates.isEmpty()
                ? criteriaBuilder.disjunction()
                : criteriaBuilder.or(collectionPredicates.toArray(new Predicate[0])));
    }

    private void addSpecificationRefinementPredicates(List<Predicate> predicates,
                                                      CriteriaBuilder criteriaBuilder,
                                                      javax.persistence.criteria.Path<String> specificationsPath,
                                                      List<String> values,
                                                      List<String> specKeys) {
        List<String> normalizedValues = normalizeRefinementValues(values);
        if (normalizedValues.isEmpty()) {
            return;
        }
        predicates.add(criteriaBuilder.or(normalizedValues.stream()
                .map(value -> specificationFacetPredicate(criteriaBuilder, specificationsPath, specKeys, value))
                .toArray(Predicate[]::new)));
    }

    private void addColorPredicates(List<Predicate> predicates,
                                    CriteriaBuilder criteriaBuilder,
                                    javax.persistence.criteria.Path<String> namePath,
                                    javax.persistence.criteria.Path<String> specificationsPath,
                                    List<String> values) {
        List<String> normalizedValues = normalizeRefinementValues(values);
        if (normalizedValues.isEmpty()) {
            return;
        }
        predicates.add(criteriaBuilder.or(normalizedValues.stream()
                .map(value -> criteriaBuilder.or(
                        wordBoundedLike(criteriaBuilder, namePath, value),
                        specificationFacetPredicate(criteriaBuilder, specificationsPath, COLOR_SPEC_KEYS, value)))
                .toArray(Predicate[]::new)));
    }

    private void addPetTypePredicates(List<Predicate> predicates,
                                      CriteriaBuilder criteriaBuilder,
                                      Root<Product> root,
                                      String rawPetType) {
        if (rawPetType == null || rawPetType.isBlank()) {
            return;
        }
        String petType = normalizePetTypeFilter(rawPetType);
        if (petType == null) {
            predicates.add(criteriaBuilder.disjunction());
            return;
        }
        List<String> terms = petTypeTerms(petType);
        Set<Long> categoryIds = categoryRepository == null ? Set.of() : findKeywordCategoryIdsForTerms(terms);
        List<Predicate> matches = new ArrayList<>();
        if (categoryIds != null && !categoryIds.isEmpty()) {
            matches.add(root.get("categoryId").in(categoryIds));
        }
        for (String term : terms) {
            matches.add(specificationFacetPredicate(criteriaBuilder, root.get("specifications"), PET_TYPE_SPEC_KEYS, term));
            matches.add(wordBoundedLike(criteriaBuilder, root.get("name"), term));
            matches.add(wordBoundedLike(criteriaBuilder, root.get("description"), term));
            matches.add(wordBoundedLike(criteriaBuilder, root.get("tag"), term));
            matches.add(quotedOrWordBoundedLike(criteriaBuilder, root.get("specifications"), term));
        }
        predicates.add(criteriaBuilder.or(matches.toArray(new Predicate[0])));
    }

    private void addLifeStagePredicates(List<Predicate> predicates,
                                        CriteriaBuilder criteriaBuilder,
                                        Root<Product> root,
                                        String rawLifeStage) {
        if (rawLifeStage == null || rawLifeStage.isBlank()) {
            return;
        }
        String lifeStage = normalizeLifeStageFilter(rawLifeStage);
        if (lifeStage == null) {
            predicates.add(criteriaBuilder.disjunction());
            return;
        }
        List<String> terms = lifeStageTerms(lifeStage);
        List<Predicate> matches = new ArrayList<>();
        for (String term : terms) {
            matches.add(specificationFacetPredicate(criteriaBuilder, root.get("specifications"), LIFE_STAGE_SPEC_KEYS, term));
            matches.add(wordBoundedLike(criteriaBuilder, root.get("name"), term));
            matches.add(wordBoundedLike(criteriaBuilder, root.get("description"), term));
            matches.add(wordBoundedLike(criteriaBuilder, root.get("tag"), term));
            matches.add(quotedOrWordBoundedLike(criteriaBuilder, root.get("specifications"), term));
        }
        predicates.add(criteriaBuilder.or(matches.toArray(new Predicate[0])));
    }

    private Predicate quotedOrWordBoundedLike(CriteriaBuilder criteriaBuilder,
                                              Expression<String> expression,
                                              String term) {
        Expression<String> lower = criteriaBuilder.lower(criteriaBuilder.coalesce(expression, ""));
        String escaped = escapeLikeTerm(term);
        return criteriaBuilder.or(
                wordBoundedLike(criteriaBuilder, expression, term),
                criteriaBuilder.like(lower, "%\"" + escaped + "\"%", LIKE_ESCAPE_CHAR),
                criteriaBuilder.like(lower, "%\"" + escaped + " %", LIKE_ESCAPE_CHAR),
                criteriaBuilder.like(lower, "% " + escaped + "\"%", LIKE_ESCAPE_CHAR)
        );
    }

    private String normalizePetTypeFilter(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        String normalized = value.trim().toUpperCase(Locale.ROOT).replace('-', '_').replace(' ', '_');
        if ("DOG".equals(normalized) || "DOGS".equals(normalized) || "PUPPY".equals(normalized)) {
            return "DOG";
        }
        if ("CAT".equals(normalized) || "CATS".equals(normalized) || "KITTEN".equals(normalized)) {
            return "CAT";
        }
        if ("SMALL_PET".equals(normalized) || "SMALL_PETS".equals(normalized) || "SMALL_ANIMAL".equals(normalized)) {
            return "SMALL_PET";
        }
        return null;
    }

    private String normalizeLifeStageFilter(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        String normalized = value.trim().toUpperCase(Locale.ROOT);
        if ("JUNIOR".equals(normalized) || "PUPPY".equals(normalized) || "KITTEN".equals(normalized)) {
            return "JUNIOR";
        }
        if ("ADULT".equals(normalized) || "ADULTS".equals(normalized)) {
            return "ADULT";
        }
        if ("SENIOR".equals(normalized) || "SENIORS".equals(normalized)) {
            return "SENIOR";
        }
        return null;
    }

    private List<String> petTypeTerms(String petType) {
        if ("DOG".equals(petType)) {
            return DOG_TERMS;
        }
        if ("CAT".equals(petType)) {
            return CAT_TERMS;
        }
        return SMALL_PET_TERMS;
    }

    private List<String> lifeStageTerms(String lifeStage) {
        if ("JUNIOR".equals(lifeStage)) {
            return JUNIOR_TERMS;
        }
        if ("ADULT".equals(lifeStage)) {
            return ADULT_TERMS;
        }
        return SENIOR_TERMS;
    }

    private List<String> extractProductPetTypes(Map<String, String> specs, String haystack) {
        Set<String> types = new LinkedHashSet<>();
        if (specs != null && !specs.isEmpty()) {
            for (String value : extractFacetSpecValues(specs, PET_TYPE_SPEC_KEYS)) {
                String lower = value.toLowerCase(Locale.ROOT);
                if (lower.contains("all pets") || lower.contains("universal") || lower.contains("all animals")) {
                    types.add("DOG");
                    types.add("CAT");
                    types.add("SMALL_PET");
                }
                if (containsAnyWord(lower, DOG_TERMS)) {
                    types.add("DOG");
                }
                if (containsAnyWord(lower, CAT_TERMS)) {
                    types.add("CAT");
                }
                if (containsAnyWord(lower, SMALL_PET_TERMS)) {
                    types.add("SMALL_PET");
                }
            }
        }
        if (containsAnyWord(haystack, DOG_TERMS)) {
            types.add("DOG");
        }
        if (containsAnyWord(haystack, CAT_TERMS)) {
            types.add("CAT");
        }
        if (containsAnyWord(haystack, SMALL_PET_TERMS)) {
            types.add("SMALL_PET");
        }
        return new ArrayList<>(types);
    }

    private List<String> extractProductLifeStages(Map<String, String> specs, String haystack) {
        Set<String> stages = new LinkedHashSet<>();
        if (specs != null && !specs.isEmpty()) {
            for (String value : extractFacetSpecValues(specs, LIFE_STAGE_SPEC_KEYS)) {
                String lower = value.toLowerCase(Locale.ROOT);
                if (lower.contains("all life") || lower.contains("all stage") || lower.contains("all age")) {
                    stages.add("JUNIOR");
                    stages.add("ADULT");
                    stages.add("SENIOR");
                }
                if (containsAnyWord(lower, JUNIOR_TERMS)) {
                    stages.add("JUNIOR");
                }
                if (containsAnyWord(lower, ADULT_TERMS)) {
                    stages.add("ADULT");
                }
                if (containsAnyWord(lower, SENIOR_TERMS)) {
                    stages.add("SENIOR");
                }
            }
        }
        if (containsWord(haystack, "all life stages")) {
            stages.add("JUNIOR");
            stages.add("ADULT");
            stages.add("SENIOR");
        }
        if (containsAnyWord(haystack, JUNIOR_TERMS)) {
            stages.add("JUNIOR");
        }
        if (containsAnyWord(haystack, ADULT_TERMS)) {
            stages.add("ADULT");
        }
        if (containsAnyWord(haystack, SENIOR_TERMS)) {
            stages.add("SENIOR");
        }
        return new ArrayList<>(stages);
    }

    private boolean containsAnyWord(String text, List<String> tokens) {
        if (text == null || text.isEmpty() || tokens == null) {
            return false;
        }
        for (String token : tokens) {
            if (containsWord(text, token)) {
                return true;
            }
        }
        return false;
    }

    private boolean containsWord(String text, String token) {
        if (text == null || text.isEmpty() || token == null || token.isBlank()) {
            return false;
        }
        String needle = token.trim().toLowerCase(Locale.ROOT);
        int fromIndex = 0;
        while (fromIndex < text.length()) {
            int idx = text.indexOf(needle, fromIndex);
            if (idx < 0) {
                return false;
            }
            boolean leftBoundary = idx == 0 || !Character.isLetterOrDigit(text.charAt(idx - 1));
            int endIdx = idx + needle.length();
            boolean rightBoundary = endIdx >= text.length() || !Character.isLetterOrDigit(text.charAt(endIdx));
            if (leftBoundary && rightBoundary) {
                return true;
            }
            fromIndex = idx + 1;
        }
        return false;
    }

    private Predicate specificationFacetPredicate(CriteriaBuilder criteriaBuilder,
                                                  javax.persistence.criteria.Path<String> specificationsPath,
                                                  List<String> specKeys,
                                                  String value) {
        Expression<String> lowerSpecs = criteriaBuilder.lower(criteriaBuilder.coalesce(specificationsPath, ""));
        String escapedValue = escapeLikeTerm(value);
        List<Predicate> keyMatches = new ArrayList<>();
        for (String key : specKeys) {
            String escapedKey = escapeLikeTerm(key);
            // Match exact key/value pairs and delimited multi-value tokens scoped to this key,
            // never raw substrings across unrelated keys/values (e.g., petSize=S matching "Stainless" or "dimensions").
            List<String> patterns = List.of(
                    "%\"" + escapedKey + "\":\"" + escapedValue + "\"%",
                    "%\"" + escapedKey + "\": \"" + escapedValue + "\"%",
                    "%\"" + escapedKey + "\":\"" + escapedValue + ",%",
                    "%\"" + escapedKey + "\": \"" + escapedValue + ",%",
                    "%\"" + escapedKey + "\":\"" + escapedValue + "/%",
                    "%\"" + escapedKey + "\":\"" + escapedValue + " /%",
                    "%\"" + escapedKey + "\":\"" + escapedValue + ";%",
                    "%\"" + escapedKey + "\":\"" + escapedValue + "\u3001%",
                    "%\"" + escapedKey + "\":\"%," + escapedValue + "\"%",
                    "%\"" + escapedKey + "\":\"%, " + escapedValue + "\"%",
                    "%\"" + escapedKey + "\":\"%," + escapedValue + ",%",
                    "%\"" + escapedKey + "\":\"%, " + escapedValue + ",%",
                    "%\"" + escapedKey + "\":\"%/" + escapedValue + "\"%",
                    "%\"" + escapedKey + "\":\"%/ " + escapedValue + "\"%",
                    "%\"" + escapedKey + "\":\"%;" + escapedValue + "\"%",
                    "%\"" + escapedKey + "\":\"%; " + escapedValue + "\"%"
            );
            Predicate[] patternPredicates = patterns.stream()
                    .map(pattern -> criteriaBuilder.like(lowerSpecs, pattern, LIKE_ESCAPE_CHAR))
                    .toArray(Predicate[]::new);
            keyMatches.add(criteriaBuilder.or(patternPredicates));
        }
        return criteriaBuilder.or(keyMatches.toArray(new Predicate[0]));
    }

    private Predicate wordBoundedLike(CriteriaBuilder criteriaBuilder, Expression<String> expression, String term) {
        Expression<String> padded = criteriaBuilder.concat(
                criteriaBuilder.concat(" ", criteriaBuilder.lower(criteriaBuilder.coalesce(expression, ""))),
                " ");
        String escaped = escapeLikeTerm(term);
        return criteriaBuilder.or(
                criteriaBuilder.like(padded, "% " + escaped + " %", LIKE_ESCAPE_CHAR),
                criteriaBuilder.like(padded, "% " + escaped + ",%", LIKE_ESCAPE_CHAR),
                criteriaBuilder.like(padded, "% " + escaped + ")%", LIKE_ESCAPE_CHAR),
                criteriaBuilder.like(padded, "%(" + escaped + ")%", LIKE_ESCAPE_CHAR),
                criteriaBuilder.like(padded, "%-" + escaped + " %", LIKE_ESCAPE_CHAR),
                criteriaBuilder.like(padded, "% " + escaped + "-%", LIKE_ESCAPE_CHAR),
                criteriaBuilder.like(padded, "%/" + escaped + " %", LIKE_ESCAPE_CHAR),
                criteriaBuilder.like(padded, "% " + escaped + "/%", LIKE_ESCAPE_CHAR)
        );
    }

    private Set<Long> findKeywordCategoryIds(String normalizedKeyword) {
        if (normalizedKeyword == null || normalizedKeyword.isEmpty()) {
            return Set.of();
        }
        return findKeywordCategoryIdsForTerms(recommendationSearchTerms(List.of(normalizedKeyword)));
    }

    private KeywordSearchScope resolveKeywordSearchScope(String normalizedKeyword) {
        if (normalizedKeyword == null || normalizedKeyword.isEmpty()) {
            return KeywordSearchScope.empty();
        }
        List<String> tokens = tokenizeSearchKeyword(normalizedKeyword);
        List<String> intentTokens = tokens.stream()
                .filter(token -> !isPetContextToken(token))
                .collect(Collectors.toList());
        List<String> requiredTokens = intentTokens.isEmpty() ? tokens : intentTokens;
        Map<String, Set<Long>> categoryIdsByToken = new LinkedHashMap<>();
        Map<String, Set<Long>> categoryIdsByTerm = new LinkedHashMap<>();
        requiredTokens.forEach(token -> categoryIdsByToken.put(token,
                findKeywordCategoryIdsForTerms(expandSearchToken(token), categoryIdsByTerm)));
        return new KeywordSearchScope(
                normalizedKeyword,
                !intentTokens.isEmpty(),
                requiredTokens,
                findKeywordCategoryIdsForTerms(List.of(normalizedKeyword), categoryIdsByTerm),
                categoryIdsByToken);
    }

    private Set<Long> findKeywordCategoryIdsForTerms(List<String> searchTerms) {
        return findKeywordCategoryIdsForTerms(searchTerms, new LinkedHashMap<>());
    }

    private Set<Long> findKeywordCategoryIdsForTerms(List<String> searchTerms,
                                                      Map<String, Set<Long>> categoryIdsByTerm) {
        Set<Long> ids = new LinkedHashSet<>();
        if (searchTerms == null || searchTerms.isEmpty()) {
            return ids;
        }
        searchTerms.stream()
                .map(this::normalizeSearchText)
                .filter(term -> !term.isEmpty())
                .distinct()
                .limit(12)
                .forEach(term -> ids.addAll(categoryIdsByTerm.computeIfAbsent(term, this::loadKeywordCategoryIds)));
        return ids;
    }

    private Set<Long> loadKeywordCategoryIds(String term) {
        Set<Long> ids = new LinkedHashSet<>();
        List<Long> matchedCategoryIds = categoryRepository.findIdsByKeyword(
                        escapeLikeTerm(term), PageRequest.of(0, 40)).stream()
                .filter(id -> id != null && id > 0)
                .distinct()
                .collect(Collectors.toList());
        ids.addAll(collectCategoryIds(matchedCategoryIds));
        if (ids.size() > 120) {
            return ids.stream().limit(120).collect(Collectors.toCollection(LinkedHashSet::new));
        }
        return ids;
    }

    private Predicate publicKeywordPredicate(CriteriaBuilder criteriaBuilder,
                                             Root<Product> root,
                                             KeywordSearchScope keywordSearchScope) {
        List<Predicate> matches = new ArrayList<>();
        matches.add(keywordTermPredicate(criteriaBuilder, root, keywordSearchScope.phrase,
                keywordSearchScope.phraseCategoryIds));

        if (!keywordSearchScope.requiredTokens.isEmpty()) {
            List<Predicate> tokenMatches = keywordSearchScope.requiredTokens.stream()
                    .map(token -> keywordTokenPredicate(criteriaBuilder, root, token,
                            keywordSearchScope.categoryIdsByToken.getOrDefault(token, Set.of())))
                    .collect(Collectors.toList());
            matches.add(keywordSearchScope.requireAllTokens
                    ? criteriaBuilder.and(tokenMatches.toArray(new Predicate[0]))
                    : criteriaBuilder.or(tokenMatches.toArray(new Predicate[0])));
        }
        return criteriaBuilder.or(matches.toArray(new Predicate[0]));
    }

    private Predicate keywordTokenPredicate(CriteriaBuilder criteriaBuilder,
                                            Root<Product> root,
                                            String token,
                                            Set<Long> categoryIds) {
        List<Predicate> matches = expandSearchToken(token).stream()
                .map(term -> keywordTermPredicate(criteriaBuilder, root, term, Set.of()))
                .collect(Collectors.toCollection(ArrayList::new));
        if (categoryIds != null && !categoryIds.isEmpty()) {
            matches.add(root.get("categoryId").in(categoryIds));
        }
        return matches.isEmpty()
                ? criteriaBuilder.disjunction()
                : criteriaBuilder.or(matches.toArray(new Predicate[0]));
    }

    private Predicate keywordTermPredicate(CriteriaBuilder criteriaBuilder,
                                           Root<Product> root,
                                           String term,
                                           Set<Long> categoryIds) {
        List<Predicate> matches = new ArrayList<>();
        if (term != null && !term.isEmpty()) {
            matches.add(containsLike(criteriaBuilder, root.get("name"), term));
            matches.add(containsLike(criteriaBuilder, root.get("description"), term));
            matches.add(containsLike(criteriaBuilder, root.get("brand"), term));
            matches.add(containsLike(criteriaBuilder, root.get("tag"), term));
            matches.add(containsLike(criteriaBuilder, root.get("specifications"), term));
        }
        if (categoryIds != null && !categoryIds.isEmpty()) {
            matches.add(root.get("categoryId").in(categoryIds));
        }
        return matches.isEmpty()
                ? criteriaBuilder.disjunction()
                : criteriaBuilder.or(matches.toArray(new Predicate[0]));
    }

    private Sort productPageSort(String sort) {
        SortSpec sortSpec = parseProductSort(sort);
        if (sortSpec.requiresCriteriaRanking()) {
            return Sort.unsorted();
        }
        String property;
        switch (sortSpec.field) {
            case "price":
                property = "price";
                break;
            case "name":
                property = "name";
                break;
            case "createdat":
            case "created":
                property = "createdAt";
                break;
            case "updatedat":
            case "updated":
                property = "updatedAt";
                break;
            case "discount":
                property = "discount";
                break;
            case "stock":
                property = "stock";
                break;
            case "featured":
                property = "isFeatured";
                break;
            case "id":
            case "rating":
            case "averagerating":
            case "reviews":
            case "reviewcount":
            default:
                property = "id";
                break;
        }
        Sort.Direction direction = sortSpec.descending ? Sort.Direction.DESC : Sort.Direction.ASC;
        Sort primary = Sort.by(direction, property);
        return "id".equals(property) ? primary : primary.and(Sort.by(Sort.Direction.ASC, "id"));
    }

    @Override
    public List<Product> findAdminProducts(ProductListQuery query) {
        return findAdminProductPage(query).getContent();
    }

    @Override
    public Page<Product> findAdminProductPage(ProductListQuery query) {
        ProductListQuery normalizedQuery = query == null ? new ProductListQuery() : query;
        String normalizedKeyword = normalizeSearchText(normalizedQuery.getKeyword());
        int normalizedPage = normalizeProductPage(normalizedQuery.getPage());
        int normalizedSize = normalizeAdminProductPageSize(normalizedQuery.getSize());
        PageRequest pageRequest = PageRequest.of(normalizedPage, normalizedSize, productPageSort(normalizedQuery.getSort()));
        BigDecimal minPrice = normalizeMinPrice(normalizedQuery.getMinPrice());
        BigDecimal maxPrice = normalizeMaxPrice(normalizedQuery.getMaxPrice());
        if (minPrice != null && maxPrice != null && minPrice.compareTo(maxPrice) > 0) {
            return new PageImpl<>(List.of(), pageRequest, 0);
        }
        Set<Long> categoryIds = selectedCategoryIds(normalizedQuery);
        Set<Long> keywordCategoryIds = findKeywordCategoryIds(normalizedKeyword);
        String normalizedStatus = normalizePublicStatusFilter(normalizedQuery.getStatus());
        String normalizedLevel = normalizeAdminProductLevelFilter(normalizedQuery.getLevel());
        Page<Product> page = productRepository.findAll(adminProductSpecification(
                normalizedQuery,
                normalizedKeyword,
                categoryIds,
                keywordCategoryIds,
                minPrice,
                maxPrice,
                normalizedStatus,
                normalizedLevel), pageRequest);
        return new PageImpl<>(enrichReviewStats(page.getContent()), pageRequest, page.getTotalElements());
    }

    private String normalizeAdminProductLevelFilter(String rawLevel) {
        if (rawLevel == null || rawLevel.isBlank()) {
            return null;
        }
        String normalized = rawLevel.trim().toLowerCase(Locale.ROOT);
        if ("all".equals(normalized)) {
            return null;
        }
        return validateInventoryLevelFilter(normalized);
    }

    private Specification<Product> adminProductSpecification(ProductListQuery query,
                                                             String normalizedKeyword,
                                                             Set<Long> categoryIds,
                                                             Set<Long> keywordCategoryIds,
                                                             BigDecimal minPrice,
                                                             BigDecimal maxPrice,
                                                             String normalizedStatus,
                                                             String normalizedLevel) {
        return (root, criteriaQuery, criteriaBuilder) -> {
            List<Predicate> predicates = new ArrayList<>();
            if (normalizedStatus != null) {
                Expression<String> statusExpression = criteriaBuilder.upper(criteriaBuilder.coalesce(root.<String>get("status"), "ACTIVE"));
                predicates.add(criteriaBuilder.equal(statusExpression, normalizedStatus));
            }
            if (normalizedLevel != null) {
                predicates.add(inventoryLevelPredicate(criteriaBuilder, root, normalizedLevel));
            }
            if (categoryIds != null && !categoryIds.isEmpty()) {
                predicates.add(root.get("categoryId").in(categoryIds));
            }
            if (query.getFeatured() != null) {
                predicates.add(criteriaBuilder.equal(root.get("isFeatured"), query.getFeatured()));
            }
            if (Boolean.TRUE.equals(query.getDiscount())) {
                predicates.add(activeDiscountPredicate(criteriaBuilder, root));
            }
            if (query.getBrand() != null && !query.getBrand().isBlank()) {
                predicates.add(criteriaBuilder.equal(
                        criteriaBuilder.lower(criteriaBuilder.trim(criteriaBuilder.coalesce(root.<String>get("brand"), ""))),
                        query.getBrand().trim().toLowerCase(Locale.ROOT)));
            }
            if (Boolean.TRUE.equals(query.getInStockOnly())) {
                predicates.add(criteriaBuilder.and(
                        criteriaBuilder.isNotNull(root.get("stock")),
                        criteriaBuilder.greaterThan(root.<Integer>get("stock"), 0)));
            }
            if (query.getMinRating() != null && query.getMinRating().compareTo(BigDecimal.ZERO) > 0) {
                Expression<BigDecimal> averageRating = criteriaBuilder.coalesce(root.<BigDecimal>get("averageRating"), BigDecimal.ZERO);
                predicates.add(criteriaBuilder.greaterThanOrEqualTo(averageRating, query.getMinRating()));
            }
            Expression<BigDecimal> effectivePrice = effectivePriceExpression(criteriaBuilder, root);
            if (minPrice != null) {
                predicates.add(criteriaBuilder.greaterThanOrEqualTo(effectivePrice, minPrice));
            }
            if (maxPrice != null) {
                predicates.add(criteriaBuilder.lessThanOrEqualTo(effectivePrice, maxPrice));
            }
            addSpecificationRefinementPredicates(predicates, criteriaBuilder, root.get("specifications"), query.getPetSizes(), PET_SIZE_SPEC_KEYS);
            addSpecificationRefinementPredicates(predicates, criteriaBuilder, root.get("specifications"), query.getMaterials(), MATERIAL_SPEC_KEYS);
            addColorPredicates(predicates, criteriaBuilder, root.get("name"), root.get("specifications"), query.getColors());
            if (normalizedKeyword != null && !normalizedKeyword.isEmpty()) {
                List<Predicate> keywordPredicates = new ArrayList<>();
                recommendationSearchTerms(List.of(normalizedKeyword)).forEach(term -> keywordPredicates.add(criteriaBuilder.or(
                        containsLike(criteriaBuilder, root.get("name"), term),
                        containsLike(criteriaBuilder, root.get("description"), term),
                        containsLike(criteriaBuilder, root.get("brand"), term),
                        containsLike(criteriaBuilder, root.get("tag"), term),
                        containsLike(criteriaBuilder, root.get("specifications"), term))));
                if (keywordCategoryIds != null && !keywordCategoryIds.isEmpty()) {
                    keywordPredicates.add(root.get("categoryId").in(keywordCategoryIds));
                }
                predicates.add(keywordPredicates.isEmpty()
                        ? criteriaBuilder.disjunction()
                        : criteriaBuilder.or(keywordPredicates.toArray(new Predicate[0])));
            }
            applyProductPageRanking(criteriaQuery, criteriaBuilder, root, query.getSort());
            return criteriaBuilder.and(predicates.toArray(new Predicate[0]));
        };
    }

    @Override
    public long countProducts() {
        return productRepository.count();
    }

    @Override
    public long countActiveProducts() {
        return productRepository.countActiveProducts();
    }

    @Override
    public long countPendingReviewProducts() {
        return productRepository.countPendingReviewProducts();
    }

    @Override
    public long countLowStockProducts() {
        return productRepository.countLowStockProducts();
    }

    @Override
    public Map<String, Long> countDashboardProductSummary() {
        ProductRepository.ProductDashboardCounts counts = productRepository.countDashboardProductCounts();
        Map<String, Long> summary = new LinkedHashMap<>();
        summary.put("totalProducts", dashboardCount(counts == null ? null : counts.getTotalProducts()));
        summary.put("activeProducts", dashboardCount(counts == null ? null : counts.getActiveProducts()));
        summary.put("inactiveProducts", dashboardCount(counts == null ? null : counts.getInactiveProducts()));
        summary.put("pendingProducts", dashboardCount(counts == null ? null : counts.getPendingProducts()));
        summary.put("lowStockProducts", dashboardCount(counts == null ? null : counts.getLowStockProducts()));
        return summary;
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public Map<String, Long> getCatalogSummary() {
        ProductRepository.ProductDashboardCounts counts = productRepository.countDashboardProductCounts();
        ProductRepository.ProductInventorySummary inventory = productRepository.getInventorySummary();
        Map<String, Long> summary = new LinkedHashMap<>();
        summary.put("totalProducts", dashboardCount(counts == null ? null : counts.getTotalProducts()));
        summary.put("activeProducts", dashboardCount(counts == null ? null : counts.getActiveProducts()));
        summary.put("inactiveProducts", dashboardCount(counts == null ? null : counts.getInactiveProducts()));
        summary.put("pendingProducts", dashboardCount(counts == null ? null : counts.getPendingProducts()));
        summary.put("featuredProducts", productRepository.countByIsFeaturedTrue());
        summary.put("lowStockProducts", dashboardCount(counts == null ? null : counts.getLowStockProducts()));
        summary.put("outOfStockProducts", dashboardCount(inventory == null ? null : inventory.getOutOfStock()));
        return summary;
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public ProductInventorySummaryResponse getInventorySummary() {
        ProductRepository.ProductInventorySummary summary = productRepository.getInventorySummary();
        return ProductInventorySummaryResponse.of(
                summary == null ? null : summary.getTotalProducts(),
                summary == null ? null : summary.getOutOfStock(),
                summary == null ? null : summary.getCritical(),
                summary == null ? null : summary.getLow(),
                summary == null ? null : summary.getHealthy(),
                summary == null ? null : summary.getTotalUnits());
    }

    private long dashboardCount(Long value) {
        return value == null ? 0L : value;
    }

    @Override
    public List<Product> findLowStockProducts(int limit) {
        if (limit <= 0) {
            return List.of();
        }
        return productRepository.findLowStockProducts(PageRequest.of(0, Math.min(limit, 50)));
    }

    @Override
    public Optional<Product> findById(Long id) {
        return productRepository.findById(id).map(this::enrichReviewStats);
    }

    @Override
    public Optional<Product> findPublicById(Long id) {
        return findById(id).filter(this::isPublicCatalogProduct);
    }

    @Override
    public List<Product> findByIds(List<Long> ids) {
        if (ids == null || ids.isEmpty()) {
            return List.of();
        }
        List<Long> normalizedIds = ids.stream()
                .filter(id -> id != null && id > 0)
                .distinct()
                .limit(40)
                .collect(Collectors.toList());
        if (normalizedIds.isEmpty()) {
            return List.of();
        }
        Map<Long, Product> productById = enrichReviewStats(productRepository.findAllById(normalizedIds)).stream()
                .collect(Collectors.toMap(Product::getId, product -> product, (left, right) -> left));
        return normalizedIds.stream()
                .map(productById::get)
                .filter(product -> product != null)
                .collect(Collectors.toList());
    }

    @Override
    public List<Product> findPublicByIds(List<Long> ids) {
        return findByIds(ids).stream()
                .filter(this::isPublicCatalogProduct)
                .collect(Collectors.toList());
    }

    @Override
    public Product mergeProduct(Product existingProduct, Product product) {
        if (existingProduct == null) {
            throw new IllegalArgumentException("Existing product is required");
        }
        if (product == null) {
            throw new IllegalArgumentException("Product payload is required");
        }
        if (product.getName() != null) existingProduct.setName(product.getName());
        if (product.getDescription() != null) existingProduct.setDescription(product.getDescription());
        if (product.getPrice() != null) existingProduct.setPrice(product.getPrice());
        if (product.getImageUrl() != null) existingProduct.setImageUrl(product.getImageUrl());
        if (product.getStock() != null) existingProduct.setStock(product.getStock());
        if (product.getCategoryId() != null) existingProduct.setCategoryId(product.getCategoryId());
        if (product.getIsFeatured() != null) existingProduct.setIsFeatured(product.getIsFeatured());
        if (product.getBrand() != null) existingProduct.setBrand(product.getBrand());
        if (product.getOriginalPrice() != null || product.wasFieldExplicitlySet("originalPrice")) {
            existingProduct.setOriginalPrice(product.getOriginalPrice());
        }
        if (product.getDiscount() != null) existingProduct.setDiscount(product.getDiscount());
        if (product.getLimitedTimePrice() != null || product.wasFieldExplicitlySet("limitedTimePrice")) {
            existingProduct.setLimitedTimePrice(product.getLimitedTimePrice());
        }
        if (product.getLimitedTimeStartAt() != null || product.wasFieldExplicitlySet("limitedTimeStartAt")) {
            existingProduct.setLimitedTimeStartAt(product.getLimitedTimeStartAt());
        }
        if (product.getLimitedTimeEndAt() != null || product.wasFieldExplicitlySet("limitedTimeEndAt")) {
            existingProduct.setLimitedTimeEndAt(product.getLimitedTimeEndAt());
        }
        if (product.getTag() != null || product.wasFieldExplicitlySet("tag")) {
            String normalizedTag = product.getTag() == null ? null : product.getTag().trim();
            existingProduct.setTag(normalizedTag == null || normalizedTag.isEmpty() ? null : normalizedTag);
        }
        if (product.getStatus() != null) existingProduct.setStatus(normalizeImportedStatus(product.getStatus()));
        if (product.getImages() != null) existingProduct.setImages(product.getImages());
        if (product.getSpecifications() != null || product.wasFieldExplicitlySet("specifications")) {
            existingProduct.setSpecifications(product.getSpecifications());
        }
        if (product.getDetailContent() != null) existingProduct.setDetailContent(product.getDetailContent());
        if (product.getVariants() != null || product.wasFieldExplicitlySet("variants")) {
            String normalizedVariants = product.getVariants() == null ? null : product.getVariants().trim();
            existingProduct.setVariants(normalizedVariants == null || normalizedVariants.isEmpty() ? null : normalizedVariants);
        }
        if (product.getWarranty() != null) existingProduct.setWarranty(product.getWarranty());
        if (product.getShipping() != null) existingProduct.setShipping(product.getShipping());
        if (product.getFreeShipping() != null) existingProduct.setFreeShipping(product.getFreeShipping());
        if (product.getFreeShippingThreshold() != null || product.wasFieldExplicitlySet("freeShippingThreshold")) {
            existingProduct.setFreeShippingThreshold(product.getFreeShippingThreshold());
        }
        if (product.getBestSellerRank() != null || product.wasFieldExplicitlySet("bestSellerRank")) {
            existingProduct.setBestSellerRank(product.getBestSellerRank() == null ? 0 : product.getBestSellerRank());
        }
        reconcileVariantStock(existingProduct);
        applyOutOfStockFeaturedHygiene(existingProduct);
        return existingProduct;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public Product save(Product product) {
        validateDirectProduct(product);
        applyOutOfStockFeaturedHygiene(product);
        validateDirectProductNameUniqueness(product);
        boolean isNewProduct = product.getId() == null;
        Integer previousStockValue = null;
        boolean wasOutOfStock = false;
        if (!isNewProduct && (stockAlertService != null || inventoryStockLedgerService != null)) {
            Optional<Integer> previousStock = productRepository.findStockById(product.getId());
            if (previousStock.isPresent()) {
                previousStockValue = previousStock.get();
                wasOutOfStock = previousStockValue <= 0;
            }
        }
        try {
            Product saved = productRepository.save(product);
            if (inventoryStockLedgerService != null
                    && saved.getId() != null
                    && saved.getStock() != null) {
                int newStockValue = saved.getStock();
                if (isNewProduct) {
                    if (newStockValue > 0) {
                        inventoryStockLedgerService.recordMovement(
                                saved.getId(),
                                "ADMIN_EDIT",
                                newStockValue,
                                0,
                                newStockValue,
                                "PRODUCT",
                                String.valueOf(saved.getId()),
                                resolveCurrentActorName(),
                                "Admin product created with initial stock");
                    }
                } else if (previousStockValue != null) {
                    int delta = newStockValue - previousStockValue;
                    if (delta != 0) {
                        inventoryStockLedgerService.recordMovement(
                                saved.getId(),
                                "ADMIN_EDIT",
                                delta,
                                previousStockValue,
                                newStockValue,
                                "PRODUCT",
                                String.valueOf(saved.getId()),
                                resolveCurrentActorName(),
                                "Admin product stock edit");
                    }
                }
            }
            invalidateProductSearchCacheForProduct(saved);
            evictCategoryReferenceCache();
            if (wasOutOfStock
                    && saved.getId() != null
                    && saved.getStock() != null
                    && saved.getStock() > 0
                    && ProductStatusUtils.isPublicProduct(saved)) {
                scheduleRestockNotificationsAfterCommit(List.of(saved.getId()));
            }
            return saved;
        } catch (DataIntegrityViolationException e) {
            if (isProductCategoryNameConstraintViolation(e)) {
                throw new IllegalArgumentException("A product with this name already exists in the selected category");
            }
            throw e;
        }
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public int updateStatusByIds(List<Long> ids, String status) {
        String normalizedStatus = ProductStatusUtils.normalizeProductStatus(status);
        if (normalizedStatus == null) {
            throw new IllegalArgumentException("status must be one of " + ProductStatusUtils.PRODUCT_STATUSES);
        }
        List<Long> normalizedIds = ids == null
                ? List.of()
                : ids.stream()
                        .filter(id -> id != null && id > 0)
                        .distinct()
                        .collect(Collectors.toList());
        if (normalizedIds.isEmpty()) {
            return 0;
        }
        int updated = productRepository.updateStatusByIdIn(normalizedIds, normalizedStatus);
        clearProductSearchCache();
        evictCategoryReferenceCache();
        return updated;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public AdminProductBatchStockResponse batchAdjustStock(List<Long> ids, String mode, Integer amount, int maxBatchSize) {
        int safeMax = Math.max(1, Math.min(maxBatchSize, HARD_ADMIN_BATCH_STOCK_LIMIT));
        String normalizedMode = normalizeBatchStockMode(mode);
        if (normalizedMode == null) {
            throw new IllegalArgumentException("mode must be one of SET, INCREASE, DECREASE");
        }
        if (amount == null || amount < 0 || amount > AdminProductBatchStockRequest.MAX_AMOUNT) {
            throw new IllegalArgumentException("amount must be between 0 and " + AdminProductBatchStockRequest.MAX_AMOUNT);
        }
        if (ids == null || ids.isEmpty()) {
            throw new IllegalArgumentException("productIds must not be empty");
        }
        if (ids.size() > safeMax) {
            throw new IllegalArgumentException("too many productIds");
        }
        LinkedHashSet<Long> uniqueIdSet = new LinkedHashSet<>(ids.size());
        for (Long id : ids) {
            if (id == null || id <= 0) {
                throw new IllegalArgumentException("productIds must contain positive IDs");
            }
            uniqueIdSet.add(id);
        }
        List<Long> uniqueIds = new ArrayList<>(uniqueIdSet);
        List<Long> lockOrderIds = new ArrayList<>(uniqueIds);
        lockOrderIds.sort(Long::compareTo);
        List<Product> lockedProducts = productRepository.findAllByIdForUpdate(lockOrderIds);
        Map<Long, Product> productById = new LinkedHashMap<>();
        if (lockedProducts != null) {
            for (Product product : lockedProducts) {
                if (product != null && product.getId() != null) {
                    productById.put(product.getId(), product);
                }
            }
        }
        List<Long> updatedIds = new ArrayList<>(uniqueIds.size());
        List<Long> failedIds = new ArrayList<>();
        List<Product> updatedProducts = new ArrayList<>(uniqueIds.size());
        List<Long> restockedIds = new ArrayList<>();
        List<long[]> ledgerDeltas = new ArrayList<>(uniqueIds.size());
        LocalDateTime now = LocalDateTime.now();
        for (Long id : uniqueIds) {
            Product product = productById.get(id);
            if (product == null) {
                failedIds.add(id);
                continue;
            }
            int previousStock = product.getStock() == null ? 0 : product.getStock();
            applyBatchStockAdjustment(product, normalizedMode, amount);
            product.setUpdatedAt(now);
            applyOutOfStockFeaturedHygiene(product);
            int newStock = product.getStock() == null ? 0 : product.getStock();
            if (previousStock <= 0 && newStock > 0 && ProductStatusUtils.isPublicProduct(product)) {
                restockedIds.add(id);
            }
            if (inventoryStockLedgerService != null && newStock != previousStock) {
                ledgerDeltas.add(new long[]{id, previousStock, newStock});
            }
            updatedProducts.add(product);
            updatedIds.add(id);
        }
        if (!updatedProducts.isEmpty()) {
            productRepository.saveAll(updatedProducts);
            if (inventoryStockLedgerService != null && !ledgerDeltas.isEmpty()) {
                String actorName = resolveCurrentActorName();
                String reason = "Batch stock " + normalizedMode + " " + amount;
                for (long[] deltaEntry : ledgerDeltas) {
                    int stockBefore = (int) deltaEntry[1];
                    int stockAfter = (int) deltaEntry[2];
                    inventoryStockLedgerService.recordMovement(
                            deltaEntry[0],
                            "BATCH_ADJUST",
                            stockAfter - stockBefore,
                            stockBefore,
                            stockAfter,
                            "BATCH_STOCK",
                            normalizedMode,
                            actorName,
                            reason);
                }
            }
            clearProductSearchCache();
            evictCategoryReferenceCache();
            if (!restockedIds.isEmpty()) {
                scheduleRestockNotificationsAfterCommit(restockedIds);
            }
        }
        return AdminProductBatchStockResponse.of(updatedIds, failedIds, safeMax);
    }

    private String resolveCurrentActorName() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication != null && authentication.getName() != null && !authentication.getName().isBlank()) {
            return authentication.getName().trim();
        }
        return "ADMIN";
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> batchUpdateProducts(List<Long> ids, String mode, Object value, int maxBatchSize) {
        int safeMax = Math.max(1, Math.min(
                maxBatchSize <= 0 ? DEFAULT_ADMIN_BATCH_UPDATE_LIMIT : maxBatchSize,
                HARD_ADMIN_BATCH_STOCK_LIMIT));
        String normalizedMode = normalizeBatchUpdateMode(mode);
        if (normalizedMode == null) {
            throw new IllegalArgumentException(
                    "mode must be one of SET_PRICE, PRICE_PERCENT_DELTA, SET_ORIGINAL_PRICE, SET_CATEGORY, SET_FEATURED, SET_STATUS");
        }
        if (ids == null || ids.isEmpty()) {
            throw new IllegalArgumentException("productIds must not be empty");
        }
        if (ids.size() > safeMax) {
            throw new IllegalArgumentException("too many productIds");
        }
        LinkedHashSet<Long> uniqueIdSet = new LinkedHashSet<>(ids.size());
        for (Long id : ids) {
            if (id == null || id <= 0) {
                throw new IllegalArgumentException("productIds must contain positive IDs");
            }
            uniqueIdSet.add(id);
        }

        BigDecimal targetPrice = null;
        BigDecimal percentDelta = null;
        BigDecimal targetOriginalPrice = null;
        Long targetCategoryId = null;
        Boolean targetFeatured = null;
        String targetStatus = null;

        switch (normalizedMode) {
            case "SET_PRICE":
                targetPrice = parseBatchMoneyValue(value, "value", false);
                break;
            case "PRICE_PERCENT_DELTA":
                percentDelta = parseBatchPercentDelta(value);
                break;
            case "SET_ORIGINAL_PRICE":
                targetOriginalPrice = parseBatchMoneyValue(value, "value", true);
                break;
            case "SET_CATEGORY":
                targetCategoryId = parseBatchCategoryId(value);
                if (categoryRepository == null || !categoryRepository.existsById(targetCategoryId)) {
                    throw new IllegalArgumentException("Category not found");
                }
                break;
            case "SET_FEATURED":
                targetFeatured = parseBatchBooleanValue(value);
                break;
            case "SET_STATUS":
                targetStatus = ProductStatusUtils.normalizeProductStatusOrAlias(
                        value == null ? null : String.valueOf(value));
                if (targetStatus == null) {
                    throw new IllegalArgumentException("status must be one of " + ProductStatusUtils.PRODUCT_STATUSES);
                }
                break;
            default:
                throw new IllegalArgumentException("Unsupported batch update mode");
        }

        List<Long> uniqueIds = new ArrayList<>(uniqueIdSet);
        List<Long> lockOrderIds = new ArrayList<>(uniqueIds);
        lockOrderIds.sort(Long::compareTo);
        List<Product> lockedProducts = productRepository.findAllByIdForUpdate(lockOrderIds);
        Map<Long, Product> productById = new LinkedHashMap<>();
        if (lockedProducts != null) {
            for (Product product : lockedProducts) {
                if (product != null && product.getId() != null) {
                    productById.put(product.getId(), product);
                }
            }
        }

        List<Long> updatedIds = new ArrayList<>(uniqueIds.size());
        List<Long> failedIds = new ArrayList<>();
        List<Product> updatedProducts = new ArrayList<>(uniqueIds.size());
        Set<String> batchTargetNames = new HashSet<>();
        LocalDateTime now = LocalDateTime.now();

        for (Long id : uniqueIds) {
            Product product = productById.get(id);
            if (product == null) {
                failedIds.add(id);
                continue;
            }
            switch (normalizedMode) {
                case "SET_PRICE":
                    product.setPrice(targetPrice);
                    if (product.getOriginalPrice() != null && product.getOriginalPrice().compareTo(targetPrice) < 0) {
                        product.setOriginalPrice(null);
                    }
                    break;
                case "PRICE_PERCENT_DELTA":
                    BigDecimal basePrice = product.getPrice() == null ? MIN_BATCH_UPDATE_PRICE : product.getPrice();
                    BigDecimal multiplier = BigDecimal.ONE.add(
                            percentDelta.divide(BigDecimal.valueOf(100), 6, RoundingMode.HALF_UP));
                    BigDecimal nextPrice = basePrice.multiply(multiplier).setScale(2, RoundingMode.HALF_UP);
                    if (nextPrice.compareTo(MIN_BATCH_UPDATE_PRICE) < 0) {
                        nextPrice = MIN_BATCH_UPDATE_PRICE;
                    }
                    if (nextPrice.compareTo(MAX_IMPORT_MONEY_AMOUNT) > 0) {
                        throw new IllegalArgumentException("Calculated price exceeds maximum allowed amount");
                    }
                    product.setPrice(nextPrice);
                    if (product.getOriginalPrice() != null && product.getOriginalPrice().compareTo(nextPrice) < 0) {
                        product.setOriginalPrice(null);
                    }
                    break;
                case "SET_ORIGINAL_PRICE":
                    if (targetOriginalPrice == null) {
                        product.setOriginalPrice(null);
                    } else {
                        if (product.getPrice() != null && targetOriginalPrice.compareTo(product.getPrice()) < 0) {
                            throw new IllegalArgumentException("originalPrice must be greater than or equal to price");
                        }
                        product.setOriginalPrice(targetOriginalPrice);
                    }
                    break;
                case "SET_CATEGORY":
                    String normalizedName = product.getName() == null ? "" : product.getName().trim().toLowerCase(Locale.ROOT);
                    if (!normalizedName.isEmpty() && !batchTargetNames.add(normalizedName)) {
                        throw new IllegalArgumentException("Duplicate product name in target category: " + product.getName().trim());
                    }
                    product.setCategoryId(targetCategoryId);
                    validateDirectProductNameUniqueness(product);
                    break;
                case "SET_FEATURED":
                    product.setIsFeatured(targetFeatured);
                    applyOutOfStockFeaturedHygiene(product);
                    break;
                case "SET_STATUS":
                    product.setStatus(targetStatus);
                    break;
                default:
                    throw new IllegalArgumentException("Unsupported batch update mode");
            }
            product.setUpdatedAt(now);
            updatedProducts.add(product);
            updatedIds.add(id);
        }

        if (!updatedProducts.isEmpty()) {
            try {
                productRepository.saveAll(updatedProducts);
            } catch (DataIntegrityViolationException e) {
                if (isProductCategoryNameConstraintViolation(e)) {
                    throw new IllegalArgumentException("A product with this name already exists in the selected category", e);
                }
                throw e;
            }
            clearProductSearchCache();
            evictCategoryReferenceCache();
        }

        Map<String, Object> response = new LinkedHashMap<>();
        response.put("mode", normalizedMode);
        response.put("updatedCount", updatedIds.size());
        response.put("requestedCount", uniqueIds.size());
        response.put("updatedIds", updatedIds);
        response.put("failedIds", failedIds);
        response.put("max", safeMax);
        return response;
    }

    private String normalizeBatchUpdateMode(String mode) {
        if (mode == null) {
            return null;
        }
        String normalized = mode.trim().toUpperCase(Locale.ROOT);
        return BATCH_UPDATE_MODES.contains(normalized) ? normalized : null;
    }

    private BigDecimal parseBatchMoneyValue(Object rawValue, String fieldName, boolean allowNull) {
        if (rawValue == null) {
            if (allowNull) {
                return null;
            }
            throw new IllegalArgumentException(fieldName + " is required");
        }
        String text = String.valueOf(rawValue).trim();
        if (text.isEmpty()) {
            if (allowNull) {
                return null;
            }
            throw new IllegalArgumentException(fieldName + " is required");
        }
        BigDecimal parsed;
        try {
            parsed = new BigDecimal(text).setScale(2, RoundingMode.HALF_UP);
        } catch (NumberFormatException ex) {
            throw new IllegalArgumentException(fieldName + " must be a valid decimal number", ex);
        }
        if (parsed.compareTo(MIN_BATCH_UPDATE_PRICE) < 0) {
            throw new IllegalArgumentException(fieldName + " must be at least 0.01");
        }
        if (parsed.compareTo(MAX_IMPORT_MONEY_AMOUNT) > 0) {
            throw new IllegalArgumentException(fieldName + " exceeds maximum allowed amount");
        }
        return parsed;
    }

    private BigDecimal parseBatchPercentDelta(Object rawValue) {
        if (rawValue == null || String.valueOf(rawValue).trim().isEmpty()) {
            throw new IllegalArgumentException("percentDelta value is required");
        }
        BigDecimal parsed;
        try {
            parsed = new BigDecimal(String.valueOf(rawValue).trim());
        } catch (NumberFormatException ex) {
            throw new IllegalArgumentException("percentDelta must be a valid number", ex);
        }
        if (parsed.compareTo(MIN_BATCH_PERCENT_DELTA) < 0 || parsed.compareTo(MAX_BATCH_PERCENT_DELTA) > 0) {
            throw new IllegalArgumentException("percentDelta must be between -99.99 and 1000");
        }
        return parsed;
    }

    private Long parseBatchCategoryId(Object rawValue) {
        if (rawValue == null || String.valueOf(rawValue).trim().isEmpty()) {
            throw new IllegalArgumentException("categoryId is required");
        }
        long parsed;
        try {
            if (rawValue instanceof Number) {
                BigDecimal numeric = new BigDecimal(String.valueOf(rawValue).trim());
                parsed = numeric.longValueExact();
            } else {
                parsed = Long.parseLong(String.valueOf(rawValue).trim());
            }
        } catch (NumberFormatException | ArithmeticException ex) {
            throw new IllegalArgumentException("categoryId must be a positive integer", ex);
        }
        if (parsed <= 0) {
            throw new IllegalArgumentException("categoryId must be a positive integer");
        }
        return parsed;
    }

    private Boolean parseBatchBooleanValue(Object rawValue) {
        if (rawValue instanceof Boolean) {
            return (Boolean) rawValue;
        }
        if (rawValue != null) {
            String text = String.valueOf(rawValue).trim().toLowerCase(Locale.ROOT);
            if ("true".equals(text)) {
                return Boolean.TRUE;
            }
            if ("false".equals(text)) {
                return Boolean.FALSE;
            }
        }
        throw new IllegalArgumentException("featured must be a boolean");
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public long countAdminInventoryProducts(String keyword, Long categoryId, String level) {
        if (categoryId != null && categoryId < 1) {
            throw new IllegalArgumentException("categoryId must be greater than 0");
        }
        String normalizedLevel = validateInventoryLevelFilter(level);
        Specification<Product> specification = buildAdminInventorySpecification(keyword, categoryId, normalizedLevel, false);
        return productRepository.count(specification);
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<Product> findAdminInventoryProducts(String keyword, Long categoryId, String level, int limit) {
        return findAdminInventoryProducts(keyword, categoryId, level, 0, limit);
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<Product> findAdminInventoryProducts(String keyword, Long categoryId, String level, int page, int size) {
        if (categoryId != null && categoryId < 1) {
            throw new IllegalArgumentException("categoryId must be greater than 0");
        }
        String normalizedLevel = validateInventoryLevelFilter(level);
        int safePage = Math.max(0, page);
        int safeSize = Math.max(1, Math.min(size, HARD_ADMIN_INVENTORY_EXPORT_LIMIT));
        Specification<Product> specification = buildAdminInventorySpecification(keyword, categoryId, normalizedLevel, true);
        Page<Product> result = productRepository.findAll(specification, PageRequest.of(safePage, safeSize));
        return result == null ? List.of() : result.getContent();
    }

    private Specification<Product> buildAdminInventorySpecification(String keyword,
                                                                    Long categoryId,
                                                                    String normalizedLevel,
                                                                    boolean applyOrder) {
        String normalizedKeyword = normalizeSearchText(keyword);
        Set<Long> categoryIds = resolveInventoryCategoryIds(categoryId);
        Set<Long> keywordCategoryIds = categoryRepository == null ? Set.of() : findKeywordCategoryIds(normalizedKeyword);
        return (root, criteriaQuery, criteriaBuilder) -> {
            List<Predicate> predicates = new ArrayList<>();
            if (categoryIds != null && !categoryIds.isEmpty()) {
                predicates.add(root.get("categoryId").in(categoryIds));
            }
            if (normalizedLevel != null) {
                predicates.add(inventoryLevelPredicate(criteriaBuilder, root, normalizedLevel));
            }
            if (normalizedKeyword != null && !normalizedKeyword.isEmpty()) {
                List<Predicate> keywordPredicates = new ArrayList<>();
                recommendationSearchTerms(List.of(normalizedKeyword)).forEach(term -> keywordPredicates.add(criteriaBuilder.or(
                        containsLike(criteriaBuilder, root.get("name"), term),
                        containsLike(criteriaBuilder, root.get("description"), term),
                        containsLike(criteriaBuilder, root.get("brand"), term),
                        containsLike(criteriaBuilder, root.get("tag"), term),
                        containsLike(criteriaBuilder, root.get("specifications"), term))));
                if (keywordCategoryIds != null && !keywordCategoryIds.isEmpty()) {
                    keywordPredicates.add(root.get("categoryId").in(keywordCategoryIds));
                }
                predicates.add(keywordPredicates.isEmpty()
                        ? criteriaBuilder.disjunction()
                        : criteriaBuilder.or(keywordPredicates.toArray(new Predicate[0])));
            }
            if (applyOrder && !isCountQuery(criteriaQuery)) {
                criteriaQuery.orderBy(
                        criteriaBuilder.asc(criteriaBuilder.coalesce(root.<Integer>get("stock"), 0)),
                        criteriaBuilder.asc(root.get("id")));
            }
            return criteriaBuilder.and(predicates.toArray(new Predicate[0]));
        };
    }

    private Set<Long> resolveInventoryCategoryIds(Long categoryId) {
        if (categoryId == null) {
            return Set.of();
        }
        if (categoryRepository == null) {
            return Set.of(categoryId);
        }
        ProductListQuery query = new ProductListQuery();
        query.setCategoryId(categoryId);
        return selectedCategoryIds(query);
    }

    private Predicate inventoryLevelPredicate(CriteriaBuilder criteriaBuilder, Root<Product> root, String level) {
        if ("out".equals(level)) {
            return criteriaBuilder.or(
                    criteriaBuilder.isNull(root.get("stock")),
                    criteriaBuilder.lessThanOrEqualTo(root.<Integer>get("stock"), 0));
        }
        if ("critical".equals(level)) {
            return criteriaBuilder.and(
                    criteriaBuilder.isNotNull(root.get("stock")),
                    criteriaBuilder.between(root.<Integer>get("stock"), 1, 5));
        }
        if ("low".equals(level)) {
            return criteriaBuilder.and(
                    criteriaBuilder.isNotNull(root.get("stock")),
                    criteriaBuilder.between(root.<Integer>get("stock"), 6, 9));
        }
        return criteriaBuilder.and(
                criteriaBuilder.isNotNull(root.get("stock")),
                criteriaBuilder.greaterThanOrEqualTo(root.<Integer>get("stock"), 10));
    }

    private String normalizeBatchStockMode(String mode) {
        if (mode == null) {
            return null;
        }
        String normalized = mode.trim().toUpperCase(Locale.ROOT);
        return BATCH_STOCK_MODES.contains(normalized) ? normalized : null;
    }

    private void applyBatchStockAdjustment(Product product, String normalizedMode, int amount) {
        List<Map<String, Object>> variants = product.getVariantsList();
        if (variants == null || variants.isEmpty()) {
            int currentStock = product.getStock() == null ? 0 : Math.max(0, product.getStock());
            product.setStock(resolveBatchAdjustedStock(currentStock, normalizedMode, amount));
            return;
        }
        long totalVariantStock = 0L;
        List<Map<String, Object>> updatedVariants = new ArrayList<>(variants.size());
        for (Map<String, Object> variant : variants) {
            if (variant == null) {
                continue;
            }
            Map<String, Object> copy = new LinkedHashMap<>(variant);
            int currentVariantStock = parseNonNegativeVariantStock(copy.get("stock"), product.getStock());
            int nextVariantStock = resolveBatchAdjustedStock(currentVariantStock, normalizedMode, amount);
            copy.put("stock", nextVariantStock);
            totalVariantStock = Math.min(totalVariantStock + nextVariantStock, (long) Integer.MAX_VALUE);
            updatedVariants.add(copy);
        }
        product.setVariantsList(updatedVariants);
        product.setStock((int) totalVariantStock);
    }

    private int parseNonNegativeVariantStock(Object rawVariantStock, Integer fallbackProductStock) {
        if (rawVariantStock instanceof Number) {
            return Math.max(0, ((Number) rawVariantStock).intValue());
        }
        if (rawVariantStock != null) {
            String text = String.valueOf(rawVariantStock).trim();
            if (!text.isEmpty()) {
                try {
                    return Math.max(0, Integer.parseInt(text));
                } catch (NumberFormatException ex) {
                    return fallbackProductStock == null ? 0 : Math.max(0, fallbackProductStock);
                }
            }
        }
        return fallbackProductStock == null ? 0 : Math.max(0, fallbackProductStock);
    }

    private int resolveBatchAdjustedStock(int currentStock, String normalizedMode, int amount) {
        if ("SET".equals(normalizedMode)) {
            return amount;
        }
        if ("INCREASE".equals(normalizedMode)) {
            return (int) Math.min((long) currentStock + amount, (long) Integer.MAX_VALUE);
        }
        return Math.max(0, currentStock - amount);
    }

    private String validateInventoryLevelFilter(String level) {
        if (level == null || level.isBlank()) {
            return null;
        }
        String normalized = level.trim().toLowerCase(Locale.ROOT);
        if (!INVENTORY_LEVELS.contains(normalized)) {
            throw new IllegalArgumentException("level must be one of out, critical, low, healthy");
        }
        return normalized;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void deleteById(Long id) {
        productRepository.deleteById(id);
        invalidateProductSearchCacheForProductId(id);
        evictCategoryReferenceCache();
    }

    @Override
    public List<Product> findByIsFeaturedTrueOrderByIdAsc() {
        int limit = legacyProductListLimit("product.legacy-list-max-rows", 500, HARD_LEGACY_PRODUCT_LIST_LIMIT);
        return enrichReviewStats(productRepository.findByIsFeaturedTrueOrderByIdAsc(PageRequest.of(0, limit)));
    }

    @Override
    public List<Product> findPublicFeaturedProducts() {
        return findPublicFeaturedProducts(DEFAULT_FEATURED_PRODUCT_LIMIT);
    }

    @Override
    public List<Product> findPublicFeaturedProducts(int limit) {
        int normalizedLimit = normalizeFeaturedProductLimit(limit);
        return getCachedProducts("featured:public:limit=" + normalizedLimit, () -> enrichReviewStats(productRepository.findPublicFeaturedProducts(PageRequest.of(0, normalizedLimit)).stream()
                .filter(this::isPublicCatalogProduct)
                .filter(this::hasSellableStock)
                .sorted(Comparator.comparing(Product::getId, Comparator.nullsLast(Comparator.naturalOrder())))
                .limit(normalizedLimit)
                .collect(Collectors.toList())));
    }

    @Override
    public List<Product> findDiscountProducts() {
        int limit = legacyProductListLimit("product.discount-list-max-rows", 100, HARD_PUBLIC_PRODUCT_PAGE_SIZE_LIMIT);
        ProductListQuery query = new ProductListQuery();
        query.setPage(0);
        query.setSize(limit);
        query.setDiscount(true);
        query.setSort("discount,desc");
        return getCachedProducts("discount:limit=" + limit, () -> findPublicProductPage(query).getContent());
    }

    private boolean hasActiveDiscount(Product product) {
        Integer effectiveDiscount = product.getEffectiveDiscountPercent();
        return effectiveDiscount != null && effectiveDiscount > 0
                || product.getDiscount() != null && product.getDiscount() > 0
                || product.isActiveLimitedTimeDiscount();
    }

    private String normalizePublicCollection(String collection) {
        if (collection == null || collection.isBlank()) {
            return null;
        }
        String normalized = collection.trim().toLowerCase(Locale.ROOT);
        return SMART_DEVICES_COLLECTION.equals(normalized) ? normalized : null;
    }

    private Set<Long> smartDeviceCollectionCategoryIds(String normalizedCollection) {
        return SMART_DEVICES_COLLECTION.equals(normalizedCollection)
                ? SMART_DEVICE_COLLECTION_CATEGORY_IDS
                : Set.of();
    }

    private List<String> normalizeRefinementValues(List<String> values) {
        if (values == null || values.isEmpty()) {
            return List.of();
        }
        return values.stream()
                .map(this::safeLower)
                .filter(value -> value != null && !value.isBlank())
                .distinct()
                .limit(12)
                .collect(Collectors.toList());
    }

    private String safeLower(String value) {
        return value == null ? null : value.trim().toLowerCase(Locale.ROOT);
    }

    private Comparator<Product> productListComparator(String sort) {
        SortSpec sortSpec = parseProductSort(sort);
        Comparator<Product> comparator;
        switch (sortSpec.field) {
            case "conversion":
            case "personalized":
                comparator = Comparator.comparingInt(this::productConversionScore);
                break;
            case "quickadd":
                comparator = Comparator
                        .comparingInt((Product product) -> isQuickAddReady(product) ? 1 : 0)
                        .thenComparingInt(this::productConversionScore);
                break;
            case "bestvalue":
                comparator = Comparator
                        .comparingInt(this::bestValueRank)
                        .thenComparing(this::savingsAmount, Comparator.nullsLast(BigDecimal::compareTo))
                        .thenComparingInt(this::productConversionScore);
                break;
            case "lowstock":
                comparator = Comparator
                        .comparingInt(this::lowStockUrgencyScore)
                        .thenComparingInt(this::productConversionScore);
                break;
            case "price":
                comparator = Comparator.comparing(this::effectivePrice, Comparator.nullsLast(BigDecimal::compareTo));
                break;
            case "name":
                comparator = Comparator.comparing(product -> normalizeSortText(product.getName()), Comparator.nullsLast(String::compareTo));
                break;
            case "createdat":
            case "created":
                comparator = Comparator.comparing(Product::getCreatedAt, Comparator.nullsLast(LocalDateTime::compareTo));
                break;
            case "updatedat":
            case "updated":
                comparator = Comparator.comparing(Product::getUpdatedAt, Comparator.nullsLast(LocalDateTime::compareTo));
                break;
            case "discount":
                comparator = Comparator.comparing(this::productDiscountPercent, Comparator.nullsLast(Integer::compareTo));
                break;
            case "rating":
            case "averagerating":
                comparator = Comparator.comparing(Product::getAverageRating, Comparator.nullsLast(BigDecimal::compareTo));
                break;
            case "reviews":
            case "reviewcount":
                comparator = Comparator.comparing(Product::getReviewCount, Comparator.nullsLast(Long::compareTo));
                break;
            case "stock":
                comparator = Comparator.comparing(Product::getStock, Comparator.nullsLast(Integer::compareTo));
                break;
            case "featured":
                comparator = Comparator.comparing(product -> Boolean.TRUE.equals(product.getIsFeatured()));
                break;
            case "id":
            default:
                comparator = Comparator.comparing(Product::getId, Comparator.nullsLast(Comparator.naturalOrder()));
                break;
        }
        if (sortSpec.descending) {
            comparator = comparator.reversed();
        }
        return comparator.thenComparing(Product::getId, Comparator.nullsLast(Comparator.naturalOrder()));
    }

    private int productConversionScore(Product product) {
        if (product == null) {
            return Integer.MIN_VALUE;
        }
        int score = hasSellableStock(product) ? 120 : -300;
        if (Boolean.TRUE.equals(product.getIsFeatured())) score += 34;
        if (hasActiveDiscount(product)) score += 28 + Math.min(40, productDiscountPercent(product));
        if (Boolean.TRUE.equals(product.getFreeShipping())) score += 12;
        if (isQuickAddReady(product)) score += 22;
        BigDecimal savings = savingsAmount(product);
        if (savings != null && savings.compareTo(BigDecimal.ZERO) > 0) {
            score += Math.min(36, savings.divide(BigDecimal.valueOf(10), 0, RoundingMode.DOWN).intValue());
        }
        BigDecimal positiveRate = product.getPositiveRate();
        if (positiveRate != null && positiveRate.compareTo(BigDecimal.ZERO) > 0) {
            score += Math.min(24, positiveRate.divide(BigDecimal.valueOf(4), 0, RoundingMode.HALF_UP).intValue());
        }
        Long reviewCount = product.getReviewCount();
        if (reviewCount != null && reviewCount > 0) {
            score += Math.min(18, reviewCount.intValue() / 3);
        }
        return score;
    }

    private int bestValueRank(Product product) {
        if (product == null) {
            return 0;
        }
        int discount = productDiscountPercent(product);
        BigDecimal positiveRate = product.getPositiveRate() == null ? BigDecimal.ZERO : product.getPositiveRate();
        long reviewCount = product.getReviewCount() == null ? 0 : product.getReviewCount();
        return discount >= 15 && positiveRate.compareTo(BigDecimal.valueOf(88)) >= 0 && reviewCount >= 3 ? 1 : 0;
    }

    private int lowStockUrgencyScore(Product product) {
        Integer stock = product == null ? null : product.getStock();
        if (stock == null || stock <= 0 || stock > 5) {
            return 0;
        }
        return 100 - stock;
    }

    private BigDecimal savingsAmount(Product product) {
        if (product == null) {
            return BigDecimal.ZERO;
        }
        BigDecimal price = effectivePrice(product);
        BigDecimal originalPrice = product.getOriginalPrice();
        if (price == null || originalPrice == null || originalPrice.compareTo(price) <= 0) {
            return BigDecimal.ZERO;
        }
        return originalPrice.subtract(price);
    }

    private SortSpec parseProductSort(String sort) {
        if (sort == null || sort.isBlank()) {
            return new SortSpec("conversion", true);
        }
        String normalized = sort.trim().toLowerCase(Locale.ROOT).replace('_', '-');
        String field = normalized;
        boolean descending = false;
        int commaIndex = normalized.indexOf(',');
        if (commaIndex >= 0) {
            field = normalized.substring(0, commaIndex).trim();
            String direction = normalized.substring(commaIndex + 1).trim();
            descending = "desc".equals(direction) || "descending".equals(direction);
        } else if (normalized.endsWith("-desc")) {
            field = normalized.substring(0, normalized.length() - 5);
            descending = true;
        } else if (normalized.endsWith("-asc")) {
            field = normalized.substring(0, normalized.length() - 4);
        }
        field = field.replace("-", "");
        if (field.isEmpty() || "default".equals(field) || "recommended".equals(field)) {
            return new SortSpec("conversion", true);
        }
        if ("newest".equals(field)) {
            return new SortSpec("createdat", true);
        }
        if ("oldest".equals(field)) {
            return new SortSpec("createdat", false);
        }
        if ("positiverate".equals(field)) {
            return new SortSpec("positiverate", descending);
        }
        if ("lowstock".equals(field)) {
            return new SortSpec("lowstock", true);
        }
        if ("quickadd".equals(field) || "bestvalue".equals(field) || "personalized".equals(field)) {
            return new SortSpec(field, true);
        }
        return new SortSpec(field, descending);
    }

    private int normalizeProductPage(Integer page) {
        return page == null ? 0 : Math.max(0, page);
    }

    private int normalizeProductPageSize(Integer size) {
        int normalizedSize = size == null ? runtimeConfig.getInt("product.public-default-page-size", 20) : size;
        int maxPageSize = Math.max(1, Math.min(
                runtimeConfig.getInt("product.public-max-page-size", HARD_PUBLIC_PRODUCT_PAGE_SIZE_LIMIT),
                HARD_PUBLIC_PRODUCT_PAGE_SIZE_LIMIT));
        if (normalizedSize <= 0) {
            normalizedSize = runtimeConfig.getInt("product.public-default-page-size", 20);
        }
        return Math.max(1, Math.min(normalizedSize, maxPageSize));
    }

    private int normalizeAdminProductPageSize(Integer size) {
        int defaultSize = runtimeConfig.getInt("product.admin-default-page-size", 50);
        int normalizedSize = size == null ? defaultSize : size;
        int maxPageSize = Math.max(1, Math.min(
                runtimeConfig.getInt("product.admin-max-page-size", HARD_ADMIN_PRODUCT_PAGE_SIZE_LIMIT),
                HARD_ADMIN_PRODUCT_PAGE_SIZE_LIMIT));
        if (normalizedSize <= 0) {
            normalizedSize = defaultSize;
        }
        return Math.max(1, Math.min(normalizedSize, maxPageSize));
    }

    private int normalizeFeaturedProductLimit(int limit) {
        int normalizedLimit = limit <= 0 ? DEFAULT_FEATURED_PRODUCT_LIMIT : limit;
        int maxLimit = Math.max(1, runtimeConfig.getInt("product.featured-max-limit", MAX_FEATURED_PRODUCT_LIMIT));
        return Math.max(1, Math.min(normalizedLimit, Math.min(maxLimit, MAX_FEATURED_PRODUCT_LIMIT)));
    }

    private int legacyProductListLimit(String configKey, int fallback, int hardLimit) {
        int configured = runtimeConfig.getInt(configKey, fallback);
        int rawLimit = configured <= 0 ? fallback : configured;
        return Math.max(1, Math.min(rawLimit, hardLimit));
    }

    private BigDecimal normalizeMinPrice(BigDecimal minPrice) {
        if (minPrice == null) {
            return null;
        }
        if (minPrice.compareTo(BigDecimal.ZERO) < 0) {
            throw new IllegalArgumentException("minPrice must be greater than or equal to 0");
        }
        return minPrice;
    }

    private BigDecimal normalizeMaxPrice(BigDecimal maxPrice) {
        if (maxPrice == null) {
            return null;
        }
        if (maxPrice.compareTo(BigDecimal.ZERO) < 0) {
            throw new IllegalArgumentException("maxPrice must be greater than or equal to 0");
        }
        return maxPrice;
    }

    private String normalizePublicStatusFilter(String status) {
        if (status == null || status.isBlank()) {
            return null;
        }
        String normalized = ProductStatusUtils.normalizeProductStatus(status);
        if (normalized == null) {
            throw new IllegalArgumentException("status must be one of " + ProductStatusUtils.PRODUCT_STATUSES);
        }
        return normalized;
    }

    private String productPageCacheKey(ProductListQuery query, String normalizedKeyword) {
        return "public:page:" + productListCacheKey(query, normalizedKeyword).substring("public:list:".length());
    }

    private String productFacetsCacheKey(ProductListQuery query, String normalizedKeyword) {
        return "public:facets:"
                + "kw=" + normalizedKeyword
                + ":category=" + stringValue(query.getCategoryId())
                + ":includeChildren=" + stringValue(query.getIncludeChildren())
                + ":discount=" + query.getDiscount()
                + ":featured=" + query.getFeatured()
                + ":brand=" + normalizeCacheText(query.getBrand())
                + ":inStockOnly=" + query.getInStockOnly()
                + ":minRating=" + moneyKey(query.getMinRating())
                + ":min=" + moneyKey(query.getMinPrice())
                + ":max=" + moneyKey(query.getMaxPrice())
                + ":petSizes=" + listKey(query.getPetSizes())
                + ":materials=" + listKey(query.getMaterials())
                + ":colors=" + listKey(query.getColors())
                + ":petType=" + normalizeCacheText(normalizePetTypeFilter(query.getPetType()))
                + ":lifeStage=" + normalizeCacheText(normalizeLifeStageFilter(query.getLifeStage()))
                + ":collection=" + normalizeCacheText(normalizePublicCollection(query.getCollection()))
                + ":status=" + normalizeCacheText(query.getStatus());
    }

    private String productListCacheKey(ProductListQuery query, String normalizedKeyword) {
        return "public:list:"
                + "kw=" + normalizedKeyword
                + ":category=" + stringValue(query.getCategoryId())
                + ":includeChildren=" + stringValue(query.getIncludeChildren())
                + ":discount=" + query.getDiscount()
                + ":featured=" + query.getFeatured()
                + ":brand=" + normalizeCacheText(query.getBrand())
                + ":inStockOnly=" + query.getInStockOnly()
                + ":minRating=" + moneyKey(query.getMinRating())
                + ":min=" + moneyKey(query.getMinPrice())
                + ":max=" + moneyKey(query.getMaxPrice())
                + ":petSizes=" + listKey(query.getPetSizes())
                + ":materials=" + listKey(query.getMaterials())
                + ":colors=" + listKey(query.getColors())
                + ":petType=" + normalizeCacheText(normalizePetTypeFilter(query.getPetType()))
                + ":lifeStage=" + normalizeCacheText(normalizeLifeStageFilter(query.getLifeStage()))
                + ":collection=" + normalizeCacheText(normalizePublicCollection(query.getCollection()))
                + ":status=" + normalizeCacheText(query.getStatus())
                + ":page=" + stringValue(query.getPage())
                + ":size=" + stringValue(query.getSize())
                + ":sort=" + normalizeCacheText(query.getSort());
    }

    private Integer productDiscountPercent(Product product) {
        Integer effectiveDiscount = product.getEffectiveDiscountPercent();
        if (effectiveDiscount != null && effectiveDiscount > 0) {
            return effectiveDiscount;
        }
        return product.getDiscount() == null ? 0 : product.getDiscount();
    }

    private String normalizeSortText(String value) {
        return value == null ? null : value.trim().toLowerCase(Locale.ROOT);
    }

    private String normalizeCacheText(String value) {
        return value == null ? "" : value.trim().toLowerCase(Locale.ROOT);
    }

    private String moneyKey(BigDecimal value) {
        return value == null ? "" : value.stripTrailingZeros().toPlainString();
    }

    private String listKey(List<String> values) {
        return normalizeRefinementValues(values).stream().collect(Collectors.joining(","));
    }

    private String stringValue(Object value) {
        return value == null ? "" : String.valueOf(value);
    }

    @Override
    public List<Product> findAddOnCandidates(BigDecimal targetAmount, List<Long> excludedProductIds, int limit) {
        BigDecimal normalizedTarget = targetAmount == null ? BigDecimal.ZERO : targetAmount.max(BigDecimal.ZERO);
        int normalizedLimit = Math.max(1, Math.min(limit <= 0 ? 3 : limit, 8));
        Set<Long> excludedIds = excludedProductIds == null
                ? Set.of()
                : excludedProductIds.stream()
                .filter(id -> id != null && id > 0)
                .collect(Collectors.toSet());
        String excludedKey = excludedIds.stream()
                .sorted()
                .map(String::valueOf)
                .collect(Collectors.joining(","));
        String targetKey = normalizedTarget.setScale(2, RoundingMode.HALF_UP).stripTrailingZeros().toPlainString();
        String cacheKey = "add-on:" + targetKey + ":" + normalizedLimit + ":" + excludedKey;
        return getCachedProducts(cacheKey, () -> findAddOnCandidatesUncached(normalizedTarget, excludedIds, normalizedLimit));
    }

    private List<Product> findAddOnCandidatesUncached(BigDecimal normalizedTarget, Set<Long> excludedIds, int normalizedLimit) {
        BigDecimal floor = normalizedTarget.multiply(safePositiveRatio(
                runtimeConfig.getBigDecimal("product.add-on-price-floor-ratio", BigDecimal.valueOf(0.45)),
                BigDecimal.valueOf(0.45)));
        BigDecimal ceiling = normalizedTarget
                .multiply(safePositiveRatio(
                        runtimeConfig.getBigDecimal("product.add-on-price-ceiling-ratio", BigDecimal.valueOf(1.35)),
                        BigDecimal.valueOf(1.35)))
                .max(safePositiveAmount(
                        runtimeConfig.getBigDecimal("product.add-on-price-ceiling", BigDecimal.valueOf(260)),
                        BigDecimal.valueOf(260)));

        int candidateWindow = recommendationCandidateWindow(normalizedLimit, 80);
        return enrichReviewStats(productRepository.findPublicAddOnCandidateWindow(
                        floor,
                        ceiling,
                        normalizedTarget,
                        PageRequest.of(0, candidateWindow))
                .stream()
                .filter(product -> !excludedIds.contains(product.getId()))
                .filter(this::isReadyAddOnCandidate)
                .map(product -> new ProductAddOnCandidate(product, scoreAddOnCandidate(product, normalizedTarget, floor, ceiling)))
                .filter(candidate -> candidate.score > Integer.MIN_VALUE)
                .sorted(Comparator
                        .comparingInt((ProductAddOnCandidate candidate) -> candidate.score).reversed()
                        .thenComparing(candidate -> effectivePrice(candidate.product)))
                .limit(normalizedLimit)
                .map(candidate -> candidate.product)
                .collect(Collectors.toList()));
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public SearchSuggestResponse suggest(String query, int limit) {
        String normalized = normalizeSearchText(query);
        if (normalized.isEmpty()) {
            return SearchSuggestResponse.empty();
        }
        if (normalized.length() > 120) {
            normalized = normalized.substring(0, 120).trim();
        }
        int safeLimit = Math.max(1, Math.min(limit <= 0 ? 8 : limit, 20));
        ProductListQuery productQuery = new ProductListQuery();
        productQuery.setKeyword(normalized);
        productQuery.setPage(0);
        productQuery.setSize(safeLimit);
        List<Product> matchedProducts = findPublicProductPage(productQuery).getContent();
        String language = searchLanguage();
        List<SearchSuggestResponse.ProductSuggestion> productSuggestions = matchedProducts.stream()
                .map(product -> {
                    SearchSuggestResponse.ProductSuggestion item = SearchSuggestResponse.ProductSuggestion.from(product);
                    Map<String, Map<String, String>> translations = product.getI18nMap();
                    item.setName(searchLabel(translations, language, "name", product.getName()));
                    item.setBrand(searchLabel(translations, language, "brand", product.getBrand()));
                    return item;
                })
                .collect(Collectors.toList());

        int categoryLimit = Math.min(5, safeLimit);
        List<Category> matchedCategories = categoryRepository.findByKeyword(
                escapeLikeTerm(normalized), PageRequest.of(0, categoryLimit));
        Map<Long, Long> categoryProductCounts = new LinkedHashMap<>();
        if (matchedCategories != null && !matchedCategories.isEmpty()) {
            List<Long> categoryIds = matchedCategories.stream()
                    .map(Category::getId)
                    .filter(id -> id != null && id > 0)
                    .distinct()
                    .collect(Collectors.toList());
            if (!categoryIds.isEmpty()) {
                List<Object[]> countRows = productRepository.countPublicProductsByCategoryIds(categoryIds);
                if (countRows != null) {
                    for (Object[] row : countRows) {
                        if (row != null && row.length >= 2 && row[0] instanceof Number && row[1] instanceof Number) {
                            categoryProductCounts.put(((Number) row[0]).longValue(), ((Number) row[1]).longValue());
                        }
                    }
                }
            }
        }
        List<SearchSuggestResponse.CategorySuggestion> categorySuggestions = matchedCategories == null
                ? List.of()
                : matchedCategories.stream()
                        .map(cat -> {
                            SearchSuggestResponse.CategorySuggestion item = SearchSuggestResponse.CategorySuggestion.from(
                                    cat, categoryProductCounts.getOrDefault(cat.getId(), 0L));
                            item.setName(searchLabel(cat.getLocalizedContentMap(), language, "name", cat.getName()));
                            return item;
                        })
                        .collect(Collectors.toList());

        List<String> keywords = buildSuggestedKeywords(normalized, categorySuggestions, productSuggestions, matchedProducts, safeLimit);
        return new SearchSuggestResponse(keywords, categorySuggestions, productSuggestions);
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public SearchTrendingResponse getTrendingSearch(int limit) {
        int safeLimit = Math.max(1, Math.min(limit <= 0 ? 8 : limit, 12));
        String language = searchLanguage();
        String cacheKey = "public:trending:limit=" + safeLimit + ":lang=" + language;
        return getCachedTrendingSearch(cacheKey, () -> computeTrendingSearch(safeLimit, language));
    }

    private String searchLanguage() {
        String language = LocaleContextHolder.getLocale().getLanguage();
        return "es".equals(language) || "zh".equals(language) ? language : "en";
    }

    private String searchLabel(Map<String, Map<String, String>> translations, String language, String field, String fallback) {
        if (translations != null) {
            for (String key : List.of(language, "en")) {
                Map<String, String> fields = translations.get(key);
                String text = fields == null ? null : fields.get(field);
                if (text != null && !text.isBlank()) return text.trim();
            }
        }
        return fallback;
    }

    private SearchTrendingResponse computeTrendingSearch(int safeLimit, String language) {
        List<Product> candidateRows = productRepository.findPublicSellableCandidateWindow(PageRequest.of(0, 40));
        List<Product> sellable = candidateRows == null ? List.of() : candidateRows.stream()
                .filter(this::isPublicCatalogProduct)
                .filter(this::hasSellableStock)
                .collect(Collectors.toList());

        int categoryLimit = Math.min(6, safeLimit);
        List<Category> rawCategories = categoryRepository.findAllByOrderByLevelAscParentIdAscNameAscIdAsc(PageRequest.of(0, 24));
        Map<Long, Long> categoryCounts = new LinkedHashMap<>();
        if (rawCategories != null && !rawCategories.isEmpty()) {
            List<Long> categoryIds = rawCategories.stream()
                    .map(Category::getId)
                    .filter(id -> id != null && id > 0)
                    .distinct()
                    .collect(Collectors.toList());
            if (!categoryIds.isEmpty()) {
                List<Object[]> countRows = productRepository.countPublicProductsByCategoryIds(categoryIds);
                if (countRows != null) {
                    for (Object[] row : countRows) {
                        if (row != null && row.length >= 2 && row[0] instanceof Number && row[1] instanceof Number) {
                            categoryCounts.put(((Number) row[0]).longValue(), ((Number) row[1]).longValue());
                        }
                    }
                }
            }
        }

        List<SearchTrendingResponse.CategoryTrendItem> categories = rawCategories == null ? List.of()
                : rawCategories.stream()
                        .filter(cat -> cat != null && cat.getId() != null && cat.getName() != null && !cat.getName().isBlank())
                        .sorted(Comparator
                                .comparingLong((Category cat) -> categoryCounts.getOrDefault(cat.getId(), 0L)).reversed()
                                .thenComparing(Category::getLevel, Comparator.nullsLast(Comparator.naturalOrder()))
                                .thenComparing(Category::getId, Comparator.nullsLast(Comparator.naturalOrder())))
                        .filter(cat -> categoryCounts.isEmpty() || categoryCounts.getOrDefault(cat.getId(), 0L) > 0L)
                        .limit(categoryLimit)
                        .map(cat -> {
                            SearchTrendingResponse.CategoryTrendItem item = SearchTrendingResponse.CategoryTrendItem.from(
                                    cat, categoryCounts.getOrDefault(cat.getId(), 0L));
                            item.setName(searchLabel(cat.getLocalizedContentMap(), language, "name", cat.getName()));
                            return item;
                        })
                        .collect(Collectors.toList());

        List<String> keywords = new ArrayList<>(safeLimit);
        Set<String> seenLower = new LinkedHashSet<>();
        for (SearchTrendingResponse.CategoryTrendItem cat : categories) {
            appendTrendingKeyword(cat.getName(), safeLimit, seenLower, keywords);
        }
        for (Product product : sellable) {
            if (keywords.size() >= safeLimit) {
                break;
            }
            appendTrendingKeyword(searchLabel(product.getI18nMap(), language, "brand", product.getBrand()), safeLimit, seenLower, keywords);
        }
        for (Product product : sellable) {
            if (keywords.size() >= safeLimit) {
                break;
            }
            String rawTag = product.getTag();
            if (rawTag != null && !rawTag.isBlank()) {
                for (String token : rawTag.split("[,/;|]")) {
                    appendTrendingKeyword(token, safeLimit, seenLower, keywords);
                    if (keywords.size() >= safeLimit) {
                        break;
                    }
                }
            }
        }
        for (Product product : sellable) {
            if (keywords.size() >= safeLimit) {
                break;
            }
            appendTrendingKeyword(searchLabel(product.getI18nMap(), language, "name", product.getName()), safeLimit, seenLower, keywords);
        }
        return new SearchTrendingResponse(keywords, categories);
    }

    private void appendTrendingKeyword(String candidate,
                                       int limit,
                                       Set<String> seenLower,
                                       List<String> out) {
        if (out.size() >= limit || candidate == null) {
            return;
        }
        String trimmed = candidate.trim().replaceAll("\\s+", " ");
        if (trimmed.length() < 2 || trimmed.length() > 48) {
            return;
        }
        String lowered = trimmed.toLowerCase(Locale.ROOT);
        if (seenLower.add(lowered)) {
            out.add(trimmed);
        }
    }

    private List<String> buildSuggestedKeywords(String normalizedQuery,
                                                List<SearchSuggestResponse.CategorySuggestion> matchedCategories,
                                                List<SearchSuggestResponse.ProductSuggestion> suggestions,
                                                List<Product> matchedProducts,
                                                int limit) {
        List<String> prefixMatches = new ArrayList<>();
        List<String> containsMatches = new ArrayList<>();
        Set<String> seenLower = new HashSet<>();

        if (matchedCategories != null) {
            for (SearchSuggestResponse.CategorySuggestion category : matchedCategories) {
                collectKeywordCandidate(category.getName(), normalizedQuery, seenLower, prefixMatches, containsMatches);
            }
        }
        if (matchedProducts != null) {
            for (int i = 0; i < matchedProducts.size(); i++) {
                SearchSuggestResponse.ProductSuggestion product = suggestions.get(i);
                collectKeywordCandidate(product.getBrand(), normalizedQuery, seenLower, prefixMatches, containsMatches);
                collectKeywordCandidate(matchedProducts.get(i).getTag(), normalizedQuery, seenLower, prefixMatches, containsMatches);
                collectKeywordCandidate(product.getName(), normalizedQuery, seenLower, prefixMatches, containsMatches);
            }
        }

        List<String> combined = new ArrayList<>(limit);
        for (String item : prefixMatches) {
            if (combined.size() >= limit) {
                break;
            }
            combined.add(item);
        }
        for (String item : containsMatches) {
            if (combined.size() >= limit) {
                break;
            }
            combined.add(item);
        }
        return combined;
    }

    private void collectKeywordCandidate(String rawCandidate,
                                         String normalizedQuery,
                                         Set<String> seenLower,
                                         List<String> prefixMatches,
                                         List<String> containsMatches) {
        if (rawCandidate == null) {
            return;
        }
        String candidate = rawCandidate.trim();
        if (candidate.isEmpty()) {
            return;
        }
        String lower = foldAccents(normalizeSearchText(candidate));
        normalizedQuery = foldAccents(normalizedQuery);
        if (!lower.contains(normalizedQuery) || !seenLower.add(lower)) {
            return;
        }
        if (lower.startsWith(normalizedQuery)) {
            prefixMatches.add(candidate);
        } else {
            containsMatches.add(candidate);
        }
    }

    @Override
    public List<Product> search(String keyword, Long categoryId) {
        ProductListQuery query = new ProductListQuery();
        query.setKeyword(keyword);
        query.setCategoryId(categoryId);
        query.setPage(0);
        int legacySearchLimit = normalizeProductPageSize(
                runtimeConfig.getInt("product.search-legacy-max-results", HARD_PUBLIC_PRODUCT_PAGE_SIZE_LIMIT));
        query.setSize(legacySearchLimit);
        String normalizedKeyword = normalizeSearchText(query.getKeyword());
        String cacheKey = "search:" + (categoryId == null ? "all" : categoryId)
                + ":limit=" + legacySearchLimit
                + ":" + normalizedKeyword;
        return getCachedProducts(cacheKey, () -> findPublicProductPageUncached(query, normalizedKeyword).getContent());
    }

    @Override
    public List<Product> findFinderCandidates(List<String> keywords, int limit) {
        List<String> normalizedKeywords = keywords == null
                ? List.of()
                : keywords.stream()
                .map(this::normalizeSearchText)
                .filter(keyword -> !keyword.isEmpty())
                .distinct()
                .limit(12)
                .collect(Collectors.toList());
        int normalizedLimit = Math.max(1, Math.min(limit <= 0 ? 36 : limit, 60));
        String cacheKey = "finder:" + normalizedLimit + ":" + String.join(",", normalizedKeywords);
        return getCachedProducts(cacheKey, () -> findFinderCandidatesUncached(normalizedKeywords, normalizedLimit));
    }

    private List<Product> findFinderCandidatesUncached(List<String> normalizedKeywords, int normalizedLimit) {
        int candidateWindow = recommendationCandidateWindow(normalizedLimit, 180);
        List<Product> candidates = boundedRecommendationCandidates(normalizedKeywords, candidateWindow);
        Map<Long, Category> categories = loadCategoryLookupForProducts(candidates);
        enrichReviewStats(candidates);
        return candidates.stream()
                .map(product -> new ProductScore(product, scoreFinderCandidate(product, normalizedKeywords, categories)))
                .filter(entry -> normalizedKeywords.isEmpty() || entry.score > 0)
                .sorted(Comparator
                        .comparingInt((ProductScore entry) -> entry.score).reversed()
                        .thenComparing(entry -> effectivePrice(entry.product))
                        .thenComparing(entry -> entry.product.getId(), Comparator.nullsLast(Comparator.naturalOrder())))
                .limit(normalizedLimit)
                .map(entry -> entry.product)
                .collect(Collectors.toList());
    }

    private List<Product> boundedRecommendationCandidates(List<String> normalizedKeywords, int candidateWindow) {
        Map<Long, Product> byId = new LinkedHashMap<>();
        List<String> terms = recommendationSearchTerms(normalizedKeywords);
        for (String term : terms) {
            productRepository.findPublicKeywordCandidateWindow(escapeLikeTerm(term), PageRequest.of(0, candidateWindow)).stream()
                    .filter(product -> product.getId() != null)
                    .forEach(product -> byId.putIfAbsent(product.getId(), product));
            if (byId.size() >= candidateWindow) {
                break;
            }
        }
        if (byId.size() < candidateWindow) {
            productRepository.findPublicSellableCandidateWindow(PageRequest.of(0, candidateWindow)).stream()
                    .filter(product -> product.getId() != null)
                    .forEach(product -> byId.putIfAbsent(product.getId(), product));
        }
        return byId.values().stream()
                .filter(this::isPublicCatalogProduct)
                .filter(this::hasSellableStock)
                .limit(candidateWindow)
                .collect(Collectors.toList());
    }

    private int recommendationCandidateWindow(int responseLimit, int defaultWindow) {
        int configuredWindow = runtimeConfig.getInt("product.recommendation-candidate-window", defaultWindow);
        int minimumWindow = Math.max(responseLimit, responseLimit * 4);
        int boundedWindow = configuredWindow <= 0 ? defaultWindow : configuredWindow;
        return Math.max(minimumWindow, Math.min(Math.max(boundedWindow, minimumWindow), 300));
    }

    private List<String> recommendationSearchTerms(List<String> normalizedKeywords) {
        if (normalizedKeywords == null || normalizedKeywords.isEmpty()) {
            return List.of();
        }
        Set<String> terms = new LinkedHashSet<>();
        for (String keyword : normalizedKeywords) {
            String normalized = normalizeSearchText(keyword);
            if (normalized.isEmpty()) {
                continue;
            }
            terms.add(normalized);
            tokenizeSearchKeyword(normalized).stream()
                    .flatMap(token -> expandSearchToken(token).stream())
                    .forEach(terms::add);
            if (terms.size() >= 12) {
                break;
            }
        }
        return terms.stream()
                .filter(term -> term != null && !term.isBlank())
                .limit(12)
                .collect(Collectors.toList());
    }

    private List<String> personalizedCandidateTerms(List<PetProfile> pets) {
        Set<String> terms = new LinkedHashSet<>();
        for (PetProfile pet : pets) {
            String petType = normalize(pet.getPetType());
            if ("DOG".equals(petType)) {
                terms.addAll(List.of("dog", "puppy"));
            } else if ("CAT".equals(petType)) {
                terms.addAll(List.of("cat", "kitten"));
            } else if ("SMALL_PET".equals(petType)) {
                terms.addAll(List.of("small pet", "rabbit", "hamster"));
            }
            String size = normalizeSearchText(pet.getSize());
            if (!size.isEmpty()) {
                terms.add(size);
            }
            String breed = normalizeSearchText(pet.getBreed());
            if (!breed.isEmpty()) {
                terms.add(breed);
            }
            String lifeStage = PetProfileResponse.resolveLifeStage(pet.getBirthday());
            if ("JUNIOR".equals(lifeStage)) {
                terms.add("CAT".equals(petType) ? "kitten" : "DOG".equals(petType) ? "puppy" : "junior");
            } else if ("SENIOR".equals(lifeStage)) {
                terms.add("senior");
            } else if ("ADULT".equals(lifeStage)) {
                terms.add("adult");
            }
            if (terms.size() >= 12) {
                break;
            }
        }
        return terms.stream().limit(12).collect(Collectors.toList());
    }

    private int personalizedPetProfileLimit() {
        return legacyProductListLimit("pet-profile.max-per-user", 10, 50);
    }

    private Map<Long, Category> loadCategoryLookupForProducts(List<Product> products) {
        Map<Long, Category> lookup = new LinkedHashMap<>();
        Set<Long> pendingIds = products == null
                ? new LinkedHashSet<>()
                : products.stream()
                .map(Product::getCategoryId)
                .filter(id -> id != null && id > 0)
                .collect(Collectors.toCollection(LinkedHashSet::new));
        int depth = 0;
        while (!pendingIds.isEmpty() && depth < 8) {
            List<Long> ids = new ArrayList<>(pendingIds);
            pendingIds.clear();
            categoryRepository.findAllById(ids).forEach(category -> {
                if (category == null || category.getId() == null || lookup.containsKey(category.getId())) {
                    return;
                }
                lookup.put(category.getId(), category);
                Long parentId = category.getParentId();
                if (parentId != null && parentId > 0 && !lookup.containsKey(parentId)) {
                    pendingIds.add(parentId);
                }
            });
            depth++;
        }
        return lookup;
    }

    public List<Product> findRelatedProducts(Long productId, Long categoryId) {
        if (productId == null || categoryId == null) {
            return List.of();
        }
        String cacheKey = "related:" + productId + ":" + categoryId;
        return getCachedProducts(cacheKey, () -> enrichReviewStats(productRepository
                .findActiveByCategoryId(categoryId, PageRequest.of(0, 14))
                .stream()
                .filter(product -> !productId.equals(product.getId()))
                .filter(this::isPublicCatalogProduct)
                .filter(this::hasSellableStock)
                .limit(8)
                .collect(Collectors.toList())));
    }

    @Override
    public List<BoughtTogetherProductResponse> findFrequentlyBoughtTogether(Long productId, int limit) {
        if (productId == null || productId <= 0) {
            return List.of();
        }
        int normalizedLimit = Math.max(1, Math.min(limit <= 0 ? DEFAULT_FBT_LIMIT : limit, MAX_FBT_LIMIT));
        String cacheKey = "fbt:" + productId + ":" + normalizedLimit;
        return getCachedBoughtTogether(cacheKey, () -> findFrequentlyBoughtTogetherUncached(productId, normalizedLimit, false));
    }

    @Override
    public List<BoughtTogetherProductResponse> findAdminFrequentlyBoughtTogether(Long productId, int limit) {
        if (productId == null || productId <= 0) {
            return List.of();
        }
        int normalizedLimit = Math.max(1, Math.min(limit <= 0 ? DEFAULT_FBT_LIMIT : limit, MAX_FBT_LIMIT));
        return findFrequentlyBoughtTogetherUncached(productId, normalizedLimit, true);
    }

    private List<BoughtTogetherProductResponse> findFrequentlyBoughtTogetherUncached(Long productId, int limit, boolean includeNonPublicAnchor) {
        Product anchor = includeNonPublicAnchor
                ? findById(productId).orElse(null)
                : findPublicById(productId).orElse(null);
        if (anchor == null) {
            return List.of();
        }
        List<BoughtTogetherProductResponse> items = new ArrayList<>(limit);
        Set<Long> seenIds = new LinkedHashSet<>();
        seenIds.add(productId);

        if (orderItemRepository != null) {
            int fetchLimit = Math.min(40, Math.max(limit * 3, 12));
            List<Map<String, Object>> coPurchasedRows = orderItemRepository.findCoPurchasedProducts(
                    productId, CO_PURCHASE_PAID_STATUSES, fetchLimit);
            Map<Long, Long> countsByProductId = new LinkedHashMap<>();
            if (coPurchasedRows != null) {
                for (Map<String, Object> row : coPurchasedRows) {
                    Long coProductId = extractMapLong(row, "productId");
                    Long count = extractMapLong(row, "coPurchaseCount");
                    if (coProductId != null && coProductId > 0 && !productId.equals(coProductId)
                            && count != null && count > 0) {
                        countsByProductId.putIfAbsent(coProductId, count);
                    }
                }
            }
            if (!countsByProductId.isEmpty()) {
                List<Product> fetched = enrichReviewStats(productRepository.findAllById(countsByProductId.keySet()));
                Map<Long, Product> productById = new LinkedHashMap<>();
                if (fetched != null) {
                    for (Product candidate : fetched) {
                        if (candidate != null && candidate.getId() != null) {
                            productById.put(candidate.getId(), candidate);
                        }
                    }
                }
                for (Map.Entry<Long, Long> entry : countsByProductId.entrySet()) {
                    if (items.size() >= limit) {
                        break;
                    }
                    Product candidate = productById.get(entry.getKey());
                    if (candidate == null
                            || !seenIds.add(candidate.getId())
                            || !isPublicCatalogProduct(candidate)
                            || !hasSellableStock(candidate)) {
                        continue;
                    }
                    items.add(BoughtTogetherProductResponse.from(candidate, entry.getValue(), FBT_SOURCE_CO_PURCHASE));
                }
            }
        }

        if (items.size() < limit && anchor.getCategoryId() != null) {
            int fallbackWindow = Math.max(14, limit * 3);
            List<Product> categoryCandidates = enrichReviewStats(
                    productRepository.findActiveByCategoryId(anchor.getCategoryId(), PageRequest.of(0, fallbackWindow)));
            if (categoryCandidates != null) {
                for (Product candidate : categoryCandidates) {
                    if (items.size() >= limit) {
                        break;
                    }
                    if (candidate == null
                            || candidate.getId() == null
                            || !seenIds.add(candidate.getId())
                            || !isPublicCatalogProduct(candidate)
                            || !hasSellableStock(candidate)) {
                        continue;
                    }
                    items.add(BoughtTogetherProductResponse.from(candidate, 0L, FBT_SOURCE_CATEGORY_FALLBACK));
                }
            }
        }

        return items;
    }

    private Long extractMapLong(Map<String, Object> row, String key) {
        if (row == null || row.isEmpty()) {
            return null;
        }
        Object raw = row.get(key);
        if (raw == null) {
            raw = row.get(key.toLowerCase(Locale.ROOT));
        }
        if (raw == null) {
            raw = row.get(key.toUpperCase(Locale.ROOT));
        }
        if (raw == null) {
            for (Map.Entry<String, Object> entry : row.entrySet()) {
                if (entry.getKey() != null && entry.getKey().equalsIgnoreCase(key)) {
                    raw = entry.getValue();
                    break;
                }
            }
        }
        if (raw == null) {
            return null;
        }
        if (raw instanceof Number) {
            return ((Number) raw).longValue();
        }
        String text = String.valueOf(raw).trim();
        if (text.isEmpty()) {
            return null;
        }
        try {
            return Long.parseLong(text);
        } catch (NumberFormatException ex) {
            log.debug("Ignoring non-numeric co-purchase field {}={}", key, text, ex);
            return null;
        }
    }

    @Override
    public List<Product> findPersonalizedRecommendations(Long userId) {
        if (userId == null) {
            return List.of();
        }
        return getCachedProducts("personalized:" + userId, () -> findPersonalizedRecommendationsUncached(userId));
    }

    @Override
    public void clearPersonalizedRecommendationCache(Long userId) {
        if (userId == null) {
            return;
        }
        productSearchCache.remove("personalized:" + userId);
    }

    private List<Product> findPersonalizedRecommendationsUncached(Long userId) {
        List<PetProfile> pets = petProfileMapper.findByUserId(userId, personalizedPetProfileLimit());
        if (pets == null || pets.isEmpty()) {
            return List.of();
        }
        int candidateWindow = recommendationCandidateWindow(12, 160);
        List<Product> products = boundedRecommendationCandidates(personalizedCandidateTerms(pets), candidateWindow);
        Map<Long, Category> categories = loadCategoryLookupForProducts(products);

        return enrichReviewStats(products.stream()
                .map(product -> new ProductScore(product, scoreForPets(product, categories, pets)))
                .filter(entry -> entry.score > 0)
                .sorted(Comparator
                        .comparingInt((ProductScore entry) -> entry.score).reversed()
                        .thenComparingInt(entry -> personalizedRecommendationPriority(entry.product))
                        .thenComparing(entry -> entry.product.getReviewCount() == null ? 0L : entry.product.getReviewCount(), Comparator.reverseOrder())
                        .thenComparing(entry -> entry.product.getId()))
                .limit(12)
                .map(entry -> entry.product)
                .collect(Collectors.toList()));
    }

    @Override
    public ProductImportResult previewImportCsv(MultipartFile file) {
        return processCsvImport(file, true);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public ProductImportResult importCsv(MultipartFile file) {
        return processCsvImport(file, false);
    }

    private ProductImportResult processCsvImport(MultipartFile file, boolean preview) {
        ProductImportResult result = new ProductImportResult();
        result.setImportId(UUID.randomUUID().toString());
        result.setPreview(preview);
        result.setMaxRows(normalizedImportMaxRows());
        result.setMaxFileSizeBytes(normalizedImportMaxFileSizeBytes());
        populateImportFileMetadata(file, result);
        if (!validateImportFile(file, result)) {
            result.setStatus(importStatus(preview, result));
            return result;
        }
        populateImportFileFingerprint(file, result);
        Set<Long> importedIds = new HashSet<>();
        Set<String> importedTargetIdentities = new HashSet<>();
        Set<String> importedVariantSkus = new HashSet<>();
        ImportCategoryLookup categoryLookup = loadImportCategoryLookup();
        Map<String, Set<Long>> existingVariantSkuOwners = null;
        List<ProductImportRow> importRows = new ArrayList<>();
        try (BufferedReader reader = importCsvReader(file)) {
            List<CsvUtils.Record> records = CsvUtils.parseRecords(reader);
            Map<String, Integer> headerIndex = null;
            int headerColumnCount = 0;
            if (!records.isEmpty()) {
                List<String> firstValues = new ArrayList<>(records.get(0).getValues());
                if (!firstValues.isEmpty()) {
                    firstValues.set(0, firstValues.get(0).replace("\uFEFF", ""));
                }
                if (isProductImportHeader(firstValues)) {
                    headerIndex = productImportHeaderIndex(firstValues);
                    headerColumnCount = firstValues.size();
                }
            }
            Map<Long, Product> existingProducts = loadExistingImportProducts(records, headerIndex);
            for (int i = 0; i < records.size(); i++) {
                CsvUtils.Record record = records.get(i);
                List<String> values = new ArrayList<>(record.getValues());
                int rowNumber = record.getLineNumber();
                if (i == 0 && !values.isEmpty()) {
                    values.set(0, values.get(0).replace("\uFEFF", ""));
                }
                if (i == 0 && isProductImportHeader(values)) {
                    headerIndex = productImportHeaderIndex(values);
                    headerColumnCount = values.size();
                    List<String> duplicateHeaders = duplicateImportHeaders(values);
                    if (!duplicateHeaders.isEmpty()) {
                        result.addError(
                                rowNumber,
                                duplicateHeaders.size() == 1 ? duplicateHeaders.get(0) : null,
                                "CSV header contains duplicate import columns: " + String.join(", ", duplicateHeaders)
                        );
                        break;
                    }
                    List<String> unsupportedHeaders = unsupportedImportHeaders(values);
                    if (!unsupportedHeaders.isEmpty()) {
                        result.addError(
                                rowNumber,
                                null,
                                "CSV header contains unsupported import columns: " + String.join(", ", unsupportedHeaders)
                                        + ". Remove or rename unsupported columns before import."
                        );
                        break;
                    }
                    List<String> missingHeaders = missingRequiredImportHeaders(headerIndex);
                    if (!missingHeaders.isEmpty()) {
                        result.addError(rowNumber, "CSV header missing required columns: " + String.join(", ", missingHeaders));
                        break;
                    }
                    populateImportUpdateFields(result, importUpdateFields(headerIndex));
                    continue;
                }
                if (values.stream().allMatch(value -> value == null || value.trim().isEmpty())) {
                    continue;
                }
                if (result.getTotalRows() >= normalizedImportMaxRows()) {
                    result.addError(rowNumber, "CSV row limit exceeded. Maximum rows: " + normalizedImportMaxRows());
                    break;
                }

                result.setTotalRows(result.getTotalRows() + 1);
                try {
                    validateImportRowColumnCount(values, headerIndex, headerColumnCount);
                    Product product = toProduct(values, headerIndex, categoryLookup);
                    Set<String> updateFields = importUpdateFields(headerIndex);
                    populateImportUpdateFields(result, updateFields);
                    Product existingProduct = null;
                    if (product.getId() != null) {
                        requirePositive(product.getId(), "id");
                        existingProduct = existingProducts.get(product.getId());
                        if (existingProduct == null) {
                            throw new IllegalArgumentException("id does not exist: " + product.getId() + ". Leave id blank to create a new product.");
                        }
                    }
                    validateImportedProduct(product, importedIds, categoryLookup, updateFields, existingProduct != null);
                    validateImportTargetIdentity(existingProduct, product, importedTargetIdentities, updateFields);
                    validateImportVariantSkusAcrossFile(product.getVariants(), importedVariantSkus);
                    if (importHasVariantSku(product.getVariants()) && existingVariantSkuOwners == null) {
                        existingVariantSkuOwners = loadExistingVariantSkuOwners();
                    }
                    validateImportVariantSkusAgainstExisting(product.getVariants(), existingVariantSkuOwners, existingProduct == null ? null : existingProduct.getId());
                    validateMergedImportUpdate(existingProduct, product, updateFields);
                    validateImportProductNameDoesNotDuplicateExisting(existingProduct, product, updateFields);
                    if (existingProduct != null) {
                        result.setUpdated(result.getUpdated() + 1);
                    } else {
                        result.setCreated(result.getCreated() + 1);
                    }
                    importRows.add(new ProductImportRow(product, existingProduct, updateFields));
                } catch (Exception ex) {
                    result.addError(rowNumber, importFieldFromException(ex), ex.getMessage());
                }
            }
        } catch (Exception ex) {
            result.addError(0, "Failed to read CSV: " + ex.getMessage());
        }
        if (result.getFailed() == 0 && result.getTotalRows() == 0) {
            result.addError(0, "CSV file does not contain any product rows");
        }
        result.setReadyToImport(result.getFailed() == 0 && result.getTotalRows() > 0);
        if (!preview && result.isReadyToImport()) {
            try {
                List<Long> restockedIds = new ArrayList<>();
                for (ProductImportRow row : importRows) {
                    Integer previousStock = row.existingProduct == null
                            ? null
                            : (row.existingProduct.getStock() == null ? 0 : row.existingProduct.getStock());
                    Product saved = saveImportRow(row);
                    invalidateProductSearchCacheForProduct(saved);
                    Product persisted = saved != null ? saved : row.existingProduct;
                    if (previousStock != null
                            && previousStock <= 0
                            && persisted != null
                            && persisted.getId() != null
                            && persisted.getStock() != null
                            && persisted.getStock() > 0
                            && ProductStatusUtils.isPublicProduct(persisted)) {
                        restockedIds.add(persisted.getId());
                    }
                }
                result.setApplied(true);
                evictCategoryReferenceCache();
                if (!restockedIds.isEmpty()) {
                    scheduleRestockNotificationsAfterCommit(restockedIds);
                }
            } catch (RuntimeException ex) {
                markCurrentTransactionRollbackOnly();
                result.setApplied(false);
                result.setReadyToImport(false);
                result.addError(0, "Failed to write product import: " + safeImportExceptionMessage(ex));
            }
        }
        result.setStatus(importStatus(preview, result));
        return result;
    }

    private Map<Long, Product> loadExistingImportProducts(List<CsvUtils.Record> records, Map<String, Integer> headerIndex) {
        if (productRepository == null || records == null || records.isEmpty()) {
            return Map.of();
        }
        if (headerIndex != null && (!duplicateImportHeaders(records.get(0).getValues()).isEmpty()
                || !unsupportedImportHeaders(records.get(0).getValues()).isEmpty()
                || !missingRequiredImportHeaders(headerIndex).isEmpty())) {
            return Map.of();
        }

        int maxRows = normalizedImportMaxRows();
        int totalRows = 0;
        Set<Long> ids = new LinkedHashSet<>();
        for (int i = 0; i < records.size() && totalRows < maxRows; i++) {
            List<String> values = new ArrayList<>(records.get(i).getValues());
            if (i == 0 && !values.isEmpty()) {
                values.set(0, values.get(0).replace("\uFEFF", ""));
            }
            if (i == 0 && headerIndex != null) {
                continue;
            }
            if (values.stream().allMatch(value -> value == null || value.trim().isEmpty())) {
                continue;
            }
            totalRows++;
            String rawId = importValue(values, headerIndex, "id", 0);
            if (rawId == null || rawId.isBlank()) {
                continue;
            }
            try {
                long id = Long.parseLong(rawId);
                if (id > 0) {
                    ids.add(id);
                }
            } catch (NumberFormatException ignored) {
                log.debug("Skipping non-numeric product import ID '{}'; row parser will report field error", rawId);
            }
        }
        if (ids.isEmpty()) {
            return Map.of();
        }
        List<Product> products = productRepository.findAllById(new ArrayList<>(ids));
        if (products == null || products.isEmpty()) {
            return Map.of();
        }
        return products.stream()
                .filter(product -> product != null && product.getId() != null)
                .collect(Collectors.toMap(Product::getId, product -> product, (left, right) -> left, LinkedHashMap::new));
    }

    private BufferedReader importCsvReader(MultipartFile file) throws IOException {
        PushbackInputStream input = new PushbackInputStream(file.getInputStream(), 3);
        byte[] bom = new byte[3];
        int bytesRead = input.read(bom);
        int skip = 0;
        Charset charset = StandardCharsets.UTF_8;
        if (bytesRead >= 3
                && (bom[0] & 0xFF) == 0xEF
                && (bom[1] & 0xFF) == 0xBB
                && (bom[2] & 0xFF) == 0xBF) {
            skip = 3;
        } else if (bytesRead >= 2
                && (bom[0] & 0xFF) == 0xFF
                && (bom[1] & 0xFF) == 0xFE) {
            charset = StandardCharsets.UTF_16LE;
            skip = 2;
        } else if (bytesRead >= 2
                && (bom[0] & 0xFF) == 0xFE
                && (bom[1] & 0xFF) == 0xFF) {
            charset = StandardCharsets.UTF_16BE;
            skip = 2;
        }
        if (bytesRead > skip) {
            input.unread(bom, skip, bytesRead - skip);
        }
        return new BufferedReader(new InputStreamReader(input, charset));
    }

    private void validateImportRowColumnCount(List<String> values, Map<String, Integer> headerIndex, int headerColumnCount) {
        int expectedColumns = headerIndex == null ? LEGACY_IMPORT_COLUMN_COUNT : headerColumnCount;
        if (values == null || values.size() <= expectedColumns) {
            return;
        }
        boolean extraData = values.subList(expectedColumns, values.size()).stream()
                .anyMatch(value -> value != null && !value.trim().isEmpty());
        if (extraData) {
            if (headerIndex == null) {
                throw new IllegalArgumentException("CSV row contains unsupported extra columns after the legacy import fields");
            }
            throw new IllegalArgumentException("CSV row contains values beyond the header columns. Remove extra cells or add supported headers before import.");
        }
    }

    private void markCurrentTransactionRollbackOnly() {
        try {
            TransactionAspectSupport.currentTransactionStatus().setRollbackOnly();
        } catch (NoTransactionException ex) {
            log.debug("No active transaction to mark rollback-only during product import; reason={}", ex.getMessage());
        }
    }

    private String safeImportExceptionMessage(RuntimeException ex) {
        String message = ex == null ? null : ex.getMessage();
        return message == null || message.isBlank() ? "database write failed" : normalizeImportText(message);
    }

    private String importStatus(boolean preview, ProductImportResult result) {
        if (preview) {
            return result.isReadyToImport()
                    ? ProductImportResult.STATUS_PREVIEW_READY
                    : ProductImportResult.STATUS_PREVIEW_BLOCKED;
        }
        return result.isApplied()
                ? ProductImportResult.STATUS_APPLIED
                : ProductImportResult.STATUS_REJECTED;
    }

    private void populateImportFileFingerprint(MultipartFile file, ProductImportResult result) {
        if (file == null || file.isEmpty()) {
            return;
        }
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(file.getBytes());
            StringBuilder hex = new StringBuilder(hash.length * 2);
            for (byte value : hash) {
                hex.append(String.format("%02x", value));
            }
            result.setFileSha256(hex.toString());
        } catch (Exception ex) {
            result.addError(0, "Failed to fingerprint CSV file");
        }
    }

    private void populateImportFileMetadata(MultipartFile file, ProductImportResult result) {
        if (file == null || result == null) {
            return;
        }
        result.setFilename(safeImportFilename(file.getOriginalFilename()));
        result.setSizeBytes(Math.max(0L, file.getSize()));
    }

    private String safeImportFilename(String filename) {
        String normalized = normalizeImportText(filename);
        if (normalized == null || normalized.isBlank()) {
            return null;
        }
        String portable = normalized.replace('\\', '/');
        int slashIndex = portable.lastIndexOf('/');
        return slashIndex >= 0 ? portable.substring(slashIndex + 1) : portable;
    }

    private boolean isProductImportHeader(List<String> values) {
        List<String> normalizedHeaders = values.stream()
                .map(this::normalizeImportHeader)
                .filter(header -> !header.isBlank())
                .collect(Collectors.toList());
        Set<String> headers = values.stream()
                .map(this::normalizeImportHeader)
                .filter(header -> !header.isBlank())
                .collect(Collectors.toCollection(LinkedHashSet::new));
        if (headers.containsAll(REQUIRED_IMPORT_HEADERS)) {
            return true;
        }
        long knownHeaders = headers.stream()
                .filter(SUPPORTED_IMPORT_HEADERS::contains)
                .count();
        if (headers.contains("id") && (knownHeaders >= 2 || normalizedHeaders.get(0).equals("id"))) {
            return true;
        }
        return knownHeaders >= 3;
    }

    private Map<String, Integer> productImportHeaderIndex(List<String> values) {
        Map<String, Integer> index = new LinkedHashMap<>();
        for (int i = 0; i < values.size(); i++) {
            String header = normalizeImportHeader(values.get(i));
            if (!header.isEmpty()) {
                index.put(header, i);
            }
        }
        return index;
    }

    private List<String> duplicateImportHeaders(List<String> values) {
        Set<String> seen = new HashSet<>();
        Set<String> duplicates = new LinkedHashSet<>();
        for (String value : values) {
            String header = normalizeImportHeader(value);
            if (header.isEmpty() || !SUPPORTED_IMPORT_HEADERS.contains(header)) {
                continue;
            }
            if (!seen.add(header)) {
                duplicates.add(displayImportHeader(header));
            }
        }
        return new ArrayList<>(duplicates);
    }

    private List<String> unsupportedImportHeaders(List<String> values) {
        Set<String> unsupported = new LinkedHashSet<>();
        for (String value : values) {
            String header = normalizeImportHeader(value);
            if (header.isEmpty() || SUPPORTED_IMPORT_HEADERS.contains(header)) {
                continue;
            }
            String rawHeader = value == null ? "" : value.trim().replace("\uFEFF", "");
            unsupported.add(rawHeader.isBlank() ? header : rawHeader);
        }
        return new ArrayList<>(unsupported);
    }

    private String normalizeImportHeader(String header) {
        if (header == null) {
            return "";
        }
        String normalized = header.trim().replace("\uFEFF", "").toLowerCase(Locale.ROOT);
        String compact = normalized.replaceAll("[^a-z0-9]", "");
        if (compact.isBlank()) {
            return "";
        }
        return IMPORT_HEADER_ALIASES.getOrDefault(compact, compact);
    }

    private List<String> missingRequiredImportHeaders(Map<String, Integer> headerIndex) {
        if (headerIndex.containsKey("id")) {
            if (importUpdateFields(headerIndex).isEmpty()) {
                return List.of("at least one editable column besides id");
            }
            return List.of();
        }
        List<String> missingHeaders = REQUIRED_IMPORT_HEADERS.stream()
                .filter(header -> !"categoryid".equals(header))
                .filter(header -> !headerIndex.containsKey(header))
                .map(this::displayImportHeader)
                .collect(Collectors.toCollection(ArrayList::new));
        if (!headerIndex.containsKey("categoryid") && !headerIndex.containsKey("categoryname")) {
            missingHeaders.add("categoryId or categoryName");
        }
        return missingHeaders;
    }

    private String displayImportHeader(String normalizedHeader) {
        return IMPORT_HEADER_DISPLAY_NAMES.getOrDefault(normalizedHeader, normalizedHeader);
    }

    private Product saveImportRow(ProductImportRow row) {
        if (row.existingProduct != null) {
            int previousStock = row.existingProduct.getStock() == null ? 0 : row.existingProduct.getStock();
            mergeForImport(row.existingProduct, row.importedProduct, row.updateFields);
            Product saved = productRepository.save(row.existingProduct);
            recordImportStockLedgerMovement(saved != null ? saved : row.existingProduct, previousStock, false);
            return saved;
        }
        row.importedProduct.setId(null);
        reconcileVariantStock(row.importedProduct);
        applyOutOfStockFeaturedHygiene(row.importedProduct);
        Product saved = productRepository.save(row.importedProduct);
        recordImportStockLedgerMovement(saved != null ? saved : row.importedProduct, 0, true);
        return saved;
    }

    private void recordImportStockLedgerMovement(Product product, int previousStock, boolean created) {
        if (inventoryStockLedgerService == null || product == null || product.getId() == null) {
            return;
        }
        int newStock = product.getStock() == null ? 0 : product.getStock();
        int delta = newStock - previousStock;
        if (delta == 0) {
            return;
        }
        inventoryStockLedgerService.recordMovement(
                product.getId(),
                "IMPORT",
                delta,
                previousStock,
                newStock,
                "CSV_IMPORT",
                String.valueOf(product.getId()),
                resolveCurrentActorName(),
                created ? "CSV import created product stock" : "CSV import stock update");
    }

    private Set<String> importUpdateFields(Map<String, Integer> headerIndex) {
        if (headerIndex == null) {
            return new LinkedHashSet<>(FULL_IMPORT_UPDATE_FIELDS);
        }
        return headerIndex.keySet().stream()
                .map(IMPORT_HEADER_UPDATE_FIELDS::get)
                .filter(field -> field != null && !field.equals("id"))
                .collect(Collectors.toCollection(LinkedHashSet::new));
    }

    private void populateImportUpdateFields(ProductImportResult result, Set<String> updateFields) {
        if (result == null || result.getUpdateFields() == null || !result.getUpdateFields().isEmpty()) {
            return;
        }
        result.setUpdateFields(FULL_IMPORT_UPDATE_FIELDS.stream()
                .filter(updateFields::contains)
                .collect(Collectors.toList()));
    }

    private boolean validateImportFile(MultipartFile file, ProductImportResult result) {
        if (file == null || file.isEmpty()) {
            result.addError(0, "CSV file is required");
            return false;
        }
        long maxBytes = normalizedImportMaxFileSizeBytes();
        if (file.getSize() > maxBytes) {
            result.addError(0, "CSV file is too large. Maximum size: " + maxBytes + " bytes");
            return false;
        }
        String filename = String.valueOf(file.getOriginalFilename() == null ? "" : file.getOriginalFilename()).trim().toLowerCase(Locale.ROOT);
        if (!filename.endsWith(".csv")) {
            result.addError(0, "Only .csv product imports are supported");
            return false;
        }
        return true;
    }

    private int normalizedImportMaxRows() {
        return Math.max(1, runtimeConfig.getInt("product.import.max-rows", 1000));
    }

    private long normalizedImportMaxFileSizeBytes() {
        return Math.max(1024L, runtimeConfig.getLong("product.import.max-file-size-bytes", 1048576));
    }

    private Product toProduct(List<String> values) {
        return toProduct(values, null, ImportCategoryLookup.empty());
    }

    private Product toProduct(List<String> values, Map<String, Integer> headerIndex, ImportCategoryLookup categoryLookup) {
        if (headerIndex == null && values.size() < 6) {
            throw new IllegalArgumentException("Expected at least 6 columns: id,name,description,price,stock,categoryId");
        }

        Product product = new Product();
        product.setId(parseLong(importValue(values, headerIndex, "id", 0), false, "id"));
        product.setName(headerRequired(headerIndex, "name")
                ? required(importValue(values, headerIndex, "name", 1), "name")
                : importValue(values, headerIndex, "name", 1));
        product.setDescription(importValue(values, headerIndex, "description", 2));
        product.setPrice(parseDecimal(importValue(values, headerIndex, "price", 3), headerRequired(headerIndex, "price"), "price"));
        product.setStock(parseInteger(importValue(values, headerIndex, "stock", 4), headerRequired(headerIndex, "stock"), "stock"));
        product.setCategoryId(resolveImportCategoryId(
                importValue(values, headerIndex, "categoryId", 5),
                importValue(values, headerIndex, "categoryName", -1),
                categoryLookup,
                categoryRequired(headerIndex)));
        product.setImageUrl(importValue(values, headerIndex, "imageUrl", 6));
        product.setIsFeatured(parseBoolean(importValue(values, headerIndex, "isFeatured", 7), "isFeatured"));
        product.setBrand(importValue(values, headerIndex, "brand", 8));
        product.setOriginalPrice(parseDecimal(importValue(values, headerIndex, "originalPrice", 9), false, "originalPrice"));
        product.setDiscount(parseInteger(importValue(values, headerIndex, "discount", 10), false, "discount"));
        product.setLimitedTimePrice(parseDecimal(importValue(values, headerIndex, "limitedTimePrice", 11), false, "limitedTimePrice"));
        product.setLimitedTimeStartAt(parseDateTime(importValue(values, headerIndex, "limitedTimeStartAt", 12), "limitedTimeStartAt"));
        product.setLimitedTimeEndAt(parseDateTime(importValue(values, headerIndex, "limitedTimeEndAt", 13), "limitedTimeEndAt"));
        product.setTag(importValue(values, headerIndex, "tag", 14));
        boolean hasDetailContentColumn = headerIndex != null ? headerIndex.containsKey("detailcontent") : values.size() > 20;
        String status = importValue(values, headerIndex, "status", hasDetailContentColumn ? 20 : 19);
        product.setStatus(normalizeImportedStatus(status));
        product.setImages(importValue(values, headerIndex, "images", 15));
        product.setSpecifications(importValue(values, headerIndex, "specifications", 16));
        product.setDetailContent(headerIndex != null || hasDetailContentColumn ? importValue(values, headerIndex, "detailContent", 17) : null);
        product.setWarranty(importValue(values, headerIndex, "warranty", hasDetailContentColumn ? 18 : 17));
        product.setShipping(importValue(values, headerIndex, "shipping", hasDetailContentColumn ? 19 : 18));
        product.setFreeShipping(parseBoolean(importValue(values, headerIndex, "freeShipping", hasDetailContentColumn ? 21 : 20), "freeShipping"));
        product.setFreeShippingThreshold(parseDecimal(importValue(values, headerIndex, "freeShippingThreshold", hasDetailContentColumn ? 22 : 21), false, "freeShippingThreshold"));
        product.setBestSellerRank(parseInteger(importValue(values, headerIndex, "bestSellerRank", -1), false, "bestSellerRank"));
        product.setVariants(importValue(values, headerIndex, "variants", hasDetailContentColumn ? 23 : 22));
        return product;
    }

    private String importValue(List<String> values, Map<String, Integer> headerIndex, String field, int fallbackIndex) {
        if (headerIndex != null) {
            Integer index = headerIndex.get(field.toLowerCase(Locale.ROOT));
            return index == null ? null : value(values, index);
        }
        return value(values, fallbackIndex);
    }

    private boolean headerRequired(Map<String, Integer> headerIndex, String field) {
        return headerIndex == null || headerIndex.containsKey(field.toLowerCase(Locale.ROOT));
    }

    private boolean categoryRequired(Map<String, Integer> headerIndex) {
        return headerIndex == null || headerIndex.containsKey("categoryid") || headerIndex.containsKey("categoryname");
    }

    private ImportCategoryLookup loadImportCategoryLookup() {
        if (categoryRepository == null) {
            return ImportCategoryLookup.empty();
        }
        List<Category> categories = loadImportCategories();
        Set<Long> ids = categories.stream()
                .map(Category::getId)
                .filter(id -> id != null && id > 0)
                .collect(Collectors.toCollection(LinkedHashSet::new));
        Map<Long, Category> byId = categories.stream()
                .filter(category -> category.getId() != null)
                .collect(Collectors.toMap(Category::getId, category -> category, (left, right) -> left));
        Map<String, Long> names = new LinkedHashMap<>();
        Map<Long, Set<String>> namesById = new LinkedHashMap<>();
        Set<String> ambiguousNames = new HashSet<>();
        for (Category category : categories) {
            if (category.getId() == null || category.getId() <= 0) {
                continue;
            }
            registerImportCategoryName(names, ambiguousNames, namesById, category.getName(), category.getId());
            registerImportCategoryName(names, ambiguousNames, namesById, importCategoryPath(category, byId), category.getId());
        }
        return new ImportCategoryLookup(ids, names, namesById, ambiguousNames, true);
    }

    private List<Category> loadImportCategories() {
        int pageSize = legacyProductListLimit(
                "product.import.category-scan-page-size",
                500,
                HARD_PRODUCT_IMPORT_CATEGORY_PAGE_SIZE);
        List<Category> categories = new ArrayList<>();
        for (int page = 0; ; page++) {
            List<Category> batch = categoryRepository.findAllByOrderByLevelAscParentIdAscNameAscIdAsc(
                    PageRequest.of(page, pageSize));
            if (batch == null || batch.isEmpty()) {
                break;
            }
            categories.addAll(batch);
            if (batch.size() < pageSize) {
                break;
            }
        }
        return categories;
    }

    private void registerImportCategoryName(Map<String, Long> names, Set<String> ambiguousNames, Map<Long, Set<String>> namesById, String value, Long id) {
        String key = normalizeImportCategoryName(value);
        if (key.isBlank()) {
            return;
        }
        namesById.computeIfAbsent(id, ignored -> new LinkedHashSet<>()).add(key);
        Long existing = names.get(key);
        if (existing != null && !existing.equals(id)) {
            ambiguousNames.add(key);
            names.remove(key);
            return;
        }
        if (!ambiguousNames.contains(key)) {
            names.put(key, id);
        }
    }

    private String importCategoryPath(Category category, Map<Long, Category> byId) {
        LinkedList<String> parts = new LinkedList<>();
        Set<Long> visited = new HashSet<>();
        Category current = category;
        while (current != null && current.getId() != null && visited.add(current.getId())) {
            if (current.getName() != null && !current.getName().isBlank()) {
                parts.addFirst(current.getName());
            }
            current = current.getParentId() == null ? null : byId.get(current.getParentId());
        }
        return String.join(" > ", parts);
    }

    private Long resolveImportCategoryId(String rawCategoryId, String rawCategoryName, ImportCategoryLookup categoryLookup, boolean required) {
        Long categoryId = parseLong(rawCategoryId, false, "categoryId");
        String categoryName = normalizeImportText(rawCategoryName);
        if (categoryId != null) {
            validateImportCategoryNameMatchesId(categoryId, categoryName, categoryLookup);
            return categoryId;
        }
        if (categoryName == null || categoryName.isBlank()) {
            if (!required) {
                return null;
            }
            throw new IllegalArgumentException("categoryId or categoryName is required");
        }
        return resolveImportCategoryName(categoryName, categoryLookup);
    }

    private void validateImportCategoryNameMatchesId(Long categoryId, String categoryName, ImportCategoryLookup categoryLookup) {
        if (categoryId == null || categoryName == null || categoryName.isBlank() || categoryLookup == null) {
            return;
        }
        String key = normalizeImportCategoryName(categoryName);
        Set<String> knownNames = categoryLookup.namesById.getOrDefault(categoryId, Set.of());
        if (knownNames.contains(key)) {
            return;
        }
        Long resolvedId = resolveImportCategoryName(categoryName, categoryLookup);
        if (!categoryId.equals(resolvedId)) {
            throw new IllegalArgumentException("categoryName does not match categoryId: " + categoryName);
        }
    }

    private Long resolveImportCategoryName(String categoryName, ImportCategoryLookup categoryLookup) {
        String key = normalizeImportCategoryName(categoryName);
        if (categoryLookup.ambiguousNames.contains(key)) {
            throw new IllegalArgumentException("categoryName matches multiple categories: " + categoryName);
        }
        Long resolvedId = categoryLookup.names.get(key);
        if (resolvedId == null) {
            throw new IllegalArgumentException("categoryName does not exist: " + categoryName);
        }
        return resolvedId;
    }

    private String normalizeImportCategoryName(String value) {
        if (value == null) {
            return "";
        }
        return value.trim()
                .replace('\\', '>')
                .replace('/', '>')
                .replaceAll("\\s*>\\s*", ">")
                .replaceAll("\\s+", " ")
                .toLowerCase(Locale.ROOT);
    }

    private void validateImportedProduct(Product product, Set<Long> importedIds, ImportCategoryLookup categoryLookup, Set<String> updateFields, boolean existingProduct) {
        if (product.getId() != null) {
            requirePositive(product.getId(), "id");
            if (!importedIds.add(product.getId())) {
                throw new IllegalArgumentException("id appears more than once in this file");
            }
        }
        boolean newProduct = !existingProduct;
        if (newProduct || updateFields.contains("name")) {
            required(product.getName(), "name");
        }
        if (newProduct || updateFields.contains("price")) {
            requirePresent(product.getPrice(), "price");
        }
        if (newProduct || updateFields.contains("stock")) {
            requirePresent(product.getStock(), "stock");
        }
        if (newProduct || updateFields.contains("categoryId")) {
            requirePresent(product.getCategoryId(), "categoryId");
        }
        requireLength(product.getName(), 200, "name");
        requireLength(product.getDescription(), 1000, "description");
        requireLength(product.getBrand(), 120, "brand");
        requireLength(product.getTag(), 80, "tag");
        requireLength(product.getWarranty(), 500, "warranty");
        requireLength(product.getShipping(), 500, "shipping");
        requireNonNegative(product.getPrice(), "price");
        requireNonNegative(product.getOriginalPrice(), "originalPrice");
        requireNonNegative(product.getLimitedTimePrice(), "limitedTimePrice");
        requireNonNegative(product.getFreeShippingThreshold(), "freeShippingThreshold");
        if (product.getBestSellerRank() != null && product.getBestSellerRank() < 0) {
            throw new IllegalArgumentException("bestSellerRank must be greater than or equal to 0");
        }
        if (product.getOriginalPrice() != null && product.getPrice() != null
                && product.getOriginalPrice().compareTo(product.getPrice()) < 0) {
            throw new IllegalArgumentException("originalPrice must be greater than or equal to price");
        }
        validateLimitedTimePrice(product.getPrice(), product.getLimitedTimePrice());
        if (product.getStock() != null && product.getStock() < 0) {
            throw new IllegalArgumentException("stock must be greater than or equal to 0");
        }
        if (product.getDiscount() != null && (product.getDiscount() < 0 || product.getDiscount() > 100)) {
            throw new IllegalArgumentException("discount must be between 0 and 100");
        }
        if (product.getLimitedTimeStartAt() != null && product.getLimitedTimeEndAt() != null
                && !product.getLimitedTimeEndAt().isAfter(product.getLimitedTimeStartAt())) {
            throw new IllegalArgumentException("limitedTimeEndAt must be after limitedTimeStartAt");
        }
        if (product.getCategoryId() != null && product.getCategoryId() <= 0) {
            throw new IllegalArgumentException("categoryId must be a positive category id");
        }
        if (product.getCategoryId() != null
                && categoryLookup != null
                && categoryLookup.validateIds
                && !categoryLookup.ids.contains(product.getCategoryId())) {
            throw new IllegalArgumentException("categoryId does not exist: " + product.getCategoryId());
        }
        product.setImageUrl(normalizeImportImageUrl(product.getImageUrl(), "imageUrl"));
        product.setImages(normalizeImportImageList(product.getImages()));
        validateImportSpecifications(product.getSpecifications());
        product.setDetailContent(normalizeImportDetailContent(product.getDetailContent()));
        product.setVariants(normalizeImportVariants(product.getVariants()));
        reconcileVariantStock(product);
    }

    private void validateImportTargetIdentity(Product existing, Product imported, Set<String> importedTargetIdentities, Set<String> updateFields) {
        if (imported == null) {
            return;
        }
        String name = existing != null && !updateFields.contains("name") ? existing.getName() : imported.getName();
        Long categoryId = existing != null && !updateFields.contains("categoryId") ? existing.getCategoryId() : imported.getCategoryId();
        if (name == null || categoryId == null) {
            return;
        }
        String identity = categoryId + ":" + normalizeImportProductNameKey(name);
        if (!importedTargetIdentities.add(identity)) {
            throw new IllegalArgumentException("name appears more than once for this category after applying this file");
        }
    }

    private String normalizeImportProductNameKey(String value) {
        return normalizeImportText(value).toLowerCase(Locale.ROOT);
    }

    private void validateMergedImportUpdate(Product existing, Product imported, Set<String> updateFields) {
        if (existing == null) {
            return;
        }
        String name = updateFields.contains("name") ? imported.getName() : existing.getName();
        BigDecimal price = updateFields.contains("price") ? imported.getPrice() : existing.getPrice();
        Integer stock = updateFields.contains("stock") ? imported.getStock() : existing.getStock();
        Long categoryId = updateFields.contains("categoryId") ? imported.getCategoryId() : existing.getCategoryId();
        required(name, "name");
        requirePresent(price, "price");
        requirePresent(stock, "stock");
        requirePresent(categoryId, "categoryId");
        if (updateFields.contains("price") || updateFields.contains("originalPrice")) {
            BigDecimal originalPrice = updateFields.contains("originalPrice")
                    ? imported.getOriginalPrice()
                    : existing.getOriginalPrice();
            if (originalPrice != null && price != null && originalPrice.compareTo(price) < 0) {
                throw new IllegalArgumentException("originalPrice must be greater than or equal to price");
            }
        }
        if (updateFields.contains("price") || updateFields.contains("limitedTimePrice")) {
            BigDecimal limitedTimePrice = updateFields.contains("limitedTimePrice")
                    ? imported.getLimitedTimePrice()
                    : existing.getLimitedTimePrice();
            validateLimitedTimePrice(price, limitedTimePrice);
        }
        if (updateFields.contains("limitedTimeStartAt") || updateFields.contains("limitedTimeEndAt")) {
            LocalDateTime start = updateFields.contains("limitedTimeStartAt")
                    ? imported.getLimitedTimeStartAt()
                    : existing.getLimitedTimeStartAt();
            LocalDateTime end = updateFields.contains("limitedTimeEndAt")
                    ? imported.getLimitedTimeEndAt()
                    : existing.getLimitedTimeEndAt();
            if (start != null && end != null && !end.isAfter(start)) {
                throw new IllegalArgumentException("limitedTimeEndAt must be after limitedTimeStartAt");
            }
        }
    }

    private void validateImportProductNameDoesNotDuplicateExisting(Product existing, Product imported, Set<String> updateFields) {
        String name = existing != null && !updateFields.contains("name") ? existing.getName() : imported.getName();
        Long categoryId = existing != null && !updateFields.contains("categoryId") ? existing.getCategoryId() : imported.getCategoryId();
        if (name == null || name.isBlank() || categoryId == null || productRepository == null) {
            return;
        }
        String normalizedName = normalizeImportText(name);
        Long currentId = existing == null ? null : existing.getId();
        boolean duplicate = currentId == null
                ? productRepository.existsByCategoryIdAndNameIgnoreCase(categoryId, normalizedName)
                : productRepository.existsByCategoryIdAndNameIgnoreCaseAndIdNot(categoryId, normalizedName, currentId);
        if (duplicate) {
            throw new IllegalArgumentException("name already exists in this category: " + normalizedName);
        }
    }

    
    private void validateDirectProductNameUniqueness(Product product) {
        if (product == null || product.getCategoryId() == null) {
            return;
        }
        String name = product.getName() == null ? null : product.getName().trim();
        if (name == null || name.isEmpty()) {
            return;
        }
        boolean exists = product.getId() == null
                ? productRepository.existsByCategoryIdAndNameIgnoreCase(product.getCategoryId(), name)
                : productRepository.existsByCategoryIdAndNameIgnoreCaseAndIdNot(product.getCategoryId(), name, product.getId());
        if (exists) {
            throw new IllegalArgumentException("A product with this name already exists in the selected category");
        }
    }

    private boolean isProductCategoryNameConstraintViolation(DataIntegrityViolationException e) {
        String message = String.valueOf(e.getMostSpecificCause() != null ? e.getMostSpecificCause().getMessage() : e.getMessage()).toLowerCase(Locale.ROOT);
        return message.contains("uk_products_category_name")
                || (message.contains("duplicate") && message.contains("category") && message.contains("name"));
    }

    private void reconcileVariantStock(Product product) {
        if (product == null) {
            return;
        }
        String variantsJson = product.getVariants();
        if (variantsJson == null || variantsJson.isBlank()) {
            return;
        }
        try {
            JsonNode variants = OBJECT_MAPPER.readTree(variantsJson);
            if (variants == null || !variants.isArray() || variants.size() == 0) {
                return;
            }
            long totalVariantStock = 0L;
            boolean hasNumericVariantStock = false;
            for (JsonNode variant : variants) {
                if (variant == null || !variant.isObject()) {
                    continue;
                }
                Integer variantStock = parseOptionalNonNegativeVariantStock(variant.get("stock"));
                if (variantStock != null) {
                    hasNumericVariantStock = true;
                    totalVariantStock = Math.min(totalVariantStock + variantStock, (long) Integer.MAX_VALUE);
                }
            }
            if (hasNumericVariantStock) {
                product.setStock((int) totalVariantStock);
            }
        } catch (Exception ex) {
            log.debug("Skipping variant stock reconciliation for malformed variants JSON: {}", ex.getMessage());
        }
    }

    private Integer parseOptionalNonNegativeVariantStock(JsonNode stockNode) {
        if (stockNode == null || stockNode.isNull()) {
            return null;
        }
        if (stockNode.isIntegralNumber()) {
            long value = stockNode.longValue();
            if (value <= 0L) {
                return 0;
            }
            return (int) Math.min(value, (long) Integer.MAX_VALUE);
        }
        if (stockNode.isTextual()) {
            String text = stockNode.asText().trim();
            if (text.isEmpty()) {
                return null;
            }
            try {
                long value = Long.parseLong(text);
                if (value <= 0L) {
                    return 0;
                }
                return (int) Math.min(value, (long) Integer.MAX_VALUE);
            } catch (NumberFormatException ex) {
                return null;
            }
        }
        return null;
    }

    private void applyOutOfStockFeaturedHygiene(Product product) {
        if (product == null) {
            return;
        }
        if (product.getStock() != null && product.getStock() <= 0) {
            product.setIsFeatured(false);
        }
    }

    private void validateDirectProduct(Product product) {
        if (product == null) {
            throw new IllegalArgumentException("Product payload is required");
        }
        product.setName(normalizeDirectText(product.getName(), "name", 200, true));
        product.setDescription(normalizeDirectText(product.getDescription(), "description", 1000, false));
        product.setBrand(normalizeDirectText(product.getBrand(), "brand", 120, false));
        product.setTag(normalizeDirectText(product.getTag(), "tag", 80, false));
        product.setWarranty(normalizeDirectText(product.getWarranty(), "warranty", 1000, false));
        product.setShipping(normalizeDirectText(product.getShipping(), "shipping", 1000, false));
        product.setStatus(normalizeImportedStatus(product.getStatus()));
        requirePresent(product.getPrice(), "price");
        requirePresent(product.getStock(), "stock");
        requirePresent(product.getCategoryId(), "categoryId");
        requirePositive(product.getCategoryId(), "categoryId");
        requirePositive(product.getPrice(), "price");
        validateImportMoneyAmount(product.getPrice(), "price");
        validateImportMoneyAmount(product.getOriginalPrice(), "originalPrice");
        validateImportMoneyAmount(product.getLimitedTimePrice(), "limitedTimePrice");
        validateImportMoneyAmount(product.getFreeShippingThreshold(), "freeShippingThreshold");
        if (product.getBestSellerRank() != null && product.getBestSellerRank() < 0) {
            throw new IllegalArgumentException("bestSellerRank must be greater than or equal to 0");
        }
        if (product.getOriginalPrice() != null && product.getOriginalPrice().compareTo(product.getPrice()) < 0) {
            throw new IllegalArgumentException("originalPrice must be greater than or equal to price");
        }
        validateLimitedTimePrice(product.getPrice(), product.getLimitedTimePrice());
        if (product.getStock() < 0) {
            throw new IllegalArgumentException("stock must be greater than or equal to 0");
        }
        if (product.getDiscount() != null && (product.getDiscount() < 0 || product.getDiscount() > 100)) {
            throw new IllegalArgumentException("discount must be between 0 and 100");
        }
        product.setImageUrl(normalizeImportImageUrl(product.getImageUrl(), "imageUrl"));
        product.setImages(normalizeImportImageList(product.getImages()));
        validateImportSpecifications(product.getSpecifications());
        product.setDetailContent(normalizeImportDetailContent(product.getDetailContent()));
        product.setVariants(normalizeImportVariants(product.getVariants()));
        reconcileVariantStock(product);
    }

    private String normalizeDirectText(String value, String field, int maxLength, boolean required) {
        String normalized = value == null ? null : stripHtml(value)
                .replaceAll("\\p{Cntrl}", " ")
                .replaceAll("\\s+", " ")
                .trim();
        if (normalized == null || normalized.isEmpty()) {
            if (required) {
                throw new IllegalArgumentException(field + " is required");
            }
            return null;
        }
        requireLength(normalized, maxLength, field);
        return normalized;
    }

    private String stripHtml(String value) {
        String stripped = HTML_COMMENT_PATTERN.matcher(value == null ? "" : value).replaceAll(" ");
        String previous;
        do {
            previous = stripped;
            stripped = HTML_BLOCK_PATTERN.matcher(stripped).replaceAll(" ");
        } while (!previous.equals(stripped));
        stripped = HTML_TAG_PATTERN.matcher(stripped).replaceAll(" ");
        return decodeCommonHtmlEntities(stripped);
    }

    private String decodeCommonHtmlEntities(String value) {
        return value
                .replace("&nbsp;", " ")
                .replace("&amp;", "&")
                .replace("&lt;", "<")
                .replace("&gt;", ">")
                .replace("&quot;", "\"")
                .replace("&#39;", "'")
                .replace("&apos;", "'");
    }

    private void validateLimitedTimePrice(BigDecimal price, BigDecimal limitedTimePrice) {
        if (limitedTimePrice != null && price != null && limitedTimePrice.compareTo(price) > 0) {
            throw new IllegalArgumentException("limitedTimePrice must be less than or equal to price");
        }
    }

    private void requirePositive(Long value, String field) {
        if (value != null && value <= 0) {
            throw new IllegalArgumentException(field + " must be greater than 0");
        }
    }

    private void requirePositive(BigDecimal value, String field) {
        if (value != null && value.compareTo(BigDecimal.ZERO) <= 0) {
            throw new IllegalArgumentException(field + " must be greater than 0");
        }
    }

    private void requireNonNegative(BigDecimal value, String field) {
        if (value != null && value.compareTo(BigDecimal.ZERO) < 0) {
            throw new IllegalArgumentException(field + " must be greater than or equal to 0");
        }
    }

    private void requirePresent(Object value, String field) {
        if (value == null) {
            throw new IllegalArgumentException(field + " is required");
        }
    }

    private void requireLength(String value, int maxLength, String field) {
        if (value != null && value.length() > maxLength) {
            throw new IllegalArgumentException(field + " must be " + maxLength + " characters or fewer");
        }
    }

    private String normalizeImportImageList(String images) {
        if (images == null || images.isBlank()) {
            return null;
        }
        try {
            List<String> urls = OBJECT_MAPPER.readValue(images, new TypeReference<List<String>>() {});
            if (urls.size() > 8) {
                throw new IllegalArgumentException("images must include 8 URLs or fewer");
            }
            List<String> normalizedUrls = new ArrayList<>();
            for (String url : urls) {
                String normalizedUrl = normalizeImportImageUrl(url, "images");
                if (normalizedUrl != null) {
                    normalizedUrls.add(normalizedUrl);
                }
            }
            return normalizedUrls.isEmpty() ? null : OBJECT_MAPPER.writeValueAsString(normalizedUrls);
        } catch (IllegalArgumentException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new IllegalArgumentException("images must be a JSON array of image URLs");
        }
    }

    private void validateImportSpecifications(String value) {
        if (value == null || value.isBlank()) {
            return;
        }
        try {
            JsonNode node = OBJECT_MAPPER.readTree(value);
            if (!node.isObject()) {
                throw new IllegalArgumentException("specifications must be a JSON object");
            }
            if (node.size() > 100) {
                throw new IllegalArgumentException("specifications must include 100 keys or fewer");
            }
            node.fields().forEachRemaining(entry -> {
                String key = entry.getKey() == null ? "" : entry.getKey().trim();
                if (key.isBlank()) {
                    throw new IllegalArgumentException("specifications keys must not be blank");
                }
                requireLength(key, 120, "specifications key");
                JsonNode item = entry.getValue();
                if (item != null && (item.isObject() || item.isArray())) {
                    throw new IllegalArgumentException("specifications values must be text, numbers, or booleans");
                }
                requireLength(jsonText(item), 1000, "specifications value");
            });
            if (node.has("bundle.enabled")) {
                Product.validateBundleConfiguration(OBJECT_MAPPER.convertValue(node, new TypeReference<Map<String, String>>() {}));
            }
        } catch (IllegalArgumentException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new IllegalArgumentException("specifications must be a valid JSON object");
        }
    }

    private JsonNode validateImportJsonArray(String value, String field, int maxItems) {
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            JsonNode node = OBJECT_MAPPER.readTree(value);
            if (!node.isArray()) {
                throw new IllegalArgumentException(field + " must be a JSON array");
            }
            if (node.size() > maxItems) {
                throw new IllegalArgumentException(field + " must include " + maxItems + " items or fewer");
            }
            return node;
        } catch (IllegalArgumentException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new IllegalArgumentException(field + " must be a valid JSON array");
        }
    }

    private String normalizeImportDetailContent(String value) {
        JsonNode blocks = validateImportJsonArray(value, "detailContent", 24);
        if (blocks == null) {
            return null;
        }
        for (JsonNode block : blocks) {
            if (!block.isObject()) {
                throw new IllegalArgumentException("detailContent items must be JSON objects");
            }
            String type = jsonText(block.get("type"));
            if (type == null || type.isBlank()) {
                throw new IllegalArgumentException("detailContent type is required");
            }
            if (!Set.of("text", "image", "video").contains(type)) {
                throw new IllegalArgumentException("detailContent type must be text, image, or video");
            }
            requireLength(jsonText(block.get("caption")), 180, "detailContent caption");
            if ("text".equals(type)) {
                String content = jsonText(block.get("content"));
                if (content == null || content.isBlank()) {
                    throw new IllegalArgumentException("detailContent text content is required");
                }
                requireLength(content, 4000, "detailContent content");
                continue;
            }
            String url = jsonText(block.get("url"));
            if (url == null || url.isBlank()) {
                throw new IllegalArgumentException("detailContent media URL is required");
            }
            ((ObjectNode) block).put("url", normalizeImportImageUrl(url, "detailContent"));
        }
        return writeNormalizedJsonArray(blocks, "detailContent");
    }

    private String normalizeImportVariants(String value) {
        JsonNode variants = validateImportJsonArray(value, "variants", 200);
        if (variants == null) {
            return null;
        }
        Set<String> seenSkus = new HashSet<>();
        Set<String> seenOptionCombinations = new HashSet<>();
        for (JsonNode variant : variants) {
            if (!variant.isObject()) {
                throw new IllegalArgumentException("variants items must be JSON objects");
            }
            String sku = jsonText(variant.get("sku"));
            if (sku != null && !sku.isBlank()) {
                requireLength(sku, 80, "variants sku");
                if (!seenSkus.add(normalizeImportSkuKey(sku))) {
                    throw new IllegalArgumentException("variants sku must be unique");
                }
            }
            JsonNode options = variant.get("options");
            if (options == null || !options.isObject() || options.size() == 0) {
                throw new IllegalArgumentException("variants options are required");
            }
            List<String> optionPairs = new ArrayList<>();
            options.fields().forEachRemaining(entry -> {
                String optionName = entry.getKey() == null ? "" : entry.getKey().trim();
                String optionValue = jsonText(entry.getValue());
                if (optionName.isBlank() || optionValue == null || optionValue.isBlank()) {
                    throw new IllegalArgumentException("variants options must include non-empty names and values");
                }
                requireLength(optionName, 60, "variants option name");
                requireLength(optionValue, 120, "variants option value");
                optionPairs.add(optionName + "=" + optionValue);
            });
            optionPairs.sort(String::compareTo);
            if (!seenOptionCombinations.add(String.join("|", optionPairs))) {
                throw new IllegalArgumentException("variants option combinations must be unique");
            }
            BigDecimal variantPrice = jsonDecimal(variant.get("price"), "variants price");
            if (variantPrice == null || variantPrice.compareTo(BigDecimal.ZERO) <= 0) {
                throw new IllegalArgumentException("variants price must be greater than 0");
            }
            Integer variantStock = jsonInteger(variant.get("stock"), "variants stock");
            if (variantStock != null && variantStock < 0) {
                throw new IllegalArgumentException("variants stock must be greater than or equal to 0");
            }
            String normalizedImageUrl = normalizeImportImageUrl(jsonText(variant.get("imageUrl")), "variants");
            if (normalizedImageUrl == null) {
                ((ObjectNode) variant).remove("imageUrl");
            } else {
                ((ObjectNode) variant).put("imageUrl", normalizedImageUrl);
            }
        }
        return writeNormalizedJsonArray(variants, "variants");
    }

    private void validateImportVariantSkusAcrossFile(String value, Set<String> importedVariantSkus) {
        JsonNode variants = validateImportJsonArray(value, "variants", 200);
        if (variants == null) {
            return;
        }
        for (JsonNode variant : variants) {
            if (variant == null || !variant.isObject()) {
                continue;
            }
            String sku = jsonText(variant.get("sku"));
            if (sku == null || sku.isBlank()) {
                continue;
            }
            if (!importedVariantSkus.add(normalizeImportSkuKey(sku))) {
                throw new IllegalArgumentException("variants sku appears more than once in this import file");
            }
        }
    }

    private boolean importHasVariantSku(String value) {
        JsonNode variants = validateImportJsonArray(value, "variants", 200);
        if (variants == null) {
            return false;
        }
        for (JsonNode variant : variants) {
            if (variant == null || !variant.isObject()) {
                continue;
            }
            String sku = jsonText(variant.get("sku"));
            if (sku != null && !sku.isBlank()) {
                return true;
            }
        }
        return false;
    }

    private void validateImportVariantSkusAgainstExisting(String value, Map<String, Set<Long>> existingVariantSkuOwners, Long currentProductId) {
        JsonNode variants = validateImportJsonArray(value, "variants", 200);
        if (variants == null || existingVariantSkuOwners == null || existingVariantSkuOwners.isEmpty()) {
            return;
        }
        for (JsonNode variant : variants) {
            if (variant == null || !variant.isObject()) {
                continue;
            }
            String sku = jsonText(variant.get("sku"));
            if (sku == null || sku.isBlank()) {
                continue;
            }
            Set<Long> owners = existingVariantSkuOwners.get(normalizeImportSkuKey(sku));
            if (owners == null || owners.isEmpty()) {
                continue;
            }
            boolean usedByAnotherProduct = owners.stream()
                    .anyMatch(ownerId -> currentProductId == null || !currentProductId.equals(ownerId));
            if (usedByAnotherProduct) {
                throw new IllegalArgumentException("variants sku already exists on another product: " + normalizeImportText(sku));
            }
        }
    }

    private Map<String, Set<Long>> loadExistingVariantSkuOwners() {
        if (productRepository == null) {
            return Map.of();
        }
        Map<String, Set<Long>> owners = new LinkedHashMap<>();
        int pageSize = legacyProductListLimit("product.import.variant-sku-scan-page-size", 500, 1_000);
        int maxRows = legacyProductListLimit(
                "product.import.variant-sku-scan-max-rows",
                HARD_PRODUCT_IMPORT_VARIANT_SCAN_ROWS,
                HARD_PRODUCT_IMPORT_VARIANT_SCAN_ROWS);
        int scannedRows = 0;
        for (int page = 0; scannedRows < maxRows; page++) {
            List<Object[]> rows = productRepository.findVariantSkuOwnerRows(PageRequest.of(page, pageSize));
            if (rows == null || rows.isEmpty()) {
                break;
            }
            for (Object[] row : rows) {
                scannedRows++;
                registerVariantSkuOwnerRow(row, owners);
                if (scannedRows >= maxRows) {
                    break;
                }
            }
            if (rows.size() < pageSize) {
                break;
            }
        }
        return owners;
    }

    private void registerVariantSkuOwnerRow(Object[] row, Map<String, Set<Long>> owners) {
        if (row == null || row.length < 2 || row[0] == null || row[1] == null) {
            return;
        }
        Long productId = row[0] instanceof Number
                ? ((Number) row[0]).longValue()
                : parseLong(String.valueOf(row[0]), false, "id");
        String variantJson = String.valueOf(row[1]);
        if (productId == null || productId <= 0 || variantJson.isBlank()) {
            return;
        }
        try {
            JsonNode variants = OBJECT_MAPPER.readTree(variantJson);
            if (variants == null || !variants.isArray()) {
                return;
            }
            for (JsonNode variant : variants) {
                if (variant == null || !variant.isObject()) {
                    continue;
                }
                String sku = jsonText(variant.get("sku"));
                if (sku == null || sku.isBlank()) {
                    continue;
                }
                owners.computeIfAbsent(normalizeImportSkuKey(sku), ignored -> new LinkedHashSet<>()).add(productId);
            }
        } catch (Exception ex) {
            log.debug("Skipping malformed variant data while collecting SKU owners for product {}; reason={}",
                    productId, ex.getMessage());
        }
    }

    private String normalizeImportSkuKey(String sku) {
        return normalizeImportText(sku).toUpperCase(Locale.ROOT);
    }

    private String jsonText(JsonNode node) {
        if (node == null || node.isNull()) {
            return null;
        }
        if (!node.isTextual() && !node.isNumber() && !node.isBoolean()) {
            return null;
        }
        return node.asText().trim();
    }

    private BigDecimal jsonDecimal(JsonNode node, String field) {
        String value = jsonText(node);
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            BigDecimal decimal = new BigDecimal(normalizeImportDecimalText(value));
            validateImportMoneyAmount(decimal, field);
            return decimal;
        } catch (NumberFormatException ex) {
            throw new IllegalArgumentException(field + " must be a decimal number");
        }
    }

    private Integer jsonInteger(JsonNode node, String field) {
        String value = jsonText(node);
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            return Integer.parseInt(value);
        } catch (NumberFormatException ex) {
            throw new IllegalArgumentException(field + " must be a whole number");
        }
    }

    private String normalizeImportImageUrl(String value, String field) {
        if (value == null || value.isBlank()) {
            return null;
        }
        String url = value.trim();
        if (url.length() > MAX_IMPORT_IMAGE_URL_LENGTH) {
            throw new IllegalArgumentException(field + " is too long");
        }
        return ImageUrlValidator.normalizePersistentImageUrl(url, field);
    }

    private String writeNormalizedJsonArray(JsonNode node, String field) {
        try {
            return OBJECT_MAPPER.writeValueAsString(node);
        } catch (Exception ex) {
            throw new IllegalArgumentException(field + " must be a valid JSON array");
        }
    }

    private String importFieldFromException(Exception ex) {
        String message = ex.getMessage();
        if (message == null) {
            return null;
        }
        for (String field : List.of(
                "id", "name", "description", "price", "stock", "categoryId", "categoryName", "imageUrl",
                "brand", "originalPrice", "discount", "limitedTimePrice", "limitedTimeStartAt",
                "limitedTimeEndAt", "tag", "status", "isFeatured", "freeShipping", "freeShippingThreshold", "bestSellerRank", "images",
                "specifications", "detailContent", "variants", "warranty", "shipping")) {
            if (message.startsWith(field + " ") || message.startsWith(field + ":") || message.contains("[" + field + "]")) {
                return field;
            }
        }
        return null;
    }

    private void mergeForImport(Product existing, Product imported, Set<String> updateFields) {
        if (updateFields.contains("name")) {
            existing.setName(imported.getName());
        }
        if (updateFields.contains("description")) {
            existing.setDescription(imported.getDescription());
        }
        if (updateFields.contains("price")) {
            existing.setPrice(imported.getPrice());
        }
        if (updateFields.contains("stock")) {
            existing.setStock(imported.getStock());
        }
        if (updateFields.contains("categoryId")) {
            existing.setCategoryId(imported.getCategoryId());
        }
        if (updateFields.contains("imageUrl")) {
            existing.setImageUrl(imported.getImageUrl());
        }
        if (updateFields.contains("isFeatured")) {
            existing.setIsFeatured(imported.getIsFeatured());
        }
        if (updateFields.contains("brand")) {
            existing.setBrand(imported.getBrand());
        }
        if (updateFields.contains("originalPrice")) {
            existing.setOriginalPrice(imported.getOriginalPrice());
        }
        if (updateFields.contains("discount")) {
            existing.setDiscount(imported.getDiscount());
        }
        if (updateFields.contains("limitedTimePrice")) {
            existing.setLimitedTimePrice(imported.getLimitedTimePrice());
        }
        if (updateFields.contains("limitedTimeStartAt")) {
            existing.setLimitedTimeStartAt(imported.getLimitedTimeStartAt());
        }
        if (updateFields.contains("limitedTimeEndAt")) {
            existing.setLimitedTimeEndAt(imported.getLimitedTimeEndAt());
        }
        if (updateFields.contains("tag")) {
            existing.setTag(imported.getTag());
        }
        if (updateFields.contains("status")) {
            existing.setStatus(imported.getStatus());
        }
        if (updateFields.contains("images")) {
            existing.setImages(imported.getImages());
        }
        if (updateFields.contains("specifications")) {
            existing.setSpecifications(imported.getSpecifications());
        }
        if (updateFields.contains("detailContent")) {
            existing.setDetailContent(imported.getDetailContent());
        }
        if (updateFields.contains("variants")) {
            existing.setVariants(imported.getVariants());
        }
        if (updateFields.contains("warranty")) {
            existing.setWarranty(imported.getWarranty());
        }
        if (updateFields.contains("shipping")) {
            existing.setShipping(imported.getShipping());
        }
        if (updateFields.contains("freeShipping")) {
            existing.setFreeShipping(imported.getFreeShipping());
        }
        if (updateFields.contains("freeShippingThreshold")) {
            existing.setFreeShippingThreshold(imported.getFreeShippingThreshold());
        }
        if (updateFields.contains("bestSellerRank")) {
            existing.setBestSellerRank(imported.getBestSellerRank());
        }
        reconcileVariantStock(existing);
        applyOutOfStockFeaturedHygiene(existing);
    }

    private String value(List<String> values, int index) {
        return index >= 0 && index < values.size() ? normalizeImportText(values.get(index)) : null;
    }

    private String normalizeImportText(String value) {
        if (value == null) {
            return null;
        }
        return value.replaceAll("\\p{Cntrl}", " ")
                .replaceAll("\\s+", " ")
                .trim();
    }

    private String normalizeImportedStatus(String status) {
        if (status == null || status.isBlank()) {
            return "ACTIVE";
        }
        String normalized = ProductStatusUtils.normalizeProductStatus(status);
        if (normalized == null) {
            throw new IllegalArgumentException("status must be one of " + ProductStatusUtils.PRODUCT_STATUSES);
        }
        return normalized;
    }

    private String required(String value, String field) {
        if (value == null || value.isEmpty()) {
            throw new IllegalArgumentException(field + " is required");
        }
        return value;
    }

    private Long parseLong(String value, boolean required, String field) {
        if (value == null || value.isEmpty()) {
            if (required) {
                throw new IllegalArgumentException(field + " is required");
            }
            return null;
        }
        try {
            return Long.parseLong(value);
        } catch (NumberFormatException ex) {
            throw new IllegalArgumentException(field + " must be a whole number");
        }
    }

    private Integer parseInteger(String value, boolean required, String field) {
        if (value == null || value.isEmpty()) {
            if (required) {
                throw new IllegalArgumentException(field + " is required");
            }
            return null;
        }
        try {
            return Integer.parseInt(value);
        } catch (NumberFormatException ex) {
            throw new IllegalArgumentException(field + " must be a whole number");
        }
    }

    private BigDecimal parseDecimal(String value, boolean required, String field) {
        if (value == null || value.isEmpty()) {
            if (required) {
                throw new IllegalArgumentException(field + " is required");
            }
            return null;
        }
        try {
            BigDecimal decimal = new BigDecimal(normalizeImportDecimalText(value));
            validateImportMoneyAmount(decimal, field);
            return decimal;
        } catch (NumberFormatException ex) {
            throw new IllegalArgumentException(field + " must be a decimal number");
        }
    }

    private String normalizeImportDecimalText(String value) {
        String trimmed = value == null ? "" : value.trim();
        if (!trimmed.contains(".") && trimmed.matches("[+-]?\\d+,\\d{1,2}")) {
            return trimmed.replace(',', '.');
        }
        return trimmed;
    }

    private void validateImportMoneyAmount(BigDecimal value, String field) {
        if (value == null) {
            return;
        }
        if (value.stripTrailingZeros().scale() > MAX_IMPORT_MONEY_SCALE) {
            throw new IllegalArgumentException(field + " must use at most " + MAX_IMPORT_MONEY_SCALE + " decimal places");
        }
        if (value.abs().compareTo(MAX_IMPORT_MONEY_AMOUNT) > 0) {
            throw new IllegalArgumentException(field + " must be " + MAX_IMPORT_MONEY_AMOUNT.toPlainString() + " or less");
        }
    }

    private Boolean parseBoolean(String value, String field) {
        if (value == null || value.isEmpty()) {
            return false;
        }
        if ("true".equalsIgnoreCase(value) || "1".equals(value) || "yes".equalsIgnoreCase(value)) {
            return true;
        }
        if ("false".equalsIgnoreCase(value) || "0".equals(value) || "no".equalsIgnoreCase(value)) {
            return false;
        }
        throw new IllegalArgumentException(field + " must be true or false");
    }

    private LocalDateTime parseDateTime(String value, String field) {
        if (value == null || value.isEmpty()) {
            return null;
        }
        try {
            return LocalDateTime.parse(value);
        } catch (Exception ex) {
            try {
                return LocalDateTime.parse(value, DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss"));
            } catch (Exception nested) {
                throw new IllegalArgumentException(field + " must use ISO datetime or yyyy-MM-dd HH:mm:ss");
            }
        }
    }

    private List<Long> collectCategoryIds(Long id) {
        return id == null ? List.of() : collectCategoryIds(List.of(id));
    }

    private List<Long> collectCategoryIds(List<Long> rootIds) {
        LinkedHashSet<Long> ids = rootIds == null ? new LinkedHashSet<>() : rootIds.stream()
                .filter(id -> id != null && id > 0)
                .collect(Collectors.toCollection(LinkedHashSet::new));
        LinkedHashSet<Long> frontier = new LinkedHashSet<>(ids);
        for (int depth = 1; depth < MAX_CATEGORY_TREE_DEPTH && !frontier.isEmpty(); depth++) {
            List<Category> children = categoryRepository.findByParentIdIn(new ArrayList<>(frontier));
            LinkedHashSet<Long> nextFrontier = new LinkedHashSet<>();
            for (Category child : children) {
                if (child == null || child.getId() == null || child.getId() <= 0) {
                    continue;
                }
                if (ids.add(child.getId())) {
                    nextFrontier.add(child.getId());
                }
            }
            frontier = nextFrontier;
        }
        return new ArrayList<>(ids);
    }

    private Set<Long> selectedCategoryIds(ProductListQuery query) {
        if (query == null || query.getCategoryId() == null) {
            return Set.of();
        }
        if (Boolean.FALSE.equals(query.getIncludeChildren())) {
            return Set.of(query.getCategoryId());
        }
        return new LinkedHashSet<>(collectCategoryIds(query.getCategoryId()));
    }

    private int scoreForPets(Product product, Map<Long, Category> categories, List<PetProfile> pets) {
        String haystack = searchableText(product, categories);
        boolean hasDog = containsAnyWord(haystack, DOG_TERMS);
        boolean hasCat = containsAnyWord(haystack, CAT_TERMS);
        boolean hasSmallPet = containsAnyWord(haystack, SMALL_PET_TERMS);
        boolean hasJunior = containsAnyWord(haystack, List.of("puppy", "puppies", "kitten", "kittens", "junior", "starter", "growth"));
        boolean hasAdult = containsAnyWord(haystack, List.of("adult", "adults", "daily", "maintenance"));
        boolean hasSenior = containsAnyWord(haystack, List.of("senior", "seniors", "aging", "elderly", "mature", "orthopedic", "joint"));
        boolean hasAllStages = containsWord(haystack, "all life stages") || containsWord(haystack, "all stages");
        boolean hasSmallSize = containsAnyWord(haystack, List.of("small", "xs", "s", "mini", "toy", "teacup"));
        boolean hasLargeSize = containsAnyWord(haystack, List.of("large", "l", "xl", "extra large", "giant", "large breed"));
        boolean hasAllSizes = containsWord(haystack, "all sizes") || containsWord(haystack, "one size");

        int bestScore = 0;
        for (PetProfile pet : pets) {
            int score = 0;
            String petType = normalize(pet.getPetType());
            if ("DOG".equals(petType)) {
                score += hasDog ? 45 : 0;
                if ((hasCat || hasSmallPet) && !hasDog) {
                    score -= 24;
                }
            } else if ("CAT".equals(petType)) {
                score += hasCat ? 45 : 0;
                if ((hasDog || hasSmallPet) && !hasCat) {
                    score -= 24;
                }
            } else if ("SMALL_PET".equals(petType)) {
                score += hasSmallPet ? 45 : 0;
                if ((hasDog || hasCat) && !hasSmallPet) {
                    score -= 22;
                }
            }

            String size = normalize(pet.getSize());
            if ("SMALL".equals(size)) {
                score += hasSmallSize ? 18 : 0;
                if (containsAnyWord(haystack, List.of("xl", "extra large", "giant", "large breed"))
                        && !hasSmallSize && !hasAllSizes) {
                    score -= 16;
                }
            } else if ("MEDIUM".equals(size)) {
                score += containsAnyWord(haystack, List.of("medium", "m")) ? 18 : 0;
            } else if ("LARGE".equals(size)) {
                score += hasLargeSize ? 18 : 0;
                if (containsAnyWord(haystack, List.of("xs", "teacup", "toy breed", "mini"))
                        && !hasLargeSize && !hasAllSizes) {
                    score -= 16;
                }
            }

            String breed = normalize(pet.getBreed()).toLowerCase(Locale.ROOT);
            if (!breed.isEmpty() && haystack.contains(breed)) {
                score += 10;
            }

            String lifeStage = PetProfileResponse.resolveLifeStage(pet.getBirthday());
            if ("JUNIOR".equals(lifeStage)) {
                score += (hasJunior || hasAllStages) ? 16 : 0;
                if (hasSenior && !hasJunior && !hasAllStages) {
                    score -= 12;
                }
            } else if ("SENIOR".equals(lifeStage)) {
                score += (hasSenior || hasAllStages) ? 16 : 0;
                if (hasJunior && !hasSenior && !hasAllStages) {
                    score -= 12;
                }
            } else if ("ADULT".equals(lifeStage)) {
                score += (hasAdult || hasAllStages) ? 10 : 0;
                if ((hasJunior || hasSenior) && !hasAdult && !hasAllStages) {
                    score -= 10;
                }
            } else {
                score += containsAnyWord(haystack, List.of("adult", "daily")) ? 6 : 0;
            }

            if (containsAnyWord(haystack, List.of("food", "feeder", "fountain", "water", "bed", "toy", "groom", "harness", "leash"))) {
                score += 4;
            }
            if (Boolean.TRUE.equals(product.getIsFeatured())) {
                score += 3;
            }
            bestScore = Math.max(bestScore, score);
        }
        return bestScore;
    }

    private String searchableText(Product product, Map<Long, Category> categories) {
        List<String> parts = new ArrayList<>();
        parts.add(product.getName());
        parts.add(product.getDescription());
        parts.add(product.getBrand());
        parts.add(product.getTag());
        parts.add(product.getSpecifications());
        Category category = categories.get(product.getCategoryId());
        while (category != null) {
            parts.add(category.getName());
            parts.add(category.getDescription());
            category = category.getParentId() == null ? null : categories.get(category.getParentId());
        }
        return parts.stream()
                .filter(value -> value != null && !value.isBlank())
                .map(value -> value.toLowerCase(Locale.ROOT))
                .collect(Collectors.joining(" "));
    }

    private String normalize(String value) {
        return value == null ? "" : value.trim().toUpperCase(Locale.ROOT);
    }

    private boolean isBlank(String value) {
        return value == null || value.trim().isEmpty();
    }

    private boolean isReadyAddOnCandidate(Product product) {
        BigDecimal price = effectivePrice(product);
        if (price == null || price.compareTo(BigDecimal.ZERO) <= 0) {
            return false;
        }
        return isQuickAddReady(product);
    }

    private int personalizedRecommendationPriority(Product product) {
        return isQuickAddReady(product) ? 0 : 1;
    }

    private int scoreFinderCandidate(Product product, List<String> normalizedKeywords, Map<Long, Category> categories) {
        String searchable = productSearchText(product, categories);
        int score = 0;
        if (normalizedKeywords == null || normalizedKeywords.isEmpty()) {
            score += 20;
        } else {
            for (String keyword : normalizedKeywords) {
                if (keyword == null || keyword.isBlank()) {
                    continue;
                }
                if (searchable.contains(keyword)) {
                    score += 36;
                    continue;
                }
                List<String> tokens = tokenizeSearchKeyword(keyword);
                if (tokens.isEmpty()) {
                    continue;
                }
                long tokenHits = tokens.stream()
                        .filter(token -> matchesSearchToken(searchable, token))
                        .count();
                if (tokenHits == tokens.size()) {
                    score += 24;
                } else if (tokenHits > 0) {
                    score += (int) tokenHits * 10;
                }
            }
        }
        if (score <= 0 && normalizedKeywords != null && !normalizedKeywords.isEmpty()) {
            return 0;
        }
        score += computeFinderCompatibilityAdjustment(searchable, normalizedKeywords);

        BigDecimal price = effectivePrice(product);
        if (price != null && price.compareTo(BigDecimal.ZERO) > 0) {
            score += price.compareTo(BigDecimal.valueOf(80)) <= 0 ? 8 : 4;
        }
        if (Boolean.TRUE.equals(product.getIsFeatured())) {
            score += 12;
        }
        Integer discount = product.getEffectiveDiscountPercent();
        if (discount != null && discount > 0) {
            score += Math.min(18, discount / 2);
        } else if (product.getDiscount() != null && product.getDiscount() > 0) {
            score += Math.min(12, product.getDiscount() / 2);
        }
        BigDecimal averageRating = product.getAverageRating();
        if (averageRating != null && averageRating.compareTo(BigDecimal.ZERO) > 0) {
            score += Math.min(20, averageRating.multiply(BigDecimal.valueOf(3)).setScale(0, RoundingMode.HALF_UP).intValue());
        }
        Long reviewCount = product.getReviewCount();
        if (reviewCount != null && reviewCount > 0) {
            score += Math.min(10, reviewCount.intValue() / 20);
        }
        return score;
    }

    private int computeFinderCompatibilityAdjustment(String searchable, List<String> normalizedKeywords) {
        if (searchable == null || searchable.isEmpty() || normalizedKeywords == null || normalizedKeywords.isEmpty()) {
            return 0;
        }
        String joined = String.join(" ", normalizedKeywords).toLowerCase(Locale.ROOT);
        boolean wantsDog = containsAnyWord(joined, DOG_TERMS);
        boolean wantsCat = containsAnyWord(joined, CAT_TERMS);
        boolean wantsSmallPet = containsAnyWord(joined, SMALL_PET_TERMS);
        boolean wantsSmallSize = containsAnyWord(joined, List.of("small", "xs", "s", "mini", "toy"));
        boolean wantsLargeSize = containsAnyWord(joined, List.of("large", "l", "xl", "giant"));
        boolean wantsJunior = containsAnyWord(joined, List.of("junior", "puppy", "puppies", "kitten", "kittens"));
        boolean wantsAdult = containsAnyWord(joined, List.of("adult", "adults"));
        boolean wantsSenior = containsAnyWord(joined, List.of("senior", "seniors", "elderly", "aging"));

        boolean hasDog = containsAnyWord(searchable, DOG_TERMS);
        boolean hasCat = containsAnyWord(searchable, CAT_TERMS);
        boolean hasSmallPet = containsAnyWord(searchable, SMALL_PET_TERMS);
        boolean hasAllStages = containsWord(searchable, "all life stages") || containsWord(searchable, "all stages");
        boolean hasJunior = containsAnyWord(searchable, List.of("junior", "puppy", "puppies", "kitten", "kittens", "starter"));
        boolean hasAdult = containsAnyWord(searchable, List.of("adult", "adults"));
        boolean hasSenior = containsAnyWord(searchable, List.of("senior", "seniors", "elderly", "aging", "orthopedic", "joint"));
        boolean hasSmallSize = containsAnyWord(searchable, List.of("small", "xs", "s", "mini", "toy", "teacup"));
        boolean hasLargeSize = containsAnyWord(searchable, List.of("large", "l", "xl", "extra large", "giant"));

        int delta = 0;
        if (wantsDog && !wantsCat && (hasCat || hasSmallPet) && !hasDog) {
            delta -= 22;
        } else if (wantsCat && !wantsDog && (hasDog || hasSmallPet) && !hasCat) {
            delta -= 22;
        } else if (wantsSmallPet && !wantsDog && !wantsCat && (hasDog || hasCat) && !hasSmallPet) {
            delta -= 20;
        }

        if (wantsSmallSize && !wantsLargeSize
                && containsAnyWord(searchable, List.of("xl", "extra large", "giant", "large breed"))
                && !hasSmallSize) {
            delta -= 14;
        } else if (wantsLargeSize && !wantsSmallSize
                && containsAnyWord(searchable, List.of("xs", "teacup", "toy breed", "mini"))
                && !hasLargeSize) {
            delta -= 14;
        }

        if (wantsJunior && !wantsSenior) {
            if (hasJunior || hasAllStages) {
                delta += 14;
            } else if (hasSenior) {
                delta -= 12;
            }
        } else if (wantsSenior && !wantsJunior) {
            if (hasSenior || hasAllStages) {
                delta += 14;
            } else if (hasJunior) {
                delta -= 12;
            }
        } else if (wantsAdult) {
            if (hasAdult || hasAllStages) {
                delta += 8;
            } else if ((hasJunior || hasSenior) && !hasAdult) {
                delta -= 10;
            }
        }
        return delta;
    }

    private boolean isPublicCatalogProduct(Product product) {
        if (!ProductStatusUtils.isPublicProduct(product)) {
            return false;
        }
        if (isBlank(product.getName()) || product.getPrice() == null || product.getPrice().compareTo(BigDecimal.ZERO) <= 0) {
            return false;
        }
        if (product.getCategoryId() == null || product.getCategoryId() <= 0) {
            return false;
        }
        return true;
    }

    private boolean isQuickAddReady(Product product) {
        if (!ProductStatusUtils.isPublicProduct(product)) {
            return false;
        }
        if (!hasSellableStock(product)) {
            return false;
        }
        return !hasSelectableOptions(product);
    }

    private boolean hasSelectableOptions(Product product) {
        Map<String, String> specifications = product.getSpecificationsMap();
        boolean hasOptions = specifications != null && specifications.keySet().stream().anyMatch(key -> key.startsWith("options."));
        boolean hasVariants = product.getVariantsList() != null && !product.getVariantsList().isEmpty();
        return hasOptions || hasVariants;
    }

    private boolean hasSellableStock(Product product) {
        return product != null && (product.getStock() == null || product.getStock() > 0);
    }

    private int scoreAddOnCandidate(Product product, BigDecimal targetAmount, BigDecimal floor, BigDecimal ceiling) {
        BigDecimal price = effectivePrice(product);
        if (price == null) {
            return Integer.MIN_VALUE;
        }
        boolean inTargetWindow = price.compareTo(floor) >= 0 && price.compareTo(ceiling) <= 0;
        boolean coversGap = targetAmount.compareTo(BigDecimal.ZERO) == 0 || price.compareTo(targetAmount) >= 0;
        if (!inTargetWindow && !coversGap) {
            return Integer.MIN_VALUE;
        }
        BigDecimal distance = price.subtract(targetAmount).abs();
        int score = 1000 - Math.min(600, distance.intValue());
        if (coversGap) score += 180;
        if (inTargetWindow) score += 120;
        if (Boolean.TRUE.equals(product.getIsFeatured())) score += 45;
        score += Math.min(60, product.getEffectiveDiscountPercent() == null ? 0 : product.getEffectiveDiscountPercent() * 2);
        score += Math.min(50, product.getReviewCount() == null ? 0 : product.getReviewCount().intValue());
        return score;
    }

    private BigDecimal effectivePrice(Product product) {
        return product.getEffectivePrice() == null ? product.getPrice() : product.getEffectivePrice();
    }

    private BigDecimal safePositiveRatio(BigDecimal value, BigDecimal fallback) {
        return value == null || value.compareTo(BigDecimal.ZERO) <= 0 ? fallback : value;
    }

    private BigDecimal safePositiveAmount(BigDecimal value, BigDecimal fallback) {
        return value == null || value.compareTo(BigDecimal.ZERO) <= 0 ? fallback : value;
    }

    private static class ProductImportRow {
        private final Product importedProduct;
        private final Product existingProduct;
        private final Set<String> updateFields;

        private ProductImportRow(Product importedProduct, Product existingProduct, Set<String> updateFields) {
            this.importedProduct = importedProduct;
            this.existingProduct = existingProduct;
            this.updateFields = updateFields;
        }
    }

    private static class ImportCategoryLookup {
        private final Set<Long> ids;
        private final Map<String, Long> names;
        private final Map<Long, Set<String>> namesById;
        private final Set<String> ambiguousNames;
        private final boolean validateIds;

        private ImportCategoryLookup(Set<Long> ids, Map<String, Long> names, Map<Long, Set<String>> namesById, Set<String> ambiguousNames, boolean validateIds) {
            this.ids = ids;
            this.names = names;
            this.namesById = namesById;
            this.ambiguousNames = ambiguousNames;
            this.validateIds = validateIds;
        }

        private static ImportCategoryLookup empty() {
            return new ImportCategoryLookup(Set.of(), Map.of(), Map.of(), Set.of(), false);
        }
    }

    private static class ProductScore {
        private final Product product;
        private final int score;

        private ProductScore(Product product, int score) {
            this.product = product;
            this.score = score;
        }
    }

    private static class ProductAddOnCandidate {
        private final Product product;
        private final int score;

        private ProductAddOnCandidate(Product product, int score) {
            this.product = product;
            this.score = score;
        }
    }

    /** Database-ready public keyword plan; every branch is applied before pagination. */
    private static class KeywordSearchScope {
        private final String phrase;
        private final boolean requireAllTokens;
        private final List<String> requiredTokens;
        private final Set<Long> phraseCategoryIds;
        private final Map<String, Set<Long>> categoryIdsByToken;

        private KeywordSearchScope(String phrase,
                                   boolean requireAllTokens,
                                   List<String> requiredTokens,
                                   Set<Long> phraseCategoryIds,
                                   Map<String, Set<Long>> categoryIdsByToken) {
            this.phrase = phrase;
            this.requireAllTokens = requireAllTokens;
            this.requiredTokens = requiredTokens;
            this.phraseCategoryIds = phraseCategoryIds;
            this.categoryIdsByToken = categoryIdsByToken;
        }

        private static KeywordSearchScope empty() {
            return new KeywordSearchScope("", false, List.of(), Set.of(), Map.of());
        }

        private boolean isEmpty() {
            return phrase == null || phrase.isEmpty();
        }
    }

    private static class SortSpec {
        private final String field;
        private final boolean descending;

        private SortSpec(String field, boolean descending) {
            this.field = field;
            this.descending = descending;
        }

        private boolean requiresCriteriaRanking() {
            return "conversion".equals(field)
                    || "quickadd".equals(field)
                    || "bestvalue".equals(field)
                    || "lowstock".equals(field)
                    || "personalized".equals(field)
                    || "price".equals(field)
                    || "positiverate".equals(field)
                    || "rating".equals(field)
                    || "averagerating".equals(field)
                    || "reviews".equals(field)
                    || "reviewcount".equals(field);
        }
    }

    private boolean matchesNormalizedKeyword(Product product, String normalizedKeyword, Map<Long, Category> categoryLookup) {
        if (normalizedKeyword.isEmpty()) {
            return true;
        }
        String searchable = productSearchText(product, categoryLookup);
        if (searchable.contains(normalizedKeyword)) {
            return true;
        }
        List<String> tokens = tokenizeSearchKeyword(normalizedKeyword);
        List<String> intentTokens = tokens.stream()
                .filter(token -> !isPetContextToken(token))
                .collect(Collectors.toList());
        if (!intentTokens.isEmpty()) {
            return intentTokens.stream().allMatch(token -> matchesSearchToken(searchable, token));
        }
        return tokens.stream().anyMatch(token -> matchesSearchToken(searchable, token));
    }

    private boolean matchesSearchToken(String searchable, String token) {
        return expandSearchToken(token).stream().anyMatch(searchable::contains);
    }

    private List<String> tokenizeSearchKeyword(String normalizedKeyword) {
        if (normalizedKeyword == null || normalizedKeyword.isEmpty()) {
            return List.of();
        }
        Set<String> tokens = new LinkedHashSet<>();
        for (String raw : normalizedKeyword.split("\\s+")) {
            if (raw == null || raw.isEmpty()) {
                continue;
            }
            List<String> parts = splitSearchTokenParts(raw);
            for (String part : parts) {
                if (part == null || part.isEmpty() || isSearchStopWord(part)) {
                    continue;
                }
                if (part.length() > 1 || containsCjk(part)) {
                    tokens.add(part);
                    if (tokens.size() >= 8) {
                        return new ArrayList<>(tokens);
                    }
                }
            }
        }
        return new ArrayList<>(tokens);
    }

    private List<String> splitSearchTokenParts(String token) {
        if (!containsCjk(token)) {
            return List.of(token);
        }
        List<String> parts = new ArrayList<>();
        for (String segment : token.split("的")) {
            if (segment == null || segment.isEmpty()) {
                continue;
            }
            if (CJK_SYNONYM_EXACT_KEYS.contains(segment)) {
                parts.add(segment);
                continue;
            }
            boolean split = false;
            for (String prefix : CJK_PET_PREFIXES) {
                if (segment.startsWith(prefix) && segment.length() > prefix.length()) {
                    String rest = segment.substring(prefix.length());
                    parts.add(prefix);
                    parts.add(rest);
                    split = true;
                    break;
                }
            }
            if (!split) {
                parts.add(segment);
            }
        }
        return parts;
    }

    private boolean isSearchStopWord(String token) {
        if (token == null || token.isEmpty()) {
            return true;
        }
        return SEARCH_STOP_WORDS.contains(token) || SEARCH_STOP_WORDS.contains(foldAccents(token));
    }

    private boolean containsCjk(String value) {
        if (value == null || value.isEmpty()) {
            return false;
        }
        for (int i = 0; i < value.length(); i++) {
            if (Character.UnicodeScript.of(value.charAt(i)) == Character.UnicodeScript.HAN) {
                return true;
            }
        }
        return false;
    }

    private String foldAccents(String value) {
        if (value == null || value.isEmpty()) {
            return "";
        }
        return DIACRITIC_MARKS_PATTERN.matcher(Normalizer.normalize(value, Normalizer.Form.NFD)).replaceAll("");
    }

    private boolean isPetContextToken(String token) {
        String normalized = foldAccents(token);
        return "dog".equals(normalized)
                || "dogs".equals(normalized)
                || "puppy".equals(normalized)
                || "puppies".equals(normalized)
                || "cat".equals(normalized)
                || "cats".equals(normalized)
                || "kitten".equals(normalized)
                || "kittens".equals(normalized)
                || "pet".equals(normalized)
                || "pets".equals(normalized)
                || "small".equals(normalized)
                || "perro".equals(normalized)
                || "perros".equals(normalized)
                || "cachorro".equals(normalized)
                || "cachorros".equals(normalized)
                || "gato".equals(normalized)
                || "gatos".equals(normalized)
                || "gatito".equals(normalized)
                || "gatitos".equals(normalized)
                || "mascota".equals(normalized)
                || "mascotas".equals(normalized)
                || "狗".equals(token)
                || "犬".equals(token)
                || "猫".equals(token)
                || "宠物".equals(token);
    }

    private String productSearchText(Product product, Map<Long, Category> categoryLookup) {
        StringBuilder builder = new StringBuilder();
        appendSearchText(builder, product.getName());
        appendSearchText(builder, product.getDescription());
        appendSearchText(builder, product.getBrand());
        appendSearchText(builder, product.getTag());
        appendCategorySearchText(builder, product.getCategoryId(), categoryLookup);
        Map<String, String> specifications = product.getSpecificationsMap();
        if (specifications != null) {
            specifications.forEach((key, value) -> {
                appendSearchText(builder, key);
                appendSearchText(builder, value);
            });
        }
        return normalizeSearchText(builder.toString());
    }

    private void appendSearchText(StringBuilder builder, String value) {
        if (value != null && !value.trim().isEmpty()) {
            builder.append(' ').append(value);
        }
    }

    private void appendCategorySearchText(StringBuilder builder, Long categoryId, Map<Long, Category> categoryLookup) {
        if (categoryLookup == null || categoryLookup.isEmpty()) {
            return;
        }
        Set<Long> visitedIds = new HashSet<>();
        Long currentId = categoryId;
        while (currentId != null && visitedIds.add(currentId)) {
            Category category = categoryLookup.get(currentId);
            if (category == null) {
                return;
            }
            appendSearchText(builder, category.getName());
            appendSearchText(builder, category.getDescription());
            Map<String, Map<String, String>> localizedContent = category.getLocalizedContentMap();
            if (localizedContent != null) {
                localizedContent.values().forEach(fields ->
                        fields.values().forEach(value -> appendSearchText(builder, value)));
            }
            currentId = category.getParentId();
        }
    }

    private String normalizeSearchText(String value) {
        return value == null
                ? ""
                : value.toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}]+", " ").trim();
    }

    private String escapeLikeTerm(String term) {
        if (term == null || term.isEmpty()) {
            return "";
        }
        return term
                .replace(String.valueOf(LIKE_ESCAPE_CHAR), String.valueOf(LIKE_ESCAPE_CHAR) + LIKE_ESCAPE_CHAR)
                .replace("%", LIKE_ESCAPE_CHAR + "%")
                .replace("_", LIKE_ESCAPE_CHAR + "_");
    }

    private String containsLikePattern(String term) {
        return "%" + escapeLikeTerm(term) + "%";
    }

    private Predicate containsLike(CriteriaBuilder criteriaBuilder, Expression<String> expression, String term) {
        return criteriaBuilder.like(
                criteriaBuilder.lower(criteriaBuilder.coalesce(expression, "")),
                containsLikePattern(term),
                LIKE_ESCAPE_CHAR);
    }

    private List<Product> getCachedProducts(String cacheKey, ProductSearchLoader loader) {
        long searchCacheTtlMs = runtimeConfig.getLong("product.search-cache-ttl-ms", 30000);
        long normalizedTtlMs = Math.max(0, searchCacheTtlMs);
        if (normalizedTtlMs <= 0) {
            return loader.load();
        }
        long now = System.currentTimeMillis();
        synchronized (productSearchCacheLock) {
            ProductSearchCacheEntry cached = productSearchCache.get(cacheKey);
            if (cached != null && now - cached.createdAt <= normalizedTtlMs) {
                return new ArrayList<>(cached.products);
            }
        }
        // Per-key singleflight coalescing: distinct keys execute DB queries concurrently without
        // blocking on productSearchCacheLock, while concurrent misses for the same key share 1 DB load.
        CompletableFuture<List<Product>> newFuture = new CompletableFuture<>();
        CompletableFuture<List<Product>> existingFuture = inFlightProductLoads.putIfAbsent(cacheKey, newFuture);
        if (existingFuture != null) {
            return new ArrayList<>(awaitInFlightLoad(existingFuture));
        }
        try {
            long epochBeforeLoad;
            synchronized (productSearchCacheLock) {
                ProductSearchCacheEntry cached = productSearchCache.get(cacheKey);
                if (cached != null && System.currentTimeMillis() - cached.createdAt <= normalizedTtlMs) {
                    List<Product> hit = new ArrayList<>(cached.products);
                    newFuture.complete(hit);
                    return hit;
                }
                epochBeforeLoad = productSearchCacheEpoch.get();
            }
            List<Product> products = loader.load();
            List<Product> safeProducts = products == null ? List.of() : new ArrayList<>(products);
            long completedAt = System.currentTimeMillis();
            synchronized (productSearchCacheLock) {
                if (productSearchCacheEpoch.get() == epochBeforeLoad) {
                    if (productSearchCache.size() >= Math.max(1, runtimeConfig.getInt("product.search-cache-max-entries", 80))) {
                        evictOldestProductSearchCacheEntry();
                    }
                    productSearchCache.put(cacheKey, new ProductSearchCacheEntry(completedAt, new ArrayList<>(safeProducts)));
                }
            }
            newFuture.complete(safeProducts);
            return new ArrayList<>(safeProducts);
        } catch (Throwable ex) {
            newFuture.completeExceptionally(ex);
            if (ex instanceof RuntimeException) {
                throw (RuntimeException) ex;
            }
            if (ex instanceof Error) {
                throw (Error) ex;
            }
            throw new IllegalStateException("Product cache load failed", ex);
        } finally {
            inFlightProductLoads.remove(cacheKey, newFuture);
        }
    }

    private Page<Product> getCachedProductPage(String cacheKey, ProductPageLoader loader) {
        long searchCacheTtlMs = runtimeConfig == null ? 0L : runtimeConfig.getLong("product.search-cache-ttl-ms", 30000);
        long normalizedTtlMs = Math.max(0, searchCacheTtlMs);
        if (normalizedTtlMs <= 0) {
            return loader.load();
        }
        long now = System.currentTimeMillis();
        synchronized (productSearchCacheLock) {
            ProductSearchCacheEntry cached = productSearchCache.get(cacheKey);
            if (cached != null && cached.isPageEntry() && now - cached.createdAt <= normalizedTtlMs) {
                return new PageImpl<>(new ArrayList<>(cached.products), cached.pageable, cached.totalElements);
            }
        }
        // Per-key singleflight coalescing for paged queries.
        CompletableFuture<Page<Product>> newFuture = new CompletableFuture<>();
        CompletableFuture<Page<Product>> existingFuture = inFlightProductPageLoads.putIfAbsent(cacheKey, newFuture);
        if (existingFuture != null) {
            Page<Product> shared = awaitInFlightLoad(existingFuture);
            return shared == null ? null : new PageImpl<>(new ArrayList<>(shared.getContent()), shared.getPageable(), shared.getTotalElements());
        }
        try {
            long epochBeforeLoad;
            synchronized (productSearchCacheLock) {
                ProductSearchCacheEntry cached = productSearchCache.get(cacheKey);
                if (cached != null && cached.isPageEntry() && System.currentTimeMillis() - cached.createdAt <= normalizedTtlMs) {
                    Page<Product> hit = new PageImpl<>(new ArrayList<>(cached.products), cached.pageable, cached.totalElements);
                    newFuture.complete(hit);
                    return hit;
                }
                epochBeforeLoad = productSearchCacheEpoch.get();
            }
            Page<Product> page = loader.load();
            long completedAt = System.currentTimeMillis();
            List<Product> content = page == null ? List.of() : new ArrayList<>(page.getContent());
            Pageable pageable = page == null ? PageRequest.of(0, 1) : page.getPageable();
            long totalElements = page == null ? 0L : page.getTotalElements();
            synchronized (productSearchCacheLock) {
                if (productSearchCacheEpoch.get() == epochBeforeLoad) {
                    if (productSearchCache.size() >= Math.max(1, runtimeConfig.getInt("product.search-cache-max-entries", 80))) {
                        evictOldestProductSearchCacheEntry();
                    }
                    productSearchCache.put(cacheKey, new ProductSearchCacheEntry(completedAt, content, totalElements, pageable));
                }
            }
            newFuture.complete(page);
            return page;
        } catch (Throwable ex) {
            newFuture.completeExceptionally(ex);
            if (ex instanceof RuntimeException) {
                throw (RuntimeException) ex;
            }
            if (ex instanceof Error) {
                throw (Error) ex;
            }
            throw new IllegalStateException("Product page cache load failed", ex);
        } finally {
            inFlightProductPageLoads.remove(cacheKey, newFuture);
        }
    }

    private ProductFacetsResponse getCachedProductFacets(String cacheKey, ProductFacetsLoader loader) {
        long searchCacheTtlMs = runtimeConfig == null ? 0L : runtimeConfig.getLong("product.search-cache-ttl-ms", 30000);
        long normalizedTtlMs = Math.max(0, searchCacheTtlMs);
        if (normalizedTtlMs <= 0) {
            return loader.load();
        }
        long now = System.currentTimeMillis();
        synchronized (productSearchCacheLock) {
            ProductSearchCacheEntry cached = productSearchCache.get(cacheKey);
            if (cached != null && cached.isFacetsEntry() && now - cached.createdAt <= normalizedTtlMs) {
                return cached.facets;
            }
        }
        CompletableFuture<ProductFacetsResponse> newFuture = new CompletableFuture<>();
        CompletableFuture<ProductFacetsResponse> existingFuture = inFlightProductFacetLoads.putIfAbsent(cacheKey, newFuture);
        if (existingFuture != null) {
            return awaitInFlightLoad(existingFuture);
        }
        try {
            long epochBeforeLoad;
            synchronized (productSearchCacheLock) {
                ProductSearchCacheEntry cached = productSearchCache.get(cacheKey);
                if (cached != null && cached.isFacetsEntry() && System.currentTimeMillis() - cached.createdAt <= normalizedTtlMs) {
                    newFuture.complete(cached.facets);
                    return cached.facets;
                }
                epochBeforeLoad = productSearchCacheEpoch.get();
            }
            ProductFacetsResponse facets = loader.load();
            ProductFacetsResponse safeFacets = facets == null ? ProductFacetsResponse.empty() : facets;
            long completedAt = System.currentTimeMillis();
            synchronized (productSearchCacheLock) {
                if (productSearchCacheEpoch.get() == epochBeforeLoad) {
                    if (productSearchCache.size() >= Math.max(1, runtimeConfig.getInt("product.search-cache-max-entries", 80))) {
                        evictOldestProductSearchCacheEntry();
                    }
                    productSearchCache.put(cacheKey, ProductSearchCacheEntry.facets(completedAt, safeFacets));
                }
            }
            newFuture.complete(safeFacets);
            return safeFacets;
        } catch (Throwable ex) {
            newFuture.completeExceptionally(ex);
            if (ex instanceof RuntimeException) {
                throw (RuntimeException) ex;
            }
            if (ex instanceof Error) {
                throw (Error) ex;
            }
            throw new IllegalStateException("Product facets cache load failed", ex);
        } finally {
            inFlightProductFacetLoads.remove(cacheKey, newFuture);
        }
    }

    private SearchTrendingResponse getCachedTrendingSearch(String cacheKey, TrendingSearchLoader loader) {
        long searchCacheTtlMs = runtimeConfig == null ? 0L : runtimeConfig.getLong("product.search-cache-ttl-ms", 30000);
        long normalizedTtlMs = Math.max(0, searchCacheTtlMs);
        if (normalizedTtlMs <= 0) {
            return loader.load();
        }
        long now = System.currentTimeMillis();
        synchronized (productSearchCacheLock) {
            ProductSearchCacheEntry cached = productSearchCache.get(cacheKey);
            if (cached != null && cached.isTrendingEntry() && now - cached.createdAt <= normalizedTtlMs) {
                return cached.trending;
            }
        }
        CompletableFuture<SearchTrendingResponse> newFuture = new CompletableFuture<>();
        CompletableFuture<SearchTrendingResponse> existingFuture = inFlightTrendingLoads.putIfAbsent(cacheKey, newFuture);
        if (existingFuture != null) {
            return awaitInFlightLoad(existingFuture);
        }
        try {
            long epochBeforeLoad;
            synchronized (productSearchCacheLock) {
                ProductSearchCacheEntry cached = productSearchCache.get(cacheKey);
                if (cached != null && cached.isTrendingEntry() && System.currentTimeMillis() - cached.createdAt <= normalizedTtlMs) {
                    newFuture.complete(cached.trending);
                    return cached.trending;
                }
                epochBeforeLoad = productSearchCacheEpoch.get();
            }
            SearchTrendingResponse loaded = loader.load();
            SearchTrendingResponse safeTrending = loaded == null ? SearchTrendingResponse.empty() : loaded;
            long completedAt = System.currentTimeMillis();
            synchronized (productSearchCacheLock) {
                if (productSearchCacheEpoch.get() == epochBeforeLoad) {
                    if (productSearchCache.size() >= Math.max(1, runtimeConfig.getInt("product.search-cache-max-entries", 80))) {
                        evictOldestProductSearchCacheEntry();
                    }
                    productSearchCache.put(cacheKey, ProductSearchCacheEntry.trending(completedAt, safeTrending));
                }
            }
            newFuture.complete(safeTrending);
            return safeTrending;
        } catch (Throwable ex) {
            newFuture.completeExceptionally(ex);
            if (ex instanceof RuntimeException) {
                throw (RuntimeException) ex;
            }
            if (ex instanceof Error) {
                throw (Error) ex;
            }
            throw new IllegalStateException("Trending search cache load failed", ex);
        } finally {
            inFlightTrendingLoads.remove(cacheKey, newFuture);
        }
    }

    private <T> T awaitInFlightLoad(CompletableFuture<T> future) {
        try {
            return future.join();
        } catch (CompletionException ex) {
            Throwable cause = ex.getCause();
            if (cause instanceof RuntimeException) {
                throw (RuntimeException) cause;
            }
            if (cause instanceof Error) {
                throw (Error) cause;
            }
            throw new IllegalStateException("Concurrent product cache load failed", cause);
        }
    }

    private List<BoughtTogetherProductResponse> getCachedBoughtTogether(String cacheKey, BoughtTogetherLoader loader) {
        long searchCacheTtlMs = runtimeConfig == null ? 0L : runtimeConfig.getLong("product.search-cache-ttl-ms", 30000);
        long normalizedTtlMs = Math.max(0, searchCacheTtlMs);
        if (normalizedTtlMs <= 0) {
            return loader.load();
        }
        long now = System.currentTimeMillis();
        synchronized (productSearchCacheLock) {
            ProductSearchCacheEntry cached = productSearchCache.get(cacheKey);
            if (cached != null && cached.isBoughtTogetherEntry() && now - cached.createdAt <= normalizedTtlMs) {
                return new ArrayList<>(cached.boughtTogetherItems);
            }
        }
        CompletableFuture<List<BoughtTogetherProductResponse>> newFuture = new CompletableFuture<>();
        CompletableFuture<List<BoughtTogetherProductResponse>> existingFuture = inFlightFbtLoads.putIfAbsent(cacheKey, newFuture);
        if (existingFuture != null) {
            return new ArrayList<>(awaitInFlightLoad(existingFuture));
        }
        try {
            long epochBeforeLoad;
            synchronized (productSearchCacheLock) {
                ProductSearchCacheEntry cached = productSearchCache.get(cacheKey);
                if (cached != null && cached.isBoughtTogetherEntry() && System.currentTimeMillis() - cached.createdAt <= normalizedTtlMs) {
                    List<BoughtTogetherProductResponse> hit = new ArrayList<>(cached.boughtTogetherItems);
                    newFuture.complete(hit);
                    return hit;
                }
                epochBeforeLoad = productSearchCacheEpoch.get();
            }
            List<BoughtTogetherProductResponse> loaded = loader.load();
            List<BoughtTogetherProductResponse> safeItems = loaded == null ? List.of() : new ArrayList<>(loaded);
            long completedAt = System.currentTimeMillis();
            synchronized (productSearchCacheLock) {
                if (productSearchCacheEpoch.get() == epochBeforeLoad) {
                    int maxEntries = Math.max(1, runtimeConfig.getInt("product.search-cache-max-entries", 80));
                    if (productSearchCache.size() >= maxEntries) {
                        evictOldestProductSearchCacheEntry();
                    }
                    productSearchCache.put(cacheKey, ProductSearchCacheEntry.boughtTogether(completedAt, new ArrayList<>(safeItems)));
                }
            }
            newFuture.complete(safeItems);
            return new ArrayList<>(safeItems);
        } catch (Throwable ex) {
            newFuture.completeExceptionally(ex);
            if (ex instanceof RuntimeException) {
                throw (RuntimeException) ex;
            }
            if (ex instanceof Error) {
                throw (Error) ex;
            }
            throw new IllegalStateException("Bought-together cache load failed", ex);
        } finally {
            inFlightFbtLoads.remove(cacheKey, newFuture);
        }
    }

    @Override
    public void evictProductCache(Long productId) {
        if (productId == null || productId <= 0) {
            return;
        }
        invalidateProductSearchCache(productId, null, true, true, true);
    }

    @Override
    public void evictProductCaches(Collection<Long> productIds) {
        if (productIds == null || productIds.isEmpty()) {
            return;
        }
        Set<Long> uniqueIds = productIds.stream()
                .filter(id -> id != null && id > 0)
                .collect(Collectors.toSet());
        if (uniqueIds.isEmpty()) {
            return;
        }
        runAfterCommitOrNow(() -> {
            productSearchCacheEpoch.incrementAndGet();
            synchronized (productSearchCacheLock) {
                productSearchCache.entrySet().removeIf(entry -> {
                    String key = entry.getKey();
                    if (key.startsWith("public:page:") || key.startsWith("featured:") || key.startsWith("discount:")
                            || key.startsWith("add-on:") || key.startsWith("fbt:")) {
                        return true;
                    }
                    for (Long productId : uniqueIds) {
                        if (entry.getValue().containsProductId(productId)
                                || key.startsWith("related:" + productId + ":")
                                || key.startsWith("fbt:" + productId + ":")) {
                            return true;
                        }
                    }
                    return false;
                });
            }
        });
    }

    private void invalidateProductSearchCacheForProduct(Product product) {
        if (product == null) {
            return;
        }
        invalidateProductSearchCache(product.getId(), product.getCategoryId(),
                Boolean.TRUE.equals(product.getIsFeatured()), hasActiveDiscount(product), isPublicCatalogProduct(product));
    }

    private void invalidateProductSearchCacheForProductId(Long productId) {
        invalidateProductSearchCache(productId, null, false, false, false);
    }

    private void invalidateProductSearchCache(Long productId,
                                              Long categoryId,
                                              boolean featuredCandidate,
                                              boolean discountCandidate,
                                              boolean publicCandidate) {
        if (productId == null && categoryId == null && !featuredCandidate && !discountCandidate && !publicCandidate) {
            return;
        }
        runAfterCommitOrNow(() -> {
            productSearchCacheEpoch.incrementAndGet();
            synchronized (productSearchCacheLock) {
                productSearchCache.entrySet().removeIf(entry -> shouldInvalidateProductSearchCacheEntry(
                        entry.getKey(), entry.getValue(), productId, categoryId, featuredCandidate, discountCandidate,
                        publicCandidate));
            }
        });
    }

    private boolean shouldInvalidateProductSearchCacheEntry(String cacheKey,
                                                            ProductSearchCacheEntry entry,
                                                            Long productId,
                                                            Long categoryId,
                                                            boolean featuredCandidate,
                                                            boolean discountCandidate,
                                                            boolean publicCandidate) {
        if (cacheKey.startsWith("public:facets:") || cacheKey.startsWith("public:trending:")) {
            return true;
        }
        if (productId != null && (entry.containsProductId(productId)
                || cacheKey.startsWith("related:" + productId + ":")
                || cacheKey.startsWith("fbt:" + productId + ":"))) {
            return true;
        }
        if (categoryId != null && cacheKey.startsWith("related:") && cacheKey.endsWith(":" + categoryId)) {
            return true;
        }
        if (categoryId != null && cacheKey.startsWith("fbt:")) {
            return true;
        }
        if (featuredCandidate && cacheKey.startsWith("featured:")) {
            return true;
        }
        if (discountCandidate && (cacheKey.startsWith("discount:") || cacheKey.contains(":discount=true"))) {
            return true;
        }
        if (publicCandidate && cacheKey.startsWith("public:page:")) {
            return true;
        }
        if (publicCandidate && cacheKey.startsWith("fbt:")) {
            return true;
        }
        return publicCandidate && cacheKey.startsWith("add-on:");
    }

    private void clearProductSearchCache() {
        runAfterCommitOrNow(() -> {
            productSearchCacheEpoch.incrementAndGet();
            synchronized (productSearchCacheLock) {
                productSearchCache.clear();
            }
        });
    }

    private void runAfterCommitOrNow(Runnable action) {
        if (action == null) {
            return;
        }
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    action.run();
                }
            });
        } else {
            action.run();
        }
    }

    private void evictOldestProductSearchCacheEntry() {
        productSearchCache.entrySet().stream()
                .min(Comparator.comparingLong(entry -> entry.getValue().createdAt))
                .ifPresent(entry -> productSearchCache.remove(entry.getKey(), entry.getValue()));
    }

    private void evictCategoryReferenceCache() {
        if (cacheManager == null) {
            return;
        }
        Cache cache = cacheManager.getCache("categoryReferenceData");
        if (cache != null) {
            cache.clear();
        }
    }

    @FunctionalInterface
    private interface ProductSearchLoader {
        List<Product> load();
    }

    @FunctionalInterface
    private interface ProductPageLoader {
        Page<Product> load();
    }

    @FunctionalInterface
    private interface BoughtTogetherLoader {
        List<BoughtTogetherProductResponse> load();
    }

    @FunctionalInterface
    private interface ProductFacetsLoader {
        ProductFacetsResponse load();
    }

    @FunctionalInterface
    private interface TrendingSearchLoader {
        SearchTrendingResponse load();
    }

    private static class FacetBucket {
        private final String displayLabel;
        private long count;

        private FacetBucket(String displayLabel) {
            this.displayLabel = displayLabel;
        }
    }

    private void addFacetBucket(Map<String, FacetBucket> buckets, String label) {
        if (label == null || label.isBlank()) {
            return;
        }
        String trimmed = label.trim();
        String key = trimmed.toLowerCase(Locale.ROOT);
        FacetBucket bucket = buckets.computeIfAbsent(key, ignored -> new FacetBucket(trimmed));
        bucket.count++;
    }

    private Collection<String> extractFacetSpecValues(Map<String, String> specs, List<String> specKeys) {
        Map<String, String> uniquePerProduct = new LinkedHashMap<>();
        for (Map.Entry<String, String> entry : specs.entrySet()) {
            if (entry.getKey() == null || entry.getValue() == null || entry.getValue().isBlank()) {
                continue;
            }
            String normalizedKey = entry.getKey().trim().toLowerCase(Locale.ROOT);
            if (!specKeys.contains(normalizedKey)) {
                continue;
            }
            String[] parts = FACET_VALUE_SPLIT_PATTERN.split(entry.getValue().trim());
            for (String part : parts) {
                if (part == null) {
                    continue;
                }
                String trimmed = part.trim();
                if (!trimmed.isEmpty()) {
                    uniquePerProduct.putIfAbsent(trimmed.toLowerCase(Locale.ROOT), trimmed);
                }
            }
        }
        return uniquePerProduct.values();
    }

    private List<ProductFacetsResponse.BrandFacetItem> toBrandFacetItems(Map<String, FacetBucket> buckets) {
        return buckets.values().stream()
                .sorted(Comparator.comparingLong((FacetBucket b) -> b.count).reversed()
                        .thenComparing(b -> b.displayLabel, String.CASE_INSENSITIVE_ORDER))
                .limit(MAX_FACET_VALUES_PER_GROUP)
                .map(b -> new ProductFacetsResponse.BrandFacetItem(b.displayLabel, b.count))
                .collect(Collectors.toList());
    }

    private List<ProductFacetsResponse.ValueFacetItem> toValueFacetItems(Map<String, FacetBucket> buckets) {
        return buckets.values().stream()
                .sorted(Comparator.comparingLong((FacetBucket b) -> b.count).reversed()
                        .thenComparing(b -> b.displayLabel, String.CASE_INSENSITIVE_ORDER))
                .limit(MAX_FACET_VALUES_PER_GROUP)
                .map(b -> new ProductFacetsResponse.ValueFacetItem(b.displayLabel, b.count))
                .collect(Collectors.toList());
    }

    private static class ProductSearchCacheEntry {
        private final long createdAt;
        private final List<Product> products;
        private final Long totalElements;
        private final Pageable pageable;
        private final List<BoughtTogetherProductResponse> boughtTogetherItems;
        private final ProductFacetsResponse facets;
        private final SearchTrendingResponse trending;

        private ProductSearchCacheEntry(long createdAt, List<Product> products) {
            this(createdAt, products, null, null, null, null, null);
        }

        private ProductSearchCacheEntry(long createdAt, List<Product> products, Long totalElements, Pageable pageable) {
            this(createdAt, products, totalElements, pageable, null, null, null);
        }

        private ProductSearchCacheEntry(long createdAt,
                                        List<Product> products,
                                        Long totalElements,
                                        Pageable pageable,
                                        List<BoughtTogetherProductResponse> boughtTogetherItems,
                                        ProductFacetsResponse facets,
                                        SearchTrendingResponse trending) {
            this.createdAt = createdAt;
            this.products = products == null ? List.of() : products;
            this.totalElements = totalElements;
            this.pageable = pageable;
            this.boughtTogetherItems = boughtTogetherItems;
            this.facets = facets;
            this.trending = trending;
        }

        private static ProductSearchCacheEntry boughtTogether(long createdAt,
                                                              List<BoughtTogetherProductResponse> items) {
            return new ProductSearchCacheEntry(createdAt, List.of(), null, null, items == null ? List.of() : items, null, null);
        }

        private static ProductSearchCacheEntry facets(long createdAt, ProductFacetsResponse facets) {
            return new ProductSearchCacheEntry(createdAt, List.of(), null, null, null,
                    facets == null ? ProductFacetsResponse.empty() : facets, null);
        }

        private static ProductSearchCacheEntry trending(long createdAt, SearchTrendingResponse trending) {
            return new ProductSearchCacheEntry(createdAt, List.of(), null, null, null, null,
                    trending == null ? SearchTrendingResponse.empty() : trending);
        }

        private boolean isPageEntry() {
            return totalElements != null && pageable != null;
        }

        private boolean isBoughtTogetherEntry() {
            return boughtTogetherItems != null;
        }

        private boolean isFacetsEntry() {
            return facets != null;
        }

        private boolean isTrendingEntry() {
            return trending != null;
        }

        private boolean containsProductId(Long productId) {
            if (productId == null) {
                return false;
            }
            if (products.stream().anyMatch(product -> productId.equals(product.getId()))) {
                return true;
            }
            return boughtTogetherItems != null
                    && boughtTogetherItems.stream().anyMatch(item -> item != null && productId.equals(item.getId()));
        }
    }

    private String singularize(String token) {
        if (token.endsWith("ies") && token.length() > 4) {
            return token.substring(0, token.length() - 3) + "y";
        }
        if (token.endsWith("es") && token.length() > 4) {
            return token.substring(0, token.length() - 2);
        }
        return token.endsWith("s") && token.length() > 3 ? token.substring(0, token.length() - 1) : token;
    }

    private List<String> expandSearchToken(String token) {
        Set<String> terms = new LinkedHashSet<>();
        if (token == null || token.isEmpty()) {
            return List.of();
        }
        String folded = foldAccents(token);
        String singular = singularize(folded);
        terms.add(token);
        if (!folded.equals(token)) {
            terms.add(folded);
        }
        terms.add(singular);
        String canonical = resolveCanonicalSearchKey(token, folded, singular);
        switch (canonical) {
            case "bed":
            case "sleep":
            case "sleeping":
            case "nap":
            case "napping":
            case "rest":
            case "resting":
                terms.addAll(Arrays.asList("bed", "beds", "sleep", "rest", "nap", "comfort", "calming", "furniture"));
                break;
            case "leash":
            case "walk":
            case "walking":
            case "harness":
                terms.addAll(Arrays.asList("leash", "leashes", "harness", "harnesses", "walk", "walking", "collar", "travel"));
                break;
            case "toy":
            case "play":
                terms.addAll(Arrays.asList("toy", "toys", "play", "chew", "puzzle", "enrichment"));
                break;
            case "smart":
            case "device":
                terms.addAll(Arrays.asList("smart", "device", "devices", "automatic", "programmable", "connected", "feeder", "fountain"));
                break;
            case "water":
            case "waterer":
            case "fountain":
                terms.addAll(Arrays.asList("water", "waterer", "waterers", "fountain", "fountains", "drink", "drinking"));
                break;
            case "food":
            case "feed":
            case "feeding":
                terms.addAll(Arrays.asList("food", "feed", "feeding", "feeder", "treat", "treats", "nutrition"));
                break;
            case "treat":
                terms.addAll(Arrays.asList("treat", "treats", "snack", "snacks", "food", "feed", "feeding", "nutrition"));
                break;
            case "litter":
            case "hygiene":
                terms.addAll(Arrays.asList("litter", "hygiene", "clean", "cleaning", "pad", "pads"));
                break;
            case "groom":
            case "grooming":
            case "shampoo":
                terms.addAll(Arrays.asList("groom", "grooming", "shampoo", "brush", "hygiene", "clean"));
                break;
            case "dog":
                terms.addAll(Arrays.asList("dog", "dogs", "puppy", "canine"));
                break;
            case "cat":
                terms.addAll(Arrays.asList("cat", "cats", "kitten", "feline"));
                break;
            case "bowl":
                terms.addAll(Arrays.asList("bowl", "bowls", "dish", "feeder", "feeding", "waterer", "food"));
                break;
            default:
                break;
        }
        return terms.stream()
                .map(this::normalizeSearchText)
                .filter(term -> !term.isEmpty())
                .collect(Collectors.toList());
    }

    private String resolveCanonicalSearchKey(String rawToken, String foldedToken, String singularToken) {
        // Check raw/folded/singular for bilingual ES/ZH/EN synonyms before falling back to singularToken
        for (String candidate : Arrays.asList(rawToken, foldedToken, singularToken)) {
            if (candidate == null || candidate.isEmpty()) {
                continue;
            }
            switch (candidate) {
                case "alimento":
                case "alimentos":
                case "comida":
                case "comidas":
                case "pienso":
                case "piensos":
                case "croqueta":
                case "croquetas":
                case "狗粮":
                case "猫粮":
                    return "food";
                case "premio":
                case "premios":
                case "snack":
                case "snacks":
                case "零食":
                    return "treat";
                case "juguete":
                case "juguetes":
                case "玩具":
                    return "toy";
                case "cama":
                case "camas":
                case "colchon":
                case "colchones":
                case "床":
                case "窝":
                    return "bed";
                case "correa":
                case "correas":
                case "arnes":
                case "arneses":
                case "collar":
                case "collares":
                case "牵引绳":
                case "项圈":
                    return "leash";
                case "arena":
                case "猫砂":
                    return "litter";
                case "perro":
                case "perros":
                case "cachorro":
                case "cachorros":
                case "狗":
                case "犬":
                    return "dog";
                case "gato":
                case "gatos":
                case "gatito":
                case "gatitos":
                case "猫":
                    return "cat";
                case "bano":
                case "shampoo":
                case "champu":
                case "洗护":
                    return "grooming";
                case "tazon":
                case "tazones":
                case "plato":
                case "platos":
                case "comedero":
                case "comederos":
                case "碗":
                    return "bowl";
                default:
                    break;
            }
        }
        return singularToken;
    }

    private void scheduleRestockNotificationsAfterCommit(Collection<Long> restockedIds) {
        if (stockAlertService == null || restockedIds == null || restockedIds.isEmpty()) {
            return;
        }
        List<Long> targetIds = restockedIds.stream()
                .filter(id -> id != null && id > 0)
                .distinct()
                .collect(Collectors.toList());
        if (targetIds.isEmpty()) {
            return;
        }
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    try {
                        stockAlertService.notifyRestockedProducts(targetIds);
                    } catch (RuntimeException ex) {
                        log.warn("Post-commit stock alert notification failed for productIds={}", targetIds, ex);
                    }
                }
            });
        } else {
            try {
                stockAlertService.notifyRestockedProducts(targetIds);
            } catch (RuntimeException ex) {
                log.warn("Stock alert notification failed for productIds={}", targetIds, ex);
            }
        }
    }

    private List<Product> enrichReviewStats(List<Product> products) {
        if (products == null || products.isEmpty()) {
            return products;
        }
        products.forEach(this::ensureReviewStatsDefaults);
        return products;
    }

    private Product enrichReviewStats(Product product) {
        ensureReviewStatsDefaults(product);
        return product;
    }

    private void ensureReviewStatsDefaults(Product product) {
        if (product == null) {
            return;
        }
        if (product.getReviewCount() == null) {
            product.setReviewCount(0L);
        }
        if (product.getAverageRating() == null) {
            product.setAverageRating(ZERO_REVIEW_STAT);
        }
        if (product.getPositiveRate() == null) {
            product.setPositiveRate(ZERO_REVIEW_STAT);
        }
    }
}
