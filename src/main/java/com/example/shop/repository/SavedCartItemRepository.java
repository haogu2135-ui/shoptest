package com.example.shop.repository;

import com.example.shop.entity.SavedCartItem;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface SavedCartItemRepository extends JpaRepository<SavedCartItem, Long> {
    List<SavedCartItem> findByUserIdOrderByUpdatedAtDescIdDesc(Long userId);

    Optional<SavedCartItem> findByIdAndUserId(Long id, Long userId);

    Optional<SavedCartItem> findByUserIdAndProductIdAndSelectedSpecsHash(Long userId, Long productId, String selectedSpecsHash);

    long countByUserId(Long userId);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("DELETE FROM SavedCartItem s WHERE s.id = :id AND s.userId = :userId")
    int deleteByIdAndUserId(@Param("id") Long id, @Param("userId") Long userId);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("DELETE FROM SavedCartItem s WHERE s.userId = :userId")
    int deleteByUserId(@Param("userId") Long userId);
}
