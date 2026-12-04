package com.example.shop.module.notification;

import com.example.shop.dto.NotificationSummaryResponse;
import com.example.shop.entity.Notification;

import java.util.List;

/** Customer notification boundary used by the storefront notification API. */
public interface NotificationModule {
    List<Notification> getNotifications(Long userId, Integer page, Integer size);

    default List<Notification> getNotifications(Long userId, Integer page, Integer size, String type, Boolean unreadOnly) {
        return getNotifications(userId, page, size);
    }

    default NotificationSummaryResponse getNotificationSummary(Long userId) {
        return NotificationSummaryResponse.empty();
    }

    Notification getNotification(Long id);

    int getUnreadCount(Long userId);

    void markAsRead(Long id);

    void markAllAsRead(Long userId);

    default int deleteReadNotifications(Long userId) {
        return 0;
    }

    void deleteNotification(Long id);
}
