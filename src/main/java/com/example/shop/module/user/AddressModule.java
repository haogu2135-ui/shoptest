package com.example.shop.module.user;

import com.example.shop.entity.UserAddress;

import java.util.List;

/** Customer address-book boundary used by checkout and profile screens. */
public interface AddressModule {
    List<UserAddress> getAddresses(Long userId);

    UserAddress getAddress(Long id);

    UserAddress getDefaultAddress(Long userId);

    UserAddress addAddress(UserAddress address);

    void updateAddress(UserAddress address);

    void deleteAddress(Long id);

    void setDefault(Long id);
}
