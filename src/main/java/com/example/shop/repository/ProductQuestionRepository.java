package com.example.shop.repository;

import com.example.shop.entity.ProductQuestion;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;

@Repository
public interface ProductQuestionRepository extends JpaRepository<ProductQuestion, Long> {
    @Query("select q from ProductQuestion q "
            + "join fetch q.product p "
            + "join fetch q.user u "
            + "where p.id = :productId "
            + "and (p.status is null or upper(p.status) = 'ACTIVE') "
            + "and q.answer is not null and trim(q.answer) <> '' "
            + "order by q.answeredAt desc, q.createdAt desc, q.id desc")
    List<ProductQuestion> findAnsweredByProductId(@Param("productId") Long productId, Pageable pageable);

    @Query("select q from ProductQuestion q "
            + "left join fetch q.product p "
            + "left join fetch q.user u "
            + "where (:answered is null "
            + "or (:answered = true and q.answer is not null and trim(q.answer) <> '') "
            + "or (:answered = false and (q.answer is null or trim(q.answer) = ''))) "
            + "order by case when q.answer is null or trim(q.answer) = '' then 0 else 1 end, q.createdAt desc, q.id desc")
    List<ProductQuestion> findAdminQueue(@Param("answered") Boolean answered, Pageable pageable);

    @Query("select q from ProductQuestion q "
            + "left join fetch q.product p "
            + "left join fetch q.user u "
            + "where (:answered is null "
            + "or (:answered = true and q.answer is not null and trim(q.answer) <> '') "
            + "or (:answered = false and (q.answer is null or trim(q.answer) = ''))) "
            + "and (:search is null or :search = '' "
            + "or lower(coalesce(q.question, '')) like concat('%', :search, '%') escape '!' "
            + "or lower(coalesce(q.answer, '')) like concat('%', :search, '%') escape '!' "
            + "or lower(coalesce(p.name, '')) like concat('%', :search, '%') escape '!' "
            + "or lower(coalesce(u.username, '')) like concat('%', :search, '%') escape '!' "
            + "or str(q.id) like concat('%', :search, '%') escape '!' "
            + "or str(p.id) like concat('%', :search, '%') escape '!' "
            + "or str(u.id) like concat('%', :search, '%') escape '!') "
            + "order by case when q.answer is null or trim(q.answer) = '' then 0 else 1 end, q.createdAt desc, q.id desc")
    List<ProductQuestion> findAdminQueue(@Param("answered") Boolean answered,
                                         @Param("search") String search,
                                         Pageable pageable);

    @Query("select count(q),"
            + " coalesce(sum(case when q.answer is null or trim(q.answer) = '' then 1 else 0 end), 0),"
            + " coalesce(sum(case when q.answer is not null and trim(q.answer) <> '' then 1 else 0 end), 0),"
            + " coalesce(sum(case when (q.answer is null or trim(q.answer) = '') and q.createdAt < :staleBefore then 1 else 0 end), 0)"
            + " from ProductQuestion q "
            + "left join q.product p "
            + "left join q.user u "
            + "where (:answered is null "
            + "or (:answered = true and q.answer is not null and trim(q.answer) <> '') "
            + "or (:answered = false and (q.answer is null or trim(q.answer) = ''))) "
            + "and (:search is null or :search = '' "
            + "or lower(coalesce(q.question, '')) like concat('%', :search, '%') escape '!' "
            + "or lower(coalesce(q.answer, '')) like concat('%', :search, '%') escape '!' "
            + "or lower(coalesce(p.name, '')) like concat('%', :search, '%') escape '!' "
            + "or lower(coalesce(u.username, '')) like concat('%', :search, '%') escape '!' "
            + "or str(q.id) like concat('%', :search, '%') escape '!' "
            + "or str(p.id) like concat('%', :search, '%') escape '!' "
            + "or str(u.id) like concat('%', :search, '%') escape '!')")
    List<Object[]> summarizeAdminQuestionMetrics(@Param("answered") Boolean answered,
                                                 @Param("search") String search,
                                                 @Param("staleBefore") LocalDateTime staleBefore);

    @Query("select q from ProductQuestion q "
            + "left join fetch q.product p "
            + "where q.user.id = :userId "
            + "order by q.createdAt desc, q.id desc")
    List<ProductQuestion> findByUserIdOrderByCreatedAtDescIdDesc(@Param("userId") Long userId, Pageable pageable);

    @Query("select q from ProductQuestion q "
            + "join fetch q.product p "
            + "join fetch q.user u "
            + "where p.id = :productId "
            + "and (p.status is null or upper(p.status) = 'ACTIVE') "
            + "and q.answer is not null and trim(q.answer) <> '' "
            + "and (:search is null or :search = '' "
            + "or lower(coalesce(q.question, '')) like concat('%', :search, '%') escape '!' "
            + "or lower(coalesce(q.answer, '')) like concat('%', :search, '%') escape '!') "
            + "order by q.answeredAt desc, q.createdAt desc, q.id desc")
    List<ProductQuestion> findAnsweredByProductIdFiltered(@Param("productId") Long productId,
                                                          @Param("search") String search,
                                                          Pageable pageable);

    @Query("select q from ProductQuestion q "
            + "join fetch q.product p "
            + "join fetch q.user u "
            + "where p.id = :productId "
            + "and (p.status is null or upper(p.status) = 'ACTIVE') "
            + "and q.answer is not null and trim(q.answer) <> '' "
            + "and (:search is null or :search = '' "
            + "or lower(coalesce(q.question, '')) like concat('%', :search, '%') escape '!' "
            + "or lower(coalesce(q.answer, '')) like concat('%', :search, '%') escape '!') "
            + "order by q.helpfulCount desc, q.answeredAt desc, q.createdAt desc, q.id desc")
    List<ProductQuestion> findAnsweredByProductIdHelpfulOrder(@Param("productId") Long productId,
                                                              @Param("search") String search,
                                                              Pageable pageable);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("update ProductQuestion q set q.helpfulCount = q.helpfulCount + 1 where q.id = :questionId")
    int incrementHelpfulCount(@Param("questionId") Long questionId);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("update ProductQuestion q set q.helpfulCount = q.helpfulCount - 1 where q.id = :questionId and q.helpfulCount > 0")
    int decrementHelpfulCount(@Param("questionId") Long questionId);

    long countByUser_Id(Long userId);
}
