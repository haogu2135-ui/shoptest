package com.example.shop.repository;

import com.example.shop.entity.ReviewHelpfulVote;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

@Repository
public interface ReviewHelpfulVoteRepository extends JpaRepository<ReviewHelpfulVote, Long> {
    Optional<ReviewHelpfulVote> findByReviewIdAndUserId(Long reviewId, Long userId);

    boolean existsByReviewIdAndUserId(Long reviewId, Long userId);

    long countByReviewId(Long reviewId);

    List<ReviewHelpfulVote> findByUserIdAndReviewIdIn(Long userId, Collection<Long> reviewIds);

    int deleteByReviewIdAndUserId(Long reviewId, Long userId);

    void deleteByReviewId(Long reviewId);
}
