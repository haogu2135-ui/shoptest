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
        if (adminRoleService.canAccess(user.getId(), path)) {
            return true;
        }
        if (isReadOnlyLogisticsCarrierOptionRequest(request, path)
                && adminRoleService.hasPermission(user.getId(), AdminRoleService.ORDER_FULFILLMENT_PERMISSION)) {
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

    private String resolvePath(HttpServletRequest request) {
        String servletPath = request.getServletPath();
        if (servletPath != null && !servletPath.isEmpty()) {
            return servletPath;
        }
        String requestUri = request.getRequestURI();
        if (requestUri == null) {
            return "";
        }
        String contextPath = request.getContextPath();
        if (contextPath != null && !contextPath.isEmpty() && requestUri.startsWith(contextPath)) {
            return requestUri.substring(contextPath.length());
        }
        return requestUri;
    }
}
