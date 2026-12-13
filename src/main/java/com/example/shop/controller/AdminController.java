package com.example.shop.controller;

import com.example.shop.dto.AdminNotificationSendRequest;
import com.example.shop.dto.CouponBatchStatusRequest;
import com.example.shop.dto.CouponGrantRequest;
import com.example.shop.dto.AdminOrderBatchShipResponse;
import com.example.shop.dto.AdminOrderResponse;
import com.example.shop.dto.ReturnPreviewResponse;
import com.example.shop.dto.AdminProductBatchStockRequest;
import com.example.shop.dto.AdminProductBatchStockResponse;
import com.example.shop.dto.AdminProductStockUpdateRequest;
import com.example.shop.dto.AdminReviewResponse;
import com.example.shop.dto.AdminUserResponse;
import com.example.shop.dto.AdminUserUpdateRequest;
import com.example.shop.dto.BoughtTogetherProductResponse;
import com.example.shop.dto.CouponAdminSummaryResponse;
import com.example.shop.dto.CouponUpsertRequest;
import com.example.shop.dto.PetBirthdayCouponConfigRequest;
import com.example.shop.dto.PaymentResponse;
import com.example.shop.config.PaymentChannelConfig;
import com.example.shop.dto.ProductAdminPageResponse;
import com.example.shop.dto.ProductImportHistoryEntry;
import com.example.shop.dto.ProductQuestionAdminSummaryResponse;
import com.example.shop.dto.ProductImportResult;
import com.example.shop.dto.ProductInventorySummaryResponse;
import com.example.shop.dto.ProductListQuery;
import com.example.shop.dto.ProductUrlImportPreview;
import com.example.shop.dto.ProductUrlImportRequest;
import com.example.shop.dto.SecurityAuditPurgeResponse;
import com.example.shop.dto.SecurityAuditSummaryResponse;
import com.example.shop.dto.UserAdminSummaryResponse;
import com.example.shop.entity.Coupon;
import com.example.shop.entity.AdminRole;
import com.example.shop.entity.Brand;
import com.example.shop.entity.Category;
import com.example.shop.entity.EmailDeliveryLog;
import com.example.shop.entity.InventoryStockLedger;
import com.example.shop.entity.Order;
import com.example.shop.entity.OrderItem;
import com.example.shop.entity.Payment;
import com.example.shop.entity.Product;
import com.example.shop.entity.ProductQuestion;
import com.example.shop.entity.PetBirthdayCouponConfig;
import com.example.shop.entity.PetGalleryPhoto;
import com.example.shop.entity.SecurityAuditLog;
import com.example.shop.entity.User;
import com.example.shop.security.SecurityUtils;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.entity.LogisticsCarrier;
import com.example.shop.service.EmailDeliveryOutboxService;
import com.example.shop.service.InventoryStockLedgerService;
import com.example.shop.service.OrderEmailNotificationService;
import com.example.shop.service.OrderItemService;
import com.example.shop.service.AdminAnalyticsService;
import com.example.shop.service.AdminRoleService;
import com.example.shop.service.BrandService;
import com.example.shop.service.CategoryService;
import com.example.shop.service.OrderService;
import com.example.shop.service.OrderTimelineService;
import com.example.shop.service.CouponService;
import com.example.shop.service.NotificationService;
import com.example.shop.service.PetBirthdayCouponService;
import com.example.shop.service.PetGalleryService;
import com.example.shop.service.PaymentService;
import com.example.shop.service.ProductService;
import com.example.shop.service.ProductQuestionService;
import com.example.shop.service.ProductUrlImportService;
import com.example.shop.service.ReviewService;
import com.example.shop.service.RuntimeConfigService;
import com.example.shop.service.SecurityAuditLogService;
import com.example.shop.service.UserService;
import com.example.shop.service.LogisticsCarrierService;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.util.CsvUtils;
import com.example.shop.util.ProductStatusUtils;
import com.example.shop.util.ProductListQueryValidator;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.http.HttpStatus;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

import javax.servlet.http.HttpServletRequest;
import javax.validation.Valid;
import java.io.BufferedWriter;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.math.BigDecimal;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/admin")
@RequiredArgsConstructor
@PreAuthorize("hasRole('ADMIN')")
@Slf4j
public class AdminController {
    private static final int DEFAULT_ADMIN_PRODUCT_PAGE = 0;
    private static final int DEFAULT_ADMIN_PRODUCT_PAGE_SIZE = 50;
    private static final String DEFAULT_ADMIN_PRODUCT_SORT = "updatedAt,desc";
    private static final int HARD_ADMIN_LIST_LIMIT = 5000;
    private static final int HARD_ADMIN_EXPORT_LIMIT = 50000;
    private static final int CSV_EXPORT_BATCH_SIZE = 500;
    private static final int HARD_ADMIN_BATCH_LIMIT = 1000;
    private static final int HARD_ADMIN_PAGE_SIZE_LIMIT = 500;
    private static final int DEFAULT_ADMIN_COUPON_PAGE_SIZE = 50;
    private static final int EMAIL_BATCH_REPLAY_MAX_IDS = 50;
    private static final int INVENTORY_LEDGER_EXPORT_MAX_ROWS = 5000;
    private static final int INVENTORY_VELOCITY_EXPORT_MAX_ROWS = 5000;

    private final UserService userService;
    private final OrderService orderService;
    private final OrderItemService orderItemService;
    private final BrandService brandService;
    private final CategoryService categoryService;
    private final ProductService productService;
    private final ProductQuestionService productQuestionService;
    private final ProductUrlImportService productUrlImportService;
    private final ReviewService reviewService;
    private final CouponService couponService;
    private final NotificationService notificationService;
    private final PetBirthdayCouponService petBirthdayCouponService;
    private final PetGalleryService petGalleryService;
    private final PaymentService paymentService;
    private final LogisticsCarrierService logisticsCarrierService;
    private final SecurityAuditLogService auditLogService;
    private final AdminRoleService adminRoleService;
    private final PaymentRepository paymentRepository;
    private final RuntimeConfigService runtimeConfig;

    @Autowired(required = false)
    private AdminAnalyticsService adminAnalyticsService;

    @Autowired(required = false)
    private OrderTimelineService orderTimelineService;

    @Autowired(required = false)
    private InventoryStockLedgerService inventoryStockLedgerService;

    @Autowired(required = false)
    private EmailDeliveryOutboxService emailDeliveryOutboxService;

    @Autowired(required = false)
    private OrderEmailNotificationService orderEmailNotificationService;

    void setAdminAnalyticsService(AdminAnalyticsService adminAnalyticsService) {
        this.adminAnalyticsService = adminAnalyticsService;
    }

    void setOrderTimelineService(OrderTimelineService orderTimelineService) {
        this.orderTimelineService = orderTimelineService;
    }

    void setInventoryStockLedgerService(InventoryStockLedgerService inventoryStockLedgerService) {
        this.inventoryStockLedgerService = inventoryStockLedgerService;
    }

    void setEmailDeliveryOutboxService(EmailDeliveryOutboxService emailDeliveryOutboxService) {
        this.emailDeliveryOutboxService = emailDeliveryOutboxService;
    }

    void setOrderEmailNotificationService(OrderEmailNotificationService orderEmailNotificationService) {
        this.orderEmailNotificationService = orderEmailNotificationService;
    }

