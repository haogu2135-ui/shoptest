package com.example.shop.service;

import com.example.shop.dto.AdminOrderResponse;
import com.example.shop.dto.CheckoutRequest;
import com.example.shop.dto.CouponUpsertRequest;
import com.example.shop.dto.GuestCheckoutItemRequest;
import com.example.shop.dto.GuestCheckoutRequest;
import com.example.shop.dto.OrderCustomerResponse;
import com.example.shop.dto.ProductListQuery;
import com.example.shop.dto.ProductReviewSummaryResponse;
import com.example.shop.dto.PublicReviewResponse;
import com.example.shop.dto.ReviewHelpfulResponse;
import com.example.shop.dto.SearchSuggestResponse;
import com.example.shop.entity.Category;
import com.example.shop.entity.Coupon;
import com.example.shop.entity.Order;
import com.example.shop.entity.Product;
import com.example.shop.entity.Review;
import com.example.shop.entity.User;
import com.example.shop.entity.UserCoupon;
import com.example.shop.repository.CategoryRepository;
import com.example.shop.repository.CouponRepository;
import com.example.shop.repository.OrderItemRepository;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.PetProfileMapper;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.ReviewHelpfulVoteRepository;
import com.example.shop.repository.ReviewRepository;
import com.example.shop.repository.UserCouponMapper;
import com.example.shop.repository.UserMapper;
import com.example.shop.repository.UserRepository;
import com.example.shop.service.impl.ProductServiceImpl;
import com.example.shop.service.impl.ReviewServiceImpl;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.SpringBootConfiguration;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.boot.autoconfigure.domain.EntityScan;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.core.io.ClassPathResource;
import org.springframework.context.i18n.LocaleContextHolder;
import org.springframework.data.domain.Page;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;
import org.springframework.http.HttpStatus;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

@DataJpaTest(showSql = false)
@ContextConfiguration(classes = CommercialEnhancementsServiceIntegrationTest.TestApplication.class)
@TestPropertySource(properties = {
        "app.runtime-mode=test",
        "spring.flyway.enabled=false",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "spring.jpa.properties.hibernate.dialect=org.hibernate.dialect.H2Dialect",
        "spring.datasource.url=jdbc:h2:mem:commercialenhancements;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.datasource.username=sa",
        "spring.datasource.password=",
        "spring.sql.init.mode=never"
})
class CommercialEnhancementsServiceIntegrationTest {

    @SpringBootConfiguration
    @EnableAutoConfiguration
    @EntityScan(basePackages = "com.example.shop.entity")
    @EnableJpaRepositories(basePackageClasses = {
            ProductRepository.class,
            CategoryRepository.class,
            ReviewRepository.class,
            ReviewHelpfulVoteRepository.class,
            UserRepository.class,
            CouponRepository.class
    })
    static class TestApplication {
    }

    @Autowired
    private ProductRepository productRepository;

    @Autowired
    private CategoryRepository categoryRepository;

    @Autowired
    private ReviewRepository reviewRepository;

    @Autowired
    private ReviewHelpfulVoteRepository reviewHelpfulVoteRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private CouponRepository couponRepository;

    private ProductServiceImpl productService;
    private ReviewServiceImpl reviewService;
    private RuntimeConfigService runtimeConfig;

    private Category feedersCategory;
    private Product smartFeeder;
    private Product outOfStockFeeder;
    private Product lowRatedBowl;
    private User alice;
    private User bob;

    @BeforeEach
    void setUp() {
        reviewHelpfulVoteRepository.deleteAll();
        reviewRepository.deleteAll();
        productRepository.deleteAll();
        categoryRepository.deleteAll();
        couponRepository.deleteAll();
        userRepository.deleteAll();

        runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getInt(anyString(), anyInt())).thenAnswer(inv -> inv.getArgument(1));
        when(runtimeConfig.getString(anyString(), anyString())).thenAnswer(inv -> inv.getArgument(1));

