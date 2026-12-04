package com.example.shop.repository;

import com.example.shop.entity.ReviewReport;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;

@Repository
public interface ReviewReportRepository extends JpaRepository<ReviewReport, Long> {
    boolean existsByReviewIdAndUserId(Long reviewId, Long userId);

    List<ReviewReport> findByUserIdAndReviewIdIn(Long userId, Collection<Long> reviewIds);

    void deleteByReviewId(Long reviewId);
}
