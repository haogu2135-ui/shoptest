package com.example.shop.repository;

import com.example.shop.entity.OrderInternalNote;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface OrderInternalNoteRepository extends JpaRepository<OrderInternalNote, Long> {
    List<OrderInternalNote> findByOrderIdOrderByCreatedAtAscIdAsc(Long orderId);
}
