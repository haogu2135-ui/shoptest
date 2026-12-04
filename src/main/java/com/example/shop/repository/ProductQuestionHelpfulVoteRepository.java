package com.example.shop.repository;

import com.example.shop.entity.ProductQuestionHelpfulVote;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

@Repository
public interface ProductQuestionHelpfulVoteRepository extends JpaRepository<ProductQuestionHelpfulVote, Long> {
    Optional<ProductQuestionHelpfulVote> findByQuestionIdAndUserId(Long questionId, Long userId);

    List<ProductQuestionHelpfulVote> findByUserIdAndQuestionIdIn(Long userId, Collection<Long> questionIds);

    int deleteByQuestionIdAndUserId(Long questionId, Long userId);

    void deleteByQuestionId(Long questionId);
}
