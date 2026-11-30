package com.example.shop.module.user;

import com.example.shop.entity.PetProfile;

import java.util.List;

/** Pet profile boundary used by personalization and account screens. */
public interface PetProfileModule {
    List<PetProfile> findByUserId(Long userId);

    PetProfile save(Long userId, PetProfile request, Long id);

    void delete(Long userId, Long id);
}
