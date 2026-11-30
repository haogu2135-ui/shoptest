package com.example.shop.module.user;

import com.example.shop.entity.User;

/** Customer profile and account mutation boundary. */
public interface UserModule {
    User findById(Long id);

    User findByUsernameOrPhoneOrEmail(String login);

    boolean isGuestEmailOwner(String email);

    User register(User user, boolean guestEmailVerified);

    void resetPassword(String login, String email, String newPassword);

    void registerAdmin(User user);

    void updateProfileContact(Long userId, String email, String phone);

    void updatePassword(Long userId, String oldPassword, String newPassword);
}
