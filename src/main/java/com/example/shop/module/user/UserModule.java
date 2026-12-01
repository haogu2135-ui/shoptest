package com.example.shop.module.user;

import com.example.shop.entity.User;

import java.util.Map;

/** Customer profile and account mutation boundary. */
public interface UserModule {
    String REGISTRATION_ACCOUNT_DETAILS_UNAVAILABLE_MESSAGE =
            "Registration could not be completed with the supplied account details";

    User findById(Long id);

    User findByUsernameOrPhoneOrEmail(String login);

    boolean isGuestEmailOwner(String email);

    User register(User user, boolean guestEmailVerified);

    void resetPassword(String login, String email, String newPassword);

    void registerAdmin(User user);

    void updateProfileContact(Long userId, String email, String phone);

    void updatePassword(Long userId, String oldPassword, String newPassword);

    boolean matchesPassword(Long userId, String rawPassword);

    Map<String, Object> exportUserData(Long userId);

    Map<String, Object> deactivateOwnAccount(Long userId);
}
