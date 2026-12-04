package com.example.shop.service;

import com.example.shop.config.ApiErrorResponseFactory;
import com.example.shop.config.GlobalApiExceptionHandler;
import com.example.shop.config.PaymentChannelConfig;
import com.example.shop.controller.AdminController;
import com.example.shop.controller.OrderController;
import com.example.shop.controller.PetGalleryController;
import com.example.shop.controller.PetProfileController;
import com.example.shop.controller.SupportController;
import com.example.shop.controller.WishlistController;
import com.example.shop.dto.AdminUserResponse;
import com.example.shop.dto.OrderReceiptResponse;
import com.example.shop.dto.ProductPublicListItemResponse;
import com.example.shop.dto.SupportAdminSessionResponse;
import com.example.shop.dto.SupportSessionCustomerResponse;
import com.example.shop.dto.WishlistItemResponse;
import com.example.shop.dto.WishlistMoveToCartResponse;
import com.example.shop.entity.Order;
import com.example.shop.entity.OrderItem;
import com.example.shop.entity.Payment;
import com.example.shop.entity.PetGalleryPhoto;
import com.example.shop.entity.PetProfile;
import com.example.shop.entity.Product;
import com.example.shop.entity.SupportMessage;
import com.example.shop.entity.SupportSession;
import com.example.shop.entity.User;
import com.example.shop.entity.Wishlist;
import com.example.shop.module.cart.CartModule;
import com.example.shop.module.order.OrderModule;
import com.example.shop.repository.OrderItemRepository;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.PaymentRepository;
import com.example.shop.repository.PetGalleryPhotoLikeRepository;
import com.example.shop.repository.PetGalleryPhotoRepository;
import com.example.shop.repository.PetProfileMapper;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.SupportMessageMapper;
import com.example.shop.repository.SupportSessionMapper;
import com.example.shop.repository.UserMapper;
import com.example.shop.repository.WishlistMapper;
import com.example.shop.security.UserDetailsImpl;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class Round4BackendFeaturesTest {

    @AfterEach
    void clearSecurityContext() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void wishlistEnrichesSavingsAndMovesEligibleItemsToCart() throws Exception {
        WishlistMapper wishlistMapper = mock(WishlistMapper.class);
        ProductRepository productRepository = mock(ProductRepository.class);
        CartModule cartModule = mock(CartModule.class);
        WishlistService wishlistService = new WishlistService(wishlistMapper, productRepository, null);
        ReflectionTestUtils.setField(wishlistService, "cartService", cartModule);

        Wishlist w1 = new Wishlist();
        w1.setId(1L);
        w1.setUserId(7L);
        w1.setProductId(101L);

        Wishlist w2 = new Wishlist();
        w2.setId(2L);
        w2.setUserId(7L);
        w2.setProductId(102L);

        Wishlist w3 = new Wishlist();
        w3.setId(3L);
        w3.setUserId(7L);
        w3.setProductId(103L);

        Product eligible = new Product();
        eligible.setId(101L);
        eligible.setName("Salmon Kibble");
        eligible.setPrice(new BigDecimal("40.00"));
        eligible.setOriginalPrice(new BigDecimal("50.00"));
        eligible.setStock(8);
        eligible.setStatus("ACTIVE");

        Product variantItem = new Product();
        variantItem.setId(102L);
        variantItem.setName("Harness");
        variantItem.setPrice(new BigDecimal("30.00"));
        variantItem.setStock(0);
        variantItem.setStatus("ACTIVE");
        variantItem.setVariantsList(List.of(Map.of("sku", "H-M", "stock", 4)));

        Product oosItem = new Product();
        oosItem.setId(103L);
        oosItem.setName("Plush Bed");
        oosItem.setPrice(new BigDecimal("60.00"));
        oosItem.setStock(0);
        oosItem.setStatus("ACTIVE");

        when(wishlistMapper.findByUserId(eq(7L), anyInt())).thenReturn(List.of(w1, w2, w3));
        when(productRepository.findAllById(any())).thenReturn(List.of(eligible, variantItem, oosItem));

        List<Wishlist> loaded = wishlistService.getWishlist(7L);
        WishlistItemResponse dto1 = WishlistItemResponse.from(loaded.get(0));
        assertEquals(0, new BigDecimal("50.00").compareTo(dto1.getOriginalPrice()));
        assertEquals(0, new BigDecimal("40.00").compareTo(dto1.getEffectivePrice()));
        assertEquals(20, dto1.getDiscount());
        assertTrue(dto1.isInStock());

        WishlistItemResponse dto2 = WishlistItemResponse.from(loaded.get(1));
        assertEquals(4, dto2.getStock());
        assertTrue(dto2.isInStock());
        assertTrue(dto2.getRequiresSelection());

        WishlistMoveToCartResponse moveResult = wishlistService.moveToCart(7L, null);
        assertEquals(1, moveResult.getAddedCount());
        assertEquals(2, moveResult.getSkippedItems().size());
        assertEquals("REQUIRES_SELECTION", moveResult.getSkippedItems().get(0).getReason());
        assertEquals("OUT_OF_STOCK", moveResult.getSkippedItems().get(1).getReason());
        verify(cartModule).addToCart(7L, 101L, 1, null);
        verify(wishlistMapper).deleteByUserAndProduct(7L, 101L);

        WishlistController controller = new WishlistController(wishlistService);
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(new GlobalApiExceptionHandler(new ApiErrorResponseFactory(), mock(SystemAlertService.class)))
                .build();
        mockMvc.perform(post("/wishlist/me/move-to-cart")
                        .principal(userAuth(7L))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"productIds\":[101]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.addedCount").value(1));
    }

    @Test
    void orderReceiptEndpointBuildsCanonicalCustomerAndGuestReceipt() throws Exception {
        OrderRepository orderRepository = mock(OrderRepository.class);
        OrderItemRepository orderItemRepository = mock(OrderItemRepository.class);
        PaymentRepository paymentRepository = mock(PaymentRepository.class);

        OrderService orderService = new OrderService();
        ReflectionTestUtils.setField(orderService, "orderRepository", orderRepository);
        ReflectionTestUtils.setField(orderService, "orderItemRepository", orderItemRepository);
        ReflectionTestUtils.setField(orderService, "paymentRepository", paymentRepository);

        Order order = new Order();
        order.setId(88L);
        order.setOrderNo("ORD-88");
        order.setUserId(7L);
        order.setStatus("COMPLETED");
        order.setOriginalAmount(new BigDecimal("120.00"));
        order.setDiscountAmount(new BigDecimal("20.00"));
        order.setShippingFee(BigDecimal.ZERO.setScale(2));
        order.setTotalAmount(new BigDecimal("100.00"));
        order.setCouponName("SPRING20");
        order.setPaymentMethod("STRIPE");
        order.setRecipientName("Mia");
        order.setShippingAddress("100 Pet Way");
        order.setInvoiceRequested(true);
        order.setTaxRfc("XAXX010101000");

        OrderItem item = new OrderItem();
        item.setId(501L);
        item.setOrderId(88L);
        item.setProductId(9L);
        item.setProductName("Smart Bowl");
        item.setProductNameSnapshot("Smart Bowl");
        item.setQuantity(2);
        item.setPrice(new BigDecimal("60.00"));

        Payment paidPayment = new Payment();
        paidPayment.setId(77L);
        paidPayment.setOrderId(88L);
        paidPayment.setChannel("STRIPE");
        paidPayment.setStatus("PAID");
        paidPayment.setTransactionId("pi_123456");
        paidPayment.setPaidAt(LocalDateTime.of(2026, 5, 1, 12, 0));

        when(orderRepository.findById(88L)).thenReturn(order);
        when(orderItemRepository.findByOrderId(88L)).thenReturn(List.of(item));
        when(paymentRepository.findByOrderId(88L)).thenReturn(List.of(paidPayment));

        OrderController controller = new OrderController(
                orderService,
                mock(OrderItemService.class),
                mock(SecurityAuditLogService.class),
                mock(IpBlacklistService.class));
        ReflectionTestUtils.setField(controller, "paymentChannelConfig", new PaymentChannelConfig());

        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(new GlobalApiExceptionHandler(new ApiErrorResponseFactory(), mock(SystemAlertService.class)))
                .build();

        mockMvc.perform(get("/orders/88/receipt").principal(userAuth(7L)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.orderNo").value("ORD-88"))
                .andExpect(jsonPath("$.paymentStatus").value("PAID"))
                .andExpect(jsonPath("$.transactionId").value("pi_123456"))
                .andExpect(jsonPath("$.taxRfc").value("XAXX010101000"))
                .andExpect(jsonPath("$.items[0].productName").value("Smart Bowl"));

        String securityConfig = Files.readString(Path.of("src/main/java/com/example/shop/config/SecurityConfig.java"), StandardCharsets.UTF_8);
        assertTrue(securityConfig.contains("/orders/guest/*/receipt"));
    }

    @Test
    void supportOrderContextBindingAllowsCustomerOrderSessionsAndBlocksGuestContext() throws Exception {
        SupportSessionMapper sessionMapper = mock(SupportSessionMapper.class);
        SupportMessageMapper messageMapper = mock(SupportMessageMapper.class);
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        SupportService supportService = new SupportService(sessionMapper, messageMapper, runtimeConfig);

        SupportSession orderSession = new SupportSession();
        orderSession.setId(301L);
        orderSession.setUserId(7L);
        orderSession.setContextKey("order:ord-100");
        orderSession.setStatus("OPEN");

        SupportSession guestSession = new SupportSession();
        guestSession.setId(302L);
        guestSession.setUserId(7L);
        guestSession.setContextKey("guest-order:ord-999");
        guestSession.setStatus("OPEN");

        assertTrue(supportService.isCustomerAccessibleSession(orderSession));
        assertFalse(supportService.isCustomerAccessibleSession(guestSession));
        assertEquals("ORD-100", SupportSessionCustomerResponse.from(orderSession).getOrderNo());
        assertEquals("ORD-999", SupportAdminSessionResponse.from(guestSession).getOrderNo());

        OrderModule orderModule = mock(OrderModule.class);
        Order ownedOrder = new Order();
        ownedOrder.setId(100L);
        ownedOrder.setUserId(7L);
        ownedOrder.setOrderNo("ORD-100");
        when(orderModule.getOrderByOrderNoForUser(7L, "ORD-100")).thenReturn(ownedOrder);

        when(sessionMapper.findOpenByUserIdAndContextKey(7L, "order:ord-100")).thenReturn(orderSession);
        when(sessionMapper.findById(301L)).thenReturn(orderSession);
        when(messageMapper.insert(any(SupportMessage.class))).thenAnswer(inv -> {
            SupportMessage msg = inv.getArgument(0);
            msg.setId(901L);
            return 1;
        });

        SupportController controller = new SupportController(
                supportService,
                mock(AdminRoleService.class),
                mock(PetBirthdayCouponService.class),
                orderModule,
                mock(IpBlacklistService.class),
                mock(SecurityAuditLogService.class),
                mock(SupportWebSocketTicketService.class));

        SecurityContextHolder.getContext().setAuthentication(userAuth(7L));
        SupportSessionCustomerResponse created = controller.createMySession(Map.of("orderNo", "ORD-100"));
        assertEquals(301L, created.getId());
        assertEquals("ORD-100", created.getOrderNo());

        ResponseEntity<?> msgRes = controller.sendMyMessage(Map.of("sessionId", 301L, "content", "Where is my parcel?"));
        assertEquals(200, msgRes.getStatusCodeValue());
    }

    @Test
    void petRecommendationsAndGalleryMineOnlyFilterWork() throws Exception {
        PetProfileMapper petMapper = mock(PetProfileMapper.class);
        ProductService productService = mock(ProductService.class);
        PetProfileService petProfileService = new PetProfileService(
                petMapper, mock(UserMapper.class), productService, mock(RuntimeConfigService.class));

        PetProfile cat = new PetProfile();
        cat.setId(11L);
        cat.setUserId(7L);
        cat.setName("Miso");
        cat.setPetType("CAT");
        cat.setBreed("Ragdoll");
        cat.setSize("MEDIUM");

        Product catToy = new Product();
        catToy.setId(205L);
        catToy.setName("Cat Feather Wand");
        catToy.setPrice(new BigDecimal("14.99"));
        catToy.setStock(10);
        catToy.setStatus("ACTIVE");

        when(petMapper.findByUserId(eq(7L), anyInt())).thenReturn(List.of(cat));
        when(productService.findFinderCandidates(eq(List.of("cat", "Ragdoll", "medium")), eq(8)))
                .thenReturn(List.of(catToy));

        PetProfileController petController = new PetProfileController(petProfileService);
        ResponseEntity<List<ProductPublicListItemResponse>> recs = petController.recommendations(11L, 8, userAuth(7L));
        assertEquals(200, recs.getStatusCodeValue());
        assertEquals(1, recs.getBody().size());
        assertEquals(205L, recs.getBody().get(0).getId());

        PetGalleryPhotoRepository photoRepo = mock(PetGalleryPhotoRepository.class);
        PetGalleryPhotoLikeRepository likeRepo = mock(PetGalleryPhotoLikeRepository.class);
        RuntimeConfigService galleryRuntimeConfig = mock(RuntimeConfigService.class);
        when(galleryRuntimeConfig.getString(anyString(), anyString())).thenAnswer(inv -> inv.getArgument(1));
        PetGalleryService galleryService = new PetGalleryService(
                photoRepo, likeRepo, galleryRuntimeConfig, mock(ImageStorageService.class));

        PetGalleryPhoto ownPhoto = new PetGalleryPhoto();
        ownPhoto.setId(88L);
        ownPhoto.setUserId(7L);
        ownPhoto.setUsername("mia");
        ownPhoto.setImageUrl("https://cdn.example.com/miso.jpg");
        ownPhoto.setStatus("ACTIVE");
        ownPhoto.setSource("USER_UPLOAD");
        ownPhoto.setLikeCount(5);

        when(photoRepo.findOwnActivePhotos(eq(7L), eq("ACTIVE"), any()))
                .thenReturn(new PageImpl<>(List.of(ownPhoto), PageRequest.of(0, 24), 1));
        when(likeRepo.findPhotoIdsByViewerKeyAndPhotoIdIn(anyString(), anyList())).thenReturn(List.of());

        PetGalleryController galleryController = new PetGalleryController(galleryService, mock(ClientIpResolver.class));
        ResponseStatusException unauth = assertThrows(
                ResponseStatusException.class,
                () -> galleryController.list(0, 24, true, null, new MockHttpServletRequest()));
        assertEquals(HttpStatus.UNAUTHORIZED, unauth.getStatus());

        ResponseEntity<?> ownList = galleryController.list(0, 24, true, userAuth(7L), new MockHttpServletRequest());
        assertEquals(200, ownList.getStatusCodeValue());
        List<?> items = assertInstanceOf(List.class, ownList.getBody());
        assertEquals(1, items.size());
    }

    @Test
    void adminUserStatusToggleEnforcesGuardsAndAudits() {
        UserService userService = mock(UserService.class);
        AdminRoleService adminRoleService = mock(AdminRoleService.class);
        SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
        when(adminRoleService.hasPermission(1L, AdminRoleService.USERS_STATUS_PERMISSION)).thenReturn(true);

        User target = new User();
        target.setId(25L);
        target.setUsername("shopper25");
        target.setRole("USER");
        target.setStatus("ACTIVE");
        when(userService.findById(25L)).thenReturn(target);

        AdminController adminController = new AdminController(
                userService,
                mock(OrderService.class),
                mock(OrderItemService.class),
                mock(BrandService.class),
                mock(CategoryService.class),
                mock(ProductService.class),
                mock(ProductQuestionService.class),
                mock(ProductUrlImportService.class),
                mock(ReviewService.class),
                mock(CouponService.class),
                mock(NotificationService.class),
                mock(PetBirthdayCouponService.class),
                mock(PetGalleryService.class),
                mock(PaymentService.class),
                mock(LogisticsCarrierService.class),
                auditLogService,
                adminRoleService,
                mock(PaymentRepository.class),
                mock(RuntimeConfigService.class));

        MockHttpServletRequest req = new MockHttpServletRequest("PUT", "/admin/users/25/status");
        ResponseEntity<?> selfErr = adminController.updateUserStatus(1L, Map.of("status", "BANNED"), adminAuth(1L), req);
        assertEquals(404, selfErr.getStatusCodeValue());

        when(userService.findById(1L)).thenReturn(adminUser(1L));
        ResponseEntity<?> blockedSelf = adminController.updateUserStatus(1L, Map.of("status", "BANNED"), adminAuth(1L), req);
        assertEquals(400, blockedSelf.getStatusCodeValue());

        ResponseEntity<?> ok = adminController.updateUserStatus(25L, Map.of("status", "banned"), adminAuth(1L), req);
        assertEquals(200, ok.getStatusCodeValue());
        AdminUserResponse dto = assertInstanceOf(AdminUserResponse.class, ok.getBody());
        assertEquals("BANNED", dto.getStatus());
        verify(userService).update(target);
        verify(auditLogService).record(eq("USER_STATUS_UPDATE"), eq("SUCCESS"), any(), eq("USER"), eq(25L), any(), any(), any());
    }

    private User adminUser(Long id) {
        User u = new User();
        u.setId(id);
        u.setUsername("admin");
        u.setRole("ADMIN");
        u.setStatus("ACTIVE");
        return u;
    }

    private Authentication userAuth(Long userId) {
        UserDetailsImpl principal = new UserDetailsImpl(
                userId, "mia", "mia@example.com", "ACTIVE", "secret",
                List.of(new SimpleGrantedAuthority("ROLE_USER")));
        return new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
    }

    private Authentication adminAuth(Long userId) {
        UserDetailsImpl principal = new UserDetailsImpl(
                userId, "admin", "admin@example.com", "ACTIVE", "secret",
                List.of(new SimpleGrantedAuthority("ROLE_ADMIN")));
        return new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
    }
}
