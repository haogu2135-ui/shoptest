package com.example.shop.controller;

import com.example.shop.dto.AdminOrderBatchShipResponse;
import com.example.shop.entity.Order;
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
import com.example.shop.service.PetBirthdayCouponService;
import com.example.shop.service.PetGalleryService;
import com.example.shop.service.PaymentService;
import com.example.shop.service.ProductQuestionService;
import com.example.shop.service.ProductService;
import com.example.shop.service.ProductUrlImportService;
import com.example.shop.service.ReviewService;
import com.example.shop.service.RuntimeConfigService;
import com.example.shop.service.SecurityAuditLogService;
import com.example.shop.service.UserService;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.same;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AdminControllerOrderBatchShipTest {
    private final OrderService orderService = mock(OrderService.class);
    private final SecurityAuditLogService auditLogService = mock(SecurityAuditLogService.class);
    private final RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
    private final AdminRoleService adminRoleService = mock(AdminRoleService.class);
    private final AdminController controller = new AdminController(
            mock(UserService.class),
            orderService,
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
            runtimeConfig
    );

    @Test
    void batchShipReturnsPerOrderFailureDetailsAndAuditsPartialFailure() {
        when(runtimeConfig.getInt("admin.orders.batch-ship-max-size", 100)).thenReturn(100);
        when(orderService.shipOrder(11L, "PKG-11", "DHL")).thenReturn(true);
        when(orderService.shipOrder(12L, "PKG-12", "DHL")).thenReturn(false);
        when(orderService.shipOrder(13L, "PKG-13", "DHL"))
                .thenThrow(new IllegalStateException("Only pending-shipment orders can be shipped"));
        when(adminRoleService.hasPermission(1L, AdminRoleService.ORDER_FULFILLMENT_PERMISSION)).thenReturn(true);
        Authentication authentication = adminAuthentication();
        MockHttpServletRequest request = new MockHttpServletRequest();
        ArgumentCaptor<String> metadata = ArgumentCaptor.forClass(String.class);

        ResponseEntity<?> response = controller.batchShipOrders(
                Map.of(
                        "orderIds", List.of(11, 12, "bad", 13),
                        "trackingPrefix", "PKG",
                        "trackingCarrierCode", "DHL"
                ),
                authentication,
                request);

        assertEquals(HttpStatus.OK, response.getStatusCode());
        AdminOrderBatchShipResponse body = assertInstanceOf(AdminOrderBatchShipResponse.class, response.getBody());
        assertEquals(4, body.getRequestedCount());
        assertEquals(1, body.getSuccess());
        assertEquals(3, body.getFailed());
        assertEquals(100, body.getMaxBatchSize());
        assertEquals("PKG", body.getTrackingPrefix());
        assertEquals("DHL", body.getTrackingCarrierCode());
        assertEquals(12L, body.getFailures().get(0).getOrderId());
        assertEquals("Order shipment failed", body.getFailures().get(0).getReason());
        assertEquals("bad", body.getFailures().get(1).getInput());
        assertTrue(body.getFailures().get(1).getReason().contains("bad"));
        assertEquals(13L, body.getFailures().get(2).getOrderId());
        assertEquals("Only pending-shipment orders can be shipped", body.getFailures().get(2).getReason());

        verify(auditLogService).record(
                eq("ORDER_BATCH_SHIP"),
                eq("FAILURE"),
                same(authentication),
                eq("ORDER"),
                eq(null),
                same(request),
                eq("Batch ship completed"),
                metadata.capture()
        );
        assertTrue(metadata.getValue().contains("requested=4"));
        assertTrue(metadata.getValue().contains("success=1"));
        assertTrue(metadata.getValue().contains("failed=3"));
        assertTrue(metadata.getValue().contains("failedIds=12,bad,13"));
    }

    @Test
    void batchShipCsvEnforcesFulfillmentPermissionAndDelegatesToOrderService() {
        when(adminRoleService.hasPermission(1L, AdminRoleService.ORDER_FULFILLMENT_PERMISSION)).thenReturn(true);
        when(runtimeConfig.getLong("admin.orders.batch-ship-csv-max-bytes", 2L * 1024L * 1024L)).thenReturn(2L * 1024L * 1024L);
        Map<String, Object> expected = Map.of(
                "totalRows", 2,
                "preview", true,
                "shipped", 2,
                "failed", 0,
                "rowErrors", List.of()
        );
        when(orderService.batchShipFromCsv(org.mockito.ArgumentMatchers.any(java.io.InputStream.class), eq(true), eq("admin")))
                .thenReturn(expected);
        Authentication authentication = adminAuthentication();
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/admin/orders/batch-ship/csv");
        org.springframework.mock.web.MockMultipartFile file = new org.springframework.mock.web.MockMultipartFile(
                "file", "shipments.csv", "text/csv",
                "orderNo,trackingNumber,carrierCode\nSO-1,TRK-1,DHL\nSO-2,TRK-2,UPS\n".getBytes(java.nio.charset.StandardCharsets.UTF_8));

        ResponseEntity<?> response = controller.batchShipOrdersFromCsv(file, true, authentication, request);

        assertEquals(HttpStatus.OK, response.getStatusCode());
        assertEquals(expected, response.getBody());
        verify(auditLogService).record(
                eq("ORDER_BATCH_SHIP_CSV"),
                eq("SUCCESS"),
                same(authentication),
                eq("ORDER"),
                eq(null),
                same(request),
                eq("Batch ship CSV preview completed"),
                eq("preview=true,totalRows=2,shipped=2,failed=0")
        );

        ResponseEntity<?> emptyResponse = controller.batchShipOrdersFromCsv(null, false, authentication, request);
        assertEquals(HttpStatus.BAD_REQUEST, emptyResponse.getStatusCode());
    }

    @Test
    void batchShipCsvTemplatePreFillsPendingOrdersEscapesFormulasAndSupportsBlankSample() {
        when(adminRoleService.hasPermission(1L, AdminRoleService.ORDER_FULFILLMENT_PERMISSION)).thenReturn(true);
        Order first = new Order();
        first.setOrderNo("SO-2026-0001");
        Order formulaInjection = new Order();
        formulaInjection.setOrderNo("=CMD|' /C calc'!A0");
        formulaInjection.setTrackingCarrierCode("DHL");
        when(orderService.searchAdminOrders("PENDING_SHIPMENT", null, null, 1, 200))
                .thenReturn(List.of(first, formulaInjection));

        Authentication authentication = adminAuthentication();
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/admin/orders/batch-ship/template");

        ResponseEntity<byte[]> pendingResponse = controller.downloadBatchShipCsvTemplate(true, authentication, request);

        assertEquals(HttpStatus.OK, pendingResponse.getStatusCode());
        assertNotNull(pendingResponse.getBody());
        String pendingCsv = new String(pendingResponse.getBody(), java.nio.charset.StandardCharsets.UTF_8);
        assertTrue(pendingCsv.startsWith("\uFEFForderNo,trackingNumber,carrierCode\r\n"));
        assertTrue(pendingCsv.contains("SO-2026-0001,,\r\n"));
        assertTrue(pendingCsv.contains("'=CMD|' /C calc'!A0,,DHL\r\n"));
        assertEquals("2", pendingResponse.getHeaders().getFirst("X-Template-Row-Count"));
        assertEquals("false", pendingResponse.getHeaders().getFirst("X-Template-Sample"));

        ResponseEntity<byte[]> blankResponse = controller.downloadBatchShipCsvTemplate(false, authentication, request);
        assertEquals(HttpStatus.OK, blankResponse.getStatusCode());
        String blankCsv = new String(blankResponse.getBody(), java.nio.charset.StandardCharsets.UTF_8);
        assertEquals("\uFEFForderNo,trackingNumber,carrierCode\r\nORD-20260101-0001,TRK123456789,DHL\r\n", blankCsv);
        assertEquals("1", blankResponse.getHeaders().getFirst("X-Template-Row-Count"));
        assertEquals("true", blankResponse.getHeaders().getFirst("X-Template-Sample"));
        verify(orderService, org.mockito.Mockito.times(1))
                .searchAdminOrders("PENDING_SHIPMENT", null, null, 1, 200);

        when(orderService.searchAdminOrders("PENDING_SHIPMENT", null, null, 1, 200)).thenReturn(List.of());
        ResponseEntity<byte[]> emptyPendingResponse = controller.downloadBatchShipCsvTemplate(true, authentication, request);
        String emptyPendingCsv = new String(emptyPendingResponse.getBody(), java.nio.charset.StandardCharsets.UTF_8);
        assertEquals("\uFEFForderNo,trackingNumber,carrierCode\r\nORD-20260101-0001,TRK123456789,DHL\r\n", emptyPendingCsv);
        assertEquals("true", emptyPendingResponse.getHeaders().getFirst("X-Template-Sample"));
    }

    @Test
    void batchShipCsvTemplateRequiresFulfillmentPermission() {
        when(adminRoleService.hasPermission(1L, AdminRoleService.ORDER_FULFILLMENT_PERMISSION)).thenReturn(false);
        Authentication authentication = adminAuthentication();
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/admin/orders/batch-ship/template");

        org.springframework.web.server.ResponseStatusException error = assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () -> controller.downloadBatchShipCsvTemplate(true, authentication, request));

        assertEquals(HttpStatus.FORBIDDEN, error.getStatus());
        verify(orderService, never()).searchAdminOrders(anyString(), eq(null), eq(null), anyInt(), anyInt());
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
