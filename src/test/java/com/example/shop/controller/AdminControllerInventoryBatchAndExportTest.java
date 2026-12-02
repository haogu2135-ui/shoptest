package com.example.shop.controller;

import com.example.shop.config.AdminPermissionInterceptor;
import com.example.shop.config.ApiErrorResponseFactory;
import com.example.shop.config.GlobalApiExceptionHandler;
import com.example.shop.dto.AdminProductBatchStockRequest;
import com.example.shop.dto.AdminProductBatchStockResponse;
import com.example.shop.entity.Category;
import com.example.shop.entity.LogisticsCarrier;
import com.example.shop.entity.Order;
import com.example.shop.entity.OrderItem;
import com.example.shop.entity.Product;
import com.example.shop.entity.SecurityAuditLog;
import com.example.shop.entity.User;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.AdminRoleService;
import com.example.shop.service.BrandService;
import com.example.shop.service.CategoryService;
import com.example.shop.service.CouponService;
import com.example.shop.service.LogisticsCarrierService;
import com.example.shop.service.NotificationService;
import com.example.shop.service.OrderItemService;
import com.example.shop.service.OrderService;
import com.example.shop.service.PaymentService;
import com.example.shop.service.PetBirthdayCouponService;
import com.example.shop.service.PetGalleryService;
import com.example.shop.service.ProductQuestionService;
import com.example.shop.service.ProductService;
import com.example.shop.service.ProductUrlImportService;
import com.example.shop.service.ReviewService;
import com.example.shop.service.RuntimeConfigService;
import com.example.shop.service.SecurityAuditLogService;
import com.example.shop.service.SystemAlertService;
import com.example.shop.service.UserService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.server.ResponseStatusException;

