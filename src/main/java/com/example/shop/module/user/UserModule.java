package com.example.shop.module.user;

import com.example.shop.entity.User;

/** Customer profile and account mutation boundary. */
public interface UserModule {
    User findById(Long id);

    void registerAdmin(User user);

    void updateProfileContact(Long userId, String email, String phone);

    void updatePassword(Long userId, String oldPassword, String newPassword);
}