        productService = new ProductServiceImpl();
        ReflectionTestUtils.setField(productService, "productRepository", productRepository);
        ReflectionTestUtils.setField(productService, "categoryRepository", categoryRepository);
        ReflectionTestUtils.setField(productService, "reviewRepository", reviewRepository);
        ReflectionTestUtils.setField(productService, "petProfileMapper", mock(PetProfileMapper.class));
        ReflectionTestUtils.setField(productService, "runtimeConfig", runtimeConfig);

        reviewService = new ReviewServiceImpl();
        ReflectionTestUtils.setField(reviewService, "reviewRepository", reviewRepository);
        ReflectionTestUtils.setField(reviewService, "reviewHelpfulVoteRepository", reviewHelpfulVoteRepository);
        ReflectionTestUtils.setField(reviewService, "productRepository", productRepository);
        ReflectionTestUtils.setField(reviewService, "userRepository", userRepository);
        ReflectionTestUtils.setField(reviewService, "orderRepository", mock(OrderRepository.class));
        ReflectionTestUtils.setField(reviewService, "orderItemRepository", mock(OrderItemRepository.class));
        ReflectionTestUtils.setField(reviewService, "runtimeConfig", runtimeConfig);

        feedersCategory = new Category();
        feedersCategory.setName("Smart Feeders");
        feedersCategory.setDescription("Automatic pet feeders");
        feedersCategory.setLevel(1);
        feedersCategory.setImageUrl("/img/feeders.png");
        feedersCategory = categoryRepository.save(feedersCategory);

        Category bowlsCategory = new Category();
        bowlsCategory.setName("Bowls");
        bowlsCategory.setDescription("Everyday bowls");
        bowlsCategory.setLevel(1);
        bowlsCategory = categoryRepository.save(bowlsCategory);

        smartFeeder = createProduct("Smart WiFi Feeder", "PetTech", new BigDecimal("899.00"), 15, feedersCategory.getId(), "smart");
        outOfStockFeeder = createProduct("Compact Feeder", "PetTech", new BigDecimal("499.00"), 0, feedersCategory.getId(), "compact");
        lowRatedBowl = createProduct("Basic Bowl", "OtherBrand", new BigDecimal("199.00"), 10, bowlsCategory.getId(), "bowl");

        alice = createUser("alice_pet", "alice@example.com");
        bob = createUser("bob_pet", "bob@example.com");

