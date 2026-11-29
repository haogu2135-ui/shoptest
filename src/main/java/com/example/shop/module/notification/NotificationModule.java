package com.example.shop.module.notification;

import com.example.shop.entity.Notification;

import java.util.List;

/** Customer notification boundary used by the storefront notification API. */
public interface NotificationModule {
    List<Notification> getNotifications(Long userId, Integer page, Integer size);

    Notification getNotification(Long id);

    int getUnreadCount(Long userId);

    void markAsRead(Long id);

    void markAllAsRead(Long userId);

    void deleteNotification(Long id);
}
