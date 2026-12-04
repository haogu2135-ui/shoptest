package com.example.shop.module.user;

import com.example.shop.entity.PetProfile;
import com.example.shop.entity.Product;

import java.util.List;

/** Pet profile boundary used by personalization and account screens. */
public interface PetProfileModule {
    List<PetProfile> findByUserId(Long userId);

    PetProfile save(Long userId, PetProfile request, Long id);

    void delete(Long userId, Long id);

    default List<Product> findRecommendationsForPet(Long userId, Long petId, int limit) {
        return List.of();
    }
}
