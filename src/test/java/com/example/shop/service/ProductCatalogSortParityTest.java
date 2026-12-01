package com.example.shop.service;

import com.example.shop.dto.ProductListQuery;
import com.example.shop.entity.Product;
import com.example.shop.entity.Review;
import com.example.shop.entity.User;
import com.example.shop.repository.CategoryRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.ReviewRepository;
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
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.util.ReflectionTestUtils;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

@DataJpaTest(showSql = false)
@ContextConfiguration(classes = ProductCatalogSortParityTest.TestApplication.class)
@TestPropertySource(properties = {
        "app.runtime-mode=test",
        "spring.flyway.enabled=false",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "spring.jpa.properties.hibernate.dialect=org.hibernate.dialect.H2Dialect",
        "spring.datasource.url=jdbc:h2:mem:productcatalogsort;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.datasource.username=sa",
        "spring.datasource.password=",
        "spring.sql.init.mode=never"
})
class ProductCatalogSortParityTest {
    @Autowired
    private ProductRepository productRepository;

    @Autowired
    private CategoryRepository categoryRepository;

    @Autowired
    private ReviewRepository reviewRepository;

    @Autowired
    private UserRepository userRepository;

    private ProductServiceImpl productService;
    private ReviewServiceImpl reviewService;

    @BeforeEach
    void setUp() {
        productService = new ProductServiceImpl();
        reviewService = new ReviewServiceImpl();
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getLong("product.search-cache-ttl-ms", 30000)).thenReturn(0L);
        when(runtimeConfig.getInt("product.public-default-page-size", 20)).thenReturn(20);
        when(runtimeConfig.getInt("product.public-max-page-size", 100)).thenReturn(100);
        when(runtimeConfig.getInt("review.max-comment-chars", 1000)).thenReturn(1000);
        when(runtimeConfig.getInt("review.edit-window-days", 30)).thenReturn(30);
        when(runtimeConfig.getBoolean("review.edit-requires-remoderation", true)).thenReturn(false);
        ReflectionTestUtils.setField(productService, "productRepository", productRepository);
        ReflectionTestUtils.setField(productService, "categoryRepository", categoryRepository);
        ReflectionTestUtils.setField(productService, "reviewRepository", reviewRepository);
        ReflectionTestUtils.setField(productService, "runtimeConfig", runtimeConfig);
        ReflectionTestUtils.setField(reviewService, "productRepository", productRepository);
        ReflectionTestUtils.setField(reviewService, "reviewRepository", reviewRepository);
        ReflectionTestUtils.setField(reviewService, "runtimeConfig", runtimeConfig);
    }

    @Test
    void priceAndBestValueSortRespectActiveLimitedTimePriceWindow() {
        LocalDateTime now = LocalDateTime.now();

        Product regular = new Product();
        regular.setName("Regular Harness");
        regular.setPrice(new BigDecimal("80.00"));
        regular.setOriginalPrice(new BigDecimal("100.00"));
        regular.setStock(10);
        regular.setCategoryId(1L);
        regular.setStatus("ACTIVE");
        regular = productRepository.saveAndFlush(regular);

        Product flashActive = new Product();
        flashActive.setName("Flash Active Feeder");
        flashActive.setPrice(new BigDecimal("120.00"));
        flashActive.setOriginalPrice(new BigDecimal("120.00"));
        flashActive.setLimitedTimePrice(new BigDecimal("40.00"));
        flashActive.setLimitedTimeStartAt(now.minusHours(1));
        flashActive.setLimitedTimeEndAt(now.plusHours(2));
        flashActive.setStock(10);
        flashActive.setCategoryId(1L);
        flashActive.setStatus("ACTIVE");
        flashActive = productRepository.saveAndFlush(flashActive);

        Product flashExpired = new Product();
        flashExpired.setName("Flash Expired Bed");
        flashExpired.setPrice(new BigDecimal("60.00"));
        flashExpired.setLimitedTimePrice(new BigDecimal("10.00"));
        flashExpired.setLimitedTimeStartAt(now.minusHours(5));
        flashExpired.setLimitedTimeEndAt(now.minusHours(1));
        flashExpired.setStock(10);
        flashExpired.setCategoryId(1L);
        flashExpired.setStatus("ACTIVE");
        flashExpired = productRepository.saveAndFlush(flashExpired);

        assertEquals(
                List.of(flashActive.getId(), flashExpired.getId(), regular.getId()),
                sortedIds("price-asc")
        );
        assertEquals(
                List.of(regular.getId(), flashExpired.getId(), flashActive.getId()),
                sortedIds("price-desc")
        );
        assertEquals(
                List.of(flashActive.getId(), regular.getId(), flashExpired.getId()),
                sortedIds("best-value")
        );
    }

    @Test
    void positiveRateRatingAndReviewsSortsRankByApprovedReviewsWithIdTiebreaker() {
        User reviewer = new User();
        reviewer.setUsername("reviewer_sort_test");
        reviewer.setEmail("reviewer_sort_test@example.com");
        reviewer.setPassword("encoded-password");
        reviewer.setRole("USER");
        reviewer.setStatus("ACTIVE");
        reviewer = userRepository.saveAndFlush(reviewer);

        Product productA = saveActiveProduct("Catalog Product A", "50.00");
        Product productB = saveActiveProduct("Catalog Product B", "50.00");
        Product productC = saveActiveProduct("Catalog Product C", "50.00");
        Product productD = saveActiveProduct("Catalog Product D", "50.00");
        Product productE = saveActiveProduct("Catalog Product E", "50.00");

        // Product A: 50% positive rate (5, 3), avg 4.0, 2 approved; pending 5-star reviews must be ignored.
        saveReview(productA, reviewer, 5, "APPROVED");
        saveReview(productA, reviewer, 3, "APPROVED");
        saveReview(productA, reviewer, 5, "PENDING");
        saveReview(productA, reviewer, 5, "PENDING");

        // Product B: 100% positive rate (5), avg 5.0, 1 approved.
        saveReview(productB, reviewer, 5, "APPROVED");

        // Product C: 100% positive rate (4, 4, 4), avg 4.0, 3 approved.
        saveReview(productC, reviewer, 4, "APPROVED");
        saveReview(productC, reviewer, 4, "APPROVED");
        saveReview(productC, reviewer, 4, "APPROVED");

        // Product D: 0 approved reviews (hidden review must be ignored); lower ID than E.
        saveReview(productD, reviewer, 5, "HIDDEN");

        assertEquals(
                List.of(productB.getId(), productC.getId(), productA.getId(), productD.getId(), productE.getId()),
                sortedIds("positive-rate-desc")
        );
        assertEquals(
                List.of(productB.getId(), productC.getId(), productA.getId(), productD.getId(), productE.getId()),
                sortedIds("rating-desc")
        );
        assertEquals(
                List.of(productB.getId(), productC.getId(), productA.getId(), productD.getId(), productE.getId()),
                sortedIds("averageRating,desc")
        );
        assertEquals(
                List.of(productC.getId(), productA.getId(), productB.getId(), productD.getId(), productE.getId()),
                sortedIds("reviews-desc")
        );
        assertEquals(
                List.of(productC.getId(), productA.getId(), productB.getId(), productD.getId(), productE.getId()),
                sortedIds("reviewCount,desc")
        );

        // Verify minRating filter uses denormalized averageRating directly
        ProductListQuery minRatingQuery = new ProductListQuery();
        minRatingQuery.setPage(0);
        minRatingQuery.setSize(20);
        minRatingQuery.setMinRating(new BigDecimal("4.5"));
        minRatingQuery.setSort("rating-desc");
        List<Long> highRatedIds = productService.findPublicProductPage(minRatingQuery).getContent().stream()
                .map(Product::getId)
                .collect(Collectors.toList());
        assertEquals(List.of(productB.getId()), highRatedIds);

        // Verify persisted rating stats on Product A
        Product reloadedA = productRepository.findById(productA.getId()).orElseThrow();
        assertEquals(0, new BigDecimal("4.00").compareTo(reloadedA.getAverageRating()));
        assertEquals(2L, reloadedA.getReviewCount());
        assertEquals(0, new BigDecimal("50.00").compareTo(reloadedA.getPositiveRate()));
    }

    private List<Long> sortedIds(String sort) {
        ProductListQuery query = new ProductListQuery();
        query.setPage(0);
        query.setSize(20);
        query.setSort(sort);
        return productService.findPublicProductPage(query).getContent().stream()
                .map(Product::getId)
                .collect(Collectors.toList());
    }

    private Product saveActiveProduct(String name, String price) {
        Product product = new Product();
        product.setName(name);
        product.setPrice(new BigDecimal(price));
        product.setStock(10);
        product.setCategoryId(1L);
        product.setStatus("ACTIVE");
        return productRepository.saveAndFlush(product);
    }

    private void saveReview(Product product, User user, int rating, String status) {
        Review review = new Review();
        review.setProduct(product);
        review.setUser(user);
        review.setRating(rating);
        review.setStatus(status);
        review.setComment("Review " + rating);
        reviewRepository.saveAndFlush(review);
        reviewService.syncProductRatingStats(product.getId());
    }

    @SpringBootConfiguration
    @EnableAutoConfiguration
    @EntityScan(basePackageClasses = Product.class)
    @EnableJpaRepositories(basePackageClasses = ProductRepository.class)
    static class TestApplication {
    }
}