import javax.servlet.http.HttpServletRequest;
import javax.validation.Valid;
import java.lang.reflect.Method;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.hamcrest.Matchers.containsString;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.same;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.asyncDispatch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class AdminControllerInventoryBatchAndExportTest {
    private final ObjectMapper objectMapper = new ObjectMapper();
    private UserService userService;
    private OrderService orderService;
    private OrderItemService orderItemService;
    private LogisticsCarrierService logisticsCarrierService;
    private CategoryService categoryService;
    private ProductService productService;
    private SecurityAuditLogService auditLogService;
    private AdminRoleService adminRoleService;
    private RuntimeConfigService runtimeConfig;
    private AdminController controller;
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        userService = mock(UserService.class);
        orderService = mock(OrderService.class);
        orderItemService = mock(OrderItemService.class);
        logisticsCarrierService = mock(LogisticsCarrierService.class);
        categoryService = mock(CategoryService.class);
        productService = mock(ProductService.class);
        auditLogService = mock(SecurityAuditLogService.class);
        adminRoleService = mock(AdminRoleService.class);
        runtimeConfig = mock(RuntimeConfigService.class);
        when(runtimeConfig.getInt("admin.products.batch-stock-max-size", 100)).thenReturn(100);
        when(runtimeConfig.getInt("admin.products.inventory-export-max-rows", 10000)).thenReturn(10000);
        when(runtimeConfig.getInt("admin.users.export-max-rows", 10000)).thenReturn(10000);
        when(runtimeConfig.getInt("admin.orders.export-max-rows", 5000)).thenReturn(5000);
        when(runtimeConfig.getInt("admin.categories.list-max-rows", 500)).thenReturn(500);
        when(runtimeConfig.getInt("admin.logistics-carriers.list-max-rows", 500)).thenReturn(500);

        controller = new AdminController(
                userService,
                orderService,
                orderItemService,
                mock(BrandService.class),
                categoryService,
                productService,
                mock(ProductQuestionService.class),
                mock(ProductUrlImportService.class),
                mock(ReviewService.class),
                mock(CouponService.class),
                mock(NotificationService.class),
                mock(PetBirthdayCouponService.class),
                mock(PetGalleryService.class),
                mock(PaymentService.class),
                logisticsCarrierService,
                auditLogService,
                adminRoleService,
                mock(PaymentRepository.class),
                runtimeConfig
        );

        mockMvc = MockMvcBuilders
                .standaloneSetup(controller)
                .setControllerAdvice(new GlobalApiExceptionHandler(
                        new ApiErrorResponseFactory(),
                        mock(SystemAlertService.class)))
                .build();
    }

    @Test
    void batchAdjustStockEndpointUsesValidAnnotationOnDto() throws Exception {
        Method method = AdminController.class.getMethod("batchAdjustProductStock",
                AdminProductBatchStockRequest.class, Authentication.class, HttpServletRequest.class);

        assertTrue(method.getParameters()[0].isAnnotationPresent(Valid.class),
                "batchAdjustProductStock request body must declare @Valid");
    }

    @Test
    void batchAdjustStockSucceedsViaMockMvcAndAuditsSuccess() throws Exception {
        Authentication auth = adminAuthentication();
        when(adminRoleService.hasPermission(1L, AdminRoleService.PRODUCTS_WRITE_PERMISSION)).thenReturn(true);
        when(productService.batchAdjustStock(List.of(10L, 11L), "INCREASE", 5, 100))
                .thenReturn(AdminProductBatchStockResponse.of(List.of(10L, 11L), List.of(), 100));

        mockMvc.perform(post("/admin/products/batch-stock")
                        .principal(auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"productIds\":[10,11],\"mode\":\"increase\",\"amount\":5}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(2))
                .andExpect(jsonPath("$.failed").value(0))
                .andExpect(jsonPath("$.requested").value(2))
                .andExpect(jsonPath("$.max").value(100))
                .andExpect(jsonPath("$.updatedIds[0]").value(10))
                .andExpect(jsonPath("$.updatedIds[1]").value(11))
                .andExpect(jsonPath("$.failedIds").isEmpty());

        ArgumentCaptor<String> metadata = ArgumentCaptor.forClass(String.class);
        verify(auditLogService).record(
                eq("PRODUCT_BATCH_STOCK_UPDATE"),
                eq("SUCCESS"),
                same(auth),
                eq("PRODUCT"),
                isNull(),
                any(HttpServletRequest.class),
                eq("Product batch stock updated"),
                metadata.capture()
        );
        assertTrue(metadata.getValue().contains("mode=INCREASE"));
        assertTrue(metadata.getValue().contains("amount=5"));
        assertTrue(metadata.getValue().contains("success=2"));
        assertTrue(metadata.getValue().contains("failed=0"));
    }

    @Test
    void batchAdjustStockAuditsFailureOnPartialFailure() throws Exception {
        Authentication auth = adminAuthentication();
        when(adminRoleService.hasPermission(1L, AdminRoleService.PRODUCTS_WRITE_PERMISSION)).thenReturn(true);
        when(productService.batchAdjustStock(List.of(10L, 999L), "DECREASE", 25, 100))
                .thenReturn(AdminProductBatchStockResponse.of(List.of(10L), List.of(999L), 100));

        mockMvc.perform(post("/admin/products/batch-stock")
                        .principal(auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"productIds\":[10,999],\"mode\":\"DECREASE\",\"amount\":25}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(1))
                .andExpect(jsonPath("$.failed").value(1))
                .andExpect(jsonPath("$.requested").value(2))
                .andExpect(jsonPath("$.updatedIds[0]").value(10))
                .andExpect(jsonPath("$.failedIds[0]").value(999));

        verify(auditLogService).record(
                eq("PRODUCT_BATCH_STOCK_UPDATE"),
                eq("FAILURE"),
                same(auth),
                eq("PRODUCT"),
                isNull(),
                any(HttpServletRequest.class),
                eq("Product batch stock updated"),
                any(String.class)
        );
    }

    @Test
    void batchAdjustStockReturnsForbiddenWhenMissingProductsWritePermission() throws Exception {
        Authentication auth = adminAuthentication();
        when(adminRoleService.hasPermission(1L, AdminRoleService.PRODUCTS_WRITE_PERMISSION)).thenReturn(false);

        mockMvc.perform(post("/admin/products/batch-stock")
                        .principal(auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"productIds\":[1],\"mode\":\"SET\",\"amount\":10}"))
                .andExpect(status().isForbidden());

        verify(productService, never()).batchAdjustStock(any(), any(), any(), anyInt());
        verify(auditLogService).record(
                eq("PRODUCT_BATCH_STOCK_UPDATE"),
                eq("FAILURE"),
                same(auth),
                eq("PRODUCT"),
                isNull(),
                any(HttpServletRequest.class),
                eq("Missing admin action permission"),
                any(String.class)
        );
    }

    @Test
    void batchAdjustStockRejectsOver100IdsInvalidModeAndInvalidAmount() throws Exception {
        Authentication auth = adminAuthentication();
        when(adminRoleService.hasPermission(1L, AdminRoleService.PRODUCTS_WRITE_PERMISSION)).thenReturn(true);

        List<Long> oversized = new ArrayList<>();
        for (long i = 1; i <= 101; i++) {
            oversized.add(i);
        }
        String oversizedPayload = objectMapper.writeValueAsString(Map.of(
                "productIds", oversized,
                "mode", "SET",
                "amount", 10
        ));

        mockMvc.perform(post("/admin/products/batch-stock")
                        .principal(auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(oversizedPayload))
                .andExpect(status().isBadRequest());

        mockMvc.perform(post("/admin/products/batch-stock")
                        .principal(auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"productIds\":[],\"mode\":\"SET\",\"amount\":10}"))
                .andExpect(status().isBadRequest());

        mockMvc.perform(post("/admin/products/batch-stock")
                        .principal(auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"productIds\":[1],\"mode\":\"MULTIPLY\",\"amount\":10}"))
                .andExpect(status().isBadRequest());

        mockMvc.perform(post("/admin/products/batch-stock")
                        .principal(auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"productIds\":[1],\"mode\":\"SET\",\"amount\":-1}"))
                .andExpect(status().isBadRequest());

        mockMvc.perform(post("/admin/products/batch-stock")
                        .principal(auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"productIds\":[1],\"mode\":\"SET\",\"amount\":1000001}"))
                .andExpect(status().isBadRequest());

        mockMvc.perform(post("/admin/products/batch-stock")
                        .principal(auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"productIds\":[0],\"mode\":\"SET\",\"amount\":5}"))
                .andExpect(status().isBadRequest());

        verify(productService, never()).batchAdjustStock(any(), any(), any(), anyInt());

        AdminProductBatchStockRequest directOversized = new AdminProductBatchStockRequest();
        directOversized.setProductIds(oversized);
        directOversized.setMode("SET");
        directOversized.setAmount(10);
        ResponseEntity<?> directResponse = controller.batchAdjustProductStock(
                directOversized, auth, new MockHttpServletRequest());
        assertEquals(HttpStatus.BAD_REQUEST, directResponse.getStatusCode());
        Map<?, ?> directBody = (Map<?, ?>) directResponse.getBody();
        assertNotNull(directBody);
        assertEquals("too many productIds", directBody.get("error"));
        assertEquals(100, directBody.get("max"));
    }

    @Test
    void exportInventoryReturnsBomFormulaSafeCsvWithHeadersAndAuditsSuccess() throws Exception {
        Authentication auth = adminAuthentication();
        when(adminRoleService.hasPermission(1L, AdminRoleService.PRODUCTS_PAGE_PERMISSION)).thenReturn(true);
        Category dogFood = new Category();
        dogFood.setId(3L);
        dogFood.setName("=Dog, Food");
        when(categoryService.findAll(500)).thenReturn(List.of(dogFood));

        Product p1 = product(101L, "=SUM(A1:A2)", "+Acme", 3L, new BigDecimal("19.50"), 0, "ACTIVE",
                LocalDateTime.of(2026, 5, 1, 10, 30));
        Product p2 = product(102L, "-Critical Harness", "@BrandX", 3L, new BigDecimal("29.00"), 5, "ACTIVE",
                LocalDateTime.of(2026, 5, 2, 11, 0));
        Product p3 = product(103L, "\tTab Bowl", "\rCarriageBrand", 99L, new BigDecimal("9.99"), 8, "INACTIVE",
                LocalDateTime.of(2026, 5, 3, 12, 0));
        Product p4 = product(104L, "Healthy \"Leash\", Pro", "PetCo", 3L, new BigDecimal("49.99"), 10, "ACTIVE",
                LocalDateTime.of(2026, 5, 4, 13, 0));

        when(productService.countAdminInventoryProducts("leash", 3L, "critical")).thenReturn(4L);
        when(productService.findAdminInventoryProducts("leash", 3L, "critical", 0, 500))
                .thenReturn(List.of(p1, p2, p3, p4));

        MvcResult asyncResult = mockMvc.perform(get("/admin/products/inventory/export")
                        .principal(auth)
                        .param("keyword", "leash")
                        .param("categoryId", "3")
                        .param("level", "critical"))
                .andExpect(request().asyncStarted())
                .andReturn();
        MvcResult result = mockMvc.perform(asyncDispatch(asyncResult))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.CONTENT_TYPE, containsString("text/csv")))
                .andExpect(header().string(HttpHeaders.CONTENT_TYPE, containsString("UTF-8")))
                .andExpect(header().string(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"inventory-export.csv\""))
                .andExpect(header().string("X-Export-Total", "4"))
                .andExpect(header().string("X-Export-Returned", "4"))
                .andExpect(header().string("X-Export-Truncated", "false"))
                .andExpect(header().string("X-Export-Limit", "10000"))
                .andReturn();

        byte[] rawBytes = result.getResponse().getContentAsByteArray();
        assertTrue(rawBytes.length > 3);
        assertEquals((byte) 0xEF, rawBytes[0]);
        assertEquals((byte) 0xBB, rawBytes[1]);
        assertEquals((byte) 0xBF, rawBytes[2]);

        String csv = new String(rawBytes, StandardCharsets.UTF_8);
        assertTrue(csv.startsWith("\uFEFFID,Name,Brand,Category,Price,Stock,Level,Status,UpdatedAt\r\n"));
        assertTrue(csv.contains("101,'=SUM(A1:A2),'+Acme,\"'=Dog, Food\",19.50,0,out,ACTIVE,2026-05-01T10:30\r\n"));
        assertTrue(csv.contains("102,'-Critical Harness,'@BrandX,\"'=Dog, Food\",29.00,5,critical,ACTIVE,2026-05-02T11:00\r\n"));
        assertTrue(csv.contains("103,'\tTab Bowl,\"'\rCarriageBrand\",#99,9.99,8,low,INACTIVE,2026-05-03T12:00\r\n"));
        assertTrue(csv.contains("104,\"Healthy \"\"Leash\"\", Pro\",PetCo,\"'=Dog, Food\",49.99,10,healthy,ACTIVE,2026-05-04T13:00\r\n"));

        verify(auditLogService).record(
                eq("PRODUCT_INVENTORY_EXPORT"),
                eq("SUCCESS"),
                same(auth),
                eq("PRODUCT"),
                isNull(),
                any(HttpServletRequest.class),
                eq("Inventory exported"),
                any(String.class)
        );
    }

    @Test
    void exportInventoryRejectsInvalidLevelWith400AndAuditsFailure() throws Exception {
        Authentication auth = adminAuthentication();
        when(adminRoleService.hasPermission(1L, AdminRoleService.PRODUCTS_PAGE_PERMISSION)).thenReturn(true);

        mockMvc.perform(get("/admin/products/inventory/export")
                        .principal(auth)
                        .param("level", "super-low"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(containsString("level must be one of out, critical, low, healthy")));

        verify(productService, never()).countAdminInventoryProducts(any(), any(), any());
        verify(auditLogService).record(
                eq("PRODUCT_INVENTORY_EXPORT"),
                eq("FAILURE"),
                same(auth),
                eq("PRODUCT"),
                isNull(),
                any(HttpServletRequest.class),
                eq("level must be one of out, critical, low, healthy"),
                any(String.class)
        );
    }

    @Test
    void exportInventoryRejectsNonPositiveCategoryIdWith400() throws Exception {
        Authentication auth = adminAuthentication();
        when(adminRoleService.hasPermission(1L, AdminRoleService.PRODUCTS_PAGE_PERMISSION)).thenReturn(true);

        mockMvc.perform(get("/admin/products/inventory/export")
                        .principal(auth)
                        .param("categoryId", "0"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(containsString("categoryId must be greater than 0")));

        verify(productService, never()).countAdminInventoryProducts(any(), any(), any());
    }

    @Test
    void exportInventoryReturnsForbiddenWhenMissingProductsPermission() {
        Authentication auth = adminAuthentication();
        when(adminRoleService.hasPermission(1L, AdminRoleService.PRODUCTS_PAGE_PERMISSION)).thenReturn(false);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () ->
                controller.exportProductInventory(null, null, null, auth, new MockHttpServletRequest()));
        assertEquals(HttpStatus.FORBIDDEN, ex.getStatus());
        verify(productService, never()).countAdminInventoryProducts(any(), any(), any());
    }

    @Test
    void exportInventoryReturns413WhenExceedingExportMaxRows() throws Exception {
        Authentication auth = adminAuthentication();
        when(adminRoleService.hasPermission(1L, AdminRoleService.PRODUCTS_PAGE_PERMISSION)).thenReturn(true);
        when(runtimeConfig.getInt("admin.products.inventory-export-max-rows", 10000)).thenReturn(50);
        when(productService.countAdminInventoryProducts(null, null, null)).thenReturn(51L);

        MvcResult asyncResult = mockMvc.perform(get("/admin/products/inventory/export").principal(auth))
                .andExpect(request().asyncStarted())
                .andReturn();
        mockMvc.perform(asyncDispatch(asyncResult))
                .andExpect(status().isPayloadTooLarge())
                .andExpect(header().string("X-Export-Total", "51"))
                .andExpect(header().string("X-Export-Returned", "0"))
                .andExpect(header().string("X-Export-Truncated", "true"))
                .andExpect(header().string("X-Export-Limit", "50"));

        verify(productService, never()).findAdminInventoryProducts(any(), any(), any(), anyInt());
        verify(productService, never()).findAdminInventoryProducts(any(), any(), any(), anyInt(), anyInt());
    }

    @Test
    void exportInventoryUsersOrdersAndAuditLogsStreamInPaged500RowBatches() throws Exception {
        Authentication auth = adminAuthentication();
        when(adminRoleService.hasPermission(1L, AdminRoleService.PRODUCTS_PAGE_PERMISSION)).thenReturn(true);
        when(adminRoleService.hasPermission(1L, AdminRoleService.USERS_EXPORT_PERMISSION)).thenReturn(true);
        when(adminRoleService.hasPermission(1L, AdminRoleService.ORDER_EXPORT_PERMISSION)).thenReturn(true);
        when(adminRoleService.hasPermission(1L, AdminRoleService.AUDIT_LOGS_EXPORT_PERMISSION)).thenReturn(true);
        when(categoryService.findAll(500)).thenReturn(List.of());

        List<Product> invBatch1 = new ArrayList<>(500);
        for (int i = 1; i <= 500; i++) {
            invBatch1.add(product((long) i, "Item " + i, "Brand", 1L, new BigDecimal("10.00"), 10, "ACTIVE", null));
        }
        List<Product> invBatch2 = List.of(
                product(501L, "=FormulaTail", "Brand", 1L, new BigDecimal("10.00"), 0, "ACTIVE", null));
        when(productService.countAdminInventoryProducts(null, null, null)).thenReturn(501L);
        when(productService.findAdminInventoryProducts(null, null, null, 0, 500)).thenReturn(invBatch1);
        when(productService.findAdminInventoryProducts(null, null, null, 1, 500)).thenReturn(invBatch2);

        MvcResult invAsync = mockMvc.perform(get("/admin/products/inventory/export").principal(auth))
                .andExpect(request().asyncStarted())
                .andReturn();
        MvcResult invResult = mockMvc.perform(asyncDispatch(invAsync))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Export-Total", "501"))
                .andExpect(header().string("X-Export-Returned", "501"))
                .andReturn();
        String invCsv = new String(invResult.getResponse().getContentAsByteArray(), StandardCharsets.UTF_8);
        assertTrue(invCsv.startsWith("\uFEFFID,Name,Brand,Category,Price,Stock,Level,Status,UpdatedAt\r\n"));
        assertTrue(invCsv.contains("501,'=FormulaTail,"));
        verify(productService).findAdminInventoryProducts(null, null, null, 0, 500);
        verify(productService).findAdminInventoryProducts(null, null, null, 1, 500);

        List<User> userBatch1 = new ArrayList<>(500);
        for (int i = 1; i <= 500; i++) {
            User u = new User();
            u.setId((long) i);
            u.setUsername("user" + i);
            u.setEmail("u" + i + "@example.com");
            u.setRole("USER");
            u.setStatus("ACTIVE");
            userBatch1.add(u);
        }
        User u501 = new User();
        u501.setId(501L);
        u501.setUsername("=cmdUser");
        u501.setEmail("tail@example.com");
        u501.setRole("USER");
        u501.setStatus("ACTIVE");
        when(userService.countSearch(null, null, null)).thenReturn(501L);
        when(userService.searchPage(null, null, null, 1, 500)).thenReturn(userBatch1);
        when(userService.searchPage(null, null, null, 2, 500)).thenReturn(List.of(u501));

        MvcResult usersAsync = mockMvc.perform(get("/admin/users/export").principal(auth))
                .andExpect(request().asyncStarted())
                .andReturn();
        MvcResult usersResult = mockMvc.perform(asyncDispatch(usersAsync))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Export-Total", "501"))
                .andExpect(header().string("X-Export-Returned", "501"))
                .andReturn();
        String usersCsv = new String(usersResult.getResponse().getContentAsByteArray(), StandardCharsets.UTF_8);
        assertTrue(usersCsv.startsWith("\uFEFFid,username,email,phone,role,roleCode,status,createdAt\r\n"));
        assertTrue(usersCsv.contains("501,'=cmdUser,tail@example.com"));
        verify(userService).searchPage(null, null, null, 1, 500);
        verify(userService).searchPage(null, null, null, 2, 500);

        List<Order> orderBatch1 = new ArrayList<>(500);
        for (int i = 1; i <= 500; i++) {
            Order o = new Order();
            o.setId((long) i);
            o.setOrderNo("SO-" + i);
            o.setTotalAmount(new BigDecimal("19.99"));
            o.setStatus("PAID");
            orderBatch1.add(o);
        }
        Order o501 = new Order();
        o501.setId(501L);
        o501.setOrderNo("SO-501");
        o501.setRecipientName("=Injected");
        o501.setTotalAmount(new BigDecimal("29.99"));
        o501.setStatus("PAID");
        OrderItem item501 = new OrderItem();
        item501.setProductName("Bowl");
        item501.setQuantity(2);
        item501.setPrice(new BigDecimal("14.99"));
        when(orderService.countAdminOrders(null, null, null)).thenReturn(501);
        when(orderService.searchAdminOrders(null, null, null, 1, 500)).thenReturn(orderBatch1);
        when(orderService.searchAdminOrders(null, null, null, 2, 500)).thenReturn(List.of(o501));
        when(orderItemService.getOrderItemsByOrderIds(anyList())).thenReturn(Map.of(501L, List.of(item501)));

        MvcResult ordersAsync = mockMvc.perform(get("/admin/orders/export").principal(auth))
                .andExpect(request().asyncStarted())
                .andReturn();
        MvcResult ordersResult = mockMvc.perform(asyncDispatch(ordersAsync))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Export-Total", "501"))
                .andExpect(header().string("X-Export-Returned", "501"))
                .andExpect(header().string("X-Export-Truncated", "false"))
                .andReturn();
        String ordersCsv = new String(ordersResult.getResponse().getContentAsByteArray(), StandardCharsets.UTF_8);
        assertTrue(ordersCsv.startsWith("\uFEFFid,orderNo,userId,"));
        assertTrue(ordersCsv.contains("501,SO-501,"));
        assertTrue(ordersCsv.contains("'=Injected"));
        assertTrue(ordersCsv.contains("Bowl x 2 @ 14.99"));
        verify(orderService).searchAdminOrders(null, null, null, 1, 500);
        verify(orderService).searchAdminOrders(null, null, null, 2, 500);

        SecurityAuditLog auditEntry = new SecurityAuditLog();
        auditEntry.setId(77L);
        auditEntry.setAction("ORDER_EXPORT");
        auditEntry.setResult("SUCCESS");
        auditEntry.setActorUsername("=admin");
        auditEntry.setMessage("Exported");
        when(auditLogService.exportMaxRows()).thenReturn(5000);
        when(auditLogService.countExport(null, null, null, null, null, null)).thenReturn(1L);
        when(auditLogService.export(null, null, null, null, null, null)).thenReturn(List.of(auditEntry));

        MvcResult auditAsync = mockMvc.perform(get("/admin/audit-logs/export").principal(auth))
                .andExpect(request().asyncStarted())
                .andReturn();
        MvcResult auditResult = mockMvc.perform(asyncDispatch(auditAsync))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Export-Total", "1"))
                .andExpect(header().string("X-Export-Returned", "1"))
                .andReturn();
        String auditCsv = new String(auditResult.getResponse().getContentAsByteArray(), StandardCharsets.UTF_8);
        assertTrue(auditCsv.startsWith("\uFEFFid,createdAt,action,result,"));
        assertTrue(auditCsv.contains("77,,ORDER_EXPORT,SUCCESS,,'=admin,"));
    }

    @Test
    void readOnlyLogisticsCarriersAllowsOrderFulfillmentPermissionWhileMutationsStillRequireLogisticsCarriers() throws Exception {
        Authentication csAuth = adminAuthentication();
        LogisticsCarrier carrier = new LogisticsCarrier();
        carrier.setId(1L);
        carrier.setName("DHL Express");
        carrier.setTrackingCode("dhl");
        carrier.setStatus("ACTIVE");
        when(logisticsCarrierService.findAll(true, 501)).thenReturn(List.of(carrier));

        MockMvc guardedMockMvc = MockMvcBuilders
                .standaloneSetup(controller)
                .addInterceptors(new AdminPermissionInterceptor(adminRoleService))
                .setControllerAdvice(new GlobalApiExceptionHandler(
                        new ApiErrorResponseFactory(),
                        mock(SystemAlertService.class)))
                .build();

        when(adminRoleService.canAccess(1L, "/admin/logistics-carriers")).thenReturn(false);
        when(adminRoleService.canAccess(1L, "/admin/logistics-carriers/1")).thenReturn(false);
        when(adminRoleService.hasPermission(1L, AdminRoleService.ORDER_FULFILLMENT_PERMISSION)).thenReturn(true);

        SecurityContextHolder.getContext().setAuthentication(csAuth);
        try {
            guardedMockMvc.perform(get("/admin/logistics-carriers")
                            .param("activeOnly", "true")
                            .principal(csAuth))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$[0].name").value("DHL Express"));

            guardedMockMvc.perform(post("/admin/logistics-carriers")
                            .principal(csAuth)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"name\":\"UPS\",\"trackingCode\":\"ups\",\"status\":\"ACTIVE\"}"))
                    .andExpect(status().isForbidden());

            guardedMockMvc.perform(put("/admin/logistics-carriers/1")
                            .principal(csAuth)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"name\":\"UPS\",\"trackingCode\":\"ups\",\"status\":\"ACTIVE\"}"))
                    .andExpect(status().isForbidden());

            guardedMockMvc.perform(delete("/admin/logistics-carriers/1")
                            .principal(csAuth))
                    .andExpect(status().isForbidden());

            when(adminRoleService.hasPermission(1L, AdminRoleService.ORDER_FULFILLMENT_PERMISSION)).thenReturn(false);
            guardedMockMvc.perform(get("/admin/logistics-carriers")
                            .principal(csAuth))
                    .andExpect(status().isForbidden());
        } finally {
            SecurityContextHolder.clearContext();
        }
    }

    @Test
    void adminProductsSupportsServerSideLevelFilterAndBoughtTogetherMetadataPreview() throws Exception {
        Authentication auth = adminAuthentication();
        Product lowStockProduct = product(201L, "Salmon Oil", "PawPure", 3L, new BigDecimal("29.00"), 7, "ACTIVE", null);
        when(productService.findAdminProductPage(any()))
                .thenReturn(new org.springframework.data.domain.PageImpl<>(List.of(lowStockProduct)));

        mockMvc.perform(get("/admin/products")
                        .principal(auth)
                        .param("level", "LOW")
                        .param("page", "0")
                        .param("size", "20"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].id").value(201))
                .andExpect(jsonPath("$.total").value(1));

        ArgumentCaptor<com.example.shop.dto.ProductListQuery> queryCaptor =
                ArgumentCaptor.forClass(com.example.shop.dto.ProductListQuery.class);
        verify(productService).findAdminProductPage(queryCaptor.capture());
        assertEquals("low", queryCaptor.getValue().getLevel());

        mockMvc.perform(get("/admin/products")
                        .principal(auth)
                        .param("level", "INVALID_LEVEL"))
                .andExpect(status().isBadRequest());

        Product companion = product(202L, "Omega Treats", "PawPure", 3L, new BigDecimal("19.50"), 15, "ACTIVE", null);
        when(productService.findById(201L)).thenReturn(java.util.Optional.of(lowStockProduct));
        when(productService.findAdminFrequentlyBoughtTogether(201L, 4)).thenReturn(List.of(
                com.example.shop.dto.BoughtTogetherProductResponse.from(companion, 7L, "CO_PURCHASE")));

        mockMvc.perform(get("/admin/products/201/bought-together")
                        .principal(auth)
                        .param("limit", "4"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(202))
                .andExpect(jsonPath("$[0].source").value("CO_PURCHASE"))
                .andExpect(jsonPath("$[0].coPurchaseCount").value(7));

        when(productService.findById(999L)).thenReturn(java.util.Optional.empty());
        mockMvc.perform(get("/admin/products/999/bought-together").principal(auth))
                .andExpect(status().isNotFound());
    }

    @Test
    void exportOrdersSupportsInvoiceRequestedFilterAndSatCfdiColumns() throws Exception {
        Authentication auth = adminAuthentication();
        when(adminRoleService.hasPermission(1L, AdminRoleService.ORDER_EXPORT_PERMISSION)).thenReturn(true);

        Order order = new Order();
        order.setId(88L);
        order.setOrderNo("SO-CFDI-88");
        order.setOriginalAmount(new BigDecimal("250.00"));
        order.setDiscountAmount(new BigDecimal("20.00"));
        order.setShippingFee(new BigDecimal("35.00"));
        order.setTotalAmount(new BigDecimal("265.00"));
        order.setRefundedAmount(BigDecimal.ZERO);
        order.setCouponName("WELCOME20");
        order.setTrackingCarrierCode("DHL");
        order.setStatus("COMPLETED");
        order.setInvoiceRequested(true);
        order.setTaxRfc("XAXX010101000");
        order.setTaxLegalName("Mascotas MX SA");
        order.setTaxCfdiUse("G03");
        order.setTaxPostalCode("06600");
        order.setTaxRegime("601");

        when(orderService.countAdminOrders(null, null, null, true)).thenReturn(1);
        when(orderService.searchAdminOrders(null, null, null, true, 1, 500)).thenReturn(List.of(order));
        when(orderItemService.getOrderItemsByOrderIds(List.of(88L))).thenReturn(Map.of(88L, List.of()));

        MvcResult asyncResult = mockMvc.perform(get("/admin/orders/export")
                        .principal(auth)
                        .param("invoiceRequested", "true"))
                .andExpect(request().asyncStarted())
                .andReturn();
        MvcResult result = mockMvc.perform(asyncDispatch(asyncResult))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Export-Total", "1"))
                .andReturn();

        String csv = new String(result.getResponse().getContentAsByteArray(), StandardCharsets.UTF_8);
        assertTrue(csv.contains("originalAmount,discountAmount,shippingFee,totalAmount,refundedAmount,couponName"));
        assertTrue(csv.contains("invoiceRequested,taxRfc,taxLegalName,taxCfdiUse,taxPostalCode,taxRegime"));
        assertTrue(csv.contains("XAXX010101000"));
        assertTrue(csv.contains("Mascotas MX SA"));
        verify(orderService).countAdminOrders(null, null, null, true);
        verify(orderService).searchAdminOrders(null, null, null, true, 1, 500);
    }

    @Test
    void exportOrdersSupportsUserIdFilterAndRejectsNonPositiveUserId() throws Exception {
        Authentication auth = adminAuthentication();
        when(adminRoleService.hasPermission(1L, AdminRoleService.ORDER_EXPORT_PERMISSION)).thenReturn(true);

        mockMvc.perform(get("/admin/orders/export")
                        .principal(auth)
                        .param("userId", "0"))
                .andExpect(status().isBadRequest());

        Order order = new Order();
        order.setId(91L);
        order.setOrderNo("SO-USER-91");
        order.setUserId(42L);
        order.setTotalAmount(new BigDecimal("120.00"));
        order.setStatus("PAID");

        when(orderService.countAdminOrders("PAID", null, null, null, 42L)).thenReturn(1);
        when(orderService.searchAdminOrders("PAID", null, null, null, 42L, 1, 500)).thenReturn(List.of(order));
        when(orderItemService.getOrderItemsByOrderIds(List.of(91L))).thenReturn(Map.of(91L, List.of()));

        MvcResult asyncResult = mockMvc.perform(get("/admin/orders/export")
                        .principal(auth)
                        .param("status", "PAID")
                        .param("userId", "42"))
                .andExpect(request().asyncStarted())
                .andReturn();
        MvcResult result = mockMvc.perform(asyncDispatch(asyncResult))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Export-Row-Count", "1"))
                .andExpect(header().string("X-Export-Total", "1"))
                .andExpect(header().string("X-Export-Truncated", "false"))
                .andReturn();

        String csv = new String(result.getResponse().getContentAsByteArray(), StandardCharsets.UTF_8);
        assertTrue(csv.contains("SO-USER-91"));
        verify(orderService).countAdminOrders("PAID", null, null, null, 42L);
        verify(orderService).searchAdminOrders("PAID", null, null, null, 42L, 1, 500);
    }

    @Test
    void exportProductsStreamsFormulaSafeBomCsvWithTruncationHeadersAndAudit() throws Exception {
        Authentication auth = adminAuthentication();
        when(adminRoleService.hasPermission(1L, AdminRoleService.PRODUCTS_PAGE_PERMISSION)).thenReturn(true);
        when(runtimeConfig.getInt("admin.products.export-max-rows", 5000)).thenReturn(2);
        Category category = new Category();
        category.setId(3L);
        category.setName("Cat Food");
        when(categoryService.findAll(500)).thenReturn(List.of(category));

        Product p1 = product(101L, "=FormulaKibble", "PawPure", 3L, new BigDecimal("49.90"), 0, "ACTIVE", null);
        Product p2 = product(102L, "Salmon Oil", "PawPure", 3L, new BigDecimal("29.00"), 4, "ACTIVE", null);
        when(productService.findAdminProductPage(any()))
                .thenReturn(new org.springframework.data.domain.PageImpl<>(
                        List.of(p1, p2),
                        org.springframework.data.domain.PageRequest.of(0, 2),
                        3L));

        MvcResult asyncResult = mockMvc.perform(get("/admin/products/export")
                        .principal(auth)
                        .param("keyword", "kibble")
                        .param("categoryId", "3")
                        .param("status", "ACTIVE")
                        .param("level", "low"))
                .andExpect(request().asyncStarted())
                .andReturn();
        MvcResult result = mockMvc.perform(asyncDispatch(asyncResult))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Export-Row-Count", "2"))
                .andExpect(header().string("X-Export-Truncated", "true"))
                .andExpect(header().string(HttpHeaders.CONTENT_DISPOSITION, containsString("products-export.csv")))
                .andReturn();

        String csv = new String(result.getResponse().getContentAsByteArray(), StandardCharsets.UTF_8);
        assertTrue(csv.startsWith("\uFEFFID,Name,Brand,Category,Price,"));
        assertTrue(csv.contains("101,'=FormulaKibble,PawPure,Cat Food,49.90"));
        assertTrue(csv.contains("102,Salmon Oil,PawPure,Cat Food,29.00"));
        verify(auditLogService).record(eq("PRODUCT_CATALOG_EXPORT"), eq("SUCCESS"), eq(auth),
                eq("PRODUCT"), isNull(), any(), any(), any());

        mockMvc.perform(get("/admin/products/export")
                        .principal(auth)
                        .param("level", "INVALID"))
                .andExpect(status().isBadRequest());
    }

    private Product product(Long id,
                            String name,
                            String brand,
                            Long categoryId,
                            BigDecimal price,
                            Integer stock,
                            String status,
                            LocalDateTime updatedAt) {
        Product product = new Product();
        product.setId(id);
        product.setName(name);
        product.setBrand(brand);
        product.setCategoryId(categoryId);
        product.setPrice(price);
        product.setStock(stock);
        product.setStatus(status);
        product.setUpdatedAt(updatedAt);
        return product;
    }

    private Authentication adminAuthentication() {
        UserDetailsImpl principal = new UserDetailsImpl(
                1L,
                "admin",
                "admin@example.com",
                "ACTIVE",
                "encoded-password",
                List.of(new SimpleGrantedAuthority("ROLE_ADMIN"))
        );
        return new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
    }
}
