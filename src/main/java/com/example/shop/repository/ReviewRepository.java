package com.example.shop.repository;

import com.example.shop.entity.Review;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface ReviewRepository extends JpaRepository<Review, Long> {
    @Query("SELECT r FROM Review r " +
            "JOIN FETCH r.product p " +
            "JOIN FETCH r.user u " +
            "WHERE p.id = :productId " +
            "AND (p.status IS NULL OR UPPER(p.status) = 'ACTIVE') " +
            "AND r.status = 'APPROVED' " +
            "ORDER BY r.createdAt DESC, r.id DESC")
    List<Review> findApprovedPublicByProductId(@Param("productId") Long productId, Pageable pageable);

    @Query("SELECT r FROM Review r " +
            "JOIN FETCH r.product p " +
            "JOIN FETCH r.user u " +
            "WHERE p.id = :productId " +
            "AND (p.status IS NULL OR UPPER(p.status) = 'ACTIVE') " +
            "AND (r.status = 'APPROVED' OR (r.status = 'PENDING' AND u.id = :userId)) " +
            "ORDER BY r.createdAt DESC, r.id DESC")
    List<Review> findPublicByProductIdIncludingUserPending(@Param("productId") Long productId, @Param("userId") Long userId, Pageable pageable);

    @Query("SELECT COUNT(r) FROM Review r " +
            "JOIN r.product p " +
            "WHERE p.id = :productId " +
            "AND (p.status IS NULL OR UPPER(p.status) = 'ACTIVE') " +
            "AND (r.status = 'APPROVED' OR (r.status = 'PENDING' AND r.user.id = :userId))")
    long countPublicByProductIdIncludingUserPending(@Param("productId") Long productId, @Param("userId") Long userId);
    boolean existsByProduct_IdAndUser_IdAndOrderId(Long productId, Long userId, Long orderId);

    @Query("SELECT COALESCE(AVG(r.rating), 0) FROM Review r " +
            "JOIN r.product p " +
            "WHERE p.id = :productId " +
            "AND (p.status IS NULL OR UPPER(p.status) = 'ACTIVE') " +
            "AND r.status = 'APPROVED'")
    double findAverageRatingByProductId(@Param("productId") Long productId);

    @Query("SELECT r.product.id, COUNT(r), SUM(CASE WHEN r.rating >= 4 THEN 1 ELSE 0 END), COALESCE(AVG(r.rating), 0) " +
            "FROM Review r WHERE r.product.id IN :productIds AND r.status = 'APPROVED' GROUP BY r.product.id")
    List<Object[]> summarizeApprovedReviewsByProductIds(@Param("productIds") List<Long> productIds);

    @Query("SELECT r FROM Review r " +
            "JOIN FETCH r.product p " +
            "JOIN FETCH r.user u " +
            "WHERE (:status IS NULL OR r.status = :status) " +
            "AND (:search IS NULL " +
            "OR LOWER(r.comment) LIKE LOWER(CONCAT('%', :search, '%')) ESCAPE '!' " +
            "OR LOWER(COALESCE(r.adminReply, '')) LIKE LOWER(CONCAT('%', :search, '%')) ESCAPE '!' " +
            "OR LOWER(u.username) LIKE LOWER(CONCAT('%', :search, '%')) ESCAPE '!' " +
            "OR LOWER(p.name) LIKE LOWER(CONCAT('%', :search, '%')) ESCAPE '!' " +
            "OR (:searchId IS NOT NULL AND (r.id = :searchId OR p.id = :searchId))) " +
            "ORDER BY r.createdAt DESC, r.id DESC")
    List<Review> searchAdminReviews(@Param("status") String status, @Param("search") String search, @Param("searchId") Long searchId, Pageable pageable);

    @Query("SELECT r FROM Review r " +
            "JOIN FETCH r.product p " +
            "JOIN FETCH r.user u " +
            "WHERE (:status IS NULL OR r.status = :status) " +
            "AND (:quick IS NULL " +
            "OR (:quick = 'LOW_RATING' AND r.rating <= 3) " +
            "OR (:quick = 'NEEDS_REPLY' AND TRIM(COALESCE(r.adminReply, '')) = '') " +
            "OR (:quick = 'REPORTED' AND r.reportedCount > 0)) " +
            "AND (:search IS NULL " +
            "OR LOWER(r.comment) LIKE LOWER(CONCAT('%', :search, '%')) ESCAPE '!' " +
            "OR LOWER(COALESCE(r.adminReply, '')) LIKE LOWER(CONCAT('%', :search, '%')) ESCAPE '!' " +
            "OR LOWER(u.username) LIKE LOWER(CONCAT('%', :search, '%')) ESCAPE '!' " +
            "OR LOWER(p.name) LIKE LOWER(CONCAT('%', :search, '%')) ESCAPE '!' " +
            "OR (:searchId IS NOT NULL AND (r.id = :searchId OR p.id = :searchId))) " +
            "ORDER BY r.createdAt DESC, r.id DESC")
    List<Review> searchAdminReviewsByQuick(@Param("status") String status,
                                           @Param("search") String search,
                                           @Param("searchId") Long searchId,
                                           @Param("quick") String quick,
                                           Pageable pageable);

    @Query("SELECT COUNT(r) FROM Review r " +
            "WHERE (:status IS NULL OR r.status = :status) " +
            "AND (:search IS NULL " +
            "OR LOWER(r.comment) LIKE LOWER(CONCAT('%', :search, '%')) ESCAPE '!' " +
            "OR LOWER(COALESCE(r.adminReply, '')) LIKE LOWER(CONCAT('%', :search, '%')) ESCAPE '!' " +
            "OR LOWER(r.user.username) LIKE LOWER(CONCAT('%', :search, '%')) ESCAPE '!' " +
            "OR LOWER(r.product.name) LIKE LOWER(CONCAT('%', :search, '%')) ESCAPE '!' " +
            "OR (:searchId IS NOT NULL AND (r.id = :searchId OR r.product.id = :searchId)))")
    long countAdminReviews(@Param("status") String status, @Param("search") String search, @Param("searchId") Long searchId);

    @Query("SELECT COUNT(r) FROM Review r " +
            "WHERE (:status IS NULL OR r.status = :status) " +
            "AND (:quick IS NULL " +
            "OR (:quick = 'LOW_RATING' AND r.rating <= 3) " +
            "OR (:quick = 'NEEDS_REPLY' AND TRIM(COALESCE(r.adminReply, '')) = '') " +
            "OR (:quick = 'REPORTED' AND r.reportedCount > 0)) " +
            "AND (:search IS NULL " +
            "OR LOWER(r.comment) LIKE LOWER(CONCAT('%', :search, '%')) ESCAPE '!' " +
            "OR LOWER(COALESCE(r.adminReply, '')) LIKE LOWER(CONCAT('%', :search, '%')) ESCAPE '!' " +
            "OR LOWER(r.user.username) LIKE LOWER(CONCAT('%', :search, '%')) ESCAPE '!' " +
            "OR LOWER(r.product.name) LIKE LOWER(CONCAT('%', :search, '%')) ESCAPE '!' " +
            "OR (:searchId IS NOT NULL AND (r.id = :searchId OR r.product.id = :searchId)))")
    long countAdminReviewsByQuick(@Param("status") String status,
                                  @Param("search") String search,
                                  @Param("searchId") Long searchId,
                                  @Param("quick") String quick);

    @Query("SELECT COALESCE(SUM(CASE WHEN r.status = 'PENDING' THEN 1 ELSE 0 END), 0),"
            + " COALESCE(SUM(CASE WHEN r.status = 'APPROVED' THEN 1 ELSE 0 END), 0),"
            + " COALESCE(SUM(CASE WHEN r.status = 'HIDDEN' THEN 1 ELSE 0 END), 0),"
            + " COALESCE(SUM(CASE WHEN r.rating <= 3 THEN 1 ELSE 0 END), 0),"
            + " COALESCE(SUM(CASE WHEN TRIM(COALESCE(r.adminReply, '')) = '' THEN 1 ELSE 0 END), 0),"
            + " COALESCE(AVG(r.rating), 0),"
            + " COALESCE(SUM(CASE WHEN r.reportedCount > 0 THEN 1 ELSE 0 END), 0)"
            + " FROM Review r"
            + " WHERE (:status IS NULL OR r.status = :status)"
            + " AND (:search IS NULL"
            + " OR LOWER(r.comment) LIKE LOWER(CONCAT('%', :search, '%')) ESCAPE '!'"
            + " OR LOWER(COALESCE(r.adminReply, '')) LIKE LOWER(CONCAT('%', :search, '%')) ESCAPE '!'"
            + " OR LOWER(r.user.username) LIKE LOWER(CONCAT('%', :search, '%')) ESCAPE '!'"
            + " OR LOWER(r.product.name) LIKE LOWER(CONCAT('%', :search, '%')) ESCAPE '!'"
            + " OR (:searchId IS NOT NULL AND (r.id = :searchId OR r.product.id = :searchId)))")
    List<Object[]> summarizeAdminReviewMetrics(@Param("status") String status,
                                               @Param("search") String search,
                                               @Param("searchId") Long searchId);

    @Query("SELECT COUNT(r) FROM Review r " +
            "JOIN r.product p " +
            "WHERE p.id = :productId " +
            "AND (p.status IS NULL OR UPPER(p.status) = 'ACTIVE') " +
            "AND r.status = 'APPROVED'")
    long countApprovedPublicByProductId(@Param("productId") Long productId);

    @Query("SELECT r FROM Review r " +
            "JOIN FETCH r.product p " +
            "JOIN FETCH r.user u " +
            "WHERE p.id = :productId " +
            "AND (p.status IS NULL OR UPPER(p.status) = 'ACTIVE') " +
            "AND r.status = 'APPROVED' " +
            "AND (:rating IS NULL OR r.rating = :rating) " +
            "AND (:withPhotosOnly = false OR (r.imageUrls IS NOT NULL AND TRIM(r.imageUrls) <> '' AND TRIM(r.imageUrls) <> '[]'))")
    List<Review> findApprovedPublicFilteredByProductId(@Param("productId") Long productId,
                                                       @Param("rating") Integer rating,
                                                       @Param("withPhotosOnly") boolean withPhotosOnly,
                                                       Pageable pageable);

    @Query("SELECT r FROM Review r " +
            "JOIN FETCH r.product p " +
            "JOIN FETCH r.user u " +
            "WHERE p.id = :productId " +
            "AND (p.status IS NULL OR UPPER(p.status) = 'ACTIVE') " +
            "AND (r.status = 'APPROVED' OR (r.status = 'PENDING' AND u.id = :userId)) " +
            "AND (:rating IS NULL OR r.rating = :rating) " +
            "AND (:withPhotosOnly = false OR (r.imageUrls IS NOT NULL AND TRIM(r.imageUrls) <> '' AND TRIM(r.imageUrls) <> '[]'))")
    List<Review> findPublicFilteredByProductIdIncludingUserPending(@Param("productId") Long productId,
                                                                   @Param("userId") Long userId,
                                                                   @Param("rating") Integer rating,
                                                                   @Param("withPhotosOnly") boolean withPhotosOnly,
                                                                   Pageable pageable);

    @Query("SELECT COUNT(r) FROM Review r " +
            "JOIN r.product p " +
            "WHERE p.id = :productId " +
            "AND (p.status IS NULL OR UPPER(p.status) = 'ACTIVE') " +
            "AND r.status = 'APPROVED' " +
            "AND (:rating IS NULL OR r.rating = :rating) " +
            "AND (:withPhotosOnly = false OR (r.imageUrls IS NOT NULL AND TRIM(r.imageUrls) <> '' AND TRIM(r.imageUrls) <> '[]'))")
    long countApprovedPublicFilteredByProductId(@Param("productId") Long productId,
                                                @Param("rating") Integer rating,
                                                @Param("withPhotosOnly") boolean withPhotosOnly);

    @Query("SELECT COUNT(r) FROM Review r " +
            "JOIN r.product p " +
            "WHERE p.id = :productId " +
            "AND (p.status IS NULL OR UPPER(p.status) = 'ACTIVE') " +
            "AND (r.status = 'APPROVED' OR (r.status = 'PENDING' AND r.user.id = :userId)) " +
            "AND (:rating IS NULL OR r.rating = :rating) " +
            "AND (:withPhotosOnly = false OR (r.imageUrls IS NOT NULL AND TRIM(r.imageUrls) <> '' AND TRIM(r.imageUrls) <> '[]'))")
    long countPublicFilteredByProductIdIncludingUserPending(@Param("productId") Long productId,
                                                            @Param("userId") Long userId,
                                                            @Param("rating") Integer rating,
                                                            @Param("withPhotosOnly") boolean withPhotosOnly);

    @Query("SELECT r.rating, COUNT(r) FROM Review r " +
            "JOIN r.product p " +
            "WHERE p.id = :productId " +
            "AND (p.status IS NULL OR UPPER(p.status) = 'ACTIVE') " +
            "AND r.status = 'APPROVED' " +
            "GROUP BY r.rating")
    List<Object[]> countApprovedRatingDistributionByProductId(@Param("productId") Long productId);

    @Query("SELECT COUNT(r) FROM Review r " +
            "JOIN r.product p " +
            "WHERE p.id = :productId " +
            "AND (p.status IS NULL OR UPPER(p.status) = 'ACTIVE') " +
            "AND r.status = 'APPROVED' " +
            "AND r.imageUrls IS NOT NULL AND TRIM(r.imageUrls) <> '' AND TRIM(r.imageUrls) <> '[]'")
    long countApprovedWithPhotosByProductId(@Param("productId") Long productId);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("UPDATE Review r SET r.helpfulCount = r.helpfulCount + 1 WHERE r.id = :reviewId")
    int incrementHelpfulCount(@Param("reviewId") Long reviewId);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("UPDATE Review r SET r.helpfulCount = r.helpfulCount - 1 WHERE r.id = :reviewId AND r.helpfulCount > 0")
    int decrementHelpfulCount(@Param("reviewId") Long reviewId);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("UPDATE Review r SET r.reportedCount = COALESCE(r.reportedCount, 0) + 1 WHERE r.id = :reviewId")
    int incrementReportedCount(@Param("reviewId") Long reviewId);

    @Query("SELECT r FROM Review r " +
            "JOIN FETCH r.product p " +
            "WHERE r.user.id = :userId " +
            "ORDER BY r.createdAt DESC, r.id DESC")
    List<Review> findByUserIdOrderByCreatedAtDescIdDesc(@Param("userId") Long userId, Pageable pageable);

    long countByUser_Id(Long userId);
}
