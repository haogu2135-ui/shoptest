package com.example.shop.security;

import com.example.shop.entity.User;

public final class UserAccountStatusPolicy {
    private static final String ACTIVE_STATUS = "ACTIVE";
    private static final String GUEST_STATUS = "GUEST";

    private UserAccountStatusPolicy() {
    }

    public static boolean canIssueUserSession(User user) {
        return user != null && isActiveStatus(user.getStatus());
    }

    public static boolean isActiveStatus(String status) {
        return status != null && ACTIVE_STATUS.equalsIgnoreCase(status.trim());
    }

    public static boolean isGuestStatus(String status) {
        return status != null && GUEST_STATUS.equalsIgnoreCase(status.trim());
    }

    public static boolean canReceiveEmailVerificationCode(User user) {
        return canIssueUserSession(user) || (user != null && isGuestStatus(user.getStatus()));
    }
}