    @GetMapping("/products")
    public ResponseEntity<ProductAdminPageResponse> getProducts(@RequestParam(required = false) String keyword,
                                                                @RequestParam(required = false, name = "q") String q,
                                                                @RequestParam(required = false) Long categoryId,
                                                                @RequestParam(required = false) Boolean discount,
                                                                @RequestParam(required = false) Boolean featured,
                                                                @RequestParam(required = false) BigDecimal minPrice,
                                                                @RequestParam(required = false, name = "price_min") BigDecimal priceMin,
                                                                @RequestParam(required = false) BigDecimal maxPrice,
                                                                @RequestParam(required = false, name = "price_max") BigDecimal priceMax,
                                                                @RequestParam(required = false) String status,
                                                                @RequestParam(required = false) String level,
                                                                @RequestParam(required = false) Integer page,
                                                                @RequestParam(required = false) Integer size,
                                                                @RequestParam(required = false) String sort) {
        ProductListQuery query = new ProductListQuery();
        query.setKeyword(resolveProductKeyword(keyword, q));
        query.setCategoryId(categoryId);
        query.setDiscount(discount);
        query.setFeatured(featured);
        query.setMinPrice(minPrice == null ? priceMin : minPrice);
        query.setMaxPrice(maxPrice == null ? priceMax : maxPrice);
        query.setStatus(status);
        String normalizedLevel = normalizeAdminProductLevel(level);
        if (level != null && !level.isBlank() && !"all".equalsIgnoreCase(level.trim()) && normalizedLevel == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "level must be one of all, out, critical, low, healthy");
        }
        query.setLevel(normalizedLevel);
        query.setPage(page == null ? DEFAULT_ADMIN_PRODUCT_PAGE : page);
        query.setSize(size == null ? DEFAULT_ADMIN_PRODUCT_PAGE_SIZE : size);
        query.setSort(sort == null || sort.isBlank() ? DEFAULT_ADMIN_PRODUCT_SORT : sort);
        ProductListQueryValidator.validate(query);
        Page<Product> result = productService.findAdminProductPage(query);
        return ResponseEntity.ok(ProductAdminPageResponse.of(
                result.getContent(),
                result.getTotalElements(),
                result.getNumber(),
                result.getSize()));
    }

    @GetMapping("/products/export")
    public ResponseEntity<StreamingResponseBody> exportProducts(@RequestParam(required = false) String keyword,
                                                                @RequestParam(required = false, name = "q") String q,
                                                                @RequestParam(required = false) Long categoryId,
                                                                @RequestParam(required = false) String status,
                                                                @RequestParam(required = false) String level,
                                                                Authentication authentication,
                                                                HttpServletRequest request) {
        String rawKeyword = resolveProductKeyword(keyword, q);
        String safeKeyword = normalizeAdminFilter(rawKeyword, ProductListQueryValidator.MAX_KEYWORD_LENGTH);
        String rawLevel = level == null ? null : level.trim();
        String rawStatus = status == null ? null : status.trim();
        String metadata = "keyword=" + safeKeyword
                + ",categoryId=" + categoryId
                + ",status=" + normalizeAdminFilter(rawStatus, 40)
                + ",level=" + normalizeAdminFilter(rawLevel, 40);
        requireAdminActionPermission(authentication, AdminRoleService.PRODUCTS_PAGE_PERMISSION,
                "PRODUCT_CATALOG_EXPORT", "PRODUCT", null, request, metadata,
                "Missing admin action permission");
        if (rawKeyword != null && rawKeyword.length() > ProductListQueryValidator.MAX_KEYWORD_LENGTH) {
            String message = "keyword must be " + ProductListQueryValidator.MAX_KEYWORD_LENGTH + " characters or fewer";
            auditLogService.record("PRODUCT_CATALOG_EXPORT", "FAILURE", authentication, "PRODUCT", null, request,
                    message, metadata);
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
        }
        if (categoryId != null && categoryId < 1) {
            String message = "categoryId must be greater than 0";
            auditLogService.record("PRODUCT_CATALOG_EXPORT", "FAILURE", authentication, "PRODUCT", null, request,
                    message, metadata);
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
        }
        String normalizedLevel = normalizeAdminProductLevel(rawLevel);
        if (rawLevel != null && !rawLevel.isEmpty() && !"all".equalsIgnoreCase(rawLevel) && normalizedLevel == null) {
            String message = "level must be one of all, out, critical, low, healthy";
            auditLogService.record("PRODUCT_CATALOG_EXPORT", "FAILURE", authentication, "PRODUCT", null, request,
                    message, metadata);
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
        }
        String normalizedStatus = null;
        if (rawStatus != null && !rawStatus.isEmpty() && !"all".equalsIgnoreCase(rawStatus)) {
            normalizedStatus = ProductStatusUtils.normalizeProductStatus(rawStatus);
            if (normalizedStatus == null) {
                String message = "status must be one of " + ProductStatusUtils.PRODUCT_STATUSES;
                auditLogService.record("PRODUCT_CATALOG_EXPORT", "FAILURE", authentication, "PRODUCT", null, request,
                        message, metadata);
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
            }
        }
        try {
            int configuredLimit = runtimeConfig.getInt("admin.products.export-max-rows", 5000);
            int exportLimit = configuredLimit <= 0 ? 5000 : Math.min(configuredLimit, 5000);
            int batchSize = Math.min(200, exportLimit);

            final String exportStatus = normalizedStatus;
            ProductListQuery firstQuery = buildAdminProductExportQuery(
                    safeKeyword, categoryId, exportStatus, normalizedLevel, 0, batchSize);
            Page<Product> firstPage = productService.findAdminProductPage(firstQuery);
            long total = firstPage == null ? 0L : firstPage.getTotalElements();
            int expectedReturned = (int) Math.min(Math.max(0L, total), exportLimit);
            boolean truncated = total > expectedReturned;
            Map<Long, String> categoryNamesById = resolveInventoryCategoryNames();

            auditLogService.record("PRODUCT_CATALOG_EXPORT", "SUCCESS", authentication, "PRODUCT", null, request,
                    "Product catalog exported",
                    metadata + ",count=" + expectedReturned + ",total=" + total + ",truncated=" + truncated);

            StreamingResponseBody body = outputStream -> {
                BufferedWriter writer = new BufferedWriter(new OutputStreamWriter(outputStream, StandardCharsets.UTF_8));
                writer.write('\uFEFF');
                writer.write(CsvUtils.row(Arrays.asList(
                        "ID", "Name", "Brand", "Category", "Price", "OriginalPrice", "Discount",
                        "Stock", "Level", "Status", "Featured", "AverageRating", "ReviewCount", "UpdatedAt"
                )));
                writer.write("\r\n");

                int remaining = expectedReturned;
                Page<Product> currentPage = firstPage;
                for (int pageIndex = 0; remaining > 0; pageIndex++) {
                    if (pageIndex > 0) {
                        ProductListQuery nextQuery = buildAdminProductExportQuery(
                                safeKeyword, categoryId, exportStatus, normalizedLevel, pageIndex, batchSize);
                        currentPage = productService.findAdminProductPage(nextQuery);
                    }
                    if (currentPage == null || currentPage.isEmpty()) {
                        break;
                    }
                    for (Product product : currentPage.getContent()) {
                        int safeStock = product.getStock() == null ? 0 : Math.max(0, product.getStock());
                        String categoryName = product.getCategoryId() == null
                                ? ""
                                : categoryNamesById.getOrDefault(product.getCategoryId(), "#" + product.getCategoryId());
                        writer.write(CsvUtils.row(Arrays.asList(
                                product.getId(),
                                product.getName(),
                                product.getBrand(),
                                categoryName,
                                product.getPrice(),
                                product.getOriginalPrice(),
                                product.getDiscount(),
                                safeStock,
                                resolveInventoryLevel(safeStock),
                                product.getStatus(),
                                Boolean.TRUE.equals(product.getIsFeatured()),
                                product.getAverageRating(),
                                product.getReviewCount(),
                                product.getUpdatedAt()
                        )));
                        writer.write("\r\n");
                        remaining--;
                        if (remaining <= 0) {
                            break;
                        }
                    }
                    writer.flush();
                    if (!currentPage.hasNext()) {
                        break;
                    }
                }
                writer.flush();
            };

            return ResponseEntity.ok()
                    .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"products-export.csv\"")
                    .header("X-Export-Row-Count", String.valueOf(expectedReturned))
                    .header("X-Export-Truncated", String.valueOf(truncated))
                    .header("X-Export-Total", String.valueOf(total))
                    .header("X-Export-Returned", String.valueOf(expectedReturned))
                    .header("X-Export-Limit", String.valueOf(exportLimit))
                    .header(HttpHeaders.ACCESS_CONTROL_EXPOSE_HEADERS,
                            "Content-Disposition,X-Export-Row-Count,X-Export-Truncated,X-Export-Total,X-Export-Returned,X-Export-Limit")
                    .contentType(new MediaType("text", "csv", StandardCharsets.UTF_8))
                    .body(body);
        } catch (RuntimeException e) {
            auditLogService.record("PRODUCT_CATALOG_EXPORT", "FAILURE", authentication, "PRODUCT", null, request,
                    e.getMessage(), metadata);
            throw e;
        }
    }

    private ProductListQuery buildAdminProductExportQuery(String safeKeyword,
                                                          Long categoryId,
                                                          String normalizedStatus,
                                                          String normalizedLevel,
                                                          int page,
                                                          int size) {
        ProductListQuery query = new ProductListQuery();
        query.setKeyword(safeKeyword);
        query.setCategoryId(categoryId);
        query.setStatus(normalizedStatus);
        query.setLevel(normalizedLevel);
        query.setPage(page);
        query.setSize(size);
        query.setSort(DEFAULT_ADMIN_PRODUCT_SORT);
        ProductListQueryValidator.validate(query);
        return query;
    }

    @GetMapping("/products/{id}/bought-together")
    public ResponseEntity<List<BoughtTogetherProductResponse>> getAdminBoughtTogether(
            @PathVariable Long id,
            @RequestParam(required = false, defaultValue = "4") int limit) {
        if (id == null || id <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Product ID must be positive");
        }
        if (productService.findById(id).isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        int safeLimit = Math.max(1, Math.min(limit <= 0 ? 4 : limit, 12));
        return ResponseEntity.ok(productService.findAdminFrequentlyBoughtTogether(id, safeLimit));
    }

    @GetMapping("/products/summary")
    public ResponseEntity<Map<String, Long>> getProductCatalogSummary(Authentication authentication,
                                                                      HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.PRODUCTS_PAGE_PERMISSION,
                "PRODUCT_SUMMARY_VIEW", "PRODUCT", null, request, null,
                "Missing admin action permission");
        return ResponseEntity.ok(productService.getCatalogSummary());
    }

    @GetMapping("/products/inventory-summary")
    public ResponseEntity<ProductInventorySummaryResponse> getProductInventorySummary() {
        return ResponseEntity.ok(productService.getInventorySummary());
    }

    @GetMapping("/products/inventory/export")
    public ResponseEntity<StreamingResponseBody> exportProductInventory(@RequestParam(required = false) String keyword,
                                                                        @RequestParam(required = false) Long categoryId,
                                                                        @RequestParam(required = false) String level,
                                                                        Authentication authentication,
                                                                        HttpServletRequest request) {
        String safeKeyword = normalizeAdminFilter(keyword, ProductListQueryValidator.MAX_KEYWORD_LENGTH);
        String rawLevel = level == null ? null : level.trim();
        String metadata = "keyword=" + safeKeyword + ",categoryId=" + categoryId + ",level=" + normalizeAdminFilter(rawLevel, 40);
        requireAdminActionPermission(authentication, AdminRoleService.PRODUCTS_PAGE_PERMISSION,
                "PRODUCT_INVENTORY_EXPORT", "PRODUCT", null, request, metadata,
                "Missing admin action permission");
        if (keyword != null && keyword.length() > ProductListQueryValidator.MAX_KEYWORD_LENGTH) {
            String message = "keyword must be " + ProductListQueryValidator.MAX_KEYWORD_LENGTH + " characters or fewer";
            auditLogService.record("PRODUCT_INVENTORY_EXPORT", "FAILURE", authentication, "PRODUCT", null, request,
                    message, metadata);
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
        }
        if (categoryId != null && categoryId < 1) {
            String message = "categoryId must be greater than 0";
            auditLogService.record("PRODUCT_INVENTORY_EXPORT", "FAILURE", authentication, "PRODUCT", null, request,
                    message, metadata);
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
        }
        String normalizedLevel = normalizeInventoryLevel(rawLevel);
        if (rawLevel != null && !rawLevel.isEmpty() && normalizedLevel == null) {
            String message = "level must be one of out, critical, low, healthy";
            auditLogService.record("PRODUCT_INVENTORY_EXPORT", "FAILURE", authentication, "PRODUCT", null, request,
                    message, metadata);
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
        }
        try {
            int exportMaxRows = resolveAdminExportLimit("admin.products.inventory-export-max-rows", 10000);
            long total = productService.countAdminInventoryProducts(safeKeyword, categoryId, normalizedLevel);
            if (total > exportMaxRows) {
                String message = "Inventory export exceeds maximum row count " + exportMaxRows + "; narrow the filters";
                auditLogService.record("PRODUCT_INVENTORY_EXPORT", "FAILURE", authentication, "PRODUCT", null, request,
                        message, metadata + ",total=" + total + ",maxRows=" + exportMaxRows);
                byte[] errorBytes = message.getBytes(StandardCharsets.UTF_8);
                StreamingResponseBody errorBody = outputStream -> {
                    outputStream.write(errorBytes);
                    outputStream.flush();
                };
                return ResponseEntity.status(HttpStatus.PAYLOAD_TOO_LARGE)
                        .header("X-Export-Total", String.valueOf(total))
                        .header("X-Export-Returned", "0")
                        .header("X-Export-Truncated", "true")
                        .header("X-Export-Limit", String.valueOf(exportMaxRows))
                        .header(HttpHeaders.ACCESS_CONTROL_EXPOSE_HEADERS,
                                "X-Export-Total,X-Export-Returned,X-Export-Truncated,X-Export-Limit")
                        .body(errorBody);
            }
            int expectedReturned = (int) Math.min(total, exportMaxRows);
            Map<Long, String> categoryNamesById = resolveInventoryCategoryNames();
            auditLogService.record("PRODUCT_INVENTORY_EXPORT", "SUCCESS", authentication, "PRODUCT", null, request,
                    "Inventory exported", metadata + ",count=" + expectedReturned + ",total=" + total);
            StreamingResponseBody body = outputStream -> {
                BufferedWriter writer = new BufferedWriter(new OutputStreamWriter(outputStream, StandardCharsets.UTF_8));
                writer.write('\uFEFF');
                writer.write(CsvUtils.row(Arrays.asList(
                        "ID", "Name", "Brand", "Category", "Price", "Stock", "Level", "Status", "UpdatedAt"
                )));
                writer.write("\r\n");
                int remaining = expectedReturned;
                for (int page = 0; remaining > 0; page++) {
                    List<Product> products = productService.findAdminInventoryProducts(
                            safeKeyword, categoryId, normalizedLevel, page, CSV_EXPORT_BATCH_SIZE);
                    if (products == null || products.isEmpty()) {
                        break;
                    }
                    for (Product product : products) {
                        int safeStock = product.getStock() == null ? 0 : Math.max(0, product.getStock());
                        String categoryName = product.getCategoryId() == null
                                ? ""
                                : categoryNamesById.getOrDefault(product.getCategoryId(), "#" + product.getCategoryId());
                        writer.write(CsvUtils.row(Arrays.asList(
                                product.getId(),
                                product.getName(),
                                product.getBrand(),
                                categoryName,
                                product.getPrice(),
                                safeStock,
                                resolveInventoryLevel(safeStock),
                                product.getStatus(),
                                product.getUpdatedAt()
                        )));
                        writer.write("\r\n");
                        remaining--;
                        if (remaining <= 0) {
                            break;
                        }
                    }
                    writer.flush();
                    if (products.size() < CSV_EXPORT_BATCH_SIZE) {
                        break;
                    }
                }
                writer.flush();
            };
            return ResponseEntity.ok()
                    .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"inventory-export.csv\"")
                    .header("X-Export-Total", String.valueOf(total))
                    .header("X-Export-Returned", String.valueOf(expectedReturned))
                    .header("X-Export-Truncated", "false")
                    .header("X-Export-Limit", String.valueOf(exportMaxRows))
                    .header(HttpHeaders.ACCESS_CONTROL_EXPOSE_HEADERS,
                            "Content-Disposition,X-Export-Total,X-Export-Returned,X-Export-Truncated,X-Export-Limit")
                    .contentType(new MediaType("text", "csv", StandardCharsets.UTF_8))
                    .body(body);
        } catch (RuntimeException e) {
            auditLogService.record("PRODUCT_INVENTORY_EXPORT", "FAILURE", authentication, "PRODUCT", null, request,
                    e.getMessage(), metadata);
            throw e;
        }
    }

    @GetMapping("/products/categories/options")
    public ResponseEntity<List<Category>> getProductCategoryOptions(@RequestParam(required = false) Integer limit) {
        int safeLimit = resolveAdminListLimit("admin.categories.list-max-rows", limit, 500);
        return limitedAdminListResponse(categoryService.findAll(safeLimit + 1), safeLimit);
    }

    @GetMapping("/products/brands/options")
    public ResponseEntity<List<Brand>> getProductBrandOptions(@RequestParam(required = false, defaultValue = "false") boolean activeOnly,
                                                              @RequestParam(required = false) Integer limit) {
        int safeLimit = resolveAdminListLimit("admin.brands.list-max-rows", limit, 500);
        return limitedAdminListResponse(brandService.findAll(activeOnly, safeLimit + 1), safeLimit);
    }

    @PostMapping("/products")
    public ResponseEntity<?> createProduct(@Valid @RequestBody(required = false) Product product,
                                           Authentication authentication,
                                           HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.PRODUCTS_WRITE_PERMISSION,
                "PRODUCT_CREATE", "PRODUCT", null, request, productAuditMetadata(product),
                "Missing admin action permission");
        if (product == null) {
            auditLogService.record("PRODUCT_CREATE", "FAILURE", authentication, "PRODUCT", null, request,
                    "Product payload is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "Product payload is required"));
        }
        try {
            product.setId(null);
            Product savedProduct = productService.save(product);
            auditLogService.record("PRODUCT_CREATE", "SUCCESS", authentication, "PRODUCT", savedProduct.getId(), request,
                    "Product created", productAuditMetadata(savedProduct));
            return ResponseEntity.ok(savedProduct);
        } catch (IllegalArgumentException e) {
            auditLogService.record("PRODUCT_CREATE", "FAILURE", authentication, "PRODUCT", null, request,
                    e.getMessage(), productAuditMetadata(product));
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PutMapping("/products/{id}")
    public ResponseEntity<?> updateProduct(@PathVariable Long id,
                                           @Valid @RequestBody(required = false) Product product,
                                           Authentication authentication,
                                           HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.PRODUCTS_WRITE_PERMISSION,
                "PRODUCT_UPDATE", "PRODUCT", id, request, productAuditMetadata(product),
                "Missing admin action permission");
        if (product == null) {
            auditLogService.record("PRODUCT_UPDATE", "FAILURE", authentication, "PRODUCT", id, request,
                    "Product payload is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "Product payload is required"));
        }
        Product existingProduct = productService.findById(id).orElse(null);
        if (existingProduct == null) {
            auditLogService.record("PRODUCT_UPDATE", "FAILURE", authentication, "PRODUCT", id, request,
                    "Product not found", productAuditMetadata(product));
            return ResponseEntity.notFound().build();
        }
        if (isProductVersionConflict(existingProduct, product)) {
            auditLogService.record("PRODUCT_UPDATE", "FAILURE", authentication, "PRODUCT", id, request,
                    "Product update conflict", productAuditMetadata(product));
            return ResponseEntity.status(HttpStatus.CONFLICT)
                    .body(Map.of("error", "Product was updated by another admin. Refresh and try again."));
        }
        try {
            Product savedProduct = productService.save(productService.mergeProduct(existingProduct, product));
            auditLogService.record("PRODUCT_UPDATE", "SUCCESS", authentication, "PRODUCT", id, request,
                    "Product updated", productAuditMetadata(savedProduct));
            return ResponseEntity.ok(savedProduct);
        } catch (IllegalArgumentException e) {
            auditLogService.record("PRODUCT_UPDATE", "FAILURE", authentication, "PRODUCT", id, request,
                    e.getMessage(), productAuditMetadata(product));
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @DeleteMapping("/products/{id}")
    public ResponseEntity<?> deleteProduct(@PathVariable Long id,
                                           Authentication authentication,
                                           HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.PRODUCTS_DELETE_PERMISSION,
                "PRODUCT_DELETE", "PRODUCT", id, request, null,
                "Missing admin action permission");
        Product product = productService.findById(id).orElse(null);
        if (product == null) {
            auditLogService.record("PRODUCT_DELETE", "FAILURE", authentication, "PRODUCT", id, request,
                    "Product not found", null);
            return ResponseEntity.notFound().build();
        }
        productService.deleteById(id);
        auditLogService.record("PRODUCT_DELETE", "SUCCESS", authentication, "PRODUCT", id, request,
                "Product deleted", productAuditMetadata(product));
        return ResponseEntity.ok().build();
    }

    @GetMapping("/brands")
    public ResponseEntity<List<Brand>> getBrands(@RequestParam(required = false, defaultValue = "false") boolean activeOnly,
                                                 @RequestParam(required = false) Integer limit) {
        int safeLimit = resolveAdminListLimit("admin.brands.list-max-rows", limit, 500);
        return limitedAdminListResponse(brandService.findAll(activeOnly, safeLimit + 1), safeLimit);
    }

    @GetMapping("/brands/summary")
    public ResponseEntity<Map<String, Long>> getBrandsSummary(Authentication authentication,
                                                              HttpServletRequest request) {
        requireAnyAdminPermission(authentication,
                List.of("brands", AdminRoleService.BRANDS_WRITE_PERMISSION),
                "BRAND_SUMMARY_VIEW", "BRAND", null, request, null,
                "Missing admin action permission");
        return ResponseEntity.ok(brandService.adminSummary());
    }

    @PostMapping("/brands")
    public ResponseEntity<?> createBrand(@Valid @RequestBody(required = false) Brand brand,
                                         Authentication authentication,
                                         HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.BRANDS_WRITE_PERMISSION,
                "BRAND_CREATE", "BRAND", null, request, brandAuditMetadata(brand),
                "Missing admin action permission");
        if (brand == null) {
            auditLogService.record("BRAND_CREATE", "FAILURE", authentication, "BRAND", null, request,
                    "Brand payload is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "Brand payload is required"));
        }
        try {
            brand.setId(null);
            Brand savedBrand = brandService.save(brand);
            auditLogService.record("BRAND_CREATE", "SUCCESS", authentication, "BRAND", savedBrand.getId(), request,
                    "Brand created", brandAuditMetadata(savedBrand));
            return ResponseEntity.ok(savedBrand);
        } catch (IllegalArgumentException e) {
            auditLogService.record("BRAND_CREATE", "FAILURE", authentication, "BRAND", null, request,
                    e.getMessage(), brandAuditMetadata(brand));
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PutMapping("/brands/{id}")
    public ResponseEntity<?> updateBrand(@PathVariable Long id,
                                         @Valid @RequestBody(required = false) Brand brand,
                                         Authentication authentication,
                                         HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.BRANDS_WRITE_PERMISSION,
                "BRAND_UPDATE", "BRAND", id, request, brandAuditMetadata(brand),
                "Missing admin action permission");
        if (brand == null) {
            auditLogService.record("BRAND_UPDATE", "FAILURE", authentication, "BRAND", id, request,
                    "Brand payload is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "Brand payload is required"));
        }
        Brand existingBrand = brandService.findById(id).orElse(null);
        if (existingBrand == null) {
            auditLogService.record("BRAND_UPDATE", "FAILURE", authentication, "BRAND", id, request,
                    "Brand not found", brandAuditMetadata(brand));
            return ResponseEntity.notFound().build();
        }
        try {
            mergeBrand(existingBrand, brand);
            Brand savedBrand = brandService.save(existingBrand);
            auditLogService.record("BRAND_UPDATE", "SUCCESS", authentication, "BRAND", id, request,
                    "Brand updated", brandAuditMetadata(savedBrand));
            return ResponseEntity.ok(savedBrand);
        } catch (IllegalArgumentException e) {
            auditLogService.record("BRAND_UPDATE", "FAILURE", authentication, "BRAND", id, request,
                    e.getMessage(), brandAuditMetadata(brand));
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PutMapping("/brands/{id}/status")
    public ResponseEntity<?> updateBrandStatus(@PathVariable Long id,
                                                @RequestBody(required = false) Map<String, String> body,
                                                Authentication authentication,
                                                HttpServletRequest request) {
        String rawStatus = body == null ? null : body.get("status");
        requireAdminActionPermission(authentication, AdminRoleService.BRANDS_WRITE_PERMISSION,
                "BRAND_STATUS_UPDATE", "BRAND", id, request, "status=" + rawStatus,
                "Missing admin action permission");
        if (body == null || rawStatus == null || rawStatus.isBlank()) {
            auditLogService.record("BRAND_STATUS_UPDATE", "FAILURE", authentication, "BRAND", id, request,
                    "Brand status is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "Brand status must be ACTIVE or INACTIVE"));
        }
        try {
            Brand saved = brandService.updateStatus(id, rawStatus);
            auditLogService.record("BRAND_STATUS_UPDATE", "SUCCESS", authentication, "BRAND", id, request,
                    "Brand status updated", brandAuditMetadata(saved));
            return ResponseEntity.ok(saved);
        } catch (ResponseStatusException e) {
            auditLogService.record("BRAND_STATUS_UPDATE", "FAILURE", authentication, "BRAND", id, request,
                    e.getReason(), "status=" + rawStatus);
            return ResponseEntity.status(e.getStatus()).body(Map.of("error", e.getReason() != null ? e.getReason() : "Brand not found"));
        } catch (IllegalArgumentException e) {
            auditLogService.record("BRAND_STATUS_UPDATE", "FAILURE", authentication, "BRAND", id, request,
                    e.getMessage(), "status=" + rawStatus);
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @DeleteMapping("/brands/{id}")
    public ResponseEntity<?> deleteBrand(@PathVariable Long id,
                                         Authentication authentication,
                                         HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.BRANDS_DELETE_PERMISSION,
                "BRAND_DELETE", "BRAND", id, request, null,
                "Missing admin action permission");
        Brand brand = brandService.findById(id).orElse(null);
        if (brand == null) {
            auditLogService.record("BRAND_DELETE", "FAILURE", authentication, "BRAND", id, request,
                    "Brand not found", null);
            return ResponseEntity.notFound().build();
        }
        brandService.deleteById(id);
        auditLogService.record("BRAND_DELETE", "SUCCESS", authentication, "BRAND", id, request,
                "Brand deleted", brandAuditMetadata(brand));
        return ResponseEntity.ok().build();
    }

    @GetMapping("/categories")
    public ResponseEntity<List<Category>> getCategories(@RequestParam(required = false) Integer limit) {
        int safeLimit = resolveAdminListLimit("admin.categories.list-max-rows", limit, 500);
        return limitedAdminListResponse(categoryService.findAll(safeLimit + 1), safeLimit);
    }

    @GetMapping("/categories/summary")
    public ResponseEntity<Map<String, Long>> getCategoriesSummary(Authentication authentication,
                                                                  HttpServletRequest request) {
        requireAnyAdminPermission(authentication,
                List.of("categories", AdminRoleService.CATEGORIES_WRITE_PERMISSION),
                "CATEGORY_SUMMARY_VIEW", "CATEGORY", null, request, null,
                "Missing admin action permission");
        return ResponseEntity.ok(categoryService.adminSummary());
    }

    @PostMapping("/categories")
    public ResponseEntity<?> createCategory(@Valid @RequestBody(required = false) Category category,
                                            Authentication authentication,
                                            HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.CATEGORIES_WRITE_PERMISSION,
                "CATEGORY_CREATE", "CATEGORY", null, request, categoryAuditMetadata(category),
                "Missing admin action permission");
        if (category == null) {
            auditLogService.record("CATEGORY_CREATE", "FAILURE", authentication, "CATEGORY", null, request,
                    "Category payload is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "Category payload is required"));
        }
        try {
            category.setId(null);
            Category savedCategory = categoryService.save(category);
            auditLogService.record("CATEGORY_CREATE", "SUCCESS", authentication, "CATEGORY", savedCategory.getId(), request,
                    "Category created", categoryAuditMetadata(savedCategory));
            return ResponseEntity.ok(savedCategory);
        } catch (IllegalArgumentException e) {
            auditLogService.record("CATEGORY_CREATE", "FAILURE", authentication, "CATEGORY", null, request,
                    e.getMessage(), categoryAuditMetadata(category));
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PutMapping("/categories/{id}")
    public ResponseEntity<?> updateCategory(@PathVariable Long id,
                                            @Valid @RequestBody(required = false) Category category,
                                            Authentication authentication,
                                            HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.CATEGORIES_WRITE_PERMISSION,
                "CATEGORY_UPDATE", "CATEGORY", id, request, categoryAuditMetadata(category),
                "Missing admin action permission");
        if (category == null) {
            auditLogService.record("CATEGORY_UPDATE", "FAILURE", authentication, "CATEGORY", id, request,
                    "Category payload is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "Category payload is required"));
        }
        if (categoryService.findById(id).isEmpty()) {
            auditLogService.record("CATEGORY_UPDATE", "FAILURE", authentication, "CATEGORY", id, request,
                    "Category not found", categoryAuditMetadata(category));
            return ResponseEntity.notFound().build();
        }
        try {
            category.setId(id);
            Category savedCategory = categoryService.save(category);
            auditLogService.record("CATEGORY_UPDATE", "SUCCESS", authentication, "CATEGORY", id, request,
                    "Category updated", categoryAuditMetadata(savedCategory));
            return ResponseEntity.ok(savedCategory);
        } catch (IllegalArgumentException e) {
            auditLogService.record("CATEGORY_UPDATE", "FAILURE", authentication, "CATEGORY", id, request,
                    e.getMessage(), categoryAuditMetadata(category));
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @DeleteMapping("/categories/{id}")
    public ResponseEntity<?> deleteCategory(@PathVariable Long id,
                                            Authentication authentication,
                                            HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.CATEGORIES_DELETE_PERMISSION,
                "CATEGORY_DELETE", "CATEGORY", id, request, null,
                "Missing admin action permission");
        try {
            Category category = categoryService.findById(id).orElse(null);
            if (category == null) {
                auditLogService.record("CATEGORY_DELETE", "FAILURE", authentication, "CATEGORY", id, request,
                        "Category not found", null);
                return ResponseEntity.notFound().build();
            }
            categoryService.deleteById(id);
            auditLogService.record("CATEGORY_DELETE", "SUCCESS", authentication, "CATEGORY", id, request,
                    "Category deleted", categoryAuditMetadata(category));
            return ResponseEntity.ok().build();
        } catch (IllegalArgumentException e) {
            auditLogService.record("CATEGORY_DELETE", "FAILURE", authentication, "CATEGORY", id, request,
                    e.getMessage(), null);
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    private String resolveProductKeyword(String keyword, String q) {
        if (keyword != null && !keyword.isBlank()) {
            return keyword;
        }
        return q;
    }

    private boolean isProductVersionConflict(Product existingProduct, Product submittedProduct) {
        return submittedProduct.getUpdatedAt() != null
                && !Objects.equals(existingProduct.getUpdatedAt(), submittedProduct.getUpdatedAt());
    }

    private void mergeBrand(Brand existingBrand, Brand brand) {
        existingBrand.setName(brand.getName());
        existingBrand.setDescription(brand.getDescription());
        existingBrand.setLogoUrl(brand.getLogoUrl());
        existingBrand.setWebsiteUrl(brand.getWebsiteUrl());
        existingBrand.setStatus(brand.getStatus());
        existingBrand.setSortOrder(brand.getSortOrder());
    }

    private String productAuditMetadata(Product product) {
        if (product == null) {
            return null;
        }
        return "name=" + product.getName()
                + ",status=" + product.getStatus()
                + ",categoryId=" + product.getCategoryId();
    }

    private String brandAuditMetadata(Brand brand) {
        if (brand == null) {
            return null;
        }
        return "name=" + brand.getName() + ",status=" + brand.getStatus();
    }

    private String categoryAuditMetadata(Category category) {
        if (category == null) {
            return null;
        }
        return "name=" + category.getName()
                + ",parentId=" + category.getParentId()
                + ",level=" + category.getLevel();
    }

    // ==================== Dashboard ====================

    public ResponseEntity<Map<String, Object>> getDashboard() {
        return getDashboard(null, null, null);
    }

    public ResponseEntity<Map<String, Object>> getDashboard(Integer days) {
        return getDashboard(days, null, null);
    }

    @GetMapping("/dashboard")
    public ResponseEntity<Map<String, Object>> getDashboard(@RequestParam(required = false) Integer days,
                                                            @RequestParam(required = false) String startDate,
                                                            @RequestParam(required = false) String endDate) {
        boolean hasCustomRange = (startDate != null && !startDate.isBlank()) || (endDate != null && !endDate.isBlank());
        AdminAnalyticsService.DateRange resolvedRange = null;
        int safeDays = resolveDashboardDays(days);
        if (adminAnalyticsService != null) {
            try {
                resolvedRange = adminAnalyticsService.resolveDateRange(days, startDate, endDate);
                safeDays = resolvedRange.getDays();
            } catch (IllegalArgumentException e) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage(), e);
            }
        } else if (hasCustomRange) {
            resolvedRange = resolveFallbackDateRange(days, startDate, endDate);
            safeDays = resolvedRange.getDays();
        }
        Map<String, Long> productSummary = productService.countDashboardProductSummary();
        Map<String, Object> stats = new LinkedHashMap<>();
        stats.put("days", safeDays);
        stats.put("totalProducts", productSummary.getOrDefault("totalProducts", 0L));
        stats.putAll(orderService.getDashboardOrderStats(null, Math.min(safeDays, 31), 5));
        stats.put("totalUsers", userService.count());
        stats.put("activeProducts", productSummary.getOrDefault("activeProducts", 0L));
        stats.put("inactiveProducts", productSummary.getOrDefault("inactiveProducts", 0L));
        stats.put("pendingProducts", productSummary.getOrDefault("pendingProducts", 0L));
        stats.put("lowStockProducts", productSummary.getOrDefault("lowStockProducts", 0L));
        stats.put("topProducts", orderItemService.getTopProductsByPaidStatuses(orderService.dashboardRevenueStatuses(), 8));
        stats.put("lowStockList", productService.findLowStockProducts(8));
        if (adminAnalyticsService != null && resolvedRange != null) {
            Map<String, Object> analytics = adminAnalyticsService.buildDashboardAnalytics(resolvedRange);
            stats.put("dateRange", analytics.get("dateRange"));
            stats.put("periodComparison", analytics.get("periodComparison"));
            stats.put("categoryRevenueBreakdown", analytics.get("categoryRevenueBreakdown"));
            stats.put("brandRevenueBreakdown", analytics.get("brandRevenueBreakdown"));
            stats.put("repeatBuyerStats", analytics.get("repeatBuyerStats"));
            stats.put("orderFunnel", analytics.get("orderFunnel"));
            stats.put("couponRoi", analytics.get("couponRoi"));
            stats.put("topStockAlertDemand", analytics.get("topStockAlertDemand"));
            stats.put("abandonedCartInsights", analytics.get("abandonedCartInsights"));
            if (hasCustomRange || safeDays > 31) {
                stats.put("salesTrend", analytics.get("salesTrend"));
            }
        } else if (resolvedRange != null) {
            stats.put("dateRange", resolvedRange.toMap());
        }

        return ResponseEntity.ok(stats);
    }

    @GetMapping("/analytics/abandoned-carts")
    public ResponseEntity<Map<String, Object>> getAbandonedCartInsights(
            @RequestParam(required = false) Integer staleHours,
            @RequestParam(required = false) Integer limit) {
        int resolvedStaleHours = staleHours == null
                ? AdminAnalyticsService.DEFAULT_ABANDONED_CART_STALE_HOURS
                : staleHours;
        int resolvedLimit = limit == null
                ? AdminAnalyticsService.DEFAULT_ABANDONED_CART_LIMIT
                : limit;
        if (adminAnalyticsService == null) {
            int safeStaleHours = Math.max(AdminAnalyticsService.MIN_ABANDONED_CART_STALE_HOURS,
                    Math.min(resolvedStaleHours, AdminAnalyticsService.MAX_ABANDONED_CART_STALE_HOURS));
            Map<String, Object> empty = new LinkedHashMap<>();
            empty.put("staleHours", safeStaleHours);
            empty.put("abandonedCartCount", 0L);
            empty.put("abandonedItemCount", 0L);
            empty.put("abandonedValue", BigDecimal.ZERO.setScale(2));
            empty.put("topProducts", List.of());
            return ResponseEntity.ok(empty);
        }
        return ResponseEntity.ok(adminAnalyticsService.getAbandonedCartInsights(resolvedStaleHours, resolvedLimit));
    }

    @PostMapping("/analytics/abandoned-carts/remind")
    public ResponseEntity<?> remindAbandonedCarts(@RequestBody(required = false) Map<String, Object> body,
                                                  Authentication authentication,
                                                  HttpServletRequest request) {
        Integer staleHours;
        Integer limit;
        Boolean dryRun;
        try {
            staleHours = parseOptionalInteger(body == null ? null : body.get("staleHours"), "staleHours");
            limit = parseOptionalInteger(body == null ? null : body.get("limit"), "limit");
            dryRun = parseOptionalBoolean(body == null ? null : body.get("dryRun"));
        } catch (IllegalArgumentException ex) {
            auditLogService.record("ABANDONED_CART_REMIND", "FAILURE", authentication, "ANALYTICS", null, request,
                    ex.getMessage(), null);
            return ResponseEntity.badRequest().body(Map.of("error", ex.getMessage()));
        }
        String baseMetadata = "staleHours=" + (staleHours == null ? AdminAnalyticsService.DEFAULT_ABANDONED_CART_STALE_HOURS : staleHours)
                + ",limit=" + (limit == null ? AdminAnalyticsService.DEFAULT_REMIND_LIMIT : limit)
                + ",dryRun=" + Boolean.TRUE.equals(dryRun);
        requireAdminActionPermission(authentication, "dashboard",
                "ABANDONED_CART_REMIND", "ANALYTICS", null, request, baseMetadata,
                "Missing admin action permission");
        try {
            Map<String, Object> result;
            if (adminAnalyticsService == null) {
                int safeStaleHours = Math.max(AdminAnalyticsService.MIN_ABANDONED_CART_STALE_HOURS,
                        Math.min(staleHours == null ? AdminAnalyticsService.DEFAULT_ABANDONED_CART_STALE_HOURS : staleHours,
                                AdminAnalyticsService.MAX_ABANDONED_CART_STALE_HOURS));
                int safeLimit = Math.max(1, Math.min(limit == null ? AdminAnalyticsService.DEFAULT_REMIND_LIMIT : limit,
                        AdminAnalyticsService.MAX_REMIND_LIMIT));
                result = new LinkedHashMap<>();
                result.put("staleHours", safeStaleHours);
                result.put("limit", safeLimit);
                result.put("dryRun", Boolean.TRUE.equals(dryRun));
                result.put("candidates", 0);
                result.put("eligibleCount", 0);
                result.put("sent", 0);
                result.put("skippedCooldown", 0);
                result.put("failed", 0);
                result.put("cooldownHours", AdminAnalyticsService.REMINDER_COOLDOWN_HOURS);
            } else {
                result = adminAnalyticsService.remindAbandonedCarts(staleHours, limit, dryRun);
            }
            String auditMetadata = "staleHours=" + result.get("staleHours")
                    + ",limit=" + result.get("limit")
                    + ",dryRun=" + result.get("dryRun")
                    + ",eligible=" + result.get("eligibleCount")
                    + ",sent=" + result.get("sent")
                    + ",skippedCooldown=" + result.get("skippedCooldown")
                    + ",failed=" + result.get("failed");
            auditLogService.record("ABANDONED_CART_REMIND", "SUCCESS", authentication, "ANALYTICS", null, request,
                    Boolean.TRUE.equals(result.get("dryRun"))
                            ? "Abandoned cart reminder dry run completed"
                            : "Abandoned cart reminders dispatched",
                    auditMetadata);
            return ResponseEntity.ok(result);
        } catch (IllegalArgumentException ex) {
            auditLogService.record("ABANDONED_CART_REMIND", "FAILURE", authentication, "ANALYTICS", null, request,
                    ex.getMessage(), baseMetadata);
            return ResponseEntity.badRequest().body(Map.of("error", ex.getMessage()));
        } catch (RuntimeException ex) {
            auditLogService.record("ABANDONED_CART_REMIND", "FAILURE", authentication, "ANALYTICS", null, request,
                    ex.getMessage(), baseMetadata);
            throw ex;
        }
    }

    @GetMapping("/analytics/returns")
    public ResponseEntity<Map<String, Object>> getReturnAnalytics(
            @RequestParam(required = false) Integer days,
            @RequestParam(required = false) String startDate,
            @RequestParam(required = false) String endDate,
            @RequestParam(required = false) Integer limit,
            Authentication authentication,
            HttpServletRequest request) {
        String metadata = "days=" + days
                + ",startDate=" + safeAuditFilter(startDate)
                + ",endDate=" + safeAuditFilter(endDate)
                + ",limit=" + limit;
        requireAdminActionPermission(authentication, "dashboard",
                "ANALYTICS_RETURNS_VIEW", "ANALYTICS", null, request, metadata,
                "Missing admin dashboard permission");
        if (adminAnalyticsService == null) {
            int safeDays = days == null || days <= 0
                    ? AdminAnalyticsService.DEFAULT_RETURN_ANALYTICS_DAYS
                    : Math.min(days, AdminAnalyticsService.MAX_DAYS);
            Map<String, Object> empty = new LinkedHashMap<>();
            empty.put("rangeDays", safeDays);
            empty.put("totalOrders", 0L);
            empty.put("returnRequestedCount", 0L);
            empty.put("returnApprovedCount", 0L);
            empty.put("returnRejectedCount", 0L);
            empty.put("completedReturnCount", 0L);
            empty.put("returnRatePct", BigDecimal.ZERO.setScale(2));
            empty.put("totalRefundedAmount", BigDecimal.ZERO.setScale(2));
            empty.put("avgHoursToApprove", null);
            empty.put("avgHoursToRefund", null);
            empty.put("topReasons", List.of());
            empty.put("topReturnedProducts", List.of());
            return ResponseEntity.ok(empty);
        }
        try {
            return ResponseEntity.ok(adminAnalyticsService.getReturnAnalytics(days, startDate, endDate, limit));
        } catch (IllegalArgumentException ex) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, ex.getMessage(), ex);
        }
    }

    @GetMapping("/analytics/customer-segments")
    public ResponseEntity<Map<String, Object>> getCustomerSegments(
            @RequestParam(required = false) Integer days,
            @RequestParam(required = false) String segment,
            @RequestParam(required = false) Integer limit,
            Authentication authentication,
            HttpServletRequest request) {
        String safeSegment = normalizeAdminFilter(segment, 40);
        String metadata = "days=" + days
                + ",segment=" + safeAuditFilter(safeSegment)
                + ",limit=" + limit;
        requireAnyAdminPermission(authentication, List.of("dashboard", "users"),
                "ANALYTICS_CUSTOMER_SEGMENTS_VIEW", "ANALYTICS", null, request, metadata,
                "Missing admin dashboard or users permission");
        if (adminAnalyticsService == null) {
            int safeDays = days == null
                    ? AdminAnalyticsService.DEFAULT_CUSTOMER_SEGMENTS_DAYS
                    : Math.max(AdminAnalyticsService.MIN_CUSTOMER_SEGMENTS_DAYS,
                            Math.min(days, AdminAnalyticsService.MAX_CUSTOMER_SEGMENTS_DAYS));
            List<Map<String, Object>> emptySegments = new ArrayList<>(AdminAnalyticsService.RFM_SEGMENTS.size());
            for (String tier : AdminAnalyticsService.RFM_SEGMENTS) {
                Map<String, Object> entry = new LinkedHashMap<>();
                entry.put("segment", tier);
                entry.put("userCount", 0L);
                entry.put("sharePct", BigDecimal.ZERO.setScale(2));
                entry.put("totalNetSpend", BigDecimal.ZERO.setScale(2));
                entry.put("avgOrderValue", BigDecimal.ZERO.setScale(2));
                entry.put("avgOrders", BigDecimal.ZERO.setScale(2));
                emptySegments.add(entry);
            }
            Map<String, Object> empty = new LinkedHashMap<>();
            empty.put("windowDays", safeDays);
            empty.put("totalCustomers", 0L);
            empty.put("segments", emptySegments);
            empty.put("customers", List.of());
            return ResponseEntity.ok(empty);
        }
        try {
            return ResponseEntity.ok(adminAnalyticsService.getCustomerSegments(days, safeSegment, limit));
        } catch (IllegalArgumentException ex) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, ex.getMessage(), ex);
        }
    }

    private Integer parseOptionalInteger(Object rawValue, String fieldName) {
        if (rawValue == null) {
            return null;
        }
        if (rawValue instanceof Number) {
            return ((Number) rawValue).intValue();
        }
        String text = String.valueOf(rawValue).trim();
        if (text.isEmpty()) {
            return null;
        }
        try {
            return Integer.parseInt(text);
        } catch (NumberFormatException ex) {
            throw new IllegalArgumentException(fieldName + " must be a valid integer", ex);
        }
    }

    private Boolean parseOptionalBoolean(Object rawValue) {
        if (rawValue == null) {
            return null;
        }
        if (rawValue instanceof Boolean) {
            return (Boolean) rawValue;
        }
        String text = String.valueOf(rawValue).trim();
        if (text.isEmpty()) {
            return null;
        }
        if ("true".equalsIgnoreCase(text)) {
            return Boolean.TRUE;
        }
        if ("false".equalsIgnoreCase(text)) {
            return Boolean.FALSE;
        }
        throw new IllegalArgumentException("dryRun must be true or false");
    }

    private int resolveDashboardDays(Integer days) {
        if (days == null || days <= 0) {
            return AdminAnalyticsService.DEFAULT_DAYS;
        }
        return Math.min(days, AdminAnalyticsService.MAX_DAYS);
    }

    private AdminAnalyticsService.DateRange resolveFallbackDateRange(Integer days, String startDate, String endDate) {
        try {
            LocalDate today = LocalDate.now();
            LocalDate start = (startDate == null || startDate.isBlank()) ? null : LocalDate.parse(startDate.trim());
            LocalDate end = (endDate == null || endDate.isBlank()) ? null : LocalDate.parse(endDate.trim());
            if (start == null && end == null) {
                int safeDays = resolveDashboardDays(days);
                return new AdminAnalyticsService.DateRange(today.minusDays(safeDays - 1L), today, safeDays);
            }
            if (start == null) {
                int safeDays = resolveDashboardDays(days);
                start = end.minusDays(safeDays - 1L);
            } else if (end == null) {
                end = today.isBefore(start) ? start : today;
            }
            if (end.isBefore(start)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "endDate must be on or after startDate");
            }
            long span = java.time.temporal.ChronoUnit.DAYS.between(start, end) + 1L;
            if (span > AdminAnalyticsService.MAX_DAYS) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Date range cannot exceed " + AdminAnalyticsService.MAX_DAYS + " days");
            }
            return new AdminAnalyticsService.DateRange(start, end, (int) span);
        } catch (DateTimeParseException ex) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "startDate and endDate must use YYYY-MM-DD format", ex);
        }
    }

    @GetMapping("/analytics/export")
    public ResponseEntity<?> exportAnalytics(
            @RequestParam(required = false, defaultValue = "overview") String report,
            @RequestParam(required = false) Integer days,
            @RequestParam(required = false) String startDate,
            @RequestParam(required = false) String endDate,
            @RequestParam(required = false) String segment,
            @RequestParam(required = false) Integer limit,
            Authentication authentication,
            HttpServletRequest request) {
        String normalizedReport = normalizeAnalyticsReportType(report);
        String safeSegment = normalizeAdminFilter(segment, 40);
        String metadata = "report=" + safeAuditFilter(normalizedReport)
                + ",days=" + days
                + ",startDate=" + safeAuditFilter(startDate)
                + ",endDate=" + safeAuditFilter(endDate)
                + ",segment=" + safeAuditFilter(safeSegment);
        requireAdminActionPermission(authentication, "dashboard",
                "ANALYTICS_EXPORT", "ANALYTICS", null, request, metadata,
                "Missing admin dashboard permission");
        if (normalizedReport == null) {
            auditLogService.record("ANALYTICS_EXPORT", "FAILURE", authentication, "ANALYTICS", null, request,
                    "Unsupported analytics report type", metadata);
            return ResponseEntity.badRequest().body(Map.of(
                    "error", "report must be one of overview, returns, customer-segments"));
        }
        try {
            List<List<Object>> rows = new ArrayList<>();
            String filename;
            if ("returns".equals(normalizedReport)) {
                Map<String, Object> data = adminAnalyticsService == null
                        ? Map.of("totalOrders", 0L, "returnRequestedCount", 0L, "returnRatePct", BigDecimal.ZERO)
                        : adminAnalyticsService.getReturnAnalytics(days, startDate, endDate, limit);
                rows.add(Arrays.asList("section", "label", "count", "amount", "ratePct"));
                rows.add(Arrays.asList("summary", "totalOrders", data.get("totalOrders"), "", ""));
                rows.add(Arrays.asList("summary", "returnRequestedCount", data.get("returnRequestedCount"),
                        data.get("totalRefundedAmount"), data.get("returnRatePct")));
                rows.add(Arrays.asList("summary", "returnApprovedCount", data.get("returnApprovedCount"), "", ""));
                rows.add(Arrays.asList("summary", "returnRejectedCount", data.get("returnRejectedCount"), "", ""));
                rows.add(Arrays.asList("summary", "completedReturnCount", data.get("completedReturnCount"), "", ""));
                appendMapRows(rows, "topReasons", data.get("topReasons"),
                        List.of("reason", "count", "", "sharePct"));
                appendMapRows(rows, "topReturnedProducts", data.get("topReturnedProducts"),
                        List.of("productName", "returnCount", "refundedAmount", ""));
                filename = "analytics-returns.csv";
            } else if ("customer-segments".equals(normalizedReport)) {
                Map<String, Object> data = adminAnalyticsService == null
                        ? Map.of("segments", List.of(), "customers", List.of())
                        : adminAnalyticsService.getCustomerSegments(days, safeSegment, limit);
                rows.add(Arrays.asList("rowType", "segment", "userId", "username", "email",
                        "tier", "orderCount", "netSpend", "daysSinceLastOrder", "pointsBalance"));
                Object segList = data.get("segments");
                if (segList instanceof List<?>) {
                    for (Object item : (List<?>) segList) {
                        if (item instanceof Map<?, ?>) {
                            Map<?, ?> map = (Map<?, ?>) item;
                            rows.add(Arrays.asList("SEGMENT_SUMMARY", map.get("segment"), "", "", "", "",
                                    map.get("userCount"), map.get("totalNetSpend"), "", map.get("avgOrders")));
                        }
                    }
                }
                Object custList = data.get("customers");
                if (custList instanceof List<?>) {
                    for (Object item : (List<?>) custList) {
                        if (item instanceof Map<?, ?>) {
                            Map<?, ?> map = (Map<?, ?>) item;
                            rows.add(Arrays.asList("CUSTOMER", map.get("segment"), map.get("userId"),
                                    map.get("username"), map.get("email"), map.get("tier"),
                                    map.get("orderCount"), map.get("netSpend"),
                                    map.get("daysSinceLastOrder"), map.get("pointsBalance")));
                        }
                    }
                }
                filename = "analytics-customer-segments.csv";
            } else {
                Map<String, Object> data = adminAnalyticsService == null
                        ? Map.of()
                        : adminAnalyticsService.buildDashboardAnalytics(days, startDate, endDate);
                rows.add(Arrays.asList("section", "label", "metric", "value"));
                Object comparison = data.get("periodComparison");
                if (comparison instanceof Map<?, ?>) {
                    for (Map.Entry<?, ?> entry : ((Map<?, ?>) comparison).entrySet()) {
                        rows.add(Arrays.asList("periodComparison", "period", entry.getKey(), entry.getValue()));
                    }
                }
                Object funnel = data.get("orderFunnel");
                if (funnel instanceof Map<?, ?>) {
                    for (Map.Entry<?, ?> entry : ((Map<?, ?>) funnel).entrySet()) {
                        rows.add(Arrays.asList("orderFunnel", "funnel", entry.getKey(), entry.getValue()));
                    }
                }
                Object trend = data.get("salesTrend");
                if (trend instanceof List<?>) {
                    for (Object item : (List<?>) trend) {
                        if (item instanceof Map<?, ?>) {
                            Map<?, ?> map = (Map<?, ?>) item;
                            rows.add(Arrays.asList("salesTrend", map.get("date"),
                                    map.get("orders"), map.get("netSales")));
                        }
                    }
                }
                Object categories = data.get("categoryRevenueBreakdown");
                if (categories instanceof List<?>) {
                    for (Object item : (List<?>) categories) {
                        if (item instanceof Map<?, ?>) {
                            Map<?, ?> map = (Map<?, ?>) item;
                            rows.add(Arrays.asList("categoryRevenue", map.get("categoryName"),
                                    map.get("orders"), map.get("revenue")));
                        }
                    }
                }
                Object brands = data.get("brandRevenueBreakdown");
                if (brands instanceof List<?>) {
                    for (Object item : (List<?>) brands) {
                        if (item instanceof Map<?, ?>) {
                            Map<?, ?> map = (Map<?, ?>) item;
                            rows.add(Arrays.asList("brandRevenue", map.get("brand"),
                                    map.get("orders"), map.get("revenue")));
                        }
                    }
                }
                filename = "analytics-overview.csv";
            }

            int dataRowCount = Math.max(0, rows.size() - 1);
            auditLogService.record("ANALYTICS_EXPORT", "SUCCESS", authentication, "ANALYTICS", null, request,
                    "Analytics report exported", metadata + ",rows=" + dataRowCount);

            StreamingResponseBody body = outputStream -> {
                BufferedWriter writer = new BufferedWriter(new OutputStreamWriter(outputStream, StandardCharsets.UTF_8));
                writer.write('\uFEFF');
                int written = 0;
                for (List<Object> row : rows) {
                    writer.write(CsvUtils.row(row));
                    writer.write("\r\n");
                    written++;
                    if (written >= CSV_EXPORT_BATCH_SIZE) {
                        writer.flush();
                        written = 0;
                    }
                }
                writer.flush();
            };

            return ResponseEntity.ok()
                    .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=" + filename)
                    .header("X-Export-Row-Count", String.valueOf(dataRowCount))
                    .header("X-Export-Total", String.valueOf(dataRowCount))
                    .header("X-Export-Returned", String.valueOf(dataRowCount))
                    .header("X-Export-Truncated", "false")
                    .header("X-Export-Limit", String.valueOf(Math.max(1000, dataRowCount)))
                    .header(HttpHeaders.ACCESS_CONTROL_EXPOSE_HEADERS,
                            "Content-Disposition,X-Export-Row-Count,X-Export-Truncated,X-Export-Total,X-Export-Returned,X-Export-Limit")
                    .contentType(new MediaType("text", "csv", StandardCharsets.UTF_8))
                    .body(body);
        } catch (IllegalArgumentException ex) {
            auditLogService.record("ANALYTICS_EXPORT", "FAILURE", authentication, "ANALYTICS", null, request,
                    ex.getMessage(), metadata);
            return ResponseEntity.badRequest().body(Map.of("error", ex.getMessage()));
        } catch (RuntimeException ex) {
            auditLogService.record("ANALYTICS_EXPORT", "FAILURE", authentication, "ANALYTICS", null, request,
                    ex.getMessage(), metadata);
            throw ex;
        }
    }

    private String normalizeAnalyticsReportType(String report) {
        if (report == null || report.isBlank()) {
            return "overview";
        }
        String normalized = report.trim().toLowerCase(java.util.Locale.ROOT);
        if ("overview".equals(normalized) || "summary".equals(normalized) || "dashboard".equals(normalized)) {
            return "overview";
        }
        if ("returns".equals(normalized)) {
            return "returns";
        }
        if ("customer-segments".equals(normalized) || "segments".equals(normalized)) {
            return "customer-segments";
        }
        return null;
    }

    private void appendMapRows(List<List<Object>> rows, String section, Object rawList, List<String> keys) {
        if (!(rawList instanceof List<?>)) {
            return;
        }
        for (Object item : (List<?>) rawList) {
            if (!(item instanceof Map<?, ?>)) {
                continue;
            }
            Map<?, ?> map = (Map<?, ?>) item;
            List<Object> row = new ArrayList<>(keys.size() + 1);
            row.add(section);
            for (String key : keys) {
                row.add(key.isEmpty() ? "" : map.get(key));
            }
            rows.add(row);
        }
    }

    private String normalizeProductStatus(String status) {
        return ProductStatusUtils.normalizeProductStatusOrAlias(status);
    }

    // ==================== Coupon Management ====================

    @GetMapping("/coupons")
    public ResponseEntity<?> getCoupons(@RequestParam(required = false) String keyword,
                                        @RequestParam(required = false) String status,
                                        @RequestParam(required = false) String scope,
                                        @RequestParam(required = false) Integer page,
                                        @RequestParam(required = false) Integer size) {
        int safePage = Math.max(1, page == null ? 1 : page);
        int safeSize = resolveAdminPageSize(
                "admin.coupons.page-max-size",
                size == null ? DEFAULT_ADMIN_COUPON_PAGE_SIZE : size,
                DEFAULT_ADMIN_COUPON_PAGE_SIZE);
        Page<Coupon> result = couponService.searchAdminCoupons(keyword, status, scope, safePage - 1, safeSize);
        if (result.getTotalPages() > 0 && safePage > result.getTotalPages()) {
            safePage = result.getTotalPages();
            result = couponService.searchAdminCoupons(keyword, status, scope, safePage - 1, safeSize);
        }
        Map<String, Object> response = new LinkedHashMap<>();
        response.put("items", result.getContent());
        response.put("total", result.getTotalElements());
        response.put("page", safePage);
        response.put("size", result.getSize());
        response.put("totalPages", result.getTotalPages());
        response.put("summary", couponService.adminSummary(keyword, status, scope));
        return ResponseEntity.ok(response);
    }

    @GetMapping("/coupons/summary")
    public ResponseEntity<CouponAdminSummaryResponse> getCouponSummary(@RequestParam(required = false) String keyword,
                                                                       @RequestParam(required = false) String status,
                                                                       @RequestParam(required = false) String scope) {
        return ResponseEntity.ok(couponService.adminSummary(keyword, status, scope));
    }

    @PostMapping("/coupons")
    public ResponseEntity<?> createCoupon(@Valid @RequestBody(required = false) CouponUpsertRequest request,
                                          Authentication authentication,
                                          HttpServletRequest httpRequest) {
        requireAdminActionPermission(authentication, AdminRoleService.COUPONS_WRITE_PERMISSION,
                "COUPON_CREATE", "COUPON", null, httpRequest, couponRequestMetadata(request),
                "Missing admin action permission");
        if (request == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "Coupon payload is required"));
        }
        try {
            Coupon coupon = couponService.save(request, null);
            auditLogService.record("COUPON_CREATE", "SUCCESS", authentication, "COUPON", coupon.getId(), httpRequest,
                    "Coupon created", couponMetadata(coupon));
            return ResponseEntity.ok(coupon);
        } catch (IllegalArgumentException e) {
            auditLogService.record("COUPON_CREATE", "FAILURE", authentication, "COUPON", null, httpRequest,
                    e.getMessage(), couponRequestMetadata(request));
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PutMapping("/coupons/{id}")
    public ResponseEntity<?> updateCoupon(@PathVariable Long id,
                                          @Valid @RequestBody(required = false) CouponUpsertRequest request,
                                          Authentication authentication,
                                          HttpServletRequest httpRequest) {
        requireAdminActionPermission(authentication, AdminRoleService.COUPONS_WRITE_PERMISSION,
                "COUPON_UPDATE", "COUPON", id, httpRequest, couponRequestMetadata(request),
                "Missing admin action permission");
        if (request == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "Coupon payload is required"));
        }
        try {
            Coupon coupon = couponService.save(request, id);
            auditLogService.record("COUPON_UPDATE", "SUCCESS", authentication, "COUPON", id, httpRequest,
                    "Coupon updated", couponMetadata(coupon));
            return ResponseEntity.ok(coupon);
        } catch (IllegalArgumentException e) {
            auditLogService.record("COUPON_UPDATE", "FAILURE", authentication, "COUPON", id, httpRequest,
                    e.getMessage(), couponRequestMetadata(request));
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PutMapping("/coupons/{id}/status")
    public ResponseEntity<?> updateCouponStatus(@PathVariable Long id,
                                                @RequestBody(required = false) Map<String, String> body,
                                                Authentication authentication,
                                                HttpServletRequest httpRequest) {
        String requestedStatus = body == null ? null : body.get("status");
        requireAdminActionPermission(authentication, AdminRoleService.COUPONS_WRITE_PERMISSION,
                "COUPON_STATUS", "COUPON", id, httpRequest,
                requestedStatus == null ? null : "status=" + requestedStatus,
                "Missing admin action permission");
        if (requestedStatus == null || requestedStatus.isBlank()) {
            auditLogService.record("COUPON_STATUS", "FAILURE", authentication, "COUPON", id, httpRequest,
                    "status is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "status is required"));
        }
        try {
            Coupon updated = couponService.updateStatus(id, requestedStatus);
            auditLogService.record("COUPON_STATUS", "SUCCESS", authentication, "COUPON", id, httpRequest,
                    "Coupon status updated", couponMetadata(updated));
            return ResponseEntity.ok(updated);
        } catch (IllegalArgumentException e) {
            auditLogService.record("COUPON_STATUS", "FAILURE", authentication, "COUPON", id, httpRequest,
                    e.getMessage(), "status=" + requestedStatus);
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        } catch (ResponseStatusException e) {
            auditLogService.record("COUPON_STATUS", "FAILURE", authentication, "COUPON", id, httpRequest,
                    e.getReason(), "status=" + requestedStatus);
            throw e;
        }
    }

    @PostMapping("/coupons/batch-status")
    public ResponseEntity<?> batchUpdateCouponStatus(@RequestBody(required = false) CouponBatchStatusRequest body,
                                                     Authentication authentication,
                                                     HttpServletRequest httpRequest) {
        String requestedStatus = body == null ? null : body.getStatus();
        int requestedCount = body == null || body.getIds() == null ? 0 : body.getIds().size();
        String metadata = "requested=" + requestedCount + ",status=" + normalizeAdminFilter(requestedStatus, 20);
        requireAdminActionPermission(authentication, AdminRoleService.COUPONS_WRITE_PERMISSION,
                "COUPON_BATCH_STATUS", "COUPON", null, httpRequest, metadata,
                "Missing admin action permission");
        if (body == null) {
            auditLogService.record("COUPON_BATCH_STATUS", "FAILURE", authentication, "COUPON", null, httpRequest,
                    "Batch coupon status payload is required", metadata);
            return ResponseEntity.badRequest().body(Map.of("error", "Batch coupon status payload is required"));
        }
        try {
            Map<String, Object> result = couponService.batchUpdateStatus(body.getIds(), requestedStatus);
            auditLogService.record("COUPON_BATCH_STATUS", "SUCCESS", authentication, "COUPON", null, httpRequest,
                    "Coupon statuses updated in batch",
                    metadata + ",updated=" + result.get("updated"));
            return ResponseEntity.ok(result);
        } catch (IllegalArgumentException e) {
            auditLogService.record("COUPON_BATCH_STATUS", "FAILURE", authentication, "COUPON", null, httpRequest,
                    e.getMessage(), metadata);
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @DeleteMapping("/coupons/{id}")
    public ResponseEntity<?> deleteCoupon(@PathVariable Long id,
                                          Authentication authentication,
                                          HttpServletRequest httpRequest) {
        requireAdminActionPermission(authentication, AdminRoleService.COUPONS_DELETE_PERMISSION,
                "COUPON_DELETE", "COUPON", id, httpRequest, null,
                "Missing admin action permission");
        try {
            couponService.delete(id);
            auditLogService.record("COUPON_DELETE", "SUCCESS", authentication, "COUPON", id, httpRequest,
                    "Coupon deleted", null);
            return ResponseEntity.ok().build();
        } catch (IllegalArgumentException e) {
            auditLogService.record("COUPON_DELETE", "FAILURE", authentication, "COUPON", id, httpRequest,
                    e.getMessage(), null);
            return ResponseEntity.notFound().build();
        } catch (IllegalStateException e) {
            auditLogService.record("COUPON_DELETE", "FAILURE", authentication, "COUPON", id, httpRequest,
                    e.getMessage(), null);
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/coupons/{id}/grant")
    public ResponseEntity<?> grantCoupon(@PathVariable Long id,
                                         @Valid @RequestBody(required = false) CouponGrantRequest request,
                                         Authentication authentication,
                                         HttpServletRequest httpRequest) {
        int requested = request == null || request.getUserIds() == null ? 0 : request.getUserIds().size();
        requireAdminActionPermission(authentication, AdminRoleService.COUPONS_GRANT_PERMISSION,
                "COUPON_GRANT", "COUPON", id, httpRequest, "requested=" + requested,
                "Missing admin action permission");
        try {
            List<Long> userIds = request == null || request.getUserIds() == null ? List.of() : request.getUserIds();
            int granted = couponService.grant(id, userIds);
            auditLogService.record("COUPON_GRANT", "SUCCESS", authentication, "COUPON", id, httpRequest,
                    "Coupon granted", "requested=" + userIds.size() + ",granted=" + granted);
            return ResponseEntity.ok(Map.of("granted", granted));
        } catch (IllegalArgumentException | IllegalStateException e) {
            auditLogService.record("COUPON_GRANT", "FAILURE", authentication, "COUPON", id, httpRequest,
                    e.getMessage(), "requested=" + requested);
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/pet-birthday-coupons/run")
    public ResponseEntity<?> runPetBirthdayCoupons(Authentication authentication,
                                                  HttpServletRequest httpRequest) {
        LocalDate runDate = LocalDate.now();
        requireAdminActionPermission(authentication, AdminRoleService.COUPONS_BIRTHDAY_RUN_PERMISSION,
                "PET_BIRTHDAY_COUPON_RUN", "COUPON", null, httpRequest, "date=" + runDate,
                "Missing admin action permission");
        try {
            int granted = petBirthdayCouponService.grantBirthdayCoupons(runDate);
            auditLogService.record("PET_BIRTHDAY_COUPON_RUN", "SUCCESS", authentication, "COUPON", null, httpRequest,
                    "Pet birthday coupons granted", "date=" + runDate + ",granted=" + granted);
            return ResponseEntity.ok(Map.of("granted", granted));
        } catch (IllegalArgumentException | IllegalStateException e) {
            auditLogService.record("PET_BIRTHDAY_COUPON_RUN", "FAILURE", authentication, "COUPON", null, httpRequest,
                    e.getMessage(), "date=" + runDate);
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @GetMapping("/pet-birthday-coupons/config")
    public ResponseEntity<PetBirthdayCouponConfig> getPetBirthdayCouponConfig() {
        return ResponseEntity.ok(petBirthdayCouponService.getConfig());
    }

    @PutMapping("/pet-birthday-coupons/config")
    public ResponseEntity<?> updatePetBirthdayCouponConfig(@RequestBody(required = false) PetBirthdayCouponConfigRequest request,
                                                           Authentication authentication,
                                                           HttpServletRequest httpRequest) {
        requireAdminActionPermission(authentication, AdminRoleService.COUPONS_BIRTHDAY_CONFIG_PERMISSION,
                "PET_BIRTHDAY_COUPON_CONFIG_UPDATE", "COUPON_CONFIG", null, httpRequest,
                petBirthdayCouponConfigRequestMetadata(request),
                "Missing admin action permission");
        if (request == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "Pet birthday coupon config payload is required"));
        }
        try {
            PetBirthdayCouponConfig config = petBirthdayCouponService.updateConfig(request);
            auditLogService.record("PET_BIRTHDAY_COUPON_CONFIG_UPDATE", "SUCCESS", authentication, "COUPON_CONFIG", config.getId(), httpRequest,
                    "Pet birthday coupon configuration updated", petBirthdayCouponConfigMetadata(config));
            return ResponseEntity.ok(config);
        } catch (IllegalArgumentException e) {
            auditLogService.record("PET_BIRTHDAY_COUPON_CONFIG_UPDATE", "FAILURE", authentication, "COUPON_CONFIG", null, httpRequest,
                    e.getMessage(), petBirthdayCouponConfigRequestMetadata(request));
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    // ==================== Notification Management ====================

    @GetMapping("/notifications/summary")
    public ResponseEntity<Map<String, Object>> getNotificationSummary() {
        return ResponseEntity.ok(notificationService.getAdminNotificationSummary());
    }

    @PostMapping("/notifications/broadcast")
    public ResponseEntity<?> broadcastNotification(@RequestBody(required = false) Map<String, String> body,
                                                   Authentication authentication,
                                                   HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.NOTIFICATIONS_BROADCAST_PERMISSION,
                "NOTIFICATION_BROADCAST", "NOTIFICATION", null, request, notificationBroadcastMetadata(body, null),
                "Missing admin action permission");
        if (body == null) {
            auditLogService.record("NOTIFICATION_BROADCAST", "FAILURE", authentication, "NOTIFICATION", null, request,
                    "Notification payload is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "Notification payload is required"));
        }
        try {
            int sent = notificationService.broadcastToCustomers(
                    body.get("type"),
                    body.get("title"),
                    body.get("message"),
                    body.get("contentFormat"));
            auditLogService.record("NOTIFICATION_BROADCAST", "SUCCESS", authentication, "NOTIFICATION", null, request,
                    "Notification broadcast sent", notificationBroadcastMetadata(body, sent));
            return ResponseEntity.ok(Map.of("sent", sent));
        } catch (IllegalArgumentException e) {
            auditLogService.record("NOTIFICATION_BROADCAST", "FAILURE", authentication, "NOTIFICATION", null, request,
                    e.getMessage(), notificationBroadcastMetadata(body, null));
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/notifications/send")
    public ResponseEntity<?> sendTargetedNotification(@RequestBody(required = false) AdminNotificationSendRequest body,
                                                      Authentication authentication,
                                                      HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.NOTIFICATIONS_BROADCAST_PERMISSION,
                "NOTIFICATION_SEND", "NOTIFICATION", null, request, notificationSendMetadata(body, null),
                "Missing admin action permission");
        if (body == null) {
            auditLogService.record("NOTIFICATION_SEND", "FAILURE", authentication, "NOTIFICATION", null, request,
                    "Notification payload is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "Notification payload is required"));
        }
        try {
            Map<String, Object> result = notificationService.sendToUsers(
                    body.getUserIds(),
                    body.getType(),
                    body.getTitle(),
                    body.getMessage(),
                    body.getContentFormat());
            Object sentObj = result.get("sent");
            Integer sent = sentObj instanceof Number ? ((Number) sentObj).intValue() : null;
            auditLogService.record("NOTIFICATION_SEND", "SUCCESS", authentication, "NOTIFICATION", null, request,
                    "Targeted notifications sent", notificationSendMetadata(body, sent));
            return ResponseEntity.ok(result);
        } catch (IllegalArgumentException e) {
            auditLogService.record("NOTIFICATION_SEND", "FAILURE", authentication, "NOTIFICATION", null, request,
                    e.getMessage(), notificationSendMetadata(body, null));
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @DeleteMapping("/notifications/read-older-than")
    public ResponseEntity<?> cleanupOldReadNotifications(
            @RequestParam(required = false, defaultValue = "30") Integer days,
            Authentication authentication,
            HttpServletRequest request) {
        int safeDays = days == null ? 30 : days;
        requireAdminActionPermission(authentication, AdminRoleService.NOTIFICATIONS_BROADCAST_PERMISSION,
                "NOTIFICATION_CLEANUP", "NOTIFICATION", null, request, "days=" + safeDays,
                "Missing admin action permission");
        try {
            int deleted = notificationService.cleanupReadNotificationsOlderThan(safeDays);
            auditLogService.record("NOTIFICATION_CLEANUP", "SUCCESS", authentication, "NOTIFICATION", null, request,
                    "Stale read notifications cleaned up", "days=" + safeDays + ",deleted=" + deleted);
            Map<String, Object> response = new LinkedHashMap<>();
            response.put("deleted", deleted);
            response.put("olderThanDays", safeDays);
            return ResponseEntity.ok(response);
        } catch (IllegalArgumentException e) {
            auditLogService.record("NOTIFICATION_CLEANUP", "FAILURE", authentication, "NOTIFICATION", null, request,
                    e.getMessage(), "days=" + safeDays);
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    // ==================== User Management ====================

    @GetMapping("/users")
    public ResponseEntity<Map<String, Object>> getAllUsers(@RequestParam(required = false) String keyword,
                                                           @RequestParam(required = false) String role,
                                                           @RequestParam(required = false) String status,
                                                           @RequestParam(required = false, defaultValue = "1") int page,
                                                           @RequestParam(required = false, defaultValue = "20") int size) {
        return ResponseEntity.ok(buildAdminUsersPage(keyword, role, status, page, size));
    }

    @GetMapping("/users/summary")
    public ResponseEntity<UserAdminSummaryResponse> getUserSummary(@RequestParam(required = false) String keyword,
                                                                   @RequestParam(required = false) String role,
                                                                   @RequestParam(required = false) String status) {
        return ResponseEntity.ok(userService.adminSummary(keyword, role, status));
    }

    @GetMapping("/users/export")
    public ResponseEntity<StreamingResponseBody> exportUsers(@RequestParam(required = false) String keyword,
                                                             @RequestParam(required = false) String role,
                                                             @RequestParam(required = false) String status,
                                                             Authentication authentication,
                                                             HttpServletRequest request) {
        String safeKeyword = normalizeAdminFilter(keyword, 120);
        String safeRole = normalizeAdminFilter(role, 40);
        String safeStatus = normalizeAdminFilter(status, 40);
        String metadata = "keyword=" + safeKeyword + ",role=" + safeRole + ",status=" + safeStatus;
        requireAdminActionPermission(authentication, AdminRoleService.USERS_EXPORT_PERMISSION,
                "USER_EXPORT", "USER", null, request, metadata,
                "Missing admin action permission");
        try {
            int exportMaxRows = resolveAdminExportLimit("admin.users.export-max-rows", 10000);
            long total = userService.countSearch(safeKeyword, safeRole, safeStatus);
            if (total > exportMaxRows) {
                String message = "User export exceeds maximum row count " + exportMaxRows + "; narrow the filters";
                auditLogService.record("USER_EXPORT", "FAILURE", authentication, "USER", null, request,
                        message, metadata + ",total=" + total + ",maxRows=" + exportMaxRows);
                byte[] errorBytes = message.getBytes(StandardCharsets.UTF_8);
                StreamingResponseBody errorBody = outputStream -> {
                    outputStream.write(errorBytes);
                    outputStream.flush();
                };
                return ResponseEntity.status(HttpStatus.PAYLOAD_TOO_LARGE)
                        .header("X-Export-Total", String.valueOf(total))
                        .header("X-Export-Returned", "0")
                        .header("X-Export-Truncated", "true")
                        .header("X-Export-Limit", String.valueOf(exportMaxRows))
                        .header(HttpHeaders.ACCESS_CONTROL_EXPOSE_HEADERS,
                                "X-Export-Total,X-Export-Returned,X-Export-Truncated,X-Export-Limit")
                        .body(errorBody);
            }
            int expectedReturned = (int) Math.min(total, exportMaxRows);
            auditLogService.record("USER_EXPORT", "SUCCESS", authentication, "USER", null, request,
                    "Users exported", metadata + ",count=" + expectedReturned);
            StreamingResponseBody body = outputStream -> {
                BufferedWriter writer = new BufferedWriter(new OutputStreamWriter(outputStream, StandardCharsets.UTF_8));
                writer.write('\uFEFF');
                writer.write(CsvUtils.row(Arrays.asList("id", "username", "email", "phone", "role", "roleCode", "status", "createdAt")));
                writer.write("\r\n");
                int remaining = expectedReturned;
                for (int page = 1; remaining > 0; page++) {
                    List<User> users = userService.searchPage(safeKeyword, safeRole, safeStatus, page, CSV_EXPORT_BATCH_SIZE);
                    if (users == null || users.isEmpty()) {
                        break;
                    }
                    for (User user : users) {
                        writer.write(CsvUtils.row(Arrays.asList(
                                user.getId(),
                                user.getUsername(),
                                user.getEmail(),
                                user.getPhone(),
                                user.getRole(),
                                user.getRoleCode(),
                                user.getStatus(),
                                user.getCreatedAt()
                        )));
                        writer.write("\r\n");
                        remaining--;
                        if (remaining <= 0) {
                            break;
                        }
                    }
                    writer.flush();
                    if (users.size() < CSV_EXPORT_BATCH_SIZE) {
                        break;
                    }
                }
                writer.flush();
            };
            return ResponseEntity.ok()
                    .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=admin-users.csv")
                    .header("X-Export-Total", String.valueOf(total))
                    .header("X-Export-Returned", String.valueOf(expectedReturned))
                    .header("X-Export-Truncated", "false")
                    .header("X-Export-Limit", String.valueOf(exportMaxRows))
                    .header(HttpHeaders.ACCESS_CONTROL_EXPOSE_HEADERS,
                            "Content-Disposition,X-Export-Total,X-Export-Returned,X-Export-Truncated,X-Export-Limit")
                    .contentType(new MediaType("text", "csv", StandardCharsets.UTF_8))
                    .body(body);
        } catch (RuntimeException e) {
            auditLogService.record("USER_EXPORT", "FAILURE", authentication, "USER", null, request,
                    e.getMessage(), metadata);
            throw e;
        }
    }

    @GetMapping("/roles")
    public ResponseEntity<List<AdminRole>> getRoles(@RequestParam(required = false) Integer limit,
                                                    Authentication authentication,
                                                    HttpServletRequest request) {
        try {
            SecurityUtils.assertSuperAdmin(authentication);
        } catch (RuntimeException e) {
            auditLogService.record("ADMIN_ROLE_LIST", "FAILURE", authentication, "ADMIN_ROLE", null, request,
                    e.getMessage(), null);
            throw e;
        }
        int safeLimit = resolveAdminListLimit("admin.roles.list-max-rows", limit, 200);
        return limitedAdminListResponse(adminRoleService.findAll(safeLimit + 1), safeLimit);
    }

    @GetMapping("/roles/permissions")
    public ResponseEntity<Map<String, List<String>>> getRolePermissionCatalog(Authentication authentication,
                                                                              HttpServletRequest request) {
        try {
            SecurityUtils.assertSuperAdmin(authentication);
        } catch (RuntimeException e) {
            auditLogService.record("ADMIN_ROLE_PERMISSIONS_VIEW", "FAILURE", authentication, "ADMIN_ROLE", null, request,
                    e.getMessage(), null);
            throw e;
        }
        return ResponseEntity.ok(adminRoleService.getPermissionCatalog());
    }

    @PostMapping("/roles")
    public ResponseEntity<?> saveRole(@Valid @RequestBody(required = false) AdminRole role,
                                      Authentication authentication,
                                      HttpServletRequest request) {
        try {
            SecurityUtils.assertSuperAdmin(authentication);
        } catch (RuntimeException e) {
            auditLogService.record("ADMIN_ROLE_SAVE", "FAILURE", authentication, "ADMIN_ROLE", role == null ? null : role.getCode(), request,
                    e.getMessage(), adminRoleAuditMetadata(role));
            throw e;
        }
        if (role == null) {
            auditLogService.record("ADMIN_ROLE_SAVE", "FAILURE", authentication, "ADMIN_ROLE", null, request,
                    "Role payload is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "Role payload is required"));
        }
        try {
            AdminRole savedRole = adminRoleService.save(role);
            auditLogService.record("ADMIN_ROLE_SAVE", "SUCCESS", authentication, "ADMIN_ROLE", savedRole.getCode(), request,
                    "Admin role saved", adminRoleAuditMetadata(savedRole));
            return ResponseEntity.ok(savedRole);
        } catch (IllegalArgumentException e) {
            auditLogService.record("ADMIN_ROLE_SAVE", "FAILURE", authentication, "ADMIN_ROLE", role.getCode(), request,
                    e.getMessage(), adminRoleAuditMetadata(role));
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PutMapping("/users/{id}/role-code")
    public ResponseEntity<?> assignRole(@PathVariable Long id,
                                        @RequestBody(required = false) Map<String, String> body,
                                        Authentication authentication,
                                        HttpServletRequest request) {
        try {
            SecurityUtils.assertSuperAdmin(authentication);
        } catch (RuntimeException e) {
            auditLogService.record("USER_ROLE_ASSIGN", "FAILURE", authentication, "USER", id, request,
                    e.getMessage(), body == null ? null : "roleCode=" + body.get("roleCode"));
            throw e;
        }
        if (body == null) {
            auditLogService.record("USER_ROLE_ASSIGN", "FAILURE", authentication, "USER", id, request,
                    "Role assignment payload is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "Role assignment payload is required"));
        }
        if (SecurityUtils.requireUser(authentication).getId().equals(id)) {
            auditLogService.record("USER_ROLE_ASSIGN", "FAILURE", authentication, "USER", id, request,
                    "Cannot change current operator role", "roleCode=" + body.get("roleCode"));
            return ResponseEntity.badRequest().body(Map.of("error", "Cannot change current operator role"));
        }
        try {
            User before = userService.findById(id);
            adminRoleService.assignRole(id, body.get("roleCode"));
            User updated = userService.findById(id);
            auditLogService.record("USER_ROLE_ASSIGN", "SUCCESS", authentication, "USER", id, request,
                    "User role assigned", userRoleChangeMetadata(before, updated));
            return ResponseEntity.ok(AdminUserResponse.from(updated));
        } catch (IllegalArgumentException e) {
            auditLogService.record("USER_ROLE_ASSIGN", "FAILURE", authentication, "USER", id, request,
                    e.getMessage(), "roleCode=" + body.get("roleCode"));
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @GetMapping("/me/permissions")
    public ResponseEntity<Map<String, Object>> getMyAdminPermissions(Authentication authentication) {
        User current = userService.findById(SecurityUtils.requireUser(authentication).getId());
        return ResponseEntity.ok(Map.of(
                "role", current.getRole(),
                "roleCode", current.getRoleCode() == null ? "" : current.getRoleCode(),
                "permissions", adminRoleService.getPermissionsForUser(current)
        ));
    }

    @PutMapping("/users/{id}")
    public ResponseEntity<?> updateUser(@PathVariable Long id,
                                        @Valid @RequestBody(required = false) AdminUserUpdateRequest user,
                                        Authentication authentication,
                                        HttpServletRequest request) {
        if (user == null) {
            auditLogService.record("USER_UPDATE", "FAILURE", authentication, "USER", id, request,
                    "User payload is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "User payload is required"));
        }
        if (user.hasUnsupportedFields()) {
            auditLogService.record("USER_UPDATE", "FAILURE", authentication, "USER", id, request,
                    "Unsupported user update fields", userUpdateRequestMetadata(user));
            return ResponseEntity.badRequest().body(Map.of("error", "Unsupported user update fields"));
        }
        User existing = userService.findById(id);
        if (existing == null) {
            auditLogService.record("USER_UPDATE", "FAILURE", authentication, "USER", id, request,
                    "User not found", userUpdateRequestMetadata(user));
            return ResponseEntity.notFound().build();
        }
        User before = copyUserForAudit(existing);
        boolean selfUpdate = Objects.equals(SecurityUtils.requireUser(authentication).getId(), id);
        if (user.getStatus() != null) {
            requireAdminActionPermission(authentication, AdminRoleService.USERS_STATUS_PERMISSION,
                    "USER_STATUS_UPDATE", "USER", id, request, userUpdateRequestMetadata(user),
                    "Missing admin action permission");
            ResponseEntity<?> statusError = applyValidatedUserStatusUpdate(
                    id, user.getStatus(), existing, selfUpdate, authentication, request, userUpdateRequestMetadata(user));
            if (statusError != null) {
                return statusError;
            }
        }
        if (hasAddressUpdate(user) && isPrivilegedOperator(existing) && !selfUpdate) {
            try {
                SecurityUtils.assertSuperAdmin(authentication);
            } catch (RuntimeException e) {
                auditLogService.record("USER_UPDATE", "FAILURE", authentication, "USER", id, request,
                        e.getMessage(), userUpdateRequestMetadata(user));
                throw e;
            }
        }
        if (hasAddressUpdate(user) && !(isPrivilegedOperator(existing) && !selfUpdate)) {
            requireAdminActionPermission(authentication, AdminRoleService.USERS_WRITE_PERMISSION,
                    "USER_UPDATE", "USER", id, request, userUpdateRequestMetadata(user),
                    "Missing admin action permission");
        }
        if (user.getAddress() != null) {
            existing.setAddress(user.getAddress());
        }
        userService.update(existing);
        User updated = userService.findById(id);
        String action = user.getStatus() != null ? "USER_STATUS_UPDATE" : "USER_UPDATE";
        auditLogService.record(action, "SUCCESS", authentication, "USER", id, request,
                userUpdateMessage(action), userChangeMetadata(before, updated == null ? existing : updated));
        return ResponseEntity.ok(AdminUserResponse.from(updated == null ? existing : updated));
    }

    @PutMapping("/users/{id}/status")
    public ResponseEntity<?> updateUserStatus(@PathVariable Long id,
                                              @RequestBody(required = false) Map<String, String> body,
                                              Authentication authentication,
                                              HttpServletRequest request) {
        String requestedStatus = body == null ? null : body.get("status");
        String requestMeta = requestedStatus == null ? null : "status=" + requestedStatus;
        requireAdminActionPermission(authentication, AdminRoleService.USERS_STATUS_PERMISSION,
                "USER_STATUS_UPDATE", "USER", id, request, requestMeta,
                "Missing admin action permission");
        if (requestedStatus == null || requestedStatus.isBlank()) {
            auditLogService.record("USER_STATUS_UPDATE", "FAILURE", authentication, "USER", id, request,
                    "status is required", requestMeta);
            return ResponseEntity.badRequest().body(Map.of("error", "status is required"));
        }
        User existing = userService.findById(id);
        if (existing == null) {
            auditLogService.record("USER_STATUS_UPDATE", "FAILURE", authentication, "USER", id, request,
                    "User not found", requestMeta);
            return ResponseEntity.notFound().build();
        }
        User before = copyUserForAudit(existing);
        boolean selfUpdate = Objects.equals(SecurityUtils.requireUser(authentication).getId(), id);
        ResponseEntity<?> statusError = applyValidatedUserStatusUpdate(
                id, requestedStatus, existing, selfUpdate, authentication, request, requestMeta);
        if (statusError != null) {
            return statusError;
        }
        userService.update(existing);
        User updated = userService.findById(id);
        User effective = updated == null ? existing : updated;
        auditLogService.record("USER_STATUS_UPDATE", "SUCCESS", authentication, "USER", id, request,
                userUpdateMessage("USER_STATUS_UPDATE"), userChangeMetadata(before, effective));
        return ResponseEntity.ok(AdminUserResponse.from(effective));
    }

    private ResponseEntity<?> applyValidatedUserStatusUpdate(Long id,
                                                             String rawStatus,
                                                             User existing,
                                                             boolean selfUpdate,
                                                             Authentication authentication,
                                                             HttpServletRequest request,
                                                             String metadata) {
        String normalizedStatus = normalizeUserStatus(rawStatus);
        if (normalizedStatus == null) {
            auditLogService.record("USER_STATUS_UPDATE", "FAILURE", authentication, "USER", id, request,
                    "Invalid status", metadata);
            return ResponseEntity.badRequest().body(Map.of("error", "Invalid status"));
        }
        if (isGuestStatus(existing.getStatus()) || isGuestStatus(normalizedStatus)) {
            auditLogService.record("USER_STATUS_UPDATE", "FAILURE", authentication, "USER", id, request,
                    "Guest status is system-managed", metadata);
            return ResponseEntity.badRequest().body(Map.of("error", "Guest status is system-managed"));
        }
        if (selfUpdate) {
            auditLogService.record("USER_STATUS_UPDATE", "FAILURE", authentication, "USER", id, request,
                    "Cannot change current operator status", metadata);
            return ResponseEntity.badRequest().body(Map.of("error", "Cannot change current operator status"));
        }
        if (isPrivilegedOperator(existing)) {
            try {
                SecurityUtils.assertSuperAdmin(authentication);
            } catch (RuntimeException e) {
                auditLogService.record("USER_STATUS_UPDATE", "FAILURE", authentication, "USER", id, request,
                        e.getMessage(), metadata);
                throw e;
            }
        }
        existing.setStatus(normalizedStatus);
        return null;
    }

    @DeleteMapping("/users/{id}")
    public ResponseEntity<?> deleteUser(@PathVariable Long id,
                                        Authentication authentication,
                                        HttpServletRequest request) {
        User existing = userService.findById(id);
        if (existing == null) {
            auditLogService.record("USER_DELETE", "FAILURE", authentication, "USER", id, request,
                    "User not found", null);
            return ResponseEntity.notFound().build();
        }
        if (SecurityUtils.requireUser(authentication).getId().equals(id)) {
            auditLogService.record("USER_DELETE", "FAILURE", authentication, "USER", id, request,
                    "Cannot delete current operator", userAuditMetadata(existing));
            return ResponseEntity.badRequest().body(Map.of("error", "Cannot delete current operator"));
        }
        if ("ADMIN".equals(existing.getRole()) || "SUPER_ADMIN".equals(existing.getRole())) {
            try {
                SecurityUtils.assertSuperAdmin(authentication);
            } catch (RuntimeException e) {
                auditLogService.record("USER_DELETE", "FAILURE", authentication, "USER", id, request,
                        e.getMessage(), userAuditMetadata(existing));
                throw e;
            }
        }
        requireAdminActionPermission(authentication, AdminRoleService.USERS_DELETE_PERMISSION,
                "USER_DELETE", "USER", id, request, userAuditMetadata(existing),
                "Missing admin action permission");
        boolean anonymized = false;
        try {
            userService.deleteById(id);
        } catch (DataIntegrityViolationException ex) {
            userService.anonymizeDeletedUser(id);
            anonymized = true;
        }
        String message = anonymized ? "User anonymized and deactivated" : "User deleted";
        auditLogService.record("USER_DELETE", "SUCCESS", authentication, "USER", id, request,
                message, userAuditMetadata(existing) + (anonymized ? ",mode=anonymized" : ""));
        return ResponseEntity.ok(Map.of(
                "message", message,
                "anonymized", anonymized));
    }

    // ==================== Order Management ====================

    public ResponseEntity<Map<String, Object>> getAllOrders(String status,
                                                            String search,
                                                            String quick,
                                                            int page,
                                                            int size) {
        return getAllOrders(status, search, quick, null, null, page, size);
    }

    @GetMapping("/orders")
    public ResponseEntity<Map<String, Object>> getAllOrders(@RequestParam(required = false) String status,
                                                            @RequestParam(required = false) String search,
                                                            @RequestParam(required = false) String quick,
                                                            @RequestParam(required = false) Boolean invoiceRequested,
                                                            @RequestParam(required = false) Long userId,
                                                            @RequestParam(required = false, defaultValue = "1") int page,
                                                            @RequestParam(required = false, defaultValue = "20") int size) {
        return ResponseEntity.ok(buildAdminOrdersPage(status, search, quick, invoiceRequested, userId, page, size));
    }

    public ResponseEntity<Map<String, Object>> getOrdersPage(String status,
                                                             String search,
                                                             String quick,
                                                             int page,
                                                             int size) {
        return getOrdersPage(status, search, quick, null, null, page, size);
    }

    @GetMapping("/orders/page")
    public ResponseEntity<Map<String, Object>> getOrdersPage(@RequestParam(required = false) String status,
                                                             @RequestParam(required = false) String search,
                                                             @RequestParam(required = false) String quick,
                                                             @RequestParam(required = false) Boolean invoiceRequested,
                                                             @RequestParam(required = false) Long userId,
                                                             @RequestParam(required = false, defaultValue = "1") int page,
                                                             @RequestParam(required = false, defaultValue = "20") int size) {
        return ResponseEntity.ok(buildAdminOrdersPage(status, search, quick, invoiceRequested, userId, page, size));
    }

    private Map<String, Object> buildAdminOrdersPage(String status,
                                                     String search,
                                                     String quick,
                                                     Boolean invoiceRequested,
                                                     Long userId,
                                                     int page,
                                                     int size) {
        if (userId != null && userId <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "userId must be positive");
        }
        int safeSize = resolveAdminPageSize("admin.orders.page-max-size", size, 20);
        int safePage = Math.max(1, page);
        String safeStatus = normalizeAdminFilter(status, 40);
        String safeSearch = normalizeAdminFilter(search, 120);
        String safeQuick = normalizeAdminFilter(quick, 40);
        int total = (invoiceRequested == null && userId == null)
                ? orderService.countAdminOrders(safeStatus, safeSearch, safeQuick)
                : orderService.countAdminOrders(safeStatus, safeSearch, safeQuick, invoiceRequested, userId);
        int totalPages = total == 0 ? 0 : (int) Math.ceil((double) total / safeSize);
        if (totalPages > 0 && safePage > totalPages) {
            safePage = totalPages;
        }
        List<Order> orderRows = (invoiceRequested == null && userId == null)
                ? orderService.searchAdminOrders(safeStatus, safeSearch, safeQuick, safePage, safeSize)
                : orderService.searchAdminOrders(safeStatus, safeSearch, safeQuick, invoiceRequested, userId, safePage, safeSize);
        List<AdminOrderResponse> orders = orderRows
                .stream()
                .map(AdminOrderResponse::from)
                .collect(Collectors.toList());
        Map<String, Object> response = new LinkedHashMap<>();
        response.put("items", orders);
        response.put("content", orders);
        response.put("total", total);
        response.put("totalElements", total);
        response.put("page", safePage);
        response.put("number", safePage - 1);
        response.put("size", safeSize);
        response.put("totalPages", totalPages);
        response.put("hasNext", safePage < totalPages);
        response.put("summary", buildAdminOrdersSummary(safeSearch));
        return response;
    }

    private Map<String, Object> buildAdminOrdersSummary(String safeSearch) {
        Map<String, Object> summary = new LinkedHashMap<>();
        Map<String, Long> baseSummary = orderService.countAdminOrderSummary(safeSearch);
        if (baseSummary != null) {
            summary.putAll(baseSummary);
        }
        summary.putIfAbsent("MISSING_TRACKING", 0L);
        summary.putIfAbsent("AFTER_SALES", 0L);
        return summary;
    }

    @GetMapping("/orders/summary")
    public ResponseEntity<Map<String, Object>> getOrdersSummary(@RequestParam(required = false) String search,
                                                                Authentication authentication,
                                                                HttpServletRequest request) {
        String safeSearch = normalizeAdminFilter(search, 120);
        requireAnyAdminPermission(authentication,
                List.of("orders", AdminRoleService.ORDER_STATUS_PERMISSION),
                "ORDER_SUMMARY_VIEW", "ORDER", null, request,
                safeSearch == null ? null : "search=" + safeAuditFilter(safeSearch),
                "Missing admin action permission");
        return ResponseEntity.ok(buildAdminOrdersSummary(safeSearch));
    }

    @GetMapping("/orders/{id}")
    public ResponseEntity<AdminOrderResponse> getOrder(@PathVariable Long id) {
        Order order = orderService.getOrderById(id);
        return order == null ? ResponseEntity.notFound().build() : ResponseEntity.ok(AdminOrderResponse.from(order));
    }

    @GetMapping("/orders/{id}/items")
    public ResponseEntity<List<OrderItem>> getOrderItems(@PathVariable Long id) {
        if (orderService.getOrderById(id) == null) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok(orderItemService.getOrderItemsByOrderId(id));
    }

    @GetMapping("/orders/{id}/return-preview")
    public ResponseEntity<ReturnPreviewResponse> previewRequestedReturn(@PathVariable Long id,
                                                                         Authentication authentication,
                                                                         HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.ORDER_REFUND_PERMISSION,
                "RETURN_PREVIEW", "ORDER", id, request, null);
        ReturnPreviewResponse preview = orderService.previewRequestedReturn(id);
        return preview == null ? ResponseEntity.notFound().build() : ResponseEntity.ok(preview);
    }

    @Autowired(required = false)
    private PaymentChannelConfig paymentChannelConfig;

    @GetMapping("/orders/{id}/payments")
    public ResponseEntity<List<PaymentResponse>> getOrderPayments(@PathVariable Long id,
                                                                  Authentication authentication,
                                                                  HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.ORDER_PAYMENT_PERMISSION,
                "PAYMENT_VIEW", "ORDER", id, request, null);
        if (orderService.getOrderById(id) == null) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok(paymentResponses(paymentService.findStoredByOrderId(id)));
    }

    @GetMapping("/orders/{id}/notes")
    public ResponseEntity<List<Map<String, Object>>> getOrderInternalNotes(@PathVariable Long id,
                                                                           Authentication authentication,
                                                                           HttpServletRequest request) {
        requireAdminActionPermission(authentication, "orders",
                "ORDER_INTERNAL_NOTES_VIEW", "ORDER", id, request, null,
                "Missing admin order permission");
        if (orderTimelineService == null) {
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(List.of());
        }
        return ResponseEntity.ok(orderTimelineService.listNotes(id));
    }

    @PostMapping("/orders/{id}/notes")
    public ResponseEntity<?> addOrderInternalNote(@PathVariable Long id,
                                                  @RequestBody(required = false) Map<String, String> body,
                                                  Authentication authentication,
                                                  HttpServletRequest request) {
        requireAnyAdminPermission(authentication,
                List.of(AdminRoleService.ORDER_STATUS_PERMISSION, AdminRoleService.ORDER_FULFILLMENT_PERMISSION),
                "ORDER_INTERNAL_NOTE_ADD", "ORDER", id, request, null,
                "Missing admin order write permission");
        if (orderTimelineService == null) {
            auditLogService.record("ORDER_INTERNAL_NOTE_ADD", "FAILURE", authentication, "ORDER", id, request,
                    "Order timeline service unavailable", null);
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                    .body(Map.of("error", "Order timeline service unavailable"));
        }
        String content = body == null ? null : body.get("content");
        UserDetailsImpl user = SecurityUtils.requireUser(authentication);
        try {
            Map<String, Object> saved = orderTimelineService.addNote(id, user.getId(), user.getUsername(), content);
            auditLogService.record("ORDER_INTERNAL_NOTE_ADD", "SUCCESS", authentication, "ORDER", id, request,
                    "Order internal note added",
                    "noteId=" + saved.get("id") + ",length=" + (content == null ? 0 : content.trim().length()));
            return ResponseEntity.ok(saved);
        } catch (ResponseStatusException ex) {
            String message = ex.getReason() != null ? ex.getReason() : "Unable to add order internal note";
            auditLogService.record("ORDER_INTERNAL_NOTE_ADD", "FAILURE", authentication, "ORDER", id, request,
                    message, null);
            return ResponseEntity.status(ex.getStatus()).body(Map.of("error", message));
        } catch (IllegalArgumentException ex) {
            auditLogService.record("ORDER_INTERNAL_NOTE_ADD", "FAILURE", authentication, "ORDER", id, request,
                    ex.getMessage(), null);
            return ResponseEntity.badRequest().body(Map.of("error", ex.getMessage()));
        }
    }

    @GetMapping("/orders/{id}/timeline")
    public ResponseEntity<List<Map<String, Object>>> getOrderTimeline(@PathVariable Long id,
                                                                      Authentication authentication,
                                                                      HttpServletRequest request) {
        requireAdminActionPermission(authentication, "orders",
                "ORDER_TIMELINE_VIEW", "ORDER", id, request, null,
                "Missing admin order permission");
        if (orderTimelineService == null) {
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(List.of());
        }
        Long actorId = SecurityUtils.requireUser(authentication).getId();
        boolean includePayments = adminRoleService.hasPermission(actorId, AdminRoleService.ORDER_PAYMENT_PERMISSION);
        boolean includeAuditLogs = adminRoleService.hasPermission(actorId, AdminRoleService.AUDIT_LOGS_PAGE_PERMISSION);
        return ResponseEntity.ok(orderTimelineService.getTimeline(id, includePayments, includeAuditLogs));
    }

    @PostMapping("/orders/payments/{paymentId}/sync")
    public ResponseEntity<?> syncOrderPayment(@PathVariable Long paymentId,
                                              Authentication authentication,
                                              HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.ORDER_PAYMENT_PERMISSION,
                "PAYMENT_SYNC", "PAYMENT", paymentId, request, null);
        Payment existing = paymentService.findById(paymentId);
        if (existing == null) {
            auditLogService.record("PAYMENT_SYNC", "FAILURE", authentication, "PAYMENT", paymentId, request,
                    "Payment not found", null);
            return ResponseEntity.notFound().build();
        }
        try {
            Payment payment = paymentService.syncPayment(paymentId);
            auditLogService.record("PAYMENT_SYNC", "SUCCESS", authentication, "PAYMENT", paymentId, request,
                    "Admin payment state synced", payment == null ? null : payment.getOrderNo());
            return ResponseEntity.ok(paymentEvidence(payment));
        } catch (IllegalArgumentException | IllegalStateException e) {
            auditLogService.record("PAYMENT_SYNC", "FAILURE", authentication, "PAYMENT", paymentId, request,
                    e.getMessage(), existing.getOrderNo());
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PutMapping("/orders/{id}/status")
    public ResponseEntity<?> updateOrderStatus(@PathVariable Long id,
                                               @RequestBody(required = false) Map<String, String> body,
                                               Authentication authentication,
                                               HttpServletRequest request) {
        if (body == null) {
            auditLogService.record("ORDER_STATUS_UPDATE", "FAILURE", authentication, "ORDER", id, request,
                    "request body is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "request body is required"));
        }
        String newStatus = body.get("status");
        if (newStatus == null || newStatus.isEmpty()) {
            auditLogService.record("ORDER_STATUS_UPDATE", "FAILURE", authentication, "ORDER", id, request,
                    "Order status is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "status is required"));
        }

        Order order = orderService.getOrderById(id);
        if (order == null) {
            auditLogService.record("ORDER_STATUS_UPDATE", "FAILURE", authentication, "ORDER", id, request,
                    "Order not found", "to=" + newStatus);
            return ResponseEntity.notFound().build();
        }
        requireAdminActionPermission(authentication, permissionForOrderStatusAction(order.getStatus(), newStatus),
                auditActionForOrderStatus(order.getStatus(), newStatus), "ORDER", id, request,
                "from=" + order.getStatus() + ",to=" + newStatus + ",orderNo=" + order.getOrderNo());

        try {
            boolean updated;
            Payment payment = null;
            if ("CANCELLED".equals(newStatus)) {
                updated = orderService.cancelOrder(id);
            } else if ("PENDING_SHIPMENT".equals(newStatus) && "PENDING_PAYMENT".equals(order.getStatus())) {
                payment = orderService.confirmPayment(id, body.get("transactionId"));
                updated = payment != null;
            } else if ("RETURN_APPROVED".equals(newStatus)) {
                updated = orderService.approveReturn(id);
            } else if ("COMPLETED".equals(newStatus) && "RETURN_REQUESTED".equals(order.getStatus())) {
                String rejectionReason = body.get("rejectionReason");
                if (rejectionReason == null || rejectionReason.isBlank()) {
                    rejectionReason = body.get("reason");
                }
                updated = orderService.rejectReturn(id, rejectionReason);
            } else if ("RETURNED".equals(newStatus)) {
                updated = orderService.completeReturn(id);
            } else if ("SHIPPED".equals(newStatus)) {
                updated = orderService.shipOrder(id, body.get("trackingNumber"), body.get("trackingCarrierCode"));
            } else {
                updated = orderService.updateOrderStatus(id, newStatus);
            }
            if (updated) {
                auditLogService.record(auditActionForOrderStatus(order.getStatus(), newStatus), "SUCCESS", authentication, "ORDER", id, request,
                        "Order status updated", "from=" + order.getStatus() + ",to=" + newStatus + ",orderNo=" + order.getOrderNo() + paymentMetadata(payment));
                Map<String, Object> response = new LinkedHashMap<>();
                response.put("message", "status updated");
                response.put("status", newStatus);
                if (payment != null) {
                    response.put("payment", PaymentResponse.from(payment));
                }
                return ResponseEntity.ok(response);
            }
            auditLogService.record(auditActionForOrderStatus(order.getStatus(), newStatus), "FAILURE", authentication, "ORDER", id, request,
                    "Order status update returned false", "from=" + order.getStatus() + ",to=" + newStatus + ",orderNo=" + order.getOrderNo());
            return ResponseEntity.badRequest().body(Map.of("error", "Update failed"));
        } catch (IllegalArgumentException e) {
            auditLogService.record(auditActionForOrderStatus(order.getStatus(), newStatus), "FAILURE", authentication, "ORDER", id, request, e.getMessage(), "to=" + newStatus);
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        } catch (IllegalStateException e) {
            auditLogService.record(auditActionForOrderStatus(order.getStatus(), newStatus), "FAILURE", authentication, "ORDER", id, request, e.getMessage(), "to=" + newStatus);
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/orders/{id}/refund")
    public ResponseEntity<?> refundOrder(@PathVariable Long id,
                                         @RequestBody(required = false) Map<String, Object> body,
                                         Authentication authentication,
                                         HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.ORDER_REFUND_PERMISSION,
                "REFUND_COMPLETE", "ORDER", id, request, null);
        String reason = body == null || body.get("reason") == null ? "" : String.valueOf(body.get("reason"));
        boolean restock = body != null && Boolean.parseBoolean(String.valueOf(body.getOrDefault("restock", "false")));
        String manualRefundReference = body == null || body.get("manualRefundReference") == null ? null : String.valueOf(body.get("manualRefundReference"));
        BigDecimal refundAmount = null;
        try {
            if (body != null && body.containsKey("amount")) {
                refundAmount = parsePositiveMoney(body.get("amount"), "Refund amount");
            }
            Order order = orderService.getOrderById(id);
            boolean effectiveRestock = orderService.shouldRestockRefund(order, restock);
            Payment payment = refundAmount != null
                    ? orderService.refundOrder(id, reason, effectiveRestock, manualRefundReference, refundAmount)
                    : orderService.refundOrder(id, reason, effectiveRestock, manualRefundReference);
            String restockAudit = "restock=" + effectiveRestock
                    + (effectiveRestock != restock ? ",requestedRestock=" + restock : "")
                    + (refundAmount != null ? ",amount=" + refundAmount.toPlainString() : "");
            auditLogService.record("REFUND_COMPLETE", "SUCCESS", authentication, "ORDER", id, request,
                    "Order refunded",
                    "paymentId=" + payment.getId() + ",channel=" + payment.getChannel() + ",reference=" + payment.getRefundReference() + "," + restockAudit);
            return ResponseEntity.ok(Map.of(
                    "message", "Refund completed",
                    "payment", PaymentResponse.from(payment)
            ));
        } catch (IllegalArgumentException | IllegalStateException e) {
            auditLogService.record("REFUND_COMPLETE", "FAILURE", authentication, "ORDER", id, request,
                    e.getMessage(), "restock=" + restock + (refundAmount != null ? ",amount=" + refundAmount.toPlainString() : ""));
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    private BigDecimal parsePositiveMoney(Object rawValue, String fieldName) {
        String text = String.valueOf(rawValue).trim();
        if (!text.matches("[0-9]{1,16}(?:\\.[0-9]{1,2})?")) {
            throw new IllegalArgumentException(fieldName + " must be a number with at most two decimal places");
        }
        try {
            BigDecimal parsed = new BigDecimal(text);
            if (parsed.compareTo(BigDecimal.ZERO) <= 0) {
                throw new IllegalArgumentException(fieldName + " must be greater than zero");
            }
            return parsed;
        } catch (NumberFormatException ex) {
            throw new IllegalArgumentException(fieldName + " must be a valid number", ex);
        }
    }

    @PostMapping("/orders/batch-ship")
    public ResponseEntity<?> batchShipOrders(@RequestBody(required = false) Map<String, Object> body,
                                             Authentication authentication,
                                             HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.ORDER_FULFILLMENT_PERMISSION,
                "ORDER_BATCH_SHIP", "ORDER", null, request, null);
        if (body == null) {
            auditLogService.record("ORDER_BATCH_SHIP", "FAILURE", authentication, "ORDER", null, request,
                    "request body is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "request body is required"));
        }
        Object idsValue = body.get("orderIds");
        String trackingPrefix = normalizeAdminFilter(String.valueOf(body.getOrDefault("trackingPrefix", "BATCH")), 80);
        if (trackingPrefix == null) {
            trackingPrefix = "BATCH";
        }
        String trackingCarrierCode = body.get("trackingCarrierCode") == null ? null : normalizeAdminFilter(String.valueOf(body.get("trackingCarrierCode")), 40);
        if (!(idsValue instanceof List<?>)) {
            auditLogService.record("ORDER_BATCH_SHIP", "FAILURE", authentication, "ORDER", null, request,
                    "orderIds is required", "trackingPrefix=" + trackingPrefix + ",carrier=" + trackingCarrierCode);
            return ResponseEntity.badRequest().body(Map.of("error", "orderIds is required"));
        }
        List<?> rawIds = (List<?>) idsValue;
        int maxBatchSize = Math.max(1, Math.min(runtimeConfig.getInt("admin.orders.batch-ship-max-size", 100), 500));
        if (rawIds.size() > maxBatchSize) {
            auditLogService.record("ORDER_BATCH_SHIP", "FAILURE", authentication, "ORDER", null, request,
                    "too many orderIds", "requested=" + rawIds.size() + ",max=" + maxBatchSize);
            return ResponseEntity.badRequest().body(Map.of("error", "too many orderIds", "max", maxBatchSize));
        }

        AdminOrderBatchShipResponse response = new AdminOrderBatchShipResponse();
        response.setRequestedCount(rawIds.size());
        response.setMaxBatchSize(maxBatchSize);
        response.setTrackingPrefix(trackingPrefix);
        response.setTrackingCarrierCode(trackingCarrierCode);
        int success = 0;
        for (Object idValue : rawIds) {
            Long id = null;
            try {
                id = parseBatchId(idValue);
                if (orderService.shipOrder(id, trackingPrefix + "-" + id, trackingCarrierCode)) {
                    success++;
                } else {
                    response.addFailure(id, String.valueOf(idValue), "Order shipment failed");
                }
            } catch (Exception e) {
                response.addFailure(id, String.valueOf(idValue), safeBatchFailureReason(e));
            }
        }
        response.setSuccess(success);
        auditLogService.record("ORDER_BATCH_SHIP", response.getFailed() == 0 ? "SUCCESS" : "FAILURE", authentication, "ORDER", null, request,
                "Batch ship completed",
                batchShipMetadata(response));
        return ResponseEntity.ok(response);
    }

    @GetMapping("/orders/batch-ship/template")
    public ResponseEntity<byte[]> downloadBatchShipCsvTemplate(
            @RequestParam(value = "includePending", defaultValue = "true") boolean includePending,
            Authentication authentication,
            HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.ORDER_FULFILLMENT_PERMISSION,
                "ORDER_BATCH_SHIP_TEMPLATE", "ORDER", null, request, "includePending=" + includePending);
        int maxTemplateRows = 200;
        List<Order> pendingOrders = includePending
                ? orderService.searchAdminOrders("PENDING_SHIPMENT", null, null, 1, maxTemplateRows)
                : List.of();
        List<Order> rowsToWrite = pendingOrders == null
                ? List.of()
                : pendingOrders.stream()
                        .filter(Objects::nonNull)
                        .limit(maxTemplateRows)
                        .collect(Collectors.toList());
        boolean usingSampleRow = rowsToWrite.isEmpty();
        int rowCount = usingSampleRow ? 1 : rowsToWrite.size();

        StringBuilder csv = new StringBuilder(256 + rowCount * 48);
        csv.append('\uFEFF');
        csv.append(CsvUtils.row(Arrays.asList("orderNo", "trackingNumber", "carrierCode"))).append("\r\n");
        if (usingSampleRow) {
            csv.append(CsvUtils.row(Arrays.asList("ORD-20260101-0001", "TRK123456789", "DHL"))).append("\r\n");
        } else {
            for (Order order : rowsToWrite) {
                csv.append(CsvUtils.row(Arrays.asList(
                        order.getOrderNo() == null ? "" : order.getOrderNo(),
                        order.getTrackingNumber() == null ? "" : order.getTrackingNumber(),
                        order.getTrackingCarrierCode() == null ? "" : order.getTrackingCarrierCode()
                ))).append("\r\n");
            }
        }

        auditLogService.record(
                "ORDER_BATCH_SHIP_TEMPLATE",
                "SUCCESS",
                authentication,
                "ORDER",
                null,
                request,
                "Batch ship CSV template downloaded",
                "includePending=" + includePending + ",rowCount=" + rowCount + ",sample=" + usingSampleRow);

        String filename = (includePending && !usingSampleRow)
                ? "batch-ship-pending-orders.csv"
                : "batch-ship-template.csv";
        byte[] payload = csv.toString().getBytes(StandardCharsets.UTF_8);
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + filename + "\"")
                .header(HttpHeaders.CACHE_CONTROL, "no-store")
                .header("X-Template-Row-Count", String.valueOf(rowCount))
                .header("X-Template-Sample", String.valueOf(usingSampleRow))
                .contentType(MediaType.parseMediaType("text/csv;charset=UTF-8"))
                .body(payload);
    }

    @PostMapping(value = "/orders/batch-ship/csv", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<?> batchShipOrdersFromCsv(
            @RequestParam(value = "file", required = false) MultipartFile file,
            @RequestParam(value = "preview", defaultValue = "false") boolean preview,
            Authentication authentication,
            HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.ORDER_FULFILLMENT_PERMISSION,
                "ORDER_BATCH_SHIP_CSV", "ORDER", null, request, "preview=" + preview);
        if (file == null || file.isEmpty()) {
            auditLogService.record("ORDER_BATCH_SHIP_CSV", "FAILURE", authentication, "ORDER", null, request,
                    "CSV file is required", "preview=" + preview);
            return ResponseEntity.badRequest().body(Map.of("error", "CSV file is required"));
        }
        long maxBytes = Math.max(1024L, runtimeConfig == null
                ? 2L * 1024L * 1024L
                : runtimeConfig.getLong("admin.orders.batch-ship-csv-max-bytes", 2L * 1024L * 1024L));
        if (file.getSize() > maxBytes) {
            auditLogService.record("ORDER_BATCH_SHIP_CSV", "FAILURE", authentication, "ORDER", null, request,
                    "CSV file exceeds maximum size", "preview=" + preview + ",size=" + file.getSize() + ",max=" + maxBytes);
            return ResponseEntity.badRequest().body(Map.of("error", "CSV file exceeds maximum allowed size"));
        }
        String actorUsername = authentication == null ? null : authentication.getName();
        try (InputStream inputStream = file.getInputStream()) {
            Map<String, Object> result = orderService.batchShipFromCsv(inputStream, preview, actorUsername);
            long totalRows = result != null && result.get("totalRows") instanceof Number
                    ? ((Number) result.get("totalRows")).longValue() : 0L;
            long shipped = result != null && result.get("shipped") instanceof Number
                    ? ((Number) result.get("shipped")).longValue() : 0L;
            long failed = result != null && result.get("failed") instanceof Number
                    ? ((Number) result.get("failed")).longValue() : 0L;
            auditLogService.record(
                    "ORDER_BATCH_SHIP_CSV",
                    failed == 0 ? "SUCCESS" : "FAILURE",
                    authentication,
                    "ORDER",
                    null,
                    request,
                    preview ? "Batch ship CSV preview completed" : "Batch ship CSV completed",
                    "preview=" + preview + ",totalRows=" + totalRows + ",shipped=" + shipped + ",failed=" + failed);
            return ResponseEntity.ok(result);
        } catch (IllegalArgumentException | IllegalStateException e) {
            String message = e.getMessage() == null || e.getMessage().isBlank() ? "Invalid CSV payload" : e.getMessage();
            auditLogService.record("ORDER_BATCH_SHIP_CSV", "FAILURE", authentication, "ORDER", null, request,
                    message, "preview=" + preview);
            return ResponseEntity.badRequest().body(Map.of("error", message));
        } catch (IOException e) {
            log.warn("Failed to read batch ship CSV upload", e);
            auditLogService.record("ORDER_BATCH_SHIP_CSV", "FAILURE", authentication, "ORDER", null, request,
                    "Failed to read CSV file", "preview=" + preview);
            return ResponseEntity.badRequest().body(Map.of("error", "Failed to read CSV file"));
        }
    }

    // ==================== Logistics Carrier Management ====================

    @GetMapping("/logistics-carriers")
    public ResponseEntity<List<LogisticsCarrier>> getLogisticsCarriers(@RequestParam(defaultValue = "false") boolean activeOnly,
                                                                       @RequestParam(required = false) Integer limit) {
        int safeLimit = resolveAdminListLimit("admin.logistics-carriers.list-max-rows", limit, 500);
        return limitedAdminListResponse(logisticsCarrierService.findAll(activeOnly, safeLimit + 1), safeLimit);
    }

    @PostMapping("/logistics-carriers")
    public ResponseEntity<?> createLogisticsCarrier(@Valid @RequestBody(required = false) LogisticsCarrier carrier,
                                                    Authentication authentication,
                                                    HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.LOGISTICS_CARRIERS_WRITE_PERMISSION,
                "LOGISTICS_CARRIER_CREATE", "LOGISTICS_CARRIER", null, request, logisticsCarrierAuditMetadata(carrier),
                "Missing admin action permission");
        if (carrier == null) {
            auditLogService.record("LOGISTICS_CARRIER_CREATE", "FAILURE", authentication, "LOGISTICS_CARRIER", null, request,
                    "Logistics carrier payload is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "Logistics carrier payload is required"));
        }
        try {
            carrier.setId(null);
            LogisticsCarrier savedCarrier = logisticsCarrierService.save(carrier);
            auditLogService.record("LOGISTICS_CARRIER_CREATE", "SUCCESS", authentication, "LOGISTICS_CARRIER", savedCarrier.getId(), request,
                    "Logistics carrier created", logisticsCarrierAuditMetadata(savedCarrier));
            return ResponseEntity.ok(savedCarrier);
        } catch (IllegalArgumentException e) {
            auditLogService.record("LOGISTICS_CARRIER_CREATE", "FAILURE", authentication, "LOGISTICS_CARRIER", null, request,
                    e.getMessage(), logisticsCarrierAuditMetadata(carrier));
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PutMapping("/logistics-carriers/{id}")
    public ResponseEntity<?> updateLogisticsCarrier(@PathVariable Long id,
                                                    @Valid @RequestBody(required = false) LogisticsCarrier carrier,
                                                    Authentication authentication,
                                                    HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.LOGISTICS_CARRIERS_WRITE_PERMISSION,
                "LOGISTICS_CARRIER_UPDATE", "LOGISTICS_CARRIER", id, request, logisticsCarrierAuditMetadata(carrier),
                "Missing admin action permission");
        if (carrier == null) {
            auditLogService.record("LOGISTICS_CARRIER_UPDATE", "FAILURE", authentication, "LOGISTICS_CARRIER", id, request,
                    "Logistics carrier payload is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "Logistics carrier payload is required"));
        }
        try {
            if (logisticsCarrierService.findById(id).isEmpty()) {
                auditLogService.record("LOGISTICS_CARRIER_UPDATE", "FAILURE", authentication, "LOGISTICS_CARRIER", id, request,
                        "Logistics carrier not found", logisticsCarrierAuditMetadata(carrier));
                return ResponseEntity.notFound().build();
            }
            carrier.setId(id);
            LogisticsCarrier savedCarrier = logisticsCarrierService.save(carrier);
            auditLogService.record("LOGISTICS_CARRIER_UPDATE", "SUCCESS", authentication, "LOGISTICS_CARRIER", id, request,
                    "Logistics carrier updated", logisticsCarrierAuditMetadata(savedCarrier));
            return ResponseEntity.ok(savedCarrier);
        } catch (IllegalArgumentException e) {
            auditLogService.record("LOGISTICS_CARRIER_UPDATE", "FAILURE", authentication, "LOGISTICS_CARRIER", id, request,
                    e.getMessage(), logisticsCarrierAuditMetadata(carrier));
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PutMapping("/logistics-carriers/{id}/status")
    public ResponseEntity<?> updateLogisticsCarrierStatus(@PathVariable Long id,
                                                          @RequestBody(required = false) Map<String, String> body,
                                                          Authentication authentication,
                                                          HttpServletRequest request) {
        String rawStatus = body == null ? null : body.get("status");
        requireAdminActionPermission(authentication, AdminRoleService.LOGISTICS_CARRIERS_WRITE_PERMISSION,
                "LOGISTICS_CARRIER_STATUS_UPDATE", "LOGISTICS_CARRIER", id, request, "status=" + rawStatus,
                "Missing admin action permission");
        if (body == null || rawStatus == null || rawStatus.isBlank()) {
            auditLogService.record("LOGISTICS_CARRIER_STATUS_UPDATE", "FAILURE", authentication, "LOGISTICS_CARRIER", id, request,
                    "Carrier status is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "Carrier status must be ACTIVE or INACTIVE"));
        }
        try {
            LogisticsCarrier saved = logisticsCarrierService.updateStatus(id, rawStatus);
            auditLogService.record("LOGISTICS_CARRIER_STATUS_UPDATE", "SUCCESS", authentication, "LOGISTICS_CARRIER", id, request,
                    "Logistics carrier status updated", logisticsCarrierAuditMetadata(saved));
            return ResponseEntity.ok(saved);
        } catch (ResponseStatusException e) {
            auditLogService.record("LOGISTICS_CARRIER_STATUS_UPDATE", "FAILURE", authentication, "LOGISTICS_CARRIER", id, request,
                    e.getReason(), "status=" + rawStatus);
            return ResponseEntity.status(e.getStatus()).body(Map.of("error", e.getReason() != null ? e.getReason() : "Logistics carrier not found"));
        } catch (IllegalArgumentException e) {
            auditLogService.record("LOGISTICS_CARRIER_STATUS_UPDATE", "FAILURE", authentication, "LOGISTICS_CARRIER", id, request,
                    e.getMessage(), "status=" + rawStatus);
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @DeleteMapping("/logistics-carriers/{id}")
    public ResponseEntity<?> deleteLogisticsCarrier(@PathVariable Long id,
                                                    Authentication authentication,
                                                    HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.LOGISTICS_CARRIERS_DELETE_PERMISSION,
                "LOGISTICS_CARRIER_DELETE", "LOGISTICS_CARRIER", id, request, null,
                "Missing admin action permission");
        LogisticsCarrier carrier = logisticsCarrierService.findById(id).orElse(null);
        if (carrier == null) {
            auditLogService.record("LOGISTICS_CARRIER_DELETE", "FAILURE", authentication, "LOGISTICS_CARRIER", id, request,
                    "Logistics carrier not found", null);
            return ResponseEntity.notFound().build();
        }
        logisticsCarrierService.deleteById(id);
        auditLogService.record("LOGISTICS_CARRIER_DELETE", "SUCCESS", authentication, "LOGISTICS_CARRIER", id, request,
                "Logistics carrier deleted", logisticsCarrierAuditMetadata(carrier));
        return ResponseEntity.ok().build();
    }

    @PutMapping("/products/{id}/status")
    public ResponseEntity<?> updateProductStatus(@PathVariable Long id,
                                                 @RequestBody(required = false) Map<String, String> body,
                                                 Authentication authentication,
                                                 HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.PRODUCTS_STATUS_PERMISSION,
                "PRODUCT_STATUS_UPDATE", "PRODUCT", id, request,
                body == null ? null : "status=" + body.get("status"),
                "Missing admin action permission");
        if (body == null) {
            auditLogService.record("PRODUCT_STATUS_UPDATE", "FAILURE", authentication, "PRODUCT", id, request,
                    "Product status payload is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "status must be one of " + ProductStatusUtils.PRODUCT_STATUSES));
        }
        String status = normalizeProductStatus(body.get("status"));
        if (status == null) {
            auditLogService.record("PRODUCT_STATUS_UPDATE", "FAILURE", authentication, "PRODUCT", id, request,
                    "Invalid product status", "status=" + body.get("status"));
            return ResponseEntity.badRequest().body(Map.of("error", "status must be one of " + ProductStatusUtils.PRODUCT_STATUSES));
        }
        int updated = productService.updateStatusByIds(List.of(id), status);
        if (updated <= 0) {
            auditLogService.record("PRODUCT_STATUS_UPDATE", "FAILURE", authentication, "PRODUCT", id, request,
                    "Product not found", "to=" + status);
            return ResponseEntity.notFound().build();
        }
        auditLogService.record("PRODUCT_STATUS_UPDATE", "SUCCESS", authentication, "PRODUCT", id, request,
                "Product status updated", "to=" + status);
        return ResponseEntity.ok(Map.of("message", "status updated", "status", status));
    }

    @PostMapping("/products/batch-status")
    public ResponseEntity<?> batchUpdateProductStatus(@RequestBody(required = false) Map<String, Object> body,
                                                      Authentication authentication,
                                                      HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.PRODUCTS_STATUS_PERMISSION,
                "PRODUCT_BATCH_STATUS_UPDATE", "PRODUCT", null, request,
                body == null ? null : "status=" + body.get("status"),
                "Missing admin action permission");
        if (body == null) {
            auditLogService.record("PRODUCT_BATCH_STATUS_UPDATE", "FAILURE", authentication, "PRODUCT", null, request,
                    "Product batch status payload is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "productIds and status are required"));
        }
        Object idsValue = body.get("productIds");
        String status = normalizeProductStatus(body.get("status") == null ? null : String.valueOf(body.get("status")));
        if (!(idsValue instanceof List<?>) || status == null) {
            auditLogService.record("PRODUCT_BATCH_STATUS_UPDATE", "FAILURE", authentication, "PRODUCT", null, request,
                    "Invalid product batch status payload", "status=" + body.get("status"));
            return ResponseEntity.badRequest().body(Map.of("error", "productIds and status are required"));
        }

        List<?> rawIds = (List<?>) idsValue;
        int maxBatchSize = resolveAdminBatchLimit("admin.products.batch-status-max-size", 100);
        if (rawIds.size() > maxBatchSize) {
            auditLogService.record("PRODUCT_BATCH_STATUS_UPDATE", "FAILURE", authentication, "PRODUCT", null, request,
                    "too many productIds", "requested=" + rawIds.size() + ",max=" + maxBatchSize + ",status=" + status);
            return ResponseEntity.badRequest().body(Map.of(
                    "error", "too many productIds",
                    "max", maxBatchSize));
        }

        int failed = 0;
        List<Long> productIds = new ArrayList<>();
        for (Object idValue : rawIds) {
            try {
                Long id = parseBatchId(idValue);
                if (id == null || id <= 0 || productIds.contains(id)) {
                    failed++;
                } else {
                    productIds.add(id);
                }
            } catch (Exception e) {
                failed++;
            }
        }
        int success = productIds.isEmpty() ? 0 : productService.updateStatusByIds(productIds, status);
        failed += Math.max(0, productIds.size() - success);
        auditLogService.record("PRODUCT_BATCH_STATUS_UPDATE", failed == 0 ? "SUCCESS" : "FAILURE", authentication, "PRODUCT", null, request,
                "Product batch status updated",
                "status=" + status + ",requested=" + rawIds.size() + ",max=" + maxBatchSize
                        + ",success=" + success + ",failed=" + failed);
        return ResponseEntity.ok(Map.of(
                "success", success,
                "failed", failed,
                "requested", rawIds.size(),
                "max", maxBatchSize));
    }

    @PutMapping("/products/{id}/featured")
    public ResponseEntity<?> adjustProductFeatured(@PathVariable Long id,
                                                   @RequestBody(required = false) Map<String, Object> body,
                                                   Authentication authentication,
                                                   HttpServletRequest request) {
        Object rawFeatured = body == null ? null : (body.containsKey("featured") ? body.get("featured") : body.get("isFeatured"));
        String metadata = "featured=" + rawFeatured;
        requireAdminActionPermission(authentication, AdminRoleService.PRODUCTS_WRITE_PERMISSION,
                "PRODUCT_FEATURED_UPDATE", "PRODUCT", id, request, metadata,
                "Missing admin action permission");
        if (id == null || id <= 0) {
            auditLogService.record("PRODUCT_FEATURED_UPDATE", "FAILURE", authentication, "PRODUCT", id, request,
                    "Product ID must be positive", metadata);
            return ResponseEntity.badRequest().body(Map.of("error", "Product ID must be positive"));
        }
        if (rawFeatured == null) {
            auditLogService.record("PRODUCT_FEATURED_UPDATE", "FAILURE", authentication, "PRODUCT", id, request,
                    "featured flag is required", metadata);
            return ResponseEntity.badRequest().body(Map.of("error", "featured flag is required"));
        }
        Boolean targetFeatured;
        if (rawFeatured instanceof Boolean) {
            targetFeatured = (Boolean) rawFeatured;
        } else {
            String text = String.valueOf(rawFeatured).trim();
            if ("true".equalsIgnoreCase(text)) {
                targetFeatured = Boolean.TRUE;
            } else if ("false".equalsIgnoreCase(text)) {
                targetFeatured = Boolean.FALSE;
            } else {
                auditLogService.record("PRODUCT_FEATURED_UPDATE", "FAILURE", authentication, "PRODUCT", id, request,
                        "featured must be true or false", metadata);
                return ResponseEntity.badRequest().body(Map.of("error", "featured must be true or false"));
            }
        }
        if (productService.findById(id).isEmpty()) {
            auditLogService.record("PRODUCT_FEATURED_UPDATE", "FAILURE", authentication, "PRODUCT", id, request,
                    "Product not found", metadata);
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", "Product not found"));
        }
        try {
            Map<String, Object> result = productService.batchUpdateProducts(
                    List.of(id), "SET_FEATURED", targetFeatured, 1);
            Product updated = productService.findById(id).orElse(null);
            boolean effectiveFeatured = updated != null
                    ? Boolean.TRUE.equals(updated.getIsFeatured())
                    : Boolean.TRUE.equals(targetFeatured);
            auditLogService.record("PRODUCT_FEATURED_UPDATE", "SUCCESS", authentication, "PRODUCT", id, request,
                    "Product featured status updated",
                    "requested=" + targetFeatured + ",effective=" + effectiveFeatured
                            + ",updated=" + result.get("updatedCount"));
            Map<String, Object> payload = new java.util.LinkedHashMap<>();
            payload.put("id", id);
            payload.put("featured", effectiveFeatured);
            payload.put("product", updated);
            return ResponseEntity.ok(payload);
        } catch (IllegalArgumentException | IllegalStateException e) {
            auditLogService.record("PRODUCT_FEATURED_UPDATE", "FAILURE", authentication, "PRODUCT", id, request,
                    e.getMessage(), metadata);
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PutMapping("/products/{id}/stock")
    public ResponseEntity<?> adjustProductStock(@PathVariable Long id,
                                                @Valid @RequestBody(required = false) AdminProductStockUpdateRequest body,
                                                Authentication authentication,
                                                HttpServletRequest request) {
        String rawMode = body == null ? null : body.getMode();
        Integer amount = body == null ? null : body.getAmount();
        String requestMetadata = "mode=" + normalizeAdminFilter(rawMode, 20) + ",amount=" + amount;
        requireAdminActionPermission(authentication, AdminRoleService.PRODUCTS_WRITE_PERMISSION,
                "PRODUCT_STOCK_UPDATE", "PRODUCT", id, request,
                requestMetadata,
                "Missing admin action permission");
        if (id == null || id <= 0) {
            auditLogService.record("PRODUCT_STOCK_UPDATE", "FAILURE", authentication, "PRODUCT", id, request,
                    "Product ID must be positive", requestMetadata);
            return ResponseEntity.badRequest().body(Map.of("error", "Product ID must be positive"));
        }
        if (body == null) {
            auditLogService.record("PRODUCT_STOCK_UPDATE", "FAILURE", authentication, "PRODUCT", id, request,
                    "Product stock payload is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "Product stock payload is required"));
        }
        String normalizedMode = normalizeBatchStockMode(rawMode);
        if (normalizedMode == null) {
            auditLogService.record("PRODUCT_STOCK_UPDATE", "FAILURE", authentication, "PRODUCT", id, request,
                    "Invalid stock mode", requestMetadata);
            return ResponseEntity.badRequest().body(Map.of("error", "mode must be one of SET, INCREASE, DECREASE"));
        }
        if (amount == null || amount < 0 || amount > AdminProductBatchStockRequest.MAX_AMOUNT) {
            auditLogService.record("PRODUCT_STOCK_UPDATE", "FAILURE", authentication, "PRODUCT", id, request,
                    "Invalid stock amount", requestMetadata);
            return ResponseEntity.badRequest().body(Map.of(
                    "error", "amount must be between 0 and " + AdminProductBatchStockRequest.MAX_AMOUNT));
        }
        if (productService.findById(id).isEmpty()) {
            auditLogService.record("PRODUCT_STOCK_UPDATE", "FAILURE", authentication, "PRODUCT", id, request,
                    "Product not found", requestMetadata);
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", "Product not found"));
        }
        try {
            AdminProductBatchStockResponse result = productService.batchAdjustStock(
                    List.of(id), normalizedMode, amount, 1);
            if (result.getFailed() > 0 || result.getSuccess() <= 0) {
                auditLogService.record("PRODUCT_STOCK_UPDATE", "FAILURE", authentication, "PRODUCT", id, request,
                        "Product stock update failed", requestMetadata);
                return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", "Product not found"));
            }
            Product updated = productService.findById(id).orElse(null);
            auditLogService.record("PRODUCT_STOCK_UPDATE", "SUCCESS", authentication, "PRODUCT", id, request,
                    "Product stock updated",
                    "mode=" + normalizedMode
                            + ",amount=" + amount
                            + ",stock=" + (updated == null ? null : updated.getStock()));
            Map<String, Object> payload = new java.util.LinkedHashMap<>();
            payload.put("id", id);
            payload.put("mode", normalizedMode);
            payload.put("amount", amount);
            payload.put("stock", updated == null ? null : updated.getStock());
            payload.put("status", updated == null ? null : updated.getStatus());
            payload.put("product", updated);
            return ResponseEntity.ok(payload);
        } catch (IllegalArgumentException | IllegalStateException e) {
            auditLogService.record("PRODUCT_STOCK_UPDATE", "FAILURE", authentication, "PRODUCT", id, request,
                    e.getMessage(), requestMetadata);
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/products/batch-stock")
    public ResponseEntity<?> batchAdjustProductStock(@Valid @RequestBody(required = false) AdminProductBatchStockRequest body,
                                                     Authentication authentication,
                                                     HttpServletRequest request) {
        String rawMode = body == null ? null : body.getMode();
        Integer amount = body == null ? null : body.getAmount();
        int rawRequested = body == null || body.getProductIds() == null ? 0 : body.getProductIds().size();
        String requestMetadata = "mode=" + normalizeAdminFilter(rawMode, 20)
                + ",amount=" + amount
                + ",requested=" + rawRequested;
        requireAdminActionPermission(authentication, AdminRoleService.PRODUCTS_WRITE_PERMISSION,
                "PRODUCT_BATCH_STOCK_UPDATE", "PRODUCT", null, request,
                requestMetadata,
                "Missing admin action permission");
        if (body == null) {
            auditLogService.record("PRODUCT_BATCH_STOCK_UPDATE", "FAILURE", authentication, "PRODUCT", null, request,
                    "Product batch stock payload is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "Product batch stock payload is required"));
        }
        int maxBatchSize = resolveAdminBatchLimit("admin.products.batch-stock-max-size", AdminProductBatchStockRequest.MAX_BATCH_SIZE);
        List<Long> rawIds = body.getProductIds();
        if (rawIds == null || rawIds.isEmpty()) {
            auditLogService.record("PRODUCT_BATCH_STOCK_UPDATE", "FAILURE", authentication, "PRODUCT", null, request,
                    "productIds must not be empty", requestMetadata);
            return ResponseEntity.badRequest().body(Map.of("error", "productIds must not be empty"));
        }
        if (rawIds.size() > maxBatchSize) {
            auditLogService.record("PRODUCT_BATCH_STOCK_UPDATE", "FAILURE", authentication, "PRODUCT", null, request,
                    "too many productIds", requestMetadata + ",max=" + maxBatchSize);
            return ResponseEntity.badRequest().body(Map.of(
                    "error", "too many productIds",
                    "max", maxBatchSize));
        }
        for (Long id : rawIds) {
            if (id == null || id <= 0) {
                auditLogService.record("PRODUCT_BATCH_STOCK_UPDATE", "FAILURE", authentication, "PRODUCT", null, request,
                        "productIds must contain positive IDs", requestMetadata);
                return ResponseEntity.badRequest().body(Map.of("error", "productIds must contain positive IDs"));
            }
        }
        String normalizedMode = normalizeBatchStockMode(rawMode);
        if (normalizedMode == null) {
            auditLogService.record("PRODUCT_BATCH_STOCK_UPDATE", "FAILURE", authentication, "PRODUCT", null, request,
                    "Invalid batch stock mode", requestMetadata);
            return ResponseEntity.badRequest().body(Map.of("error", "mode must be one of SET, INCREASE, DECREASE"));
        }
        if (amount == null || amount < 0 || amount > AdminProductBatchStockRequest.MAX_AMOUNT) {
            auditLogService.record("PRODUCT_BATCH_STOCK_UPDATE", "FAILURE", authentication, "PRODUCT", null, request,
                    "Invalid batch stock amount", requestMetadata);
            return ResponseEntity.badRequest().body(Map.of(
                    "error", "amount must be between 0 and " + AdminProductBatchStockRequest.MAX_AMOUNT));
        }
        try {
            AdminProductBatchStockResponse response = productService.batchAdjustStock(
                    rawIds, normalizedMode, amount, maxBatchSize);
            auditLogService.record("PRODUCT_BATCH_STOCK_UPDATE",
                    response.getFailed() == 0 ? "SUCCESS" : "FAILURE",
                    authentication, "PRODUCT", null, request,
                    "Product batch stock updated",
                    "mode=" + normalizedMode
                            + ",amount=" + amount
                            + ",requested=" + response.getRequested()
                            + ",max=" + response.getMax()
                            + ",success=" + response.getSuccess()
                            + ",failed=" + response.getFailed());
            return ResponseEntity.ok(response);
        } catch (IllegalArgumentException e) {
            auditLogService.record("PRODUCT_BATCH_STOCK_UPDATE", "FAILURE", authentication, "PRODUCT", null, request,
                    e.getMessage(), requestMetadata);
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/products/batch-update")
    public ResponseEntity<?> batchUpdateProducts(@RequestBody(required = false) Map<String, Object> body,
                                                 Authentication authentication,
                                                 HttpServletRequest request) {
        String rawMode = body == null || body.get("mode") == null ? null : String.valueOf(body.get("mode"));
        Object rawIdsObj = body == null ? null : body.get("productIds");
        int rawRequested = rawIdsObj instanceof List<?> ? ((List<?>) rawIdsObj).size() : 0;
        String requestMetadata = "mode=" + normalizeAdminFilter(rawMode, 32) + ",requested=" + rawRequested;
        requireAdminActionPermission(authentication, AdminRoleService.PRODUCTS_WRITE_PERMISSION,
                "PRODUCT_BATCH_UPDATE", "PRODUCT", null, request,
                requestMetadata,
                "Missing admin action permission");
        if (body == null) {
            auditLogService.record("PRODUCT_BATCH_UPDATE", "FAILURE", authentication, "PRODUCT", null, request,
                    "Product batch update payload is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "Product batch update payload is required"));
        }
        int maxBatchSize = resolveAdminBatchLimit("admin.products.batch-update-max-size", 100);
        if (!(rawIdsObj instanceof List<?>)) {
            auditLogService.record("PRODUCT_BATCH_UPDATE", "FAILURE", authentication, "PRODUCT", null, request,
                    "productIds must not be empty", requestMetadata);
            return ResponseEntity.badRequest().body(Map.of("error", "productIds must not be empty"));
        }
        List<?> rawIds = (List<?>) rawIdsObj;
        if (rawIds.isEmpty()) {
            auditLogService.record("PRODUCT_BATCH_UPDATE", "FAILURE", authentication, "PRODUCT", null, request,
                    "productIds must not be empty", requestMetadata);
            return ResponseEntity.badRequest().body(Map.of("error", "productIds must not be empty"));
        }
        if (rawIds.size() > maxBatchSize) {
            auditLogService.record("PRODUCT_BATCH_UPDATE", "FAILURE", authentication, "PRODUCT", null, request,
                    "too many productIds", requestMetadata + ",max=" + maxBatchSize);
            return ResponseEntity.badRequest().body(Map.of(
                    "error", "too many productIds",
                    "max", maxBatchSize));
        }
        List<Long> productIds = new ArrayList<>(rawIds.size());
        for (Object idValue : rawIds) {
            Long parsedId = null;
            try {
                parsedId = parseBatchId(idValue);
            } catch (Exception ex) {
                log.debug("Invalid productId in batch-update payload: {}", idValue, ex);
            }
            if (parsedId == null || parsedId <= 0) {
                auditLogService.record("PRODUCT_BATCH_UPDATE", "FAILURE", authentication, "PRODUCT", null, request,
                        "productIds must contain positive IDs", requestMetadata);
                return ResponseEntity.badRequest().body(Map.of("error", "productIds must contain positive IDs"));
            }
            productIds.add(parsedId);
        }
        String normalizedMode = rawMode == null ? null : rawMode.trim().toUpperCase(java.util.Locale.ROOT);
        Object resolvedValue = resolveBatchUpdateValue(body, normalizedMode);
        try {
            Map<String, Object> response = productService.batchUpdateProducts(
                    productIds, normalizedMode, resolvedValue, maxBatchSize);
            auditLogService.record("PRODUCT_BATCH_UPDATE", "SUCCESS", authentication, "PRODUCT", null, request,
                    "Product batch update completed",
                    "mode=" + response.get("mode")
                            + ",requested=" + response.get("requestedCount")
                            + ",updated=" + response.get("updatedCount")
                            + ",max=" + maxBatchSize);
            return ResponseEntity.ok(response);
        } catch (IllegalArgumentException ex) {
            auditLogService.record("PRODUCT_BATCH_UPDATE", "FAILURE", authentication, "PRODUCT", null, request,
                    ex.getMessage(), requestMetadata);
            return ResponseEntity.badRequest().body(Map.of("error", ex.getMessage()));
        }
    }

    @GetMapping("/products/{id}/stock-ledger")
    public ResponseEntity<?> getProductStockLedger(@PathVariable Long id,
                                                   @RequestParam(required = false, defaultValue = "0") int page,
                                                   @RequestParam(required = false, defaultValue = "20") int size,
                                                   Authentication authentication,
                                                   HttpServletRequest request) {
        requireAdminActionPermission(authentication,
                AdminRoleService.PRODUCTS_PAGE_PERMISSION,
                "PRODUCT_STOCK_LEDGER_VIEW", "PRODUCT", id, request, null,
                "Missing admin products permission");
        if (id == null || id <= 0) {
            return ResponseEntity.badRequest().body(Map.of("error", "Invalid product ID"));
        }
        if (productService.findById(id).isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        if (inventoryStockLedgerService == null) {
            Map<String, Object> empty = new LinkedHashMap<>();
            empty.put("items", List.of());
            empty.put("page", Math.max(0, page));
            empty.put("size", Math.max(1, Math.min(size, 100)));
            empty.put("total", 0L);
            empty.put("totalPages", 0);
            return ResponseEntity.ok(empty);
        }
        return ResponseEntity.ok(inventoryStockLedgerService.getProductLedgerPage(id, page, size));
    }

    @GetMapping("/inventory/ledger")
    public ResponseEntity<Map<String, Object>> getInventoryStockLedger(
            @RequestParam(required = false) String eventType,
            @RequestParam(required = false) Long productId,
            @RequestParam(required = false) String startAt,
            @RequestParam(required = false) String endAt,
            @RequestParam(required = false, defaultValue = "0") int page,
            @RequestParam(required = false, defaultValue = "20") int size,
            Authentication authentication,
            HttpServletRequest request) {
        String safeEventType = normalizeAdminFilter(eventType, 40);
        String metadata = inventoryLedgerMetadata(safeEventType, productId, startAt, endAt);
        requireAdminActionPermission(authentication,
                AdminRoleService.PRODUCTS_PAGE_PERMISSION,
                "INVENTORY_LEDGER_VIEW", "INVENTORY", productId, request, metadata,
                "Missing admin products permission");
        if (productId != null && productId <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "productId must be greater than 0");
        }
        LocalDateTime parsedStartAt = parseLedgerDateTime(startAt, false, "startAt");
        LocalDateTime parsedEndAt = parseLedgerDateTime(endAt, true, "endAt");
        if (parsedStartAt != null && parsedEndAt != null && parsedStartAt.isAfter(parsedEndAt)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "startAt must not be after endAt");
        }
        int safePage = Math.max(0, page);
        int safeSize = Math.max(1, Math.min(size <= 0 ? 20 : size, 100));
        if (inventoryStockLedgerService == null) {
            Map<String, Object> empty = new LinkedHashMap<>();
            empty.put("items", List.of());
            empty.put("total", 0L);
            empty.put("page", safePage);
            empty.put("size", safeSize);
            empty.put("totalPages", 0);
            return ResponseEntity.ok(empty);
        }
        return ResponseEntity.ok(inventoryStockLedgerService.searchLedgerPage(
                safeEventType, productId, parsedStartAt, parsedEndAt, safePage, safeSize));
    }

    @GetMapping("/inventory/ledger/export")
    public ResponseEntity<StreamingResponseBody> exportInventoryStockLedger(
            @RequestParam(required = false) String eventType,
            @RequestParam(required = false) Long productId,
            @RequestParam(required = false) String startAt,
            @RequestParam(required = false) String endAt,
            Authentication authentication,
            HttpServletRequest request) {
        String safeEventType = normalizeAdminFilter(eventType, 40);
        String metadata = inventoryLedgerMetadata(safeEventType, productId, startAt, endAt);
        requireAdminActionPermission(authentication,
                AdminRoleService.PRODUCTS_PAGE_PERMISSION,
                "INVENTORY_LEDGER_EXPORT", "INVENTORY", productId, request, metadata,
                "Missing admin products permission");
        try {
            if (productId != null && productId <= 0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "productId must be greater than 0");
            }
            LocalDateTime parsedStartAt = parseLedgerDateTime(startAt, false, "startAt");
            LocalDateTime parsedEndAt = parseLedgerDateTime(endAt, true, "endAt");
            if (parsedStartAt != null && parsedEndAt != null && parsedStartAt.isAfter(parsedEndAt)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "startAt must not be after endAt");
            }
            int configuredLimit = runtimeConfig == null
                    ? INVENTORY_LEDGER_EXPORT_MAX_ROWS
                    : runtimeConfig.getInt("admin.inventory.ledger-export-max-rows", INVENTORY_LEDGER_EXPORT_MAX_ROWS);
            int exportLimit = configuredLimit <= 0
                    ? INVENTORY_LEDGER_EXPORT_MAX_ROWS
                    : Math.min(configuredLimit, INVENTORY_LEDGER_EXPORT_MAX_ROWS);
            int batchSize = Math.min(CSV_EXPORT_BATCH_SIZE, exportLimit);

            Page<InventoryStockLedger> firstPage = inventoryStockLedgerService == null
                    ? Page.empty()
                    : inventoryStockLedgerService.queryLedgerExportPage(
                            safeEventType, productId, parsedStartAt, parsedEndAt, 0, batchSize);
            long total = firstPage == null ? 0L : firstPage.getTotalElements();
            int expectedReturned = (int) Math.min(Math.max(0L, total), exportLimit);
            boolean truncated = total > expectedReturned;

            auditLogService.record("INVENTORY_LEDGER_EXPORT", "SUCCESS", authentication, "INVENTORY", productId, request,
                    "Inventory stock ledger exported",
                    metadata + ",count=" + expectedReturned + ",total=" + total
                            + ",truncated=" + truncated + ",limit=" + exportLimit);

            final Page<InventoryStockLedger> initialPage = firstPage;
            StreamingResponseBody body = outputStream -> {
                BufferedWriter writer = new BufferedWriter(new OutputStreamWriter(outputStream, StandardCharsets.UTF_8));
                writer.write('\uFEFF');
                writer.write(CsvUtils.row(Arrays.asList(
                        "ID", "CreatedAt", "ProductId", "ProductName", "SKU", "EventType",
                        "Delta", "StockBefore", "StockAfter", "ReferenceType", "ReferenceId",
                        "ActorName", "Reason"
                )));
                writer.write("\r\n");

                int remaining = expectedReturned;
                Page<InventoryStockLedger> currentPage = initialPage;
                for (int pageIndex = 0; remaining > 0; pageIndex++) {
                    if (pageIndex > 0) {
                        currentPage = inventoryStockLedgerService == null
                                ? Page.empty()
                                : inventoryStockLedgerService.queryLedgerExportPage(
                                        safeEventType, productId, parsedStartAt, parsedEndAt, pageIndex, batchSize);
                    }
                    if (currentPage == null || currentPage.isEmpty()) {
                        break;
                    }
                    List<Map<String, Object>> enriched = inventoryStockLedgerService == null
                            ? List.of()
                            : inventoryStockLedgerService.enrichLedgerItems(currentPage.getContent());
                    for (Map<String, Object> item : enriched) {
                        writer.write(CsvUtils.row(Arrays.asList(
                                item.get("id"),
                                item.get("createdAt"),
                                item.get("productId"),
                                item.get("productName"),
                                item.get("sku"),
                                item.get("eventType"),
                                item.get("delta"),
                                item.get("stockBefore"),
                                item.get("stockAfter"),
                                item.get("referenceType"),
                                item.get("referenceId"),
                                item.get("actorName"),
                                item.get("reason")
                        )));
                        writer.write("\r\n");
                        remaining--;
                        if (remaining <= 0) {
                            break;
                        }
                    }
                    writer.flush();
                    if (!currentPage.hasNext()) {
                        break;
                    }
                }
                writer.flush();
            };

            return ResponseEntity.ok()
                    .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"inventory-ledger-export.csv\"")
                    .header("X-Export-Row-Count", String.valueOf(expectedReturned))
                    .header("X-Export-Truncated", String.valueOf(truncated))
                    .header("X-Export-Total", String.valueOf(total))
                    .header("X-Export-Returned", String.valueOf(expectedReturned))
                    .header("X-Export-Limit", String.valueOf(exportLimit))
                    .header(HttpHeaders.ACCESS_CONTROL_EXPOSE_HEADERS,
                            "Content-Disposition,X-Export-Row-Count,X-Export-Truncated,X-Export-Total,X-Export-Returned,X-Export-Limit")
                    .contentType(new MediaType("text", "csv", StandardCharsets.UTF_8))
                    .body(body);
        } catch (RuntimeException e) {
            auditLogService.record("INVENTORY_LEDGER_EXPORT", "FAILURE", authentication, "INVENTORY", productId, request,
                    e.getMessage(), metadata);
            throw e;
        }
    }

    @GetMapping("/inventory/velocity-forecast")
    public ResponseEntity<Map<String, Object>> getInventoryVelocityForecast(
            @RequestParam(required = false) Integer windowDays,
            @RequestParam(required = false) Integer targetCoverDays,
            @RequestParam(required = false, defaultValue = "ALL") String riskTier,
            @RequestParam(required = false) Long categoryId,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false, defaultValue = "0") Integer page,
            @RequestParam(required = false, defaultValue = "20") Integer size,
            Authentication authentication,
            HttpServletRequest request) {
        String safeKeyword = normalizeAdminFilter(keyword, ProductListQueryValidator.MAX_KEYWORD_LENGTH);
        String safeRiskTier = normalizeAdminFilter(riskTier, 40);
        String metadata = inventoryVelocityMetadata(windowDays, targetCoverDays, safeRiskTier, categoryId, safeKeyword);
        requireAdminActionPermission(authentication,
                AdminRoleService.PRODUCTS_PAGE_PERMISSION,
                "INVENTORY_VELOCITY_VIEW", "INVENTORY", categoryId, request, metadata,
                "Missing admin products permission");
        if (categoryId != null && categoryId <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "categoryId must be greater than 0");
        }
        if (keyword != null && keyword.length() > ProductListQueryValidator.MAX_KEYWORD_LENGTH) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "keyword must be " + ProductListQueryValidator.MAX_KEYWORD_LENGTH + " characters or fewer");
        }
        if (adminAnalyticsService == null) {
            int safeWindowDays = windowDays == null
                    ? AdminAnalyticsService.DEFAULT_VELOCITY_WINDOW_DAYS
                    : Math.max(AdminAnalyticsService.MIN_VELOCITY_WINDOW_DAYS,
                            Math.min(windowDays, AdminAnalyticsService.MAX_VELOCITY_WINDOW_DAYS));
            int safeTargetCoverDays = targetCoverDays == null
                    ? AdminAnalyticsService.DEFAULT_TARGET_COVER_DAYS
                    : Math.max(AdminAnalyticsService.MIN_TARGET_COVER_DAYS,
                            Math.min(targetCoverDays, AdminAnalyticsService.MAX_TARGET_COVER_DAYS));
            int safePage = page == null ? 0 : Math.max(0, page);
            int safeSize = size == null
                    ? AdminAnalyticsService.DEFAULT_FORECAST_PAGE_SIZE
                    : Math.max(1, Math.min(size, AdminAnalyticsService.MAX_FORECAST_PAGE_SIZE));
            Map<String, Object> summary = new LinkedHashMap<>();
            summary.put("outOfStockCount", 0L);
            summary.put("criticalCount", 0L);
            summary.put("lowCount", 0L);
            summary.put("healthyCount", 0L);
            summary.put("overstockCount", 0L);
            summary.put("totalRecommendedUnits", 0L);
            summary.put("totalRecommendedCostEstimate", BigDecimal.ZERO.setScale(2));
            Map<String, Object> empty = new LinkedHashMap<>();
            empty.put("windowDays", safeWindowDays);
            empty.put("targetCoverDays", safeTargetCoverDays);
            empty.put("summary", summary);
            empty.put("content", List.of());
            empty.put("totalElements", 0L);
            empty.put("totalPages", 0);
            empty.put("page", safePage);
            empty.put("size", safeSize);
            return ResponseEntity.ok(empty);
        }
        try {
            return ResponseEntity.ok(adminAnalyticsService.getInventoryVelocityForecast(
                    windowDays, targetCoverDays, safeRiskTier, categoryId, safeKeyword, page, size));
        } catch (IllegalArgumentException ex) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, ex.getMessage(), ex);
        }
    }

    @GetMapping("/inventory/velocity-forecast/export")
    public ResponseEntity<StreamingResponseBody> exportInventoryVelocityForecast(
            @RequestParam(required = false) Integer windowDays,
            @RequestParam(required = false) Integer targetCoverDays,
            @RequestParam(required = false, defaultValue = "ALL") String riskTier,
            @RequestParam(required = false) Long categoryId,
            @RequestParam(required = false) String keyword,
            Authentication authentication,
            HttpServletRequest request) {
        String safeKeyword = normalizeAdminFilter(keyword, ProductListQueryValidator.MAX_KEYWORD_LENGTH);
        String safeRiskTier = normalizeAdminFilter(riskTier, 40);
        String metadata = inventoryVelocityMetadata(windowDays, targetCoverDays, safeRiskTier, categoryId, safeKeyword);
        requireAdminActionPermission(authentication,
                AdminRoleService.PRODUCTS_PAGE_PERMISSION,
                "INVENTORY_VELOCITY_EXPORT", "INVENTORY", categoryId, request, metadata,
                "Missing admin products permission");
        try {
            if (categoryId != null && categoryId <= 0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "categoryId must be greater than 0");
            }
            if (keyword != null && keyword.length() > ProductListQueryValidator.MAX_KEYWORD_LENGTH) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "keyword must be " + ProductListQueryValidator.MAX_KEYWORD_LENGTH + " characters or fewer");
            }
            int configuredLimit = runtimeConfig == null
                    ? INVENTORY_VELOCITY_EXPORT_MAX_ROWS
                    : runtimeConfig.getInt("admin.inventory.velocity-export-max-rows", INVENTORY_VELOCITY_EXPORT_MAX_ROWS);
            int exportLimit = configuredLimit <= 0
                    ? INVENTORY_VELOCITY_EXPORT_MAX_ROWS
                    : Math.min(configuredLimit, INVENTORY_VELOCITY_EXPORT_MAX_ROWS);

            AdminAnalyticsService.VelocityForecastExportData exportData;
            if (adminAnalyticsService == null) {
                int safeWindowDays = windowDays == null
                        ? AdminAnalyticsService.DEFAULT_VELOCITY_WINDOW_DAYS
                        : Math.max(AdminAnalyticsService.MIN_VELOCITY_WINDOW_DAYS,
                                Math.min(windowDays, AdminAnalyticsService.MAX_VELOCITY_WINDOW_DAYS));
                int safeTargetCoverDays = targetCoverDays == null
                        ? AdminAnalyticsService.DEFAULT_TARGET_COVER_DAYS
                        : Math.max(AdminAnalyticsService.MIN_TARGET_COVER_DAYS,
                                Math.min(targetCoverDays, AdminAnalyticsService.MAX_TARGET_COVER_DAYS));
                exportData = new AdminAnalyticsService.VelocityForecastExportData(
                        safeWindowDays, safeTargetCoverDays, 0L, 0, exportLimit, false, List.of());
            } else {
                try {
                    exportData = adminAnalyticsService.getInventoryVelocityForecastForExport(
                            windowDays, targetCoverDays, safeRiskTier, categoryId, safeKeyword, exportLimit);
                } catch (IllegalArgumentException ex) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, ex.getMessage(), ex);
                }
            }

            auditLogService.record("INVENTORY_VELOCITY_EXPORT", "SUCCESS", authentication, "INVENTORY", categoryId, request,
                    "Inventory velocity forecast exported",
                    metadata + ",count=" + exportData.getReturned()
                            + ",total=" + exportData.getTotal()
                            + ",truncated=" + exportData.isTruncated()
                            + ",limit=" + exportData.getLimit());

            final AdminAnalyticsService.VelocityForecastExportData snapshot = exportData;
            StreamingResponseBody body = outputStream -> {
                BufferedWriter writer = new BufferedWriter(new OutputStreamWriter(outputStream, StandardCharsets.UTF_8));
                writer.write('\uFEFF');
                writer.write(CsvUtils.row(Arrays.asList(
                        "ProductId", "ProductName", "Brand", "Category", "Price", "Stock", "Status",
                        "WindowDays", "TargetCoverDays", "UnitsSoldWindow", "DailyVelocity",
                        "DaysOfSupply", "ActiveStockAlerts", "RiskTier",
                        "RecommendedReorderQty", "EstimatedRestockValue"
                )));
                writer.write("\r\n");
                for (Map<String, Object> item : snapshot.getRows()) {
                    writer.write(CsvUtils.row(Arrays.asList(
                            item.get("productId"),
                            item.get("productName"),
                            item.get("brand"),
                            item.get("categoryName"),
                            item.get("price"),
                            item.get("stock"),
                            item.get("status"),
                            snapshot.getWindowDays(),
                            snapshot.getTargetCoverDays(),
                            item.get("unitsSoldWindow"),
                            item.get("dailyVelocity"),
                            item.get("daysOfSupply"),
                            item.get("activeStockAlerts"),
                            item.get("riskTier"),
                            item.get("recommendedReorderQty"),
                            item.get("estimatedRestockValue")
                    )));
                    writer.write("\r\n");
                }
                writer.flush();
            };

            return ResponseEntity.ok()
                    .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"inventory-velocity-forecast.csv\"")
                    .header("X-Export-Row-Count", String.valueOf(exportData.getReturned()))
                    .header("X-Export-Truncated", String.valueOf(exportData.isTruncated()))
                    .header("X-Export-Total", String.valueOf(exportData.getTotal()))
                    .header("X-Export-Returned", String.valueOf(exportData.getReturned()))
                    .header("X-Export-Limit", String.valueOf(exportData.getLimit()))
                    .header(HttpHeaders.ACCESS_CONTROL_EXPOSE_HEADERS,
                            "Content-Disposition,X-Export-Row-Count,X-Export-Truncated,X-Export-Total,X-Export-Returned,X-Export-Limit")
                    .contentType(new MediaType("text", "csv", StandardCharsets.UTF_8))
                    .body(body);
        } catch (RuntimeException e) {
            auditLogService.record("INVENTORY_VELOCITY_EXPORT", "FAILURE", authentication, "INVENTORY", categoryId, request,
                    e.getMessage(), metadata);
            throw e;
        }
    }

    private String inventoryVelocityMetadata(Integer windowDays,
                                             Integer targetCoverDays,
                                             String riskTier,
                                             Long categoryId,
                                             String keyword) {
        return "windowDays=" + windowDays
                + ",targetCoverDays=" + targetCoverDays
                + ",riskTier=" + safeAuditFilter(riskTier)
                + ",categoryId=" + categoryId
                + ",keyword=" + safeAuditFilter(keyword);
    }

    private String inventoryLedgerMetadata(String eventType, Long productId, String startAt, String endAt) {
        return "eventType=" + safeAuditFilter(eventType)
                + ",productId=" + productId
                + ",startAt=" + safeAuditFilter(startAt)
                + ",endAt=" + safeAuditFilter(endAt);
    }

    private LocalDateTime parseLedgerDateTime(String value, boolean endOfDay, String paramName) {
        if (value == null || value.trim().isEmpty()) {
            return null;
        }
        String trimmed = value.trim();
        try {
            return LocalDateTime.parse(trimmed);
        } catch (DateTimeParseException ex) {
            log.debug("Inventory ledger filter {} is not ISO local date-time; trying offset format: {}", paramName, ex.getMessage());
        }
        try {
            return OffsetDateTime.parse(trimmed).atZoneSameInstant(ZoneId.systemDefault()).toLocalDateTime();
        } catch (DateTimeParseException ex) {
            log.debug("Inventory ledger filter {} is not ISO offset date-time; trying date-only format: {}", paramName, ex.getMessage());
        }
        try {
            LocalDate date = LocalDate.parse(trimmed);
            return endOfDay ? date.atTime(23, 59, 59, 999_999_000) : date.atStartOfDay();
        } catch (DateTimeParseException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Invalid " + paramName + " timestamp format; expected ISO-8601 date or date-time");
        }
    }

    private Object resolveBatchUpdateValue(Map<String, Object> body, String normalizedMode) {
        if (body == null) {
            return null;
        }
        if (body.containsKey("value")) {
            return body.get("value");
        }
        if ("SET_PRICE".equals(normalizedMode)) {
            return body.get("price");
        }
        if ("PRICE_PERCENT_DELTA".equals(normalizedMode)) {
            return body.containsKey("percentDelta") ? body.get("percentDelta") : body.get("percent");
        }
        if ("SET_ORIGINAL_PRICE".equals(normalizedMode)) {
            return body.get("originalPrice");
        }
        if ("SET_CATEGORY".equals(normalizedMode)) {
            return body.get("categoryId");
        }
        if ("SET_FEATURED".equals(normalizedMode)) {
            return body.containsKey("featured") ? body.get("featured") : body.get("isFeatured");
        }
        if ("SET_STATUS".equals(normalizedMode)) {
            return body.containsKey("status") ? body.get("status") : body.get("value");
        }
        return null;
    }

    private String normalizeBatchStockMode(String mode) {
        if (mode == null) {
            return null;
        }
        String normalized = mode.trim().toUpperCase(java.util.Locale.ROOT);
        if ("SET".equals(normalized) || "INCREASE".equals(normalized) || "DECREASE".equals(normalized)) {
            return normalized;
        }
        return null;
    }

    private String normalizeAdminProductLevel(String level) {
        if (level == null || level.isBlank()) {
            return null;
        }
        String normalized = level.trim().toLowerCase(java.util.Locale.ROOT);
        if ("all".equals(normalized)) {
            return null;
        }
        return normalizeInventoryLevel(normalized);
    }

    private String normalizeInventoryLevel(String level) {
        if (level == null || level.isBlank()) {
            return null;
        }
        String normalized = level.trim().toLowerCase(java.util.Locale.ROOT);
        if ("out".equals(normalized) || "critical".equals(normalized)
                || "low".equals(normalized) || "healthy".equals(normalized)) {
            return normalized;
        }
        return null;
    }

    private String resolveInventoryLevel(int stock) {
        if (stock <= 0) {
            return "out";
        }
        if (stock <= 5) {
            return "critical";
        }
        if (stock < 10) {
            return "low";
        }
        return "healthy";
    }

    private Map<Long, String> resolveInventoryCategoryNames() {
        int safeLimit = resolveAdminListLimit("admin.categories.list-max-rows", null, 500);
        List<Category> categories = categoryService.findAll(safeLimit);
        Map<Long, String> names = new LinkedHashMap<>();
        if (categories != null) {
            for (Category category : categories) {
                if (category != null && category.getId() != null) {
                    String name = category.getName() == null ? "" : category.getName().trim();
                    names.put(category.getId(), name.isEmpty() ? "#" + category.getId() : name);
                }
            }
        }
        return names;
    }

    // ==================== Product Import ====================

    @PostMapping(value = "/products/import/preview", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<ProductImportResult> previewImportProducts(@RequestParam(value = "file", required = false) MultipartFile file,
                                                                     Authentication authentication,
                                                                     HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.PRODUCTS_IMPORT_PERMISSION,
                "PRODUCT_IMPORT_PREVIEW", "PRODUCT_IMPORT", null, request, productImportMetadata(null, file),
                "Missing admin action permission");
        if (file == null || file.isEmpty()) {
            ProductImportResult result = new ProductImportResult();
            result.setPreview(true);
            result.setStatus(ProductImportResult.STATUS_PREVIEW_BLOCKED);
            result.addError(0, "CSV file is required");
            auditProductImport("PRODUCT_IMPORT_PREVIEW", result, file, authentication, request);
            return ResponseEntity.badRequest().body(result);
        }
        ProductImportResult result = productService.previewImportCsv(file);
        auditProductImport("PRODUCT_IMPORT_PREVIEW", result, file, authentication, request);
        return ResponseEntity.ok(result);
    }

    @PostMapping(value = "/products/import", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<ProductImportResult> importProducts(@RequestParam(value = "file", required = false) MultipartFile file,
                                                              Authentication authentication,
                                                              HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.PRODUCTS_IMPORT_PERMISSION,
                "PRODUCT_IMPORT_APPLY", "PRODUCT_IMPORT", null, request, productImportMetadata(null, file),
                "Missing admin action permission");
        if (file == null || file.isEmpty()) {
            ProductImportResult result = new ProductImportResult();
            result.setStatus(ProductImportResult.STATUS_REJECTED);
            result.addError(0, "CSV file is required");
            auditProductImport("PRODUCT_IMPORT_APPLY", result, file, authentication, request);
            return ResponseEntity.badRequest().body(result);
        }
        ProductImportResult result = productService.importCsv(file);
        auditProductImport("PRODUCT_IMPORT_APPLY", result, file, authentication, request);
        return ResponseEntity.ok(result);
    }

    @GetMapping("/products/import/history")
    public ResponseEntity<List<ProductImportHistoryEntry>> getProductImportHistory(
            @RequestParam(required = false, defaultValue = "6") int limit) {
        int safeLimit = Math.max(1, Math.min(limit, 20));
        List<ProductImportHistoryEntry> entries = auditLogService.search(
                        null, null, null, "PRODUCT_IMPORT", null, null, safeLimit * 3)
                .stream()
                .filter(log -> "PRODUCT_IMPORT_PREVIEW".equals(log.getAction())
                        || "PRODUCT_IMPORT_APPLY".equals(log.getAction())
                        || "PRODUCT_URL_IMPORT".equals(log.getAction()))
                .limit(safeLimit)
                .map(this::toProductImportHistoryEntry)
                .collect(Collectors.toList());
        return ResponseEntity.ok(entries);
    }

    @PostMapping("/products/import-url")
    public ResponseEntity<ProductUrlImportPreview> importProductFromUrl(@RequestBody(required = false) ProductUrlImportRequest request,
                                                                        Authentication authentication,
                                                                        HttpServletRequest httpRequest) {
        String url = request == null ? null : request.getUrl();
        requireAdminActionPermission(authentication, AdminRoleService.PRODUCTS_IMPORT_PERMISSION,
                "PRODUCT_URL_IMPORT", "PRODUCT_IMPORT", null, httpRequest,
                "urlHost=" + encodeMetadataValue(safeImportResourceId(url)),
                "Missing admin action permission");
        try {
            ProductUrlImportPreview preview = productUrlImportService.importFromUrl(url);
            auditLogService.record("PRODUCT_URL_IMPORT", "SUCCESS", authentication, "PRODUCT_IMPORT", preview.getSourceHost(), httpRequest,
                    "Product URL import preview generated", productUrlImportMetadata(preview));
            return ResponseEntity.ok(preview);
        } catch (RuntimeException ex) {
            auditLogService.record("PRODUCT_URL_IMPORT", "FAILURE", authentication, "PRODUCT_IMPORT", safeImportResourceId(url), httpRequest,
                    "Product URL import failed", "urlHost=" + encodeMetadataValue(safeImportResourceId(url)));
            throw ex;
        }
    }

    private void auditProductImport(String action,
                                    ProductImportResult result,
                                    MultipartFile file,
                                    Authentication authentication,
                                    HttpServletRequest request) {
        boolean preview = "PRODUCT_IMPORT_PREVIEW".equals(action);
        boolean success = result != null && (preview ? result.isReadyToImport() : result.isApplied());
        String auditResult = success ? "SUCCESS" : "FAILURE";
        String filename = file == null ? null : file.getOriginalFilename();
        auditLogService.record(action, auditResult, authentication, "PRODUCT_IMPORT", safeImportResourceId(filename), request,
                productImportMessage(action, result), productImportMetadata(result, file));
    }

    private String productImportMessage(String action, ProductImportResult result) {
        boolean preview = "PRODUCT_IMPORT_PREVIEW".equals(action);
        if (result == null) {
            return preview ? "Product import preview failed" : "Product import failed";
        }
        if (preview) {
            return result.isReadyToImport()
                    ? "Product import preview passed"
                    : "Product import preview found errors";
        }
        return result.isApplied() ? "Product import completed" : "Product import rejected";
    }

    private String productImportMetadata(ProductImportResult result, MultipartFile file) {
        long size = file == null ? 0 : file.getSize();
        String filename = file == null ? "" : String.valueOf(file.getOriginalFilename());
        int totalRows = result == null ? 0 : result.getTotalRows();
        int created = result == null ? 0 : result.getCreated();
        int updated = result == null ? 0 : result.getUpdated();
        int failed = result == null ? 0 : result.getFailed();
        boolean preview = result != null && result.isPreview();
        boolean ready = result != null && result.isReadyToImport();
        boolean applied = result != null && result.isApplied();
        String status = result == null ? "" : productImportStatusForMetadata(preview, ready, applied);
        String importId = result == null || result.getImportId() == null ? "" : result.getImportId();
        String fileSha256 = result == null || result.getFileSha256() == null ? "" : result.getFileSha256();
        String updateFields = result == null || result.getUpdateFields() == null ? "" : String.join(",", result.getUpdateFields());
        return "importId=" + encodeMetadataValue(importId)
                + ";fileSha256=" + encodeMetadataValue(fileSha256)
                + ";status=" + encodeMetadataValue(status)
                + ";updateFields=" + encodeMetadataValue(updateFields)
                + ";filename=" + encodeMetadataValue(filename)
                + ";sizeBytes=" + size
                + ";preview=" + preview
                + ";readyToImport=" + ready
                + ";applied=" + applied
                + ";totalRows=" + totalRows
                + ";created=" + created
                + ";updated=" + updated
                + ";failed=" + failed;
    }

    private String productUrlImportMetadata(ProductUrlImportPreview preview) {
        if (preview == null) {
            return "";
        }
        return "sourceHost=" + encodeMetadataValue(preview.getSourceHost())
                + ";confidenceScore=" + preview.getConfidenceScore()
                + ";imageCount=" + (preview.getImages() == null ? 0 : preview.getImages().size())
                + ";blockedImageCount=" + (preview.getBlockedImages() == null ? 0 : preview.getBlockedImages().size())
                + ";warningCount=" + (preview.getWarnings() == null ? 0 : preview.getWarnings().size());
    }

    private String productImportStatusForMetadata(boolean preview, boolean ready, boolean applied) {
        if (preview) {
            return ready ? ProductImportResult.STATUS_PREVIEW_READY : ProductImportResult.STATUS_PREVIEW_BLOCKED;
        }
        return applied ? ProductImportResult.STATUS_APPLIED : ProductImportResult.STATUS_REJECTED;
    }

    private ProductImportHistoryEntry toProductImportHistoryEntry(SecurityAuditLog log) {
        Map<String, String> metadata = parseSemicolonMetadata(log.getMetadata());
        ProductImportHistoryEntry entry = new ProductImportHistoryEntry();
        entry.setAuditLogId(log.getId());
        entry.setAction(log.getAction());
        entry.setResult(log.getResult());
        entry.setFilename(metadata.getOrDefault("filename", log.getResourceId()));
        entry.setImportId(metadata.getOrDefault("importId", ""));
        entry.setFileSha256(metadata.getOrDefault("fileSha256", ""));
        String status = metadata.getOrDefault("status", fallbackProductImportStatus(log, metadata));
        entry.setStatus(status);
        entry.setSizeBytes(parseLongMetadata(metadata.get("sizeBytes")));
        entry.setTotalRows(parseIntMetadata(metadata.get("totalRows")));
        entry.setCreated(parseIntMetadata(metadata.get("created")));
        entry.setUpdated(parseIntMetadata(metadata.get("updated")));
        entry.setFailed(parseIntMetadata(metadata.get("failed")));
        entry.setUpdateFields(parseListMetadata(metadata.get("updateFields")));
        boolean urlImport = "PRODUCT_URL_IMPORT".equals(log.getAction());
        entry.setPreview(Boolean.parseBoolean(metadata.getOrDefault("preview", urlImport ? "true" : "false")));
        entry.setReadyToImport(Boolean.parseBoolean(metadata.getOrDefault("readyToImport", urlImport && "SUCCESS".equals(log.getResult()) ? "true" : "false")));
        entry.setApplied(metadata.containsKey("applied")
                ? Boolean.parseBoolean(metadata.get("applied"))
                : !urlImport && ProductImportResult.STATUS_APPLIED.equals(status));
        entry.setSourceHost(metadata.getOrDefault("sourceHost", metadata.getOrDefault("urlHost", "")));
        entry.setConfidenceScore(parseOptionalIntMetadata(metadata.get("confidenceScore")));
        entry.setImageCount(parseIntMetadata(metadata.get("imageCount")));
        entry.setBlockedImageCount(parseIntMetadata(metadata.get("blockedImageCount")));
        entry.setWarningCount(parseIntMetadata(metadata.get("warningCount")));
        entry.setMessage(log.getMessage());
        entry.setCreatedAt(log.getCreatedAt());
        return entry;
    }

    private String fallbackProductImportStatus(SecurityAuditLog log, Map<String, String> metadata) {
        if ("PRODUCT_URL_IMPORT".equals(log.getAction())) {
            return "SUCCESS".equals(log.getResult())
                    ? ProductImportResult.STATUS_PREVIEW_READY
                    : ProductImportResult.STATUS_PREVIEW_BLOCKED;
        }
        boolean preview = Boolean.parseBoolean(metadata.getOrDefault("preview", "PRODUCT_IMPORT_PREVIEW".equals(log.getAction()) ? "true" : "false"));
        boolean ready = Boolean.parseBoolean(metadata.getOrDefault("readyToImport", "false"));
        if (preview) {
            return ready ? ProductImportResult.STATUS_PREVIEW_READY : ProductImportResult.STATUS_PREVIEW_BLOCKED;
        }
        return "SUCCESS".equals(log.getResult()) ? ProductImportResult.STATUS_APPLIED : ProductImportResult.STATUS_REJECTED;
    }

    private Map<String, String> parseSemicolonMetadata(String metadata) {
        Map<String, String> values = new LinkedHashMap<>();
        if (metadata == null || metadata.isBlank()) {
            return values;
        }
        for (String part : metadata.split(";")) {
            int index = part.indexOf('=');
            if (index <= 0) {
                continue;
            }
            values.put(part.substring(0, index), decodeMetadataValue(part.substring(index + 1)));
        }
        return values;
    }

    private String encodeMetadataValue(String value) {
        return URLEncoder.encode(value == null ? "" : value, StandardCharsets.UTF_8).replace("+", "%20");
    }

    private String decodeMetadataValue(String value) {
        if (value == null || value.isBlank()) {
            return value;
        }
        if (!value.contains("%")) {
            return value;
        }
        try {
            return URLDecoder.decode(value, StandardCharsets.UTF_8);
        } catch (IllegalArgumentException ex) {
            return value;
        }
    }

    private int parseIntMetadata(String value) {
        try {
            return value == null || value.isBlank() ? 0 : Integer.parseInt(value);
        } catch (NumberFormatException ex) {
            return 0;
        }
    }

    private Integer parseOptionalIntMetadata(String value) {
        try {
            return value == null || value.isBlank() ? null : Integer.parseInt(value);
        } catch (NumberFormatException ex) {
            return null;
        }
    }

    private List<String> parseListMetadata(String value) {
        if (value == null || value.isBlank()) {
            return List.of();
        }
        return Arrays.stream(value.split(","))
                .map(String::trim)
                .filter(item -> !item.isBlank())
                .collect(Collectors.toList());
    }

    private long parseLongMetadata(String value) {
        try {
            return value == null || value.isBlank() ? 0L : Long.parseLong(value);
        } catch (NumberFormatException ex) {
            return 0L;
        }
    }

    private String safeImportResourceId(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            java.net.URI uri = java.net.URI.create(value.trim());
            return uri.getHost() == null ? value : uri.getHost();
        } catch (Exception ex) {
            return value;
        }
    }

    // ==================== Order Export ====================

    public ResponseEntity<StreamingResponseBody> exportOrders(String status,
                                                              String search,
                                                              String quick,
                                                              Authentication authentication,
                                                              HttpServletRequest request) {
        return exportOrders(status, search, quick, null, null, authentication, request);
    }

    public ResponseEntity<StreamingResponseBody> exportOrders(String status,
                                                              String search,
                                                              String quick,
                                                              Boolean invoiceRequested,
                                                              Authentication authentication,
                                                              HttpServletRequest request) {
        return exportOrders(status, search, quick, invoiceRequested, null, authentication, request);
    }

    @GetMapping("/orders/export")
    public ResponseEntity<StreamingResponseBody> exportOrders(@RequestParam(required = false) String status,
                                                              @RequestParam(required = false) String search,
                                                              @RequestParam(required = false) String quick,
                                                              @RequestParam(required = false) Boolean invoiceRequested,
                                                              @RequestParam(required = false) Long userId,
                                                              Authentication authentication,
                                                              HttpServletRequest request) {
        String safeStatus = normalizeAdminFilter(status, 40);
        String safeSearch = normalizeAdminFilter(search, 120);
        String safeQuick = normalizeAdminFilter(quick, 40);
        String metadata = "status=" + safeStatus + ",quick=" + safeQuick + ",search=" + safeSearch
                + (invoiceRequested == null ? "" : ",invoiceRequested=" + invoiceRequested)
                + (userId == null ? "" : ",userId=" + userId);
        requireAdminActionPermission(authentication, AdminRoleService.ORDER_EXPORT_PERMISSION,
                "ORDER_EXPORT", "ORDER", null, request, metadata,
                "Missing admin action permission");
        if (userId != null && userId <= 0) {
            auditLogService.record("ORDER_EXPORT", "FAILURE", authentication, "ORDER", null, request,
                    "userId must be positive", metadata);
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "userId must be positive");
        }
        try {
            int exportLimit = resolveAdminExportLimit("admin.orders.export-max-rows", 5000);
            int total;
            if (userId != null) {
                total = orderService.countAdminOrders(safeStatus, safeSearch, safeQuick, invoiceRequested, userId);
            } else if (invoiceRequested != null) {
                total = orderService.countAdminOrders(safeStatus, safeSearch, safeQuick, invoiceRequested);
            } else {
                total = orderService.countAdminOrders(safeStatus, safeSearch, safeQuick);
            }
            int expectedReturned = Math.min(Math.max(0, total), exportLimit);
            boolean truncated = total > expectedReturned;
            auditLogService.record("ORDER_EXPORT", "SUCCESS", authentication, "ORDER", null, request,
                    "Orders exported", metadata + ",count=" + expectedReturned + ",total=" + total);
            StreamingResponseBody body = outputStream -> {
                BufferedWriter writer = new BufferedWriter(new OutputStreamWriter(outputStream, StandardCharsets.UTF_8));
                writer.write('\uFEFF');
                writer.write(CsvUtils.row(OrderService.adminOrderCsvHeaders()));
                writer.write("\r\n");

                int remaining = expectedReturned;
                for (int page = 1; remaining > 0; page++) {
                    List<Order> orders;
                    if (userId != null) {
                        orders = orderService.searchAdminOrders(safeStatus, safeSearch, safeQuick, invoiceRequested, userId, page, CSV_EXPORT_BATCH_SIZE);
                    } else if (invoiceRequested != null) {
                        orders = orderService.searchAdminOrders(safeStatus, safeSearch, safeQuick, invoiceRequested, page, CSV_EXPORT_BATCH_SIZE);
                    } else {
                        orders = orderService.searchAdminOrders(safeStatus, safeSearch, safeQuick, page, CSV_EXPORT_BATCH_SIZE);
                    }
                    if (orders == null || orders.isEmpty()) {
                        break;
                    }
                    boolean shortBatch = orders.size() < CSV_EXPORT_BATCH_SIZE;
                    if (orders.size() > remaining) {
                        orders = orders.subList(0, remaining);
                    }
                    Map<Long, List<OrderItem>> itemsByOrderId = orderItemService.getOrderItemsByOrderIds(orders.stream()
                            .map(Order::getId)
                            .collect(Collectors.toList()));
                    for (Order order : orders) {
                        List<OrderItem> items = itemsByOrderId.getOrDefault(order.getId(), List.of());
                        writer.write(CsvUtils.row(OrderService.adminOrderCsvRow(order, items)));
                        writer.write("\r\n");
                        remaining--;
                    }
                    writer.flush();
                    if (shortBatch) {
                        break;
                    }
                }
                writer.flush();
            };

            return ResponseEntity.ok()
                    .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=orders.csv")
                    .header("X-Export-Row-Count", String.valueOf(expectedReturned))
                    .header("X-Export-Total", String.valueOf(total))
                    .header("X-Export-Returned", String.valueOf(expectedReturned))
                    .header("X-Export-Truncated", String.valueOf(truncated))
                    .header("X-Export-Limit", String.valueOf(exportLimit))
                    .header(HttpHeaders.ACCESS_CONTROL_EXPOSE_HEADERS,
                            "Content-Disposition,X-Export-Row-Count,X-Export-Total,X-Export-Returned,X-Export-Truncated,X-Export-Limit")
                    .contentType(new MediaType("text", "csv", StandardCharsets.UTF_8))
                    .body(body);
        } catch (Exception e) {
            auditLogService.record("ORDER_EXPORT", "FAILURE", authentication, "ORDER", null, request,
                    e.getMessage(), metadata);
            throw e;
        }
    }

    // ==================== Security Audit Logs ====================

    @GetMapping("/audit-logs")
    public ResponseEntity<List<SecurityAuditLog>> getAuditLogs(@RequestParam(required = false) String action,
                                                               @RequestParam(required = false) String result,
                                                               @RequestParam(required = false) String actorUsername,
                                                               @RequestParam(required = false) String resourceType,
                                                               @RequestParam(required = false) String startAt,
                                                               @RequestParam(required = false) String endAt,
                                                               @RequestParam(required = false, defaultValue = "200") int limit) {
        return ResponseEntity.ok(auditLogService.search(
                action,
                result,
                actorUsername,
                resourceType,
                parseDateTime(startAt),
                parseDateTime(endAt),
                limit));
    }

    @GetMapping("/audit-logs/summary")
    public ResponseEntity<SecurityAuditSummaryResponse> getAuditLogSummary(@RequestParam(required = false) String action,
                                                                           @RequestParam(required = false) String result,
                                                                           @RequestParam(required = false) String actorUsername,
                                                                           @RequestParam(required = false) String resourceType,
                                                                           @RequestParam(required = false) String startAt,
                                                                           @RequestParam(required = false) String endAt,
                                                                           @RequestParam(required = false, defaultValue = "10") int topLimit) {
        return ResponseEntity.ok(auditLogService.summary(
                action,
                result,
                actorUsername,
                resourceType,
                parseDateTime(startAt),
                parseDateTime(endAt),
                topLimit));
    }

    @PostMapping("/audit-logs/purge")
    public ResponseEntity<SecurityAuditPurgeResponse> purgeAuditLogs(@RequestParam(required = false, defaultValue = "180") int retentionDays,
                                                                     Authentication authentication,
                                                                     HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.AUDIT_LOGS_PURGE_PERMISSION,
                "AUDIT_LOG_PURGE", "SECURITY_AUDIT_LOG", null, request,
                "retentionDays=" + retentionDays,
                "Missing admin action permission");
        try {
            SecurityAuditPurgeResponse response = auditLogService.purge(retentionDays);
            auditLogService.record("AUDIT_LOG_PURGE", "SUCCESS", authentication, "SECURITY_AUDIT_LOG", null, request,
                    "Security audit logs purged",
                    "retentionDays=" + response.getRetentionDays()
                            + ",deletedCount=" + response.getDeletedCount()
                            + ",purgedBefore=" + response.getPurgedBefore());
            return ResponseEntity.ok(response);
        } catch (RuntimeException e) {
            auditLogService.record("AUDIT_LOG_PURGE", "FAILURE", authentication, "SECURITY_AUDIT_LOG", null, request,
                    e.getMessage(), "retentionDays=" + retentionDays);
            throw e;
        }
    }

    @GetMapping("/audit-logs/export")
    public ResponseEntity<StreamingResponseBody> exportAuditLogs(@RequestParam(required = false) String action,
                                                                 @RequestParam(required = false) String result,
                                                                 @RequestParam(required = false) String actorUsername,
                                                                 @RequestParam(required = false) String resourceType,
                                                                 @RequestParam(required = false) String startAt,
                                                                 @RequestParam(required = false) String endAt,
                                                                 Authentication authentication,
                                                                 HttpServletRequest request) {
        String metadata = auditLogExportMetadata(action, result, actorUsername, resourceType, startAt, endAt);
        requireAdminActionPermission(authentication, AdminRoleService.AUDIT_LOGS_EXPORT_PERMISSION,
                "AUDIT_LOG_EXPORT", "SECURITY_AUDIT_LOG", null, request, metadata,
                "Missing admin action permission");
        try {
            LocalDateTime safeStartAt = parseDateTime(startAt);
            LocalDateTime safeEndAt = parseDateTime(endAt);
            int exportLimit = auditLogService.exportMaxRows();
            long total = auditLogService.countExport(
                    action,
                    result,
                    actorUsername,
                    resourceType,
                    safeStartAt,
                    safeEndAt);
            List<SecurityAuditLog> logs = auditLogService.export(
                    action,
                    result,
                    actorUsername,
                    resourceType,
                    safeStartAt,
                    safeEndAt);
            List<SecurityAuditLog> safeLogs = logs == null ? List.of() : logs;
            int returnedCount = safeLogs.size();

            auditLogService.record("AUDIT_LOG_EXPORT", "SUCCESS", authentication, "SECURITY_AUDIT_LOG", null, request,
                    "Security audit logs exported",
                    metadata + ",count=" + returnedCount + ",total=" + total + ",maxRows=" + exportLimit
                            + ",truncated=" + (total > returnedCount));

            StreamingResponseBody body = outputStream -> {
                BufferedWriter writer = new BufferedWriter(new OutputStreamWriter(outputStream, StandardCharsets.UTF_8));
                writer.write('\uFEFF');
                writer.write(CsvUtils.row(Arrays.asList(
                        "id", "createdAt", "action", "result", "actorUserId", "actorUsername", "actorRole",
                        "resourceType", "resourceId", "ipAddress", "userAgent", "message", "metadata"
                )));
                writer.write("\r\n");
                int writtenInBatch = 0;
                for (SecurityAuditLog log : safeLogs) {
                    writer.write(CsvUtils.row(Arrays.asList(
                            log.getId(),
                            log.getCreatedAt(),
                            log.getAction(),
                            log.getResult(),
                            log.getActorUserId(),
                            log.getActorUsername(),
                            log.getActorRole(),
                            log.getResourceType(),
                            log.getResourceId(),
                            log.getIpAddress(),
                            log.getUserAgent(),
                            log.getMessage(),
                            log.getMetadata()
                    )));
                    writer.write("\r\n");
                    writtenInBatch++;
                    if (writtenInBatch >= CSV_EXPORT_BATCH_SIZE) {
                        writer.flush();
                        writtenInBatch = 0;
                    }
                }
                writer.flush();
            };

            return ResponseEntity.ok()
                    .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=security-audit-logs.csv")
                    .header("X-Export-Total", String.valueOf(total))
                    .header("X-Export-Returned", String.valueOf(returnedCount))
                    .header("X-Export-Truncated", String.valueOf(total > returnedCount))
                    .header("X-Export-Limit", String.valueOf(exportLimit))
                    .header(HttpHeaders.ACCESS_CONTROL_EXPOSE_HEADERS,
                            "Content-Disposition,X-Export-Total,X-Export-Returned,X-Export-Truncated,X-Export-Limit")
                    .contentType(new MediaType("text", "csv", StandardCharsets.UTF_8))
                    .body(body);
        } catch (RuntimeException e) {
            auditLogService.record("AUDIT_LOG_EXPORT", "FAILURE", authentication, "SECURITY_AUDIT_LOG", null, request,
                    e.getMessage(), metadata);
            throw e;
        }
    }

    private String auditLogExportMetadata(String action, String result, String actorUsername, String resourceType, String startAt, String endAt) {
        return "action=" + safeAuditFilter(action)
                + ",result=" + safeAuditFilter(result)
                + ",actor=" + safeAuditFilter(actorUsername)
                + ",resourceType=" + safeAuditFilter(resourceType)
                + ",startAt=" + safeAuditFilter(startAt)
                + ",endAt=" + safeAuditFilter(endAt);
    }

    private String safeAuditFilter(String value) {
        if (value == null) {
            return "";
        }
        String normalized = value.replaceAll("[\\r\\n\\t]+", " ").replaceAll("\\s+", " ").trim();
        return normalized.length() > 120 ? normalized.substring(0, 120) : normalized;
    }

    private String auditActionForOrderStatus(String currentStatus, String newStatus) {
        if ("PENDING_PAYMENT".equals(currentStatus) && "PENDING_SHIPMENT".equals(newStatus)) {
            return "PAYMENT_MANUAL_CONFIRM";
        }
        if ("RETURNED".equals(newStatus)) {
            return "REFUND_COMPLETE";
        }
        if ("RETURN_APPROVED".equals(newStatus)) {
            return "RETURN_APPROVE";
        }
        if ("COMPLETED".equals(newStatus) && "RETURN_REQUESTED".equals(currentStatus)) {
            return "RETURN_REJECT";
        }
        return "ORDER_STATUS_UPDATE";
    }

    private String permissionForOrderStatusAction(String currentStatus, String newStatus) {
        String current = currentStatus == null ? "" : currentStatus.trim().toUpperCase();
        String target = newStatus == null ? "" : newStatus.trim().toUpperCase();
        if ("PENDING_SHIPMENT".equals(target)) {
            return "PENDING_PAYMENT".equals(current)
                    ? AdminRoleService.ORDER_PAYMENT_PERMISSION
                    : AdminRoleService.ORDER_FULFILLMENT_PERMISSION;
        }
        if ("SHIPPED".equals(target) || "RETURN_APPROVED".equals(target)
                || ("COMPLETED".equals(target) && "RETURN_REQUESTED".equals(current))) {
            return AdminRoleService.ORDER_FULFILLMENT_PERMISSION;
        }
        if ("RETURNED".equals(target)) {
            return AdminRoleService.ORDER_REFUND_PERMISSION;
        }
        return AdminRoleService.ORDER_STATUS_PERMISSION;
    }

    private void requireAdminActionPermission(Authentication authentication,
                                              String permission,
                                              String auditAction,
                                              String resourceType,
                                              Long resourceId,
                                              HttpServletRequest request,
                                              String metadata) {
        requireAdminActionPermission(authentication, permission, auditAction, resourceType, resourceId, request, metadata,
                "No permission for this order action");
    }

    private void requireAdminActionPermission(Authentication authentication,
                                              String permission,
                                              String auditAction,
                                              String resourceType,
                                              Long resourceId,
                                              HttpServletRequest request,
                                              String metadata,
                                              String deniedMessage) {
        UserDetailsImpl user = SecurityUtils.requireUser(authentication);
        if (adminRoleService.hasPermission(user.getId(), permission)) {
            return;
        }
        String auditMetadata = metadata == null || metadata.isBlank()
                ? "permission=" + permission
                : metadata + ",permission=" + permission;
        auditLogService.record(auditAction, "FAILURE", authentication, resourceType, resourceId, request,
                "Missing admin action permission", auditMetadata);
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, deniedMessage);
    }

    private void requireAnyAdminPermission(Authentication authentication,
                                           List<String> permissions,
                                           String auditAction,
                                           String resourceType,
                                           Long resourceId,
                                           HttpServletRequest request,
                                           String metadata,
                                           String deniedMessage) {
        UserDetailsImpl user = SecurityUtils.requireUser(authentication);
        if (permissions != null) {
            for (String permission : permissions) {
                if (adminRoleService.hasPermission(user.getId(), permission)) {
                    return;
                }
            }
        }
        String joined = permissions == null ? "" : String.join("|", permissions);
        String auditMetadata = metadata == null || metadata.isBlank()
                ? "permission=" + joined
                : metadata + ",permission=" + joined;
        auditLogService.record(auditAction, "FAILURE", authentication, resourceType, resourceId, request,
                "Missing admin action permission", auditMetadata);
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, deniedMessage);
    }

    private String logisticsCarrierAuditMetadata(LogisticsCarrier carrier) {
        if (carrier == null) {
            return null;
        }
        return "name=" + carrier.getName()
                + ",trackingCode=" + carrier.getTrackingCode()
                + ",status=" + carrier.getStatus();
    }

    private String notificationBroadcastMetadata(Map<String, String> body, Integer sent) {
        if (body == null) {
            return sent == null ? null : "sent=" + sent;
        }
        return formatNotificationAuditMetadata(
                body.get("type"),
                body.get("title"),
                body.get("contentFormat"),
                body.get("message"),
                null,
                sent);
    }

    private String notificationSendMetadata(AdminNotificationSendRequest body, Integer sent) {
        if (body == null) {
            return sent == null ? null : "sent=" + sent;
        }
        int requested = body.getUserIds() == null ? 0 : body.getUserIds().size();
        return formatNotificationAuditMetadata(
                body.getType(),
                body.getTitle(),
                body.getContentFormat(),
                body.getMessage(),
                requested,
                sent);
    }

    private String formatNotificationAuditMetadata(String rawType,
                                                   String rawTitle,
                                                   String rawFormat,
                                                   String rawMessage,
                                                   Integer requestedUsers,
                                                   Integer sent) {
        String title = normalizeAdminFilter(rawTitle, 120);
        String type = normalizeAdminFilter(rawType, 40);
        String format = normalizeAdminFilter(rawFormat, 20);
        String message = rawMessage == null ? "" : rawMessage.trim();
        return "type=" + type
                + ",title=" + title
                + ",format=" + format
                + ",messageLength=" + message.length()
                + (requestedUsers == null ? "" : ",requested=" + requestedUsers)
                + (sent == null ? "" : ",sent=" + sent);
    }

    private String adminRoleAuditMetadata(AdminRole role) {
        if (role == null) {
            return null;
        }
        int permissionCount = role.getPermissions() == null ? 0 : role.getPermissions().size();
        return "code=" + normalizeAdminFilter(role.getCode(), 60)
                + ",name=" + normalizeAdminFilter(role.getName(), 100)
                + ",status=" + normalizeAdminFilter(role.getStatus(), 20)
                + ",permissions=" + permissionCount;
    }

    private User copyUserForAudit(User user) {
        if (user == null) {
            return null;
        }
        User copy = new User();
        copy.setId(user.getId());
        copy.setUsername(user.getUsername());
        copy.setEmail(user.getEmail());
        copy.setPhone(user.getPhone());
        copy.setRole(user.getRole());
        copy.setRoleCode(user.getRoleCode());
        copy.setStatus(user.getStatus());
        copy.setAddress(user.getAddress());
        return copy;
    }

    private String userUpdateRequestMetadata(AdminUserUpdateRequest user) {
        if (user == null) {
            return null;
        }
        return "status=" + normalizeAdminFilter(user.getStatus(), 20)
                + ",addressUpdated=" + (user.getAddress() != null)
                + ",unsupportedFields=" + user.getUnsupportedFields().size();
    }

    private String userAuditMetadata(User user) {
        if (user == null) {
            return null;
        }
        return "username=" + normalizeAdminFilter(user.getUsername(), 100)
                + ",role=" + normalizeAdminFilter(user.getRole(), 30)
                + ",roleCode=" + normalizeAdminFilter(user.getRoleCode(), 60)
                + ",status=" + normalizeAdminFilter(user.getStatus(), 20);
    }

    private String userRoleChangeMetadata(User before, User after) {
        return "role=" + normalizeAdminFilter(before == null ? null : before.getRole(), 30)
                + "->" + normalizeAdminFilter(after == null ? null : after.getRole(), 30)
                + ",roleCode=" + normalizeAdminFilter(before == null ? null : before.getRoleCode(), 60)
                + "->" + normalizeAdminFilter(after == null ? null : after.getRoleCode(), 60)
                + ",username=" + normalizeAdminFilter(after == null ? null : after.getUsername(), 100);
    }

    private String userChangeMetadata(User before, User after) {
        if (after == null) {
            return userAuditMetadata(before);
        }
        return "username=" + normalizeAdminFilter(after.getUsername(), 100)
                + ",role=" + normalizeAdminFilter(before == null ? null : before.getRole(), 30)
                + "->" + normalizeAdminFilter(after.getRole(), 30)
                + ",roleCode=" + normalizeAdminFilter(before == null ? null : before.getRoleCode(), 60)
                + "->" + normalizeAdminFilter(after.getRoleCode(), 60)
                + ",status=" + normalizeAdminFilter(before == null ? null : before.getStatus(), 20)
                + "->" + normalizeAdminFilter(after.getStatus(), 20)
                + ",emailChanged=" + (before != null && !java.util.Objects.equals(before.getEmail(), after.getEmail()))
                + ",phoneChanged=" + (before != null && !java.util.Objects.equals(before.getPhone(), after.getPhone()))
                + ",addressChanged=" + (before != null && !java.util.Objects.equals(before.getAddress(), after.getAddress()));
    }

    private String userUpdateMessage(String action) {
        if ("USER_STATUS_UPDATE".equals(action)) {
            return "User status updated";
        }
        return "User profile updated";
    }

    private String productQuestionAuditMetadata(ProductQuestion question) {
        if (question == null) {
            return null;
        }
        return "productId=" + question.getProductId()
                + ",userId=" + question.getUserId()
                + ",answeredBy=" + question.getAnsweredBy();
    }

    private String adminReviewAuditMetadata(AdminReviewResponse review) {
        if (review == null) {
            return null;
        }
        return "productId=" + review.getProductId()
                + ",userId=" + review.getUserId()
                + ",rating=" + review.getRating()
                + ",status=" + review.getStatus();
    }

    private int resolveAdminListLimit(String configKey, Integer requestedLimit, int fallback) {
        int configuredLimit = Math.max(1, runtimeConfig.getInt(configKey, fallback));
        int rawLimit = requestedLimit != null && requestedLimit > 0 ? requestedLimit : configuredLimit;
        return Math.max(1, Math.min(rawLimit, HARD_ADMIN_LIST_LIMIT));
    }

    private int resolveAdminExportLimit(String configKey, int fallback) {
        int configuredLimit = Math.max(1, runtimeConfig.getInt(configKey, fallback));
        return Math.max(1, Math.min(configuredLimit, HARD_ADMIN_EXPORT_LIMIT));
    }

    private int resolveAdminBatchLimit(String configKey, int fallback) {
        int configuredLimit = Math.max(1, runtimeConfig.getInt(configKey, fallback));
        return Math.max(1, Math.min(configuredLimit, HARD_ADMIN_BATCH_LIMIT));
    }

    private int resolveAdminPageSize(String configKey, int requestedSize, int fallback) {
        int configuredLimit = Math.max(1, Math.min(runtimeConfig.getInt(configKey, fallback), HARD_ADMIN_PAGE_SIZE_LIMIT));
        int rawSize = requestedSize > 0 ? requestedSize : fallback;
        return Math.max(1, Math.min(rawSize, configuredLimit));
    }

    private <T> ResponseEntity<List<T>> limitedAdminListResponse(List<T> rows, int limit) {
        List<T> source = rows == null ? List.of() : rows;
        boolean truncated = source.size() > limit;
        List<T> body = truncated
                ? source.stream().limit(limit).collect(Collectors.toList())
                : source;
        return ResponseEntity.ok()
                .header("X-Admin-List-Limit", String.valueOf(limit))
                .header("X-Admin-List-Returned", String.valueOf(body.size()))
                .header("X-Admin-List-Truncated", String.valueOf(truncated))
                .header(HttpHeaders.ACCESS_CONTROL_EXPOSE_HEADERS,
                        "X-Admin-List-Limit,X-Admin-List-Returned,X-Admin-List-Truncated")
                .body(body);
    }

    private String normalizeAdminFilter(String value, int maxLength) {
        if (value == null) {
            return null;
        }
        String normalized = value.replaceAll("\\p{Cntrl}", " ")
                .replaceAll("\\s+", " ")
                .trim();
        if (normalized.isEmpty()) {
            return null;
        }
        return normalized.length() <= maxLength ? normalized : normalized.substring(0, maxLength);
    }

    private String couponMetadata(Coupon coupon) {
        if (coupon == null) {
            return null;
        }
        return "name=" + normalizeAdminFilter(coupon.getName(), 80)
                + ",type=" + coupon.getCouponType()
                + ",scope=" + coupon.getScope()
                + ",applicableScope=" + coupon.getApplicableScope()
                + ",maxClaimsPerUser=" + coupon.getMaxClaimsPerUser()
                + ",status=" + coupon.getStatus()
                + ",totalQuantity=" + coupon.getTotalQuantity()
                + ",claimedQuantity=" + coupon.getClaimedQuantity();
    }

    private String couponRequestMetadata(CouponUpsertRequest request) {
        if (request == null) {
            return null;
        }
        return "name=" + normalizeAdminFilter(request.getName(), 80)
                + ",type=" + normalizeAdminFilter(request.getCouponType(), 40)
                + ",scope=" + normalizeAdminFilter(request.getScope(), 40)
                + ",applicableScope=" + normalizeAdminFilter(request.getApplicableScope(), 20)
                + ",maxClaimsPerUser=" + request.getMaxClaimsPerUser()
                + ",status=" + normalizeAdminFilter(request.getStatus(), 40)
                + ",totalQuantity=" + request.getTotalQuantity();
    }

    private String petBirthdayCouponConfigMetadata(PetBirthdayCouponConfig config) {
        if (config == null) {
            return null;
        }
        return "enabled=" + config.getEnabled()
                + ",namePrefix=" + normalizeAdminFilter(config.getNamePrefix(), 80)
                + ",couponType=" + config.getCouponType()
                + ",thresholdAmount=" + config.getThresholdAmount()
                + ",reductionAmount=" + config.getReductionAmount()
                + ",discountPercent=" + config.getDiscountPercent()
                + ",maxDiscountAmount=" + config.getMaxDiscountAmount()
                + ",validDays=" + config.getValidDays()
                + ",maxBenefitsPerUser=" + config.getMaxBenefitsPerUser()
                + ",totalQuantityPerCoupon=" + config.getTotalQuantityPerCoupon();
    }

    private String petBirthdayCouponConfigRequestMetadata(PetBirthdayCouponConfigRequest request) {
        if (request == null) {
            return null;
        }
        return "enabled=" + request.getEnabled()
                + ",namePrefix=" + normalizeAdminFilter(request.getNamePrefix(), 80)
                + ",couponType=" + normalizeAdminFilter(request.getCouponType(), 40)
                + ",validDays=" + request.getValidDays()
                + ",maxBenefitsPerUser=" + request.getMaxBenefitsPerUser()
                + ",totalQuantityPerCoupon=" + request.getTotalQuantityPerCoupon();
    }

    private List<PaymentResponse> paymentResponses(List<Payment> payments) {
        return payments.stream().map(this::paymentEvidence).collect(Collectors.toList());
    }

    private PaymentResponse paymentEvidence(Payment payment) {
        String currency = paymentChannelConfig == null ? null : paymentChannelConfig.findConfigured(payment.getChannel())
                .map(channel -> PaymentChannelConfig.settlementCurrency(channel, paymentChannelConfig.getDefaultCurrency()))
                .orElse(null);
        PaymentResponse response = PaymentResponse.from(payment, currency);
        response.setProviderReference(payment.getProviderReference());
        response.setRefundReference(payment.getRefundReference());
        return response;
    }

    private String paymentMetadata(Payment payment) {
        if (payment == null) {
            return "";
        }
        return ",paymentId=" + payment.getId()
                + ",paymentChannel=" + payment.getChannel()
                + ",transactionId=" + payment.getTransactionId();
    }

    private LocalDateTime parseDateTime(String value) {
        if (value == null || value.trim().isEmpty()) {
            return null;
        }
        try {
            return LocalDateTime.parse(value.trim());
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    private String normalizeUserStatus(String status) {
        if (status == null) {
            return null;
        }
        String normalized = status.trim().toUpperCase();
        return Set.of("ACTIVE", "BANNED", "GUEST").contains(normalized) ? normalized : null;
    }

    private boolean isGuestStatus(String status) {
        return status != null && "GUEST".equals(status.trim().toUpperCase());
    }

    private boolean hasAddressUpdate(AdminUserUpdateRequest user) {
        return user != null && user.getAddress() != null;
    }

    private boolean isPrivilegedOperator(User user) {
        if (user == null) {
            return false;
        }
        String role = user.getRole() == null ? "" : user.getRole().trim().toUpperCase();
        return AdminRoleService.ADMIN.equals(role)
                || AdminRoleService.SUPER_ADMIN.equals(role);
    }

    private Map<String, Object> buildAdminUsersPage(String keyword, String role, String status, int page, int size) {
        int safeSize = resolveAdminPageSize("admin.users.page-max-size", size, 20);
        int safePage = Math.max(1, page);
        String safeKeyword = normalizeAdminFilter(keyword, 120);
        String safeRole = normalizeAdminFilter(role, 40);
        String safeStatus = normalizeAdminFilter(status, 40);
        long total = userService.countSearch(safeKeyword, safeRole, safeStatus);
        int totalPages = total == 0 ? 0 : (int) Math.ceil((double) total / safeSize);
        if (totalPages > 0 && safePage > totalPages) {
            safePage = totalPages;
        }
        List<AdminUserResponse> users = userService.searchPage(safeKeyword, safeRole, safeStatus, safePage, safeSize)
                .stream()
                .map(AdminUserResponse::from)
                .collect(Collectors.toList());
        Map<String, Object> response = new LinkedHashMap<>();
        response.put("items", users);
        response.put("total", total);
        response.put("page", safePage);
        response.put("size", safeSize);
        response.put("totalPages", totalPages);
        return response;
    }

    private Long parseBatchId(Object value) {
        if (value == null || String.valueOf(value).trim().isEmpty()) {
            throw new IllegalArgumentException("id is required");
        }
        return Long.valueOf(String.valueOf(value).trim());
    }

    private String safeBatchFailureReason(Exception exception) {
        String message = exception == null ? null : exception.getMessage();
        String normalized = normalizeAdminFilter(message, 240);
        return normalized == null ? "Operation failed" : normalized;
    }

    private String batchShipMetadata(AdminOrderBatchShipResponse response) {
        String failedInputs = response.getFailures().stream()
                .limit(25)
                .map(failure -> failure.getOrderId() == null ? failure.getInput() : String.valueOf(failure.getOrderId()))
                .collect(Collectors.joining(","));
        return "requested=" + response.getRequestedCount()
                + ",success=" + response.getSuccess()
                + ",failed=" + response.getFailed()
                + ",failedIds=" + failedInputs
                + ",trackingPrefix=" + response.getTrackingPrefix()
                + ",carrier=" + response.getTrackingCarrierCode();
    }

    // ==================== Review Management ====================

    @GetMapping("/questions")
    public ResponseEntity<List<ProductQuestion>> getAdminQuestions(
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String search,
            @RequestParam(defaultValue = "0") int limit) {
        return ResponseEntity.ok(productQuestionService.getAdminQueue(status, search, limit));
    }

    @GetMapping("/questions/summary")
    public ResponseEntity<ProductQuestionAdminSummaryResponse> getAdminQuestionSummary(
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String search) {
        return ResponseEntity.ok(productQuestionService.adminSummary(status, search));
    }

    @PutMapping("/questions/{id}/answer")
    public ResponseEntity<?> answerAdminQuestion(
            @PathVariable Long id,
            @RequestBody(required = false) Map<String, String> body,
            Authentication authentication,
            HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.QUESTIONS_ANSWER_PERMISSION,
                "PRODUCT_QUESTION_ANSWER", "PRODUCT_QUESTION", id, request,
                body == null ? null : "answer=present",
                "Missing admin action permission");
        try {
            ProductQuestion question = productQuestionService.answer(id, SecurityUtils.requireUser(authentication).getId(), body == null ? null : body.get("answer"));
            auditLogService.record("PRODUCT_QUESTION_ANSWER", "SUCCESS", authentication, "PRODUCT_QUESTION", id, request,
                    "Product question answered", productQuestionAuditMetadata(question));
            return ResponseEntity.ok(question);
        } catch (IllegalArgumentException e) {
            auditLogService.record("PRODUCT_QUESTION_ANSWER", "FAILURE", authentication, "PRODUCT_QUESTION", id, request,
                    e.getMessage(), null);
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        } catch (RuntimeException e) {
            auditLogService.record("PRODUCT_QUESTION_ANSWER", "FAILURE", authentication, "PRODUCT_QUESTION", id, request,
                    e.getMessage(), null);
            throw e;
        }
    }

    @DeleteMapping("/questions/{id}")
    public ResponseEntity<?> deleteAdminQuestion(
            @PathVariable Long id,
            Authentication authentication,
            HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.QUESTIONS_DELETE_PERMISSION,
                "PRODUCT_QUESTION_DELETE", "PRODUCT_QUESTION", id, request, null,
                "Missing admin action permission");
        try {
            ProductQuestion question = productQuestionService.delete(id);
            auditLogService.record("PRODUCT_QUESTION_DELETE", "SUCCESS", authentication, "PRODUCT_QUESTION", id, request,
                    "Product question deleted", productQuestionAuditMetadata(question));
            return ResponseEntity.noContent().build();
        } catch (IllegalArgumentException e) {
            auditLogService.record("PRODUCT_QUESTION_DELETE", "FAILURE", authentication, "PRODUCT_QUESTION", id, request,
                    e.getMessage(), null);
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        } catch (RuntimeException e) {
            auditLogService.record("PRODUCT_QUESTION_DELETE", "FAILURE", authentication, "PRODUCT_QUESTION", id, request,
                    e.getMessage(), null);
            throw e;
        }
    }

    public ResponseEntity<Map<String, Object>> getAllReviews(String status,
                                                             String search,
                                                             int page,
                                                             int size) {
        return getAllReviews(status, search, null, page, size);
    }

    @GetMapping("/reviews")
    public ResponseEntity<Map<String, Object>> getAllReviews(@RequestParam(required = false) String status,
                                                             @RequestParam(required = false) String search,
                                                             @RequestParam(required = false) String quick,
                                                             @RequestParam(required = false, defaultValue = "1") int page,
                                                             @RequestParam(required = false, defaultValue = "20") int size) {
        int safeSize = resolveAdminPageSize("admin.reviews.page-max-size", size, 20);
        int safePage = Math.max(1, page);
        String safeStatus = normalizeAdminFilter(status, 40);
        String safeSearch = normalizeAdminFilter(search, 120);
        String safeQuick = normalizeAdminFilter(quick, 40);
        long total = safeQuick == null
                ? reviewService.countAdminReviews(safeStatus, safeSearch)
                : reviewService.countAdminReviews(safeStatus, safeSearch, safeQuick);
        int totalPages = total == 0 ? 0 : (int) Math.ceil((double) total / safeSize);
        if (totalPages > 0 && safePage > totalPages) {
            safePage = totalPages;
        }
        List<AdminReviewResponse> reviews = safeQuick == null
                ? reviewService.searchAdminReviewResponses(safeStatus, safeSearch, safePage, safeSize)
                : reviewService.searchAdminReviewResponses(safeStatus, safeSearch, safeQuick, safePage, safeSize);
        Map<String, Object> response = new LinkedHashMap<>();
        response.put("items", reviews);
        response.put("total", total);
        response.put("page", safePage);
        response.put("size", safeSize);
        response.put("totalPages", totalPages);
        response.put("summary", reviewService.summarizeAdminReviews(safeStatus, safeSearch));
        return ResponseEntity.ok(response);
    }

    @GetMapping("/reviews/export")
    public ResponseEntity<StreamingResponseBody> exportReviews(@RequestParam(required = false) String status,
                                                               @RequestParam(required = false) String search,
                                                               @RequestParam(required = false) String quick,
                                                               Authentication authentication,
                                                               HttpServletRequest request) {
        String safeStatus = normalizeAdminFilter(status, 40);
        String safeSearch = normalizeAdminFilter(search, 120);
        String safeQuick = normalizeAdminFilter(quick, 40);
        String metadata = "status=" + safeAuditFilter(safeStatus)
                + ",quick=" + safeAuditFilter(safeQuick)
                + ",search=" + safeAuditFilter(safeSearch);
        requireAnyAdminPermission(authentication,
                List.of("reviews", AdminRoleService.REVIEWS_MODERATE_PERMISSION),
                "REVIEW_EXPORT", "REVIEW", null, request, metadata,
                "Missing admin action permission");
        try {
            int exportLimit = resolveAdminExportLimit("admin.reviews.export-max-rows", 5000);
            long total = safeQuick == null
                    ? reviewService.countAdminReviews(safeStatus, safeSearch)
                    : reviewService.countAdminReviews(safeStatus, safeSearch, safeQuick);
            int expectedReturned = (int) Math.min(Math.max(0L, total), exportLimit);
            boolean truncated = total > expectedReturned;
            auditLogService.record("REVIEW_EXPORT", "SUCCESS", authentication, "REVIEW", null, request,
                    "Reviews exported", metadata + ",count=" + expectedReturned + ",total=" + total);

            StreamingResponseBody body = outputStream -> {
                BufferedWriter writer = new BufferedWriter(new OutputStreamWriter(outputStream, StandardCharsets.UTF_8));
                writer.write('\uFEFF');
                writer.write(CsvUtils.row(Arrays.asList(
                        "id", "createdAt", "productId", "productName", "userId", "username",
                        "rating", "status", "helpfulCount", "orderId", "comment", "adminReply", "repliedAt"
                )));
                writer.write("\r\n");
                int remaining = exportLimit;
                int page = 1;
                int pageSize = Math.min(500, Math.max(1, exportLimit));
                while (remaining > 0) {
                    int fetchSize = Math.min(pageSize, remaining);
                    List<AdminReviewResponse> batch = safeQuick == null
                            ? reviewService.searchAdminReviewResponses(safeStatus, safeSearch, page, fetchSize)
                            : reviewService.searchAdminReviewResponses(safeStatus, safeSearch, safeQuick, page, fetchSize);
                    if (batch == null || batch.isEmpty()) {
                        break;
                    }
                    for (AdminReviewResponse review : batch) {
                        writer.write(CsvUtils.row(Arrays.asList(
                                review.getId(),
                                review.getCreatedAt(),
                                review.getProductId(),
                                review.getProductName(),
                                review.getUserId(),
                                review.getUsername(),
                                review.getRating(),
                                review.getStatus(),
                                review.getHelpfulCount(),
                                review.getOrderId(),
                                review.getComment(),
                                review.getAdminReply(),
                                review.getRepliedAt()
                        )));
                        writer.write("\r\n");
                    }
                    writer.flush();
                    remaining -= batch.size();
                    if (batch.size() < fetchSize) {
                        break;
                    }
                    page++;
                }
                writer.flush();
            };

            return ResponseEntity.ok()
                    .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=reviews-export.csv")
                    .header("X-Export-Row-Count", String.valueOf(expectedReturned))
                    .header("X-Export-Total", String.valueOf(total))
                    .header("X-Export-Returned", String.valueOf(expectedReturned))
                    .header("X-Export-Truncated", String.valueOf(truncated))
                    .header("X-Export-Limit", String.valueOf(exportLimit))
                    .header(HttpHeaders.ACCESS_CONTROL_EXPOSE_HEADERS,
                            "Content-Disposition,X-Export-Row-Count,X-Export-Truncated,X-Export-Total,X-Export-Returned,X-Export-Limit")
                    .contentType(new MediaType("text", "csv", StandardCharsets.UTF_8))
                    .body(body);
        } catch (RuntimeException e) {
            auditLogService.record("REVIEW_EXPORT", "FAILURE", authentication, "REVIEW", null, request,
                    e.getMessage(), metadata);
            throw e;
        }
    }

    @DeleteMapping("/reviews/{id}")
    public ResponseEntity<?> deleteReview(@PathVariable Long id,
                                          Authentication authentication,
                                          HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.REVIEWS_DELETE_PERMISSION,
                "REVIEW_DELETE", "REVIEW", id, request, null,
                "Missing admin action permission");
        try {
            reviewService.deleteReview(id);
            auditLogService.record("REVIEW_DELETE", "SUCCESS", authentication, "REVIEW", id, request,
                    "Review deleted", null);
        } catch (RuntimeException e) {
            auditLogService.record("REVIEW_DELETE", "FAILURE", authentication, "REVIEW", id, request,
                    e.getMessage(), null);
            throw e;
        }
        return ResponseEntity.ok().build();
    }

    @PutMapping("/reviews/{id}/reply")
    public ResponseEntity<?> replyReview(@PathVariable Long id,
                                         @RequestBody(required = false) Map<String, String> body,
                                         Authentication authentication,
                                         HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.REVIEWS_REPLY_PERMISSION,
                "REVIEW_REPLY", "REVIEW", id, request,
                body == null ? null : "reply=present",
                "Missing admin action permission");
        try {
            AdminReviewResponse review = reviewService.replyReviewForAdmin(id, body == null ? null : body.get("reply"));
            auditLogService.record("REVIEW_REPLY", "SUCCESS", authentication, "REVIEW", id, request,
                    "Review replied", adminReviewAuditMetadata(review));
            return ResponseEntity.ok(review);
        } catch (IllegalArgumentException e) {
            auditLogService.record("REVIEW_REPLY", "FAILURE", authentication, "REVIEW", id, request,
                    e.getMessage(), null);
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        } catch (RuntimeException e) {
            auditLogService.record("REVIEW_REPLY", "FAILURE", authentication, "REVIEW", id, request,
                    e.getMessage(), null);
            throw e;
        }
    }

    @PutMapping("/reviews/{id}/status")
    public ResponseEntity<?> updateReviewStatus(@PathVariable Long id,
                                                @RequestBody(required = false) Map<String, String> body,
                                                Authentication authentication,
                                                HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.REVIEWS_MODERATE_PERMISSION,
                "REVIEW_STATUS_UPDATE", "REVIEW", id, request,
                body == null ? null : "status=" + body.get("status"),
                "Missing admin action permission");
        try {
            String status = body == null ? null : body.get("status");
            AdminReviewResponse review = reviewService.updateReviewStatusForAdmin(id, status);
            auditLogService.record("REVIEW_STATUS_UPDATE", "SUCCESS", authentication, "REVIEW", id, request,
                    "Review status updated", adminReviewAuditMetadata(review));
            return ResponseEntity.ok(review);
        } catch (IllegalArgumentException e) {
            auditLogService.record("REVIEW_STATUS_UPDATE", "FAILURE", authentication, "REVIEW", id, request,
                    e.getMessage(), body == null ? null : "status=" + body.get("status"));
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        } catch (RuntimeException e) {
            auditLogService.record("REVIEW_STATUS_UPDATE", "FAILURE", authentication, "REVIEW", id, request,
                    e.getMessage(), body == null ? null : "status=" + body.get("status"));
            throw e;
        }
    }

    @PostMapping("/reviews/batch-status")
    public ResponseEntity<?> batchUpdateReviewStatus(@RequestBody(required = false) Map<String, Object> body,
                                                     Authentication authentication,
                                                     HttpServletRequest request) {
        String rawStatus = body == null || body.get("status") == null ? null : String.valueOf(body.get("status"));
        String requestMetadata = "status=" + normalizeAdminFilter(rawStatus, 40);
        requireAdminActionPermission(authentication, AdminRoleService.REVIEWS_MODERATE_PERMISSION,
                "REVIEW_BATCH_STATUS", "REVIEW", null, request, requestMetadata,
                "Missing admin action permission");
        if (body == null) {
            auditLogService.record("REVIEW_BATCH_STATUS", "FAILURE", authentication, "REVIEW", null, request,
                    "Batch review status payload is required", requestMetadata);
            return ResponseEntity.badRequest().body(Map.of("error", "Batch review status payload is required"));
        }
        Object rawIdsObj = body.get("reviewIds");
        if (!(rawIdsObj instanceof List<?>)) {
            auditLogService.record("REVIEW_BATCH_STATUS", "FAILURE", authentication, "REVIEW", null, request,
                    "reviewIds must not be empty", requestMetadata);
            return ResponseEntity.badRequest().body(Map.of("error", "reviewIds must not be empty"));
        }
        List<?> rawIds = (List<?>) rawIdsObj;
        if (rawIds.isEmpty()) {
            auditLogService.record("REVIEW_BATCH_STATUS", "FAILURE", authentication, "REVIEW", null, request,
                    "reviewIds must not be empty", requestMetadata);
            return ResponseEntity.badRequest().body(Map.of("error", "reviewIds must not be empty"));
        }
        if (rawIds.size() > 100) {
            auditLogService.record("REVIEW_BATCH_STATUS", "FAILURE", authentication, "REVIEW", null, request,
                    "At most 100 reviews can be updated per batch", requestMetadata + ",size=" + rawIds.size());
            return ResponseEntity.badRequest().body(Map.of("error", "At most 100 reviews can be updated per batch"));
        }
        List<Long> reviewIds = new ArrayList<>(rawIds.size());
        for (Object idValue : rawIds) {
            Long parsedId = null;
            try {
                parsedId = parseBatchId(idValue);
            } catch (Exception ex) {
                log.debug("Invalid reviewId in batch-status payload: {}", idValue, ex);
            }
            if (parsedId == null || parsedId <= 0) {
                auditLogService.record("REVIEW_BATCH_STATUS", "FAILURE", authentication, "REVIEW", null, request,
                        "reviewIds must contain positive IDs", requestMetadata);
                return ResponseEntity.badRequest().body(Map.of("error", "reviewIds must contain positive IDs"));
            }
            reviewIds.add(parsedId);
        }
        try {
            Map<String, Object> result = reviewService.batchUpdateReviewStatus(reviewIds, rawStatus);
            auditLogService.record("REVIEW_BATCH_STATUS", "SUCCESS", authentication, "REVIEW", null, request,
                    "Review statuses updated in batch",
                    "status=" + result.get("status")
                            + ",requested=" + result.get("requestedCount")
                            + ",updated=" + result.get("updatedCount"));
            return ResponseEntity.ok(result);
        } catch (IllegalArgumentException e) {
            auditLogService.record("REVIEW_BATCH_STATUS", "FAILURE", authentication, "REVIEW", null, request,
                    e.getMessage(), requestMetadata);
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        } catch (RuntimeException e) {
            auditLogService.record("REVIEW_BATCH_STATUS", "FAILURE", authentication, "REVIEW", null, request,
                    e.getMessage(), requestMetadata);
            throw e;
        }
    }

    // ==================== Email Delivery Outbox & Replay ====================

    @GetMapping("/email-deliveries")
    public ResponseEntity<Map<String, Object>> listEmailDeliveries(
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String templateType,
            @RequestParam(required = false, defaultValue = "0") int page,
            @RequestParam(required = false, defaultValue = "20") int size,
            Authentication authentication,
            HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.ALERTS_PAGE_PERMISSION,
                "EMAIL_DELIVERIES_VIEW", "EMAIL_DELIVERY", null, request, null,
                "Missing admin alerts permission");
        int safePage = Math.max(0, page);
        int safeSize = Math.max(1, Math.min(size <= 0 ? 20 : size, 100));
        if (emailDeliveryOutboxService == null) {
            Map<String, Object> empty = new LinkedHashMap<>();
            empty.put("items", List.of());
            empty.put("page", safePage);
            empty.put("size", safeSize);
            empty.put("total", 0L);
            empty.put("totalPages", 0);
            empty.put("summary", Map.of("total", 0L, "pendingRetry", 0L, "retrying", 0L, "failed", 0L, "sent", 0L));
            return ResponseEntity.ok(empty);
        }
        String safeStatus = normalizeAdminFilter(status, 40);
        String safeTemplateType = normalizeAdminFilter(templateType, 40);
        return ResponseEntity.ok(emailDeliveryOutboxService.listDeliveries(safeStatus, safeTemplateType, safePage, safeSize));
    }

    @GetMapping("/email-deliveries/{id}")
    public ResponseEntity<?> getEmailDeliveryDetail(@PathVariable Long id,
                                                    Authentication authentication,
                                                    HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.ALERTS_PAGE_PERMISSION,
                "EMAIL_DELIVERY_VIEW", "EMAIL_DELIVERY", id, request, null,
                "Missing admin alerts permission");
        if (id == null || id <= 0) {
            return ResponseEntity.badRequest().body(Map.of("error", "Invalid email delivery ID"));
        }
        if (emailDeliveryOutboxService == null) {
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                    .body(Map.of("error", "Email delivery outbox service unavailable"));
        }
        EmailDeliveryLog entry = emailDeliveryOutboxService.findById(id).orElse(null);
        if (entry == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("error", "Email delivery log not found"));
        }
        return ResponseEntity.ok(emailDeliveryOutboxService.toDeliveryDetail(entry));
    }

    @PostMapping("/email-deliveries/{id}/replay")
    public ResponseEntity<?> replayEmailDelivery(@PathVariable Long id,
                                                 Authentication authentication,
                                                 HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.ALERTS_RESOLVE_PERMISSION,
                "EMAIL_DELIVERY_REPLAY", "EMAIL_DELIVERY", id, request, null,
                "Missing admin alerts resolve permission");
        if (id == null || id <= 0) {
            auditLogService.record("EMAIL_DELIVERY_REPLAY", "FAILURE", authentication, "EMAIL_DELIVERY", id, request,
                    "Invalid email delivery ID", null);
            return ResponseEntity.badRequest().body(Map.of("error", "Invalid email delivery ID"));
        }
        if (emailDeliveryOutboxService == null || orderEmailNotificationService == null) {
            auditLogService.record("EMAIL_DELIVERY_REPLAY", "FAILURE", authentication, "EMAIL_DELIVERY", id, request,
                    "Email delivery outbox service unavailable", null);
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                    .body(Map.of("error", "Email delivery outbox service unavailable"));
        }
        EmailDeliveryLog entry = emailDeliveryOutboxService.findById(id).orElse(null);
        if (entry == null) {
            auditLogService.record("EMAIL_DELIVERY_REPLAY", "FAILURE", authentication, "EMAIL_DELIVERY", id, request,
                    "Email delivery log not found", null);
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", "Email delivery log not found"));
        }
        if (EmailDeliveryLog.STATUS_SENT.equalsIgnoreCase(entry.getStatus())) {
            auditLogService.record("EMAIL_DELIVERY_REPLAY", "FAILURE", authentication, "EMAIL_DELIVERY", id, request,
                    "Email delivery has already been sent", "status=SENT");
            return ResponseEntity.status(HttpStatus.CONFLICT)
                    .body(Map.of("error", "Email delivery has already been sent"));
        }
        if (EmailDeliveryLog.STATUS_RETRYING.equalsIgnoreCase(entry.getStatus())) {
            auditLogService.record("EMAIL_DELIVERY_REPLAY", "FAILURE", authentication, "EMAIL_DELIVERY", id, request,
                    "Email delivery is currently being retried", "status=RETRYING");
            return ResponseEntity.status(HttpStatus.CONFLICT)
                    .body(Map.of("error", "Email delivery is currently being retried"));
        }
        if (!emailDeliveryOutboxService.claimForManualReplay(id)) {
            auditLogService.record("EMAIL_DELIVERY_REPLAY", "FAILURE", authentication, "EMAIL_DELIVERY", id, request,
                    "Email delivery is already sent or currently being retried",
                    "status=" + entry.getStatus());
            return ResponseEntity.status(HttpStatus.CONFLICT)
                    .body(Map.of("error", "Email delivery is already sent or currently being retried"));
        }
        OrderEmailNotificationService.EmailReplayResult replayResult = executeSafeEmailReplay(entry);
        boolean replayed = replayResult.isSucceeded();
        EmailDeliveryLog updated = emailDeliveryOutboxService.markReplayed(
                id, replayed, replayed ? null : replayResult.getErrorMessage());
        Map<String, Object> item = emailDeliveryOutboxService.toDeliveryItem(updated);
        Map<String, Object> response = new LinkedHashMap<>(item);
        response.put("replayed", replayed);
        response.put("delivery", item);
        auditLogService.record("EMAIL_DELIVERY_REPLAY", replayed ? "SUCCESS" : "FAILURE",
                authentication, "EMAIL_DELIVERY", id, request,
                replayed ? "Email delivery replayed" : "Email delivery replay failed",
                "templateType=" + updated.getTemplateType()
                        + ",status=" + updated.getStatus()
                        + ",attemptCount=" + updated.getAttemptCount()
                        + ",replayed=" + replayed);
        return ResponseEntity.ok(response);
    }

    @PostMapping("/email-deliveries/batch-replay")
    public ResponseEntity<?> batchReplayEmailDeliveries(@RequestBody(required = false) Map<String, Object> body,
                                                        Authentication authentication,
                                                        HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.ALERTS_RESOLVE_PERMISSION,
                "EMAIL_DELIVERY_BATCH_REPLAY", "EMAIL_DELIVERY", null, request, null,
                "Missing admin alerts resolve permission");
        if (body == null || !(body.get("ids") instanceof Collection<?>)) {
            auditLogService.record("EMAIL_DELIVERY_BATCH_REPLAY", "FAILURE", authentication, "EMAIL_DELIVERY", null,
                    request, "ids list is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "ids list is required"));
        }
        Collection<?> rawIds = (Collection<?>) body.get("ids");
        if (rawIds.isEmpty()) {
            auditLogService.record("EMAIL_DELIVERY_BATCH_REPLAY", "FAILURE", authentication, "EMAIL_DELIVERY", null,
                    request, "ids list must not be empty", null);
            return ResponseEntity.badRequest().body(Map.of("error", "ids list must not be empty"));
        }
        if (rawIds.size() > EMAIL_BATCH_REPLAY_MAX_IDS) {
            String message = "Batch replay accepts at most " + EMAIL_BATCH_REPLAY_MAX_IDS + " IDs per request";
            auditLogService.record("EMAIL_DELIVERY_BATCH_REPLAY", "FAILURE", authentication, "EMAIL_DELIVERY", null,
                    request, message, "requested=" + rawIds.size());
            return ResponseEntity.badRequest().body(Map.of("error", message));
        }
        Set<Long> uniqueIds = new LinkedHashSet<>();
        for (Object rawId : rawIds) {
            Long parsedId = parsePositiveLongId(rawId);
            if (parsedId == null) {
                auditLogService.record("EMAIL_DELIVERY_BATCH_REPLAY", "FAILURE", authentication, "EMAIL_DELIVERY", null,
                        request, "All email delivery IDs must be positive integers", null);
                return ResponseEntity.badRequest().body(Map.of("error", "All email delivery IDs must be positive integers"));
            }
            uniqueIds.add(parsedId);
        }
        if (emailDeliveryOutboxService == null || orderEmailNotificationService == null) {
            auditLogService.record("EMAIL_DELIVERY_BATCH_REPLAY", "FAILURE", authentication, "EMAIL_DELIVERY", null,
                    request, "Email delivery outbox service unavailable", "requested=" + uniqueIds.size());
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                    .body(Map.of("error", "Email delivery outbox service unavailable"));
        }

        int replayedCount = 0;
        int skippedCount = 0;
        int failedCount = 0;
        List<Map<String, Object>> results = new ArrayList<>(uniqueIds.size());
        for (Long id : uniqueIds) {
            EmailDeliveryLog entry = emailDeliveryOutboxService.findById(id).orElse(null);
            if (entry == null) {
                skippedCount++;
                results.add(buildBatchReplayItemResult(id, "SKIPPED", "NOT_FOUND", null, "Email delivery log not found"));
                continue;
            }
            if (EmailDeliveryLog.STATUS_SENT.equalsIgnoreCase(entry.getStatus())) {
                skippedCount++;
                results.add(buildBatchReplayItemResult(id, "SKIPPED", EmailDeliveryLog.STATUS_SENT,
                        entry.getAttemptCount(), "Email delivery has already been sent"));
                continue;
            }
            if (EmailDeliveryLog.STATUS_RETRYING.equalsIgnoreCase(entry.getStatus())) {
                skippedCount++;
                results.add(buildBatchReplayItemResult(id, "SKIPPED", EmailDeliveryLog.STATUS_RETRYING,
                        entry.getAttemptCount(), "Email delivery is currently being retried"));
                continue;
            }
            if (!emailDeliveryOutboxService.claimForManualReplay(id)) {
                skippedCount++;
                results.add(buildBatchReplayItemResult(id, "SKIPPED", entry.getStatus(),
                        entry.getAttemptCount(), "Email delivery is already sent or currently being retried"));
                continue;
            }
            OrderEmailNotificationService.EmailReplayResult replayResult = executeSafeEmailReplay(entry);
            boolean succeeded = replayResult.isSucceeded();
            EmailDeliveryLog updated = emailDeliveryOutboxService.markReplayed(
                    id, succeeded, succeeded ? null : replayResult.getErrorMessage());
            if (succeeded) {
                replayedCount++;
                results.add(buildBatchReplayItemResult(id, "REPLAYED", updated.getStatus(),
                        updated.getAttemptCount(), null));
            } else {
                failedCount++;
                results.add(buildBatchReplayItemResult(id, "FAILED", updated.getStatus(),
                        updated.getAttemptCount(), updated.getLastError()));
            }
        }

        Map<String, Object> response = new LinkedHashMap<>();
        response.put("requested", uniqueIds.size());
        response.put("replayed", replayedCount);
        response.put("skipped", skippedCount);
        response.put("failed", failedCount);
        response.put("results", results);
        auditLogService.record("EMAIL_DELIVERY_BATCH_REPLAY", "SUCCESS", authentication, "EMAIL_DELIVERY", null, request,
                "Batch email delivery replay completed",
                "requested=" + uniqueIds.size()
                        + ",replayed=" + replayedCount
                        + ",skipped=" + skippedCount
                        + ",failed=" + failedCount);
        return ResponseEntity.ok(response);
    }

    @DeleteMapping("/email-deliveries/purge")
    public ResponseEntity<?> purgeEmailDeliveries(
            @RequestParam(required = false, defaultValue = "30") int olderThanDays,
            @RequestParam(required = false) String status,
            Authentication authentication,
            HttpServletRequest request) {
        String safeStatusParam = normalizeAdminFilter(status, 24);
        String requestMetadata = "olderThanDays=" + olderThanDays + ",status=" + safeAuditFilter(safeStatusParam);
        requireAdminActionPermission(authentication, AdminRoleService.ALERTS_PURGE_PERMISSION,
                "EMAIL_DELIVERY_PURGE", "EMAIL_DELIVERY", null, request, requestMetadata,
                "Missing admin alerts purge permission");
        if (olderThanDays < 1) {
            auditLogService.record("EMAIL_DELIVERY_PURGE", "FAILURE", authentication, "EMAIL_DELIVERY", null, request,
                    "olderThanDays must be at least 1", requestMetadata);
            return ResponseEntity.badRequest().body(Map.of("error", "olderThanDays must be at least 1"));
        }
        String normalizedStatus = safeStatusParam == null ? null : safeStatusParam.toUpperCase(Locale.ROOT);
        if (normalizedStatus != null
                && !EmailDeliveryLog.STATUS_SENT.equals(normalizedStatus)
                && !EmailDeliveryLog.STATUS_FAILED.equals(normalizedStatus)) {
            auditLogService.record("EMAIL_DELIVERY_PURGE", "FAILURE", authentication, "EMAIL_DELIVERY", null, request,
                    "status must be SENT or FAILED", requestMetadata);
            return ResponseEntity.badRequest().body(Map.of("error", "status must be SENT or FAILED"));
        }
        if (emailDeliveryOutboxService == null) {
            auditLogService.record("EMAIL_DELIVERY_PURGE", "FAILURE", authentication, "EMAIL_DELIVERY", null, request,
                    "Email delivery outbox service unavailable", requestMetadata);
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                    .body(Map.of("error", "Email delivery outbox service unavailable"));
        }
        int deleted = emailDeliveryOutboxService.purgeDeliveries(olderThanDays, normalizedStatus);
        Map<String, Object> response = new LinkedHashMap<>();
        response.put("deleted", deleted);
        response.put("olderThanDays", olderThanDays);
        response.put("status", normalizedStatus);
        auditLogService.record("EMAIL_DELIVERY_PURGE", "SUCCESS", authentication, "EMAIL_DELIVERY", null, request,
                "Email delivery logs purged",
                "olderThanDays=" + olderThanDays
                        + ",status=" + (normalizedStatus == null ? "ALL_TERMINAL" : normalizedStatus)
                        + ",deleted=" + deleted);
        return ResponseEntity.ok(response);
    }

    private OrderEmailNotificationService.EmailReplayResult executeSafeEmailReplay(EmailDeliveryLog entry) {
        try {
            OrderEmailNotificationService.EmailReplayResult result = orderEmailNotificationService.replayEmailDelivery(entry);
            return result == null
                    ? OrderEmailNotificationService.EmailReplayResult.failed("SMTP delivery replay failed")
                    : result;
        } catch (RuntimeException ex) {
            String message = ex.getMessage() == null || ex.getMessage().isBlank()
                    ? ex.getClass().getSimpleName()
                    : ex.getClass().getSimpleName() + ": " + ex.getMessage().trim();
            return OrderEmailNotificationService.EmailReplayResult.failed(message);
        }
    }

    private Long parsePositiveLongId(Object rawId) {
        if (rawId == null) {
            return null;
        }
        try {
            long value;
            if (rawId instanceof Number) {
                double d = ((Number) rawId).doubleValue();
                if (Double.isNaN(d) || Double.isInfinite(d) || Math.floor(d) != d) {
                    return null;
                }
                value = ((Number) rawId).longValue();
            } else {
                String str = String.valueOf(rawId).trim();
                if (str.isEmpty()) {
                    return null;
                }
                value = Long.parseLong(str);
            }
            return value > 0 ? value : null;
        } catch (NumberFormatException ex) {
            return null;
        }
    }

    private Map<String, Object> buildBatchReplayItemResult(Long id,
                                                           String outcome,
                                                           String status,
                                                           Integer attemptCount,
                                                           String message) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("id", id);
        item.put("outcome", outcome);
        item.put("status", status);
        if (attemptCount != null) {
            item.put("attemptCount", attemptCount);
        }
        if (message != null && !message.isBlank()) {
            item.put("FAILED".equals(outcome) ? "error" : "reason", message);
        }
        return item;
    }

    @GetMapping("/pet-gallery")
    public ResponseEntity<Map<String, Object>> getGalleryPhotos(@RequestParam(required = false) String status,
                                                                @RequestParam(required = false) String source,
                                                                @RequestParam(required = false) String keyword,
                                                                @RequestParam(defaultValue = "1") int page,
                                                                @RequestParam(defaultValue = "12") int size) {
        int safeSize = resolveAdminPageSize("admin.pet-gallery.page-max-size", size, 12);
        int safePage = Math.max(1, page);
        Page<PetGalleryPhoto> result = petGalleryService.findForAdmin(status, source, keyword, safePage - 1, safeSize);
        if (result.getTotalPages() > 0 && safePage > result.getTotalPages()) {
            safePage = result.getTotalPages();
            result = petGalleryService.findForAdmin(status, source, keyword, safePage - 1, safeSize);
        }
        Map<String, Object> response = new LinkedHashMap<>();
        response.put("items", result.getContent());
        response.put("total", result.getTotalElements());
        response.put("page", safePage);
        response.put("size", result.getSize());
        response.put("totalPages", result.getTotalPages());
        response.put("summary", petGalleryService.summarizeForAdmin(status, source, keyword));
        return ResponseEntity.ok(response);
    }

    @PutMapping("/pet-gallery/{id}/status")
    public ResponseEntity<?> updateGalleryPhotoStatus(@PathVariable Long id,
                                                      @RequestBody(required = false) Map<String, String> body,
                                                      Authentication authentication,
                                                      HttpServletRequest httpRequest) {
        String rawStatus = body == null ? null : body.get("status");
        requireAnyAdminPermission(authentication,
                List.of("pet-gallery", AdminRoleService.PET_GALLERY_DELETE_PERMISSION),
                "PET_GALLERY_PHOTO_STATUS_UPDATE", "PET_GALLERY", id, httpRequest,
                "status=" + rawStatus,
                "Missing admin action permission");
        if (body == null || rawStatus == null || rawStatus.isBlank()) {
            auditLogService.record("PET_GALLERY_PHOTO_STATUS_UPDATE", "FAILURE", authentication, "PET_GALLERY", id, httpRequest,
                    "status must be ACTIVE or HIDDEN", null);
            return ResponseEntity.badRequest().body(Map.of("error", "status must be ACTIVE or HIDDEN"));
        }
        try {
            PetGalleryPhoto updated = petGalleryService.adminUpdatePhotoStatus(id, rawStatus);
            auditLogService.record("PET_GALLERY_PHOTO_STATUS_UPDATE", "SUCCESS", authentication, "PET_GALLERY", id, httpRequest,
                    "Gallery photo status updated", "status=" + updated.getStatus());
            return ResponseEntity.ok(updated);
        } catch (ResponseStatusException e) {
            auditLogService.record("PET_GALLERY_PHOTO_STATUS_UPDATE", "FAILURE", authentication, "PET_GALLERY", id, httpRequest,
                    e.getReason(), "status=" + rawStatus);
            return ResponseEntity.status(e.getStatus()).body(Map.of("error", e.getReason() != null ? e.getReason() : "Photo not found"));
        } catch (IllegalArgumentException | IllegalStateException e) {
            auditLogService.record("PET_GALLERY_PHOTO_STATUS_UPDATE", "FAILURE", authentication, "PET_GALLERY", id, httpRequest,
                    e.getMessage(), "status=" + rawStatus);
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @DeleteMapping("/pet-gallery/{id}")
    public ResponseEntity<?> deleteGalleryPhoto(@PathVariable Long id,
                                                 Authentication authentication,
                                                 HttpServletRequest httpRequest) {
        requireAdminActionPermission(authentication, AdminRoleService.PET_GALLERY_DELETE_PERMISSION,
                "PET_GALLERY_PHOTO_DELETE", "PET_GALLERY", id, httpRequest, null,
                "Missing admin action permission");
        try {
            petGalleryService.adminDeletePhoto(id);
            auditLogService.record("PET_GALLERY_PHOTO_DELETE", "SUCCESS", authentication, "PET_GALLERY", id, httpRequest,
                    "Gallery photo deleted by admin", null);
            return ResponseEntity.ok(Map.of("message", "Photo deleted"));
        } catch (Exception e) {
            auditLogService.record("PET_GALLERY_PHOTO_DELETE", "FAILURE", authentication, "PET_GALLERY", id, httpRequest,
                    e.getMessage(), null);
            throw e;
        }
    }

    @PostMapping("/pet-birthday-coupons/reissue")
    public ResponseEntity<?> reissuePetBirthdayCoupons(@RequestBody(required = false) Map<String, Object> body,
                                                        Authentication authentication,
                                                        HttpServletRequest httpRequest) {
        requireAdminActionPermission(authentication, AdminRoleService.COUPONS_BIRTHDAY_REISSUE_PERMISSION,
                "PET_BIRTHDAY_COUPON_REISSUE", "COUPON", null, httpRequest,
                body == null ? null : "payload=present",
                "Missing admin action permission");
        if (body == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "Pet birthday coupon reissue payload is required"));
        }
        try {
            Long userId = body.get("userId") != null ? Long.valueOf(body.get("userId").toString()) : null;
            String dateStr = body.get("date") != null ? body.get("date").toString() : null;
            LocalDate date = dateStr != null ? LocalDate.parse(dateStr) : LocalDate.now();
            int granted = petBirthdayCouponService.reissueBirthdayCoupons(userId, date);
            auditLogService.record("PET_BIRTHDAY_COUPON_REISSUE", "SUCCESS", authentication, "COUPON", null, httpRequest,
                    "Pet birthday coupons reissued", "userId=" + userId + ",date=" + date + ",granted=" + granted);
            return ResponseEntity.ok(Map.of("granted", granted));
        } catch (IllegalArgumentException | IllegalStateException | DateTimeParseException e) {
            auditLogService.record("PET_BIRTHDAY_COUPON_REISSUE", "FAILURE", authentication, "COUPON", null, httpRequest,
                    e.getMessage(), "payload=invalid");
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }
}
