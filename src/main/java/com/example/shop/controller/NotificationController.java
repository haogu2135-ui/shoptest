package com.example.shop.controller;

import com.example.shop.dto.NotificationResponse;
import com.example.shop.dto.NotificationSummaryResponse;
import com.example.shop.entity.Notification;
import com.example.shop.module.notification.NotificationModule;
import com.example.shop.security.SecurityUtils;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.function.Function;

@RestController
@RequestMapping("/notifications")
@RequiredArgsConstructor
public class NotificationController {
    private static final Function<Notification, NotificationResponse> NOTIFICATION_RESPONSE_FACTORY = NotificationResponse::from;

    private final NotificationModule notificationService;

    @GetMapping
    public List<NotificationResponse> getNotifications(@RequestParam Long userId,
                                                       @RequestParam(required = false) Integer page,
                                                       @RequestParam(required = false) Integer size,
                                                       Authentication authentication) {
        SecurityUtils.assertSelf(authentication, userId);
        return toResponses(notificationService.getNotifications(userId, page, size));
    }

    @GetMapping("/me")
    public List<NotificationResponse> getMyNotifications(@RequestParam(required = false) Integer page,
                                                         @RequestParam(required = false) Integer size,
                                                         @RequestParam(required = false) String type,
                                                         @RequestParam(required = false) Boolean unreadOnly,
                                                         Authentication authentication) {
        Long userId = SecurityUtils.requireUser(authentication).getId();
        boolean isDefault = (type == null || type.isBlank()) && !Boolean.TRUE.equals(unreadOnly);
        return toResponses(isDefault
                ? notificationService.getNotifications(userId, page, size)
                : notificationService.getNotifications(userId, page, size, type, unreadOnly));
    }

    @GetMapping("/me/summary")
    public NotificationSummaryResponse getMyNotificationSummary(Authentication authentication) {
        return notificationService.getNotificationSummary(SecurityUtils.requireUser(authentication).getId());
    }

    @DeleteMapping("/me/read")
    public Map<String, Object> deleteMyReadNotifications(Authentication authentication) {
        int deletedCount = notificationService.deleteReadNotifications(SecurityUtils.requireUser(authentication).getId());
        return Map.of("deletedCount", deletedCount, "message", "Cleared read notifications");
    }

    @GetMapping("/unread-count")
    public Map<String, Integer> getUnreadCount(@RequestParam Long userId, Authentication authentication) {
        SecurityUtils.assertSelf(authentication, userId);
        return Map.of("count", notificationService.getUnreadCount(userId));
    }

    @GetMapping("/me/unread-count")
    public Map<String, Integer> getMyUnreadCount(Authentication authentication) {
        return Map.of("count", notificationService.getUnreadCount(SecurityUtils.requireUser(authentication).getId()));
    }

    @PutMapping("/{id}/read")
    public ResponseEntity<Map<String, String>> markAsRead(@PathVariable Long id, Authentication authentication) {
        Notification notification = notificationService.getNotification(id);
        if (notification == null) {
            return ResponseEntity.notFound().build();
        }
        SecurityUtils.assertSelf(authentication, notification.getUserId());
        notificationService.markAsRead(id);
        return ResponseEntity.ok(Map.of("message", "Read"));
    }

    @PutMapping("/read-all")
    public Map<String, String> markAllAsRead(@RequestParam Long userId, Authentication authentication) {
        SecurityUtils.assertSelf(authentication, userId);
        notificationService.markAllAsRead(userId);
        return Map.of("message", "All read");
    }

    @PutMapping("/me/read-all")
    public Map<String, String> markAllMineAsRead(Authentication authentication) {
        notificationService.markAllAsRead(SecurityUtils.requireUser(authentication).getId());
        return Map.of("message", "All read");
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Map<String, String>> deleteNotification(@PathVariable Long id, Authentication authentication) {
        Notification notification = notificationService.getNotification(id);
        if (notification == null) {
            return ResponseEntity.notFound().build();
        }
        SecurityUtils.assertSelf(authentication, notification.getUserId());
        notificationService.deleteNotification(id);
        return ResponseEntity.ok(Map.of("message", "Deleted"));
    }

    private List<NotificationResponse> toResponses(List<Notification> notifications) {
        if (notifications == null || notifications.isEmpty()) {
            return List.of();
        }
        List<NotificationResponse> responses = new ArrayList<>(notifications.size());
        for (Notification notification : notifications) {
            responses.add(NOTIFICATION_RESPONSE_FACTORY.apply(notification));
        }
        return responses;
    }
}