        createReview(smartFeeder, alice, 5, "Love this feeder", "[\"/uploads/reviews/a.jpg\"]", "APPROVED", 3);
        createReview(smartFeeder, bob, 4, "Good build quality", null, "APPROVED", 1);
        createReview(lowRatedBowl, alice, 2, "Too light", null, "APPROVED", 0);
    }

    @Test
    void catalogFiltersSupportBrandInStockOnlyAndMinRating() {
        ProductListQuery query = new ProductListQuery();
        query.setBrand(" pettech ");
        query.setInStockOnly(true);
        query.setMinRating(new BigDecimal("4.0"));
        query.setPage(0);
        query.setSize(20);

        Page<Product> page = productService.findPublicProductPage(query);

        assertEquals(1, page.getTotalElements());
        assertEquals(smartFeeder.getId(), page.getContent().get(0).getId());
    }

    @Test
    void localizedSearchLabelsMatchCatalogFacetsAndStayIsolatedAcrossLanguages() {
        String categoryName = "\u5582\u98df\u5957\u88c5";
        String productName = "\u667a\u80fd\u98df\u76c6";
        feedersCategory.setLocalizedContentMap(Map.of("zh", Map.of("name", categoryName),
                "es", Map.of("name", "Comederos")));
        smartFeeder.setSpecificationsMap(Map.of("i18n.zh.name", productName,
                "i18n.es.name", "Alimentacion inteligente", "i18n.es.brand", "Mascota"));
        categoryRepository.saveAndFlush(feedersCategory);
        productRepository.saveAndFlush(smartFeeder);
        when(runtimeConfig.getLong("product.search-cache-ttl-ms", 30000)).thenReturn(30000L);
        var previous = LocaleContextHolder.getLocaleContext();
        try {
            LocaleContextHolder.setLocale(Locale.SIMPLIFIED_CHINESE);
            SearchSuggestResponse suggestions = productService.suggest(categoryName, 8);
            assertEquals(categoryName, suggestions.getCategories().get(0).getName());
            assertEquals(2, suggestions.getProducts().size());
            assertTrue(suggestions.getProducts().stream().anyMatch(p -> productName.equals(p.getName())));
            assertTrue(suggestions.getProducts().stream().anyMatch(p -> "Compact Feeder".equals(p.getName())));
            assertTrue(productService.suggest(productName.substring(0, 2), 8).getKeywords().contains(productName));
            assertTrue(productService.getTrendingSearch(8).getKeywords().contains(categoryName));
            ProductListQuery query = new ProductListQuery();
            query.setKeyword(categoryName);
            assertEquals(2L, productService.findPublicProductPage(query).getTotalElements());
            assertEquals(2L, productService.getPublicProductFacets(query).getTotalMatching());

            LocaleContextHolder.setLocale(Locale.forLanguageTag("es-MX"));
            SearchSuggestResponse spanish = productService.suggest("comederos", 8);
            assertTrue(spanish.getProducts().stream().anyMatch(p -> "Mascota".equals(p.getBrand())));
            assertTrue(productService.getTrendingSearch(8).getKeywords().contains("Comederos"));
            LocaleContextHolder.setLocale(Locale.ENGLISH);
            assertTrue(productService.getTrendingSearch(8).getKeywords().contains("Smart Feeders"));
            assertEquals("Smart Feeders", productService.suggest(categoryName, 8).getCategories().get(0).getName());
        } finally {
            LocaleContextHolder.setLocaleContext(previous);
        }
    }

    @Test
    void searchSuggestReturnsKeywordsCategoriesAndProductsSafely() {
        SearchSuggestResponse response = productService.suggest("feeder", 8);

        assertFalse(response.getKeywords().isEmpty());
        assertEquals(1, response.getCategories().size());
        assertEquals("Smart Feeders", response.getCategories().get(0).getName());
        assertEquals(2L, response.getCategories().get(0).getProductCount());
        assertEquals(2, response.getProducts().size());
        assertNotNull(response.getProducts().get(0).getRating());

        SearchSuggestResponse sqlSpecial = productService.suggest("%'_--", 8);
        assertTrue(sqlSpecial.getProducts().isEmpty());
    }

    @Test
    void reviewsSupportFiltersSortingSummaryAndHelpfulToggle() {
        ProductReviewSummaryResponse summary = reviewService.getProductReviewSummary(smartFeeder.getId());
        assertEquals(2L, summary.getTotalCount());
        assertEquals(new BigDecimal("4.5"), summary.getAverageRating());
        assertEquals(1L, summary.getWithPhotosCount());
        assertEquals(1L, summary.getDistribution().get("5"));
        assertEquals(1L, summary.getDistribution().get("4"));
        assertEquals(0L, summary.getDistribution().get("1"));

        List<PublicReviewResponse> withPhotos = reviewService.getPublicReviewsByProductId(
                smartFeeder.getId(), alice.getId(), 0, 10, null, true, "newest");
        assertEquals(1, withPhotos.size());
        assertEquals(5, withPhotos.get(0).getRating());

        List<PublicReviewResponse> byLowest = reviewService.getPublicReviewsByProductId(
                smartFeeder.getId(), null, 0, 10, null, false, "lowest");
        assertEquals(4, byLowest.get(0).getRating());

        List<PublicReviewResponse> byHelpful = reviewService.getPublicReviewsByProductId(
                smartFeeder.getId(), bob.getId(), 0, 10, null, false, "helpful");
        assertEquals(3, byHelpful.get(0).getHelpfulCount());
        assertFalse(byHelpful.get(0).isUserHasVoted());

        Long topReviewId = byHelpful.get(0).getId();
        ReviewHelpfulResponse voted = reviewService.toggleHelpful(topReviewId, bob.getId());
        assertTrue(voted.isVoted());
        assertEquals(4, voted.getHelpfulCount());

        List<PublicReviewResponse> afterVote = reviewService.getPublicReviewsByProductId(
                smartFeeder.getId(), bob.getId(), 0, 10, null, false, "helpful");
        assertTrue(afterVote.get(0).isUserHasVoted());
        assertEquals(4, afterVote.get(0).getHelpfulCount());

        ReviewHelpfulResponse unvoted = reviewService.toggleHelpful(topReviewId, bob.getId());
        assertFalse(unvoted.isVoted());
        assertEquals(3, unvoted.getHelpfulCount());

        ResponseStatusException missing = assertThrows(ResponseStatusException.class,
                () -> reviewService.toggleHelpful(999999L, bob.getId()));
        assertEquals(HttpStatus.NOT_FOUND, missing.getStatus());
    }

    @Test
    void couponCodeSaveValidationAndRedeemCodeFlow() {
        UserCouponMapper userCouponMapper = mock(UserCouponMapper.class);
        CouponService couponService = new CouponService(
                couponRepository, userCouponMapper, mock(UserMapper.class),
                mock(PetBirthdayCouponService.class), runtimeConfig);

        CouponUpsertRequest req = new CouponUpsertRequest();
        req.setName("Summer 10%");
        req.setCode("  summer_10  ");
        req.setCouponType("DISCOUNT");
        req.setDiscountPercent(90);
        req.setScope("PUBLIC");
        req.setStatus("ACTIVE");
        req.setTotalQuantity(5);
        req.setStartAt(LocalDateTime.now().minusDays(1));
        req.setEndAt(LocalDateTime.now().plusDays(5));

        Coupon saved = couponService.save(req, null);
        assertEquals("SUMMER_10", saved.getCode());

        CouponUpsertRequest duplicate = new CouponUpsertRequest();
        duplicate.setName("Duplicate");
        duplicate.setCode("summer_10");
        duplicate.setCouponType("DISCOUNT");
        duplicate.setDiscountPercent(90);
        assertThrows(IllegalArgumentException.class, () -> couponService.save(duplicate, null));

        when(userCouponMapper.countByCouponIdAndUserId(saved.getId(), alice.getId())).thenReturn(0);
        when(userCouponMapper.findByCouponIdAndUserId(saved.getId(), alice.getId())).thenReturn(null);
        when(userCouponMapper.insert(any(UserCoupon.class))).thenAnswer(inv -> {
            UserCoupon uc = inv.getArgument(0);
            uc.setId(500L);
            return 1;
        });
        when(userCouponMapper.findById(500L)).thenReturn(null);

        UserCoupon redeemed = couponService.redeemByCode("  summer_10 ", alice.getId());
        assertEquals("SUMMER_10", redeemed.getCode());
        assertEquals(saved.getId(), redeemed.getCouponId());

        when(userCouponMapper.countByCouponIdAndUserId(saved.getId(), alice.getId())).thenReturn(1);
        when(userCouponMapper.findByCouponIdAndUserId(saved.getId(), alice.getId())).thenReturn(redeemed);
        ResponseStatusException alreadyClaimed = assertThrows(ResponseStatusException.class,
                () -> couponService.redeemByCode("SUMMER_10", alice.getId()));
        assertEquals(HttpStatus.CONFLICT, alreadyClaimed.getStatus());

        ResponseStatusException notFound = assertThrows(ResponseStatusException.class,
                () -> couponService.redeemByCode("DOES_NOT_EXIST", alice.getId()));
        assertEquals(HttpStatus.NOT_FOUND, notFound.getStatus());
    }

    @Test
    void orderCustomerNoteNormalizationAndDtoExposure() {
        Order order = new Order();
        order.setId(10L);
        order.setOrderNo("ORD000000000010");
        order.setCustomerNote("Ring bell twice");

        OrderCustomerResponse customerDto = OrderCustomerResponse.from(order);
        AdminOrderResponse adminDto = AdminOrderResponse.from(order);
        assertEquals("Ring bell twice", customerDto.getCustomerNote());
        assertEquals("Ring bell twice", adminDto.getCustomerNote());

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(orderService, "productVariantService", mock(ProductVariantService.class));
        CheckoutRequest checkoutReq = new CheckoutRequest();
        checkoutReq.setCartItemIds(List.of(1L));
        checkoutReq.setShippingAddress("Av Reforma 123");
        checkoutReq.setRecipientName("Ana");
        checkoutReq.setRecipientPhone("+525512345678");
        checkoutReq.setPaymentMethod("STRIPE");
        checkoutReq.setCustomerNote("   ");
        ReflectionTestUtils.invokeMethod(orderService, "normalizeCheckoutRequest", checkoutReq);
        assertNull(checkoutReq.getCustomerNote());

        GuestCheckoutRequest guestReq = new GuestCheckoutRequest();
        guestReq.setGuestEmail("ana@example.com");
        guestReq.setGuestName("Ana");
        guestReq.setGuestPhone("+525512345678");
        guestReq.setShippingAddress("Av Reforma 123");
        guestReq.setPaymentMethod("STRIPE");
        GuestCheckoutItemRequest itemReq = new GuestCheckoutItemRequest();
        itemReq.setProductId(1L);
        itemReq.setQuantity(1);
        guestReq.setItems(List.of(itemReq));
        guestReq.setCustomerNote("  Gate code 1234  ");
        ReflectionTestUtils.invokeMethod(orderService, "normalizeGuestCheckoutRequest", guestReq);
        assertEquals("Gate code 1234", guestReq.getCustomerNote());
    }

    @Test
    void v12MigrationContainsIdempotentCommercialColumnsAndVotesTable() throws Exception {
        String sql = new String(
                new ClassPathResource("db/migration/V12__commercial_enhancements.sql").getInputStream().readAllBytes(),
                StandardCharsets.UTF_8);
        assertTrue(sql.contains("helpful_count INT NOT NULL DEFAULT 0"));
        assertTrue(sql.contains("CREATE TABLE IF NOT EXISTS review_helpful_votes"));
        assertTrue(sql.contains("uk_review_helpful_votes_review_user"));
        assertTrue(sql.contains("ADD COLUMN code VARCHAR(64) NULL"));
        assertTrue(sql.contains("uk_coupons_code"));
        assertTrue(sql.contains("ADD COLUMN customer_note VARCHAR(500) NULL"));
    }

    private Product createProduct(String name, String brand, BigDecimal price, int stock, Long categoryId, String tag) {
        Product p = new Product();
        p.setName(name);
        p.setBrand(brand);
        p.setPrice(price);
        p.setStock(stock);
        p.setCategoryId(categoryId);
        p.setTag(tag);
        p.setStatus("ACTIVE");
        return productRepository.save(p);
    }

    private User createUser(String username, String email) {
        User u = new User();
        u.setUsername(username);
        u.setEmail(email);
        u.setPassword("encoded-password-hash-placeholder");
        u.setStatus("ACTIVE");
        u.setRole("USER");
        return userRepository.save(u);
    }

    private Review createReview(Product product, User user, int rating, String comment, String imageUrls, String status, int helpfulCount) {
        Review r = new Review();
        r.setProduct(product);
        r.setUser(user);
        r.setRating(rating);
        r.setComment(comment);
        r.setImageUrls(imageUrls);
        r.setStatus(status);
        r.setHelpfulCount(helpfulCount);
        Review saved = reviewRepository.saveAndFlush(r);
        reviewService.syncProductRatingStats(product.getId());
        return saved;
    }
}
