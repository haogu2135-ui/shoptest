package com.example.shop.config;

import com.example.shop.security.SecurityUtils;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.AdminRoleService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpMethod;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.HandlerInterceptor;

import javax.servlet.DispatcherType;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;

@Component
@RequiredArgsConstructor
public class AdminPermissionInterceptor implements HandlerInterceptor {
    private final AdminRoleService adminRoleService;

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        if (DispatcherType.ASYNC.equals(request.getDispatcherType())) {
            return true;
        }
        String path = resolvePath(request);
        if (HttpMethod.OPTIONS.matches(request.getMethod())) {
            return true;
        }
        if (isPaymentWebhookEvidenceRequest(path)) {
            Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
            UserDetailsImpl user = SecurityUtils.requireUser(authentication);
            if (adminRoleService.hasPermission(user.getId(), AdminRoleService.ORDER_PAYMENT_PERMISSION)) {
                return true;
            }
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "No permission for this admin page");
        }
        if (!path.startsWith("/admin")
                && (HttpMethod.GET.matches(request.getMethod()) || HttpMethod.HEAD.matches(request.getMethod()))) {
            return true;
        }
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        UserDetailsImpl user = SecurityUtils.requireUser(authentication);
        if (isLoyaltyAdjustRequest(request, path)) {
            if (adminRoleService.hasPermission(user.getId(), AdminRoleService.LOYALTY_ADJUST_PERMISSION)) {
                return true;
            }
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "No permission for this admin page");
        }
        if (isReadOnlyUserLoyaltyRequest(request, path)) {
            if (adminRoleService.hasPermission(user.getId(), AdminRoleService.LOYALTY_PAGE_PERMISSION)
                    || adminRoleService.hasPermission(user.getId(), "users")
                    || (isReadOnlySpecificUserLoyaltyRequest(path)
                            && adminRoleService.hasPermission(user.getId(), "support"))
                    || adminRoleService.canAccess(user.getId(), path)) {
                return true;
            }
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "No permission for this admin page");
        }
        if (adminRoleService.canAccess(user.getId(), path)) {
            return true;
        }
        if (isReadOnlyLogisticsCarrierOptionRequest(request, path)
                && adminRoleService.hasPermission(user.getId(), AdminRoleService.ORDER_FULFILLMENT_PERMISSION)) {
            return true;
        }
        if (isReadOnlyProductPickerRequest(request, path)
                && (adminRoleService.hasPermission(user.getId(), "seckill")
                || adminRoleService.hasPermission(user.getId(), "coupons"))) {
            return true;
        }
        if (isReadOnlyUserPickerRequest(request, path)
                && (adminRoleService.hasPermission(user.getId(), "coupons")
                || adminRoleService.hasPermission(user.getId(), AdminRoleService.LOYALTY_PAGE_PERMISSION))) {
            return true;
        }
        if (isReadOnlyCustomerSegmentsRequest(request, path)
                && adminRoleService.hasPermission(user.getId(), "users")) {
            return true;
        }
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "No permission for this admin page");
    }

    private boolean isPaymentWebhookEvidenceRequest(String path) {
        return "/payments/webhook-evidence".equals(path) || "/payment/webhook-evidence".equals(path);
    }

    private boolean isReadOnlyLogisticsCarrierOptionRequest(HttpServletRequest request, String path) {
        return HttpMethod.GET.matches(request.getMethod())
                && "/admin/logistics-carriers".equals(path);
    }

    private boolean isReadOnlyProductPickerRequest(HttpServletRequest request, String path) {
        return HttpMethod.GET.matches(request.getMethod())
                && ("/admin/products".equals(path) || "/admin/products/categories/options".equals(path));
    }

    private boolean isReadOnlyUserPickerRequest(HttpServletRequest request, String path) {
        return HttpMethod.GET.matches(request.getMethod())
                && "/admin/users".equals(path);
    }

    private boolean isReadOnlyCustomerSegmentsRequest(HttpServletRequest request, String path) {
        return HttpMethod.GET.matches(request.getMethod())
                && "/admin/analytics/customer-segments".equals(path);
    }

    private boolean isReadOnlyUserLoyaltyRequest(HttpServletRequest request, String path) {
        return HttpMethod.GET.matches(request.getMethod())
                && path != null
                && ("/admin/loyalty/summary".equals(path)
                || isReadOnlySpecificUserLoyaltyRequest(path));
    }

    private boolean isReadOnlySpecificUserLoyaltyRequest(String path) {
        return path != null && path.matches("^/admin/users/[^/]+/loyalty(?:/ledger)?$");
    }

    private boolean isLoyaltyAdjustRequest(HttpServletRequest request, String path) {
        return HttpMethod.POST.matches(request.getMethod())
                && path != null
                && (path.matches("^/admin/users/[^/]+/loyalty/adjust$")
                || path.matches("^/admin/loyalty/accounts/[^/]+/adjust$"));
    }

    private String resolvePath(HttpServletRequest request) {
        String rawPath;
        String servletPath = request.getServletPath();
        if (servletPath != null && !servletPath.isEmpty()) {
            rawPath = servletPath;
        } else {
            String requestUri = request.getRequestURI();
            if (requestUri == null) {
                return "";
            }
            String contextPath = request.getContextPath();
            if (contextPath != null && !contextPath.isEmpty() && requestUri.startsWith(contextPath)) {
                rawPath = requestUri.substring(contextPath.length());
            } else {
                rawPath = requestUri;
            }
        }
        return stripTrailingSlashes(rawPath);
    }

    private String stripTrailingSlashes(String path) {
        if (path == null || path.length() <= 1) {
            return path == null ? "" : path;
        }
        int end = path.length();
        while (end > 1 && path.charAt(end - 1) == '/') {
            end--;
        }
        return end == path.length() ? path : path.substring(0, end);
    }
}
