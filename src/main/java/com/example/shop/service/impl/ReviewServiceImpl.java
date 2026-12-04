package com.example.shop.service.impl;

import com.example.shop.dto.AdminReviewResponse;
import com.example.shop.dto.MyReviewItemResponse;
import com.example.shop.dto.ProductReviewSummaryResponse;
import com.example.shop.dto.PublicReviewResponse;
import com.example.shop.dto.ReviewHelpfulResponse;
import com.example.shop.dto.ReviewReportResponse;
import com.example.shop.dto.ReviewableOrderResponse;
import com.example.shop.entity.Product;
import com.example.shop.entity.Order;
import com.example.shop.entity.OrderItem;
import com.example.shop.entity.Review;
import com.example.shop.entity.ReviewHelpfulVote;
import com.example.shop.entity.ReviewReport;
import com.example.shop.entity.User;
import com.example.shop.repository.OrderItemRepository;
import com.example.shop.repository.OrderRepository;
import com.example.shop.repository.ProductRepository;
import com.example.shop.repository.ReviewHelpfulVoteRepository;
import com.example.shop.repository.ReviewReportRepository;
import com.example.shop.repository.ReviewRepository;
import com.example.shop.repository.UserRepository;
import com.example.shop.service.NotificationService;
import com.example.shop.service.ProductService;
import com.example.shop.service.ReviewService;
import com.example.shop.service.RuntimeConfigService;
import com.example.shop.util.ReviewImageUrlCodec;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.function.Supplier;
import java.util.regex.Pattern;

@Service
@Slf4j
public class ReviewServiceImpl implements ReviewService {
    private static final BigDecimal ZERO_REVIEW_STAT = BigDecimal.ZERO.setScale(1);
    private static final int MAX_SUMMARY_RECENT_PHOTOS = 16;
    private static final int MAX_PHOTO_COMMENT_SNIPPET_CHARS = 140;
    private static final Pattern HTML_COMMENT_PATTERN = Pattern.compile("(?is)<!--.*?-->");
    private static final Pattern HTML_BLOCK_PATTERN = Pattern.compile("(?is)<(script|style|iframe|object|embed|svg|math)\\b[^>]*>.*?</\\1\\s*>");
    private static final Pattern HTML_TAG_PATTERN = Pattern.compile("(?is)<[^>]+>");
    private static final Pattern REVIEW_CONTROL_PATTERN = Pattern.compile("[\\p{Cntrl}&&[^\r\n\t]]");
    private static final Pattern REVIEW_WHITESPACE_PATTERN = Pattern.compile("\\s+");
    private static final Pattern REVIEW_IMAGE_FILENAME_PATTERN = Pattern.compile("[0-9a-fA-F-]{36}\\.(jpg|png)");

    @Autowired
    private ReviewRepository reviewRepository;

    @Autowired
    private ProductRepository productRepository;

    @Autowired(required = false)
    private ProductService productService;

    @Autowired(required = false)
    private NotificationService notificationService;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private OrderRepository orderRepository;

    @Autowired
    private OrderItemRepository orderItemRepository;
    @Autowired
    private RuntimeConfigService runtimeConfig;
    @Autowired(required = false)
    private ReviewHelpfulVoteRepository reviewHelpfulVoteRepository;
    @Autowired(required = false)
    private ReviewReportRepository reviewReportRepository;
    @Autowired(required = false)
    private PlatformTransactionManager transactionManager;

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<PublicReviewResponse> getPublicReviewsByProductId(Long productId, Long currentUserId) {
        return getPublicReviewsByProductId(productId, currentUserId, 0, normalizedPublicMaxRows());
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<PublicReviewResponse> getPublicReviewsByProductId(Long productId, Long currentUserId, int page, int size) {
        int safePage = Math.max(0, page);
        int limit = normalizedPublicPageSize(size);
        List<Review> reviews;
        if (currentUserId != null) {
            reviews = reviewRepository.findPublicByProductIdIncludingUserPending(productId, currentUserId, PageRequest.of(safePage, limit));
        } else {
            reviews = reviewRepository.findApprovedPublicByProductId(productId, PageRequest.of(safePage, limit));
        }
        return toPublicReviewResponses(reviews, currentUserId);
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<PublicReviewResponse> getPublicReviewsByProductId(Long productId,
                                                                  Long currentUserId,
                                                                  int page,
                                                                  int size,
                                                                  Integer rating,
                                                                  Boolean withPhotos,
                                                                  String sort) {
        validateRatingFilter(rating);
        Sort resolvedSort = resolveReviewSort(sort);
        boolean withPhotosOnly = Boolean.TRUE.equals(withPhotos);
        int safePage = Math.max(0, page);
        int limit = normalizedPublicPageSize(size);
        PageRequest pageable = PageRequest.of(safePage, limit, resolvedSort);
        List<Review> reviews;
        if (currentUserId != null) {
            reviews = reviewRepository.findPublicFilteredByProductIdIncludingUserPending(
                    productId, currentUserId, rating, withPhotosOnly, pageable);
        } else {
            reviews = reviewRepository.findApprovedPublicFilteredByProductId(
                    productId, rating, withPhotosOnly, pageable);
        }
        return toPublicReviewResponses(reviews, currentUserId);
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public long countPublicReviewsByProductId(Long productId, Long currentUserId) {
        if (currentUserId != null) {
            return reviewRepository.countPublicByProductIdIncludingUserPending(productId, currentUserId);
        }
        return reviewRepository.countApprovedPublicByProductId(productId);
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public long countPublicReviewsByProductId(Long productId, Long currentUserId, Integer rating, Boolean withPhotos) {
        validateRatingFilter(rating);
        boolean withPhotosOnly = Boolean.TRUE.equals(withPhotos);
        if (currentUserId != null) {
            return reviewRepository.countPublicFilteredByProductIdIncludingUserPending(
                    productId, currentUserId, rating, withPhotosOnly);
        }
        return reviewRepository.countApprovedPublicFilteredByProductId(productId, rating, withPhotosOnly);
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public ProductReviewSummaryResponse getProductReviewSummary(Long productId) {
        Map<String, Long> distribution = new LinkedHashMap<>();
        for (int star = 5; star >= 1; star--) {
            distribution.put(String.valueOf(star), 0L);
        }
        List<Object[]> rows = reviewRepository.countApprovedRatingDistributionByProductId(productId);
        long totalCount = 0L;
        long weightedSum = 0L;
        if (rows != null) {
            for (Object[] row : rows) {
                if (row == null || row.length < 2 || !(row[0] instanceof Number) || !(row[1] instanceof Number)) {
                    continue;
                }
                int star = ((Number) row[0]).intValue();
                long count = Math.max(0L, ((Number) row[1]).longValue());
                if (star >= 1 && star <= 5) {
                    distribution.put(String.valueOf(star), count);
                    totalCount += count;
                    weightedSum += (long) star * count;
                }
            }
        }
        BigDecimal averageRating = totalCount == 0L
                ? ZERO_REVIEW_STAT
                : BigDecimal.valueOf(weightedSum).divide(BigDecimal.valueOf(totalCount), 1, RoundingMode.HALF_UP);
        long withPhotosCount = reviewRepository.countApprovedWithPhotosByProductId(productId);
        List<ProductReviewSummaryResponse.RecentReviewPhoto> recentPhotos = loadRecentApprovedReviewPhotos(productId, withPhotosCount);
        return new ProductReviewSummaryResponse(productId, totalCount, averageRating, withPhotosCount, distribution, recentPhotos);
    }

    private List<ProductReviewSummaryResponse.RecentReviewPhoto> loadRecentApprovedReviewPhotos(Long productId, long withPhotosCount) {
        if (productId == null || productId <= 0 || withPhotosCount <= 0) {
            return List.of();
        }
        List<Review> photoReviews = reviewRepository.findApprovedPublicFilteredByProductId(
                productId,
                null,
                true,
                PageRequest.of(0, MAX_SUMMARY_RECENT_PHOTOS, Sort.by(Sort.Order.desc("createdAt"), Sort.Order.desc("id"))));
        if (photoReviews == null || photoReviews.isEmpty()) {
            return List.of();
        }
        List<ProductReviewSummaryResponse.RecentReviewPhoto> recentPhotos = new ArrayList<>();
        for (Review review : photoReviews) {
            if (review == null) {
                continue;
            }
            List<String> urls = ReviewImageUrlCodec.parse(review.getImageUrls());
            if (urls == null || urls.isEmpty()) {
                continue;
            }
            String maskedUsername = PublicReviewResponse.maskUsername(review.getUsername());
            String snippet = buildPhotoCommentSnippet(review.getComment());
            for (String url : urls) {
                if (url == null || url.trim().isEmpty()) {
                    continue;
                }
                recentPhotos.add(new ProductReviewSummaryResponse.RecentReviewPhoto(
                        url.trim(),
                        review.getId(),
                        maskedUsername,
                        review.getRating(),
                        snippet));
                if (recentPhotos.size() >= MAX_SUMMARY_RECENT_PHOTOS) {
                    return recentPhotos;
                }
            }
        }
        return recentPhotos;
    }

    private String buildPhotoCommentSnippet(String comment) {
        if (comment == null) {
            return "";
        }
        String normalized = REVIEW_WHITESPACE_PATTERN.matcher(comment.trim()).replaceAll(" ");
        if (normalized.length() <= MAX_PHOTO_COMMENT_SNIPPET_CHARS) {
            return normalized;
        }
        return normalized.substring(0, MAX_PHOTO_COMMENT_SNIPPET_CHARS - 3).trim() + "...";
    }

    @Override
    public ReviewHelpfulResponse toggleHelpful(Long reviewId, Long userId) {
        if (reviewId == null || reviewId <= 0) {
            throw new IllegalArgumentException("Review ID must be positive");
        }
        if (userId == null || userId <= 0) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication required");
        }
        try {
            return executeInNewTransaction(() -> toggleHelpfulInTx(reviewId, userId));
        } catch (DataIntegrityViolationException ex) {
            log.debug("Concurrent helpful vote insert for reviewId={} userId={}, reading current count in fresh transaction",
                    reviewId, userId, ex);
            int currentCount = executeInNewTransaction(() -> reviewRepository.findById(reviewId)
                    .map(r -> Math.max(0, r.getHelpfulCount()))
                    .orElse(0));
            return new ReviewHelpfulResponse(reviewId, currentCount, true);
        }
    }

    private ReviewHelpfulResponse toggleHelpfulInTx(Long reviewId, Long userId) {
        Review review = reviewRepository.findById(reviewId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Review not found"));
        boolean visible = "APPROVED".equalsIgnoreCase(review.getStatus())
                || ("PENDING".equalsIgnoreCase(review.getStatus()) && userId.equals(review.getUserId()));
        if (!visible) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Review not found");
        }
        if (reviewHelpfulVoteRepository == null) {
            int updated = reviewRepository.incrementHelpfulCount(reviewId);
            int next = resolveUpdatedHelpfulCount(reviewId, updated, Math.max(0, review.getHelpfulCount()) + 1);
            return new ReviewHelpfulResponse(reviewId, next, true);
        }
        Optional<ReviewHelpfulVote> existing = reviewHelpfulVoteRepository.findByReviewIdAndUserId(reviewId, userId);
        if (existing.isPresent()) {
            int deleted = reviewHelpfulVoteRepository.deleteByReviewIdAndUserId(reviewId, userId);
            reviewHelpfulVoteRepository.flush();
            if (deleted > 0) {
                int updated = reviewRepository.decrementHelpfulCount(reviewId);
                int next = resolveUpdatedHelpfulCount(reviewId, updated, 0);
                return new ReviewHelpfulResponse(reviewId, next, false);
            }
            int current = reviewRepository.findById(reviewId)
                    .map(r -> Math.max(0, r.getHelpfulCount()))
                    .orElse(Math.max(0, review.getHelpfulCount()));
            return new ReviewHelpfulResponse(reviewId, current, false);
        }
        ReviewHelpfulVote vote = new ReviewHelpfulVote();
        vote.setReviewId(reviewId);
        vote.setUserId(userId);
        reviewHelpfulVoteRepository.saveAndFlush(vote);
        int updated = reviewRepository.incrementHelpfulCount(reviewId);
        int next = resolveUpdatedHelpfulCount(reviewId, updated, Math.max(0, review.getHelpfulCount()) + 1);
        return new ReviewHelpfulResponse(reviewId, next, true);
    }

    private <T> T executeInNewTransaction(Supplier<T> action) {
        if (transactionManager == null) {
            return action.get();
        }
        TransactionTemplate template = new TransactionTemplate(transactionManager);
        template.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        return template.execute(status -> action.get());
    }

    private int resolveUpdatedHelpfulCount(Long reviewId, int updatedRows, int fallbackCount) {
        if (updatedRows > 0) {
            return reviewRepository.findById(reviewId)
                    .map(updated -> Math.max(0, updated.getHelpfulCount()))
                    .orElse(Math.max(0, fallbackCount));
        }
        return Math.max(0, fallbackCount);
    }

    private List<PublicReviewResponse> toPublicReviewResponses(List<Review> reviews, Long currentUserId) {
        if (reviews == null || reviews.isEmpty()) {
            return List.of();
        }
        Set<Long> votedIds = Collections.emptySet();
        Set<Long> reportedIds = Collections.emptySet();
        if (currentUserId != null) {
            List<Long> reviewIds = new ArrayList<>(reviews.size());
            for (Review review : reviews) {
                if (review != null && review.getId() != null) {
                    reviewIds.add(review.getId());
                }
            }
            if (!reviewIds.isEmpty()) {
                if (reviewHelpfulVoteRepository != null) {
                    List<ReviewHelpfulVote> votes = reviewHelpfulVoteRepository.findByUserIdAndReviewIdIn(currentUserId, reviewIds);
                    if (votes != null && !votes.isEmpty()) {
                        votedIds = new HashSet<>(votes.size());
                        for (ReviewHelpfulVote vote : votes) {
                            if (vote != null && vote.getReviewId() != null) {
                                votedIds.add(vote.getReviewId());
                            }
                        }
                    }
                }
                if (reviewReportRepository != null) {
                    List<ReviewReport> reports = reviewReportRepository.findByUserIdAndReviewIdIn(currentUserId, reviewIds);
                    if (reports != null && !reports.isEmpty()) {
                        reportedIds = new HashSet<>(reports.size());
                        for (ReviewReport report : reports) {
                            if (report != null && report.getReviewId() != null) {
                                reportedIds.add(report.getReviewId());
                            }
                        }
                    }
                }
            }
        }
        Map<String, String> selectedSpecsByOrderAndProduct = resolveSelectedSpecsByOrderAndProduct(reviews);
        List<PublicReviewResponse> result = new ArrayList<>(reviews.size());
        for (Review review : reviews) {
            boolean hasVoted = review != null && review.getId() != null && votedIds.contains(review.getId());
            boolean hasReported = review != null && review.getId() != null && reportedIds.contains(review.getId());
            boolean editable = isEditableByCurrentUser(review, currentUserId);
            String selectedSpecs = null;
            if (review != null && review.getOrderId() != null && review.getProductId() != null) {
                selectedSpecs = selectedSpecsByOrderAndProduct.get(orderItemSpecKey(review.getOrderId(), review.getProductId()));
            }
            result.add(PublicReviewResponse.from(review, currentUserId, hasVoted, hasReported, editable, selectedSpecs));
        }
        return result;
    }

    private Map<String, String> resolveSelectedSpecsByOrderAndProduct(List<Review> reviews) {
        if (orderItemRepository == null || reviews == null || reviews.isEmpty()) {
            return Collections.emptyMap();
        }
        Set<Long> orderIdSet = new LinkedHashSet<>();
        for (Review review : reviews) {
            if (review != null && review.getOrderId() != null && review.getOrderId() > 0) {
                orderIdSet.add(review.getOrderId());
            }
        }
        if (orderIdSet.isEmpty()) {
            return Collections.emptyMap();
        }
        List<OrderItem> items = orderItemRepository.findByOrderIds(new ArrayList<>(orderIdSet));
        if (items == null || items.isEmpty()) {
            return Collections.emptyMap();
        }
        Map<String, String> specsMap = new LinkedHashMap<>();
        for (OrderItem item : items) {
            if (item == null || item.getOrderId() == null || item.getProductId() == null) {
                continue;
            }
            String specs = item.getSelectedSpecs() == null ? null : item.getSelectedSpecs().trim();
            if (specs != null && !specs.isEmpty()) {
                specsMap.putIfAbsent(orderItemSpecKey(item.getOrderId(), item.getProductId()), specs);
            }
        }
        return specsMap;
    }

    private String orderItemSpecKey(Long orderId, Long productId) {
        return orderId + ":" + productId;
    }

    private boolean isEditableByCurrentUser(Review review, Long currentUserId) {
        if (review == null || currentUserId == null || !currentUserId.equals(review.getUserId())) {
            return false;
        }
        if ("HIDDEN".equalsIgnoreCase(review.getStatus())) {
            return false;
        }
        return isWithinEditWindow(review);
    }

    private boolean isWithinEditWindow(Review review) {
        int editWindowDays = normalizedEditWindowDays();
        if (editWindowDays <= 0 || review == null) {
            return false;
        }
        LocalDateTime createdAt = review.getCreatedAt();
        return createdAt != null && !createdAt.isBefore(LocalDateTime.now().minusDays(editWindowDays));
    }

    private void validateRatingFilter(Integer rating) {
        if (rating != null && (rating < 1 || rating > 5)) {
            throw new IllegalArgumentException("rating must be between 1 and 5");
        }
    }

    private Sort resolveReviewSort(String sort) {
        String normalized = sort == null ? "" : sort.trim().toLowerCase(Locale.ROOT);
        if (normalized.isEmpty() || "newest".equals(normalized)) {
            return Sort.by(Sort.Order.desc("createdAt"), Sort.Order.desc("id"));
        }
        if ("highest".equals(normalized)) {
            return Sort.by(Sort.Order.desc("rating"), Sort.Order.desc("createdAt"), Sort.Order.desc("id"));
        }
        if ("lowest".equals(normalized)) {
            return Sort.by(Sort.Order.asc("rating"), Sort.Order.desc("createdAt"), Sort.Order.desc("id"));
        }
        if ("helpful".equals(normalized)) {
            return Sort.by(Sort.Order.desc("helpfulCount"), Sort.Order.desc("createdAt"), Sort.Order.desc("id"));
        }
        throw new IllegalArgumentException("Unsupported review sort");
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public BigDecimal getAverageRating(Long productId) {
        return reviewStatDecimal(reviewRepository.findAverageRatingByProductId(productId));
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<Review> searchAdminReviews(String status, String search, int page, int size) {
        return searchAdminReviews(status, search, null, page, size);
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<Review> searchAdminReviews(String status, String search, String quick, int page, int size) {
        int safeSize = Math.max(1, Math.min(size <= 0 ? 20 : size, 1000));
        int safePage = Math.max(1, page);
        String normalizedQuick = normalizeAdminQuick(quick);
        if (normalizedQuick == null) {
            return reviewRepository.searchAdminReviews(
                    normalizeAdminStatus(status),
                    searchLikeTerm(search),
                    parseSearchId(search),
                    PageRequest.of(safePage - 1, safeSize));
        }
        return reviewRepository.searchAdminReviewsByQuick(
                normalizeAdminStatus(status),
                searchLikeTerm(search),
                parseSearchId(search),
                normalizedQuick,
                PageRequest.of(safePage - 1, safeSize));
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<AdminReviewResponse> searchAdminReviewResponses(String status, String search, int page, int size) {
        return searchAdminReviewResponses(status, search, null, page, size);
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<AdminReviewResponse> searchAdminReviewResponses(String status, String search, String quick, int page, int size) {
        List<Review> reviews = searchAdminReviews(status, search, quick, page, size);
        List<AdminReviewResponse> result = new ArrayList<>(reviews.size());
        for (Review review : reviews) result.add(AdminReviewResponse.from(review));
        return result;
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public long countAdminReviews(String status, String search) {
        return countAdminReviews(status, search, null);
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public long countAdminReviews(String status, String search, String quick) {
        String normalizedQuick = normalizeAdminQuick(quick);
        if (normalizedQuick == null) {
            return reviewRepository.countAdminReviews(normalizeAdminStatus(status), searchLikeTerm(search), parseSearchId(search));
        }
        return reviewRepository.countAdminReviewsByQuick(
                normalizeAdminStatus(status), searchLikeTerm(search), parseSearchId(search), normalizedQuick);
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public Map<String, Number> summarizeAdminReviews(String status, String search) {
        String normalizedStatus = normalizeAdminStatus(status);
        String normalizedSearch = searchLikeTerm(search);
        Long searchId = parseSearchId(search);
        List<Object[]> metricRows = reviewRepository.summarizeAdminReviewMetrics(
                normalizedStatus, normalizedSearch, searchId);
        Object[] metrics = metricRows == null || metricRows.isEmpty() ? null : metricRows.get(0);
        Map<String, Number> summary = new LinkedHashMap<>();
        summary.put("PENDING", metricCount(metrics, 0));
        summary.put("APPROVED", metricCount(metrics, 1));
        summary.put("HIDDEN", metricCount(metrics, 2));
        summary.put("LOW_RATING", metricCount(metrics, 3));
        summary.put("NEEDS_REPLY", metricCount(metrics, 4));
        summary.put("AVERAGE_RATING", metricAverage(metrics, 5));
        summary.put("REPORTED", metricCount(metrics, 6));
        return summary;
    }

    @Override
    public ReviewReportResponse reportReview(Long reviewId, Long userId, String reason) {
        if (reviewId == null || reviewId <= 0) {
            throw new IllegalArgumentException("Review ID must be positive");
        }
        if (userId == null || userId <= 0) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication required");
        }
        String normalizedReason = normalizeReviewText(reason, 300, "Report reason");
        try {
            return executeInNewTransaction(() -> reportReviewInTx(reviewId, userId, normalizedReason));
        } catch (DataIntegrityViolationException ex) {
            log.debug("Concurrent review report insert for reviewId={} userId={}", reviewId, userId, ex);
            int currentCount = executeInNewTransaction(() -> reviewRepository.findById(reviewId)
                    .map(r -> Math.max(0, r.getReportedCount()))
                    .orElse(0));
            return new ReviewReportResponse(reviewId, currentCount, true);
        }
    }

    private ReviewReportResponse reportReviewInTx(Long reviewId, Long userId, String normalizedReason) {
        Review review = reviewRepository.findById(reviewId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Review not found"));
        if (!"APPROVED".equalsIgnoreCase(review.getStatus())) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Review not found");
        }
        if (userId.equals(review.getUserId())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "You cannot report your own review");
        }
        if (reviewReportRepository != null && reviewReportRepository.existsByReviewIdAndUserId(reviewId, userId)) {
            return new ReviewReportResponse(reviewId, Math.max(0, review.getReportedCount()), true);
        }
        if (reviewReportRepository != null) {
            ReviewReport report = new ReviewReport();
            report.setReviewId(reviewId);
            report.setUserId(userId);
            report.setReason(normalizedReason.isEmpty() ? null : normalizedReason);
            reviewReportRepository.saveAndFlush(report);
        }
        reviewRepository.incrementReportedCount(reviewId);
        int nextCount = reviewRepository.findById(reviewId)
                .map(updated -> Math.max(0, updated.getReportedCount()))
                .orElse(Math.max(0, review.getReportedCount()) + 1);
        return new ReviewReportResponse(reviewId, nextCount, false);
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<MyReviewItemResponse> getMyReviews(Long userId, int page, int size) {
        if (userId == null || userId <= 0) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication required");
        }
        int safePage = Math.max(0, page);
        int limit = normalizedPublicPageSize(size);
        List<Review> reviews = reviewRepository.findByUserIdOrderByCreatedAtDescIdDesc(userId, PageRequest.of(safePage, limit));
        if (reviews == null || reviews.isEmpty()) {
            return List.of();
        }
        Map<String, String> selectedSpecsByOrderAndProduct = resolveSelectedSpecsByOrderAndProduct(reviews);
        List<MyReviewItemResponse> result = new ArrayList<>(reviews.size());
        for (Review review : reviews) {
            String selectedSpecs = null;
            if (review != null && review.getOrderId() != null && review.getProductId() != null) {
                selectedSpecs = selectedSpecsByOrderAndProduct.get(orderItemSpecKey(review.getOrderId(), review.getProductId()));
            }
            result.add(MyReviewItemResponse.from(review, isEditableByCurrentUser(review, userId), selectedSpecs));
        }
        return result;
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public long countMyReviews(Long userId) {
        if (userId == null || userId <= 0) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication required");
        }
        return reviewRepository.countByUser_Id(userId);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void deleteReview(Long id) {
        Long productId = reviewRepository.findById(id)
                .map(Review::getProductId)
                .orElse(null);
        if (reviewHelpfulVoteRepository != null) {
            reviewHelpfulVoteRepository.deleteByReviewId(id);
        }
        if (reviewReportRepository != null) {
            reviewReportRepository.deleteByReviewId(id);
        }
        reviewRepository.deleteById(id);
        reviewRepository.flush();
        syncProductRatingStats(productId);
        evictProductCache(productId);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public Review updateOwnReview(Long reviewId, Long userId, int rating, String comment, List<String> imageUrls) {
        if (reviewId == null || reviewId <= 0) {
            throw new IllegalArgumentException("Review ID must be positive");
        }
        if (userId == null || userId <= 0) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication required");
        }
        Review review = reviewRepository.findById(reviewId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Review not found"));
        if (!userId.equals(review.getUserId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You can only edit your own reviews");
        }
        if ("HIDDEN".equalsIgnoreCase(review.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Hidden reviews cannot be edited");
        }
        int editWindowDays = normalizedEditWindowDays();
        if (editWindowDays <= 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Review editing is disabled");
        }
        if (!isWithinEditWindow(review)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Review edit window has expired");
        }
        if (rating < 1 || rating > 5) {
            throw new IllegalArgumentException("Rating must be between 1 and 5");
        }
        String normalizedComment = normalizeReviewText(comment, normalizedMaxCommentChars(), "Comment");
        if (normalizedComment.isEmpty()) {
            throw new IllegalArgumentException("Comment is required");
        }
        review.setRating(rating);
        review.setComment(normalizedComment);
        if (imageUrls != null) {
            List<String> normalizedImageUrls = normalizeReviewImageUrls(imageUrls);
            review.setImageUrls(ReviewImageUrlCodec.toJson(normalizedImageUrls));
        }
        review.setUpdatedAt(LocalDateTime.now());
        if (isEditRemoderationRequired()) {
            review.setStatus("PENDING");
        }
        Review saved = reviewRepository.save(review);
        reviewRepository.flush();
        Long productId = saved.getProductId();
        syncProductRatingStats(productId);
        evictProductCache(productId);
        return saved;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void deleteOwnReview(Long reviewId, Long userId) {
        if (reviewId == null || reviewId <= 0) {
            throw new IllegalArgumentException("Review ID must be positive");
        }
        if (userId == null || userId <= 0) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication required");
        }
        Review review = reviewRepository.findById(reviewId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Review not found"));
        if (!userId.equals(review.getUserId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You can only delete your own reviews");
        }
        Long productId = review.getProductId();
        if (reviewHelpfulVoteRepository != null) {
            reviewHelpfulVoteRepository.deleteByReviewId(reviewId);
        }
        if (reviewReportRepository != null) {
            reviewReportRepository.deleteByReviewId(reviewId);
        }
        reviewRepository.delete(review);
        reviewRepository.flush();
        syncProductRatingStats(productId);
        evictProductCache(productId);
    }

    @Transactional(rollbackFor = Exception.class)
    public void syncProductRatingStats(Long productId) {
        if (productId == null || productId <= 0 || productRepository == null) {
            return;
        }
        productRepository.syncRatingStatsByProductId(productId);
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<ReviewableOrderResponse> getReviewableOrders(Long productId, Long userId) {
        if (!isPublicProduct(productId)) {
            return List.of();
        }
        LocalDateTime deadline = LocalDateTime.now().minusDays(30);
        int limit = normalizedReviewableOrderMaxRows();
        List<Order> orders = orderRepository.findReviewableOrdersByUserAndProduct(userId, productId, deadline, limit);
        List<ReviewableOrderResponse> result = new ArrayList<>(Math.min(limit, orders.size()));
        for (Order order : orders) {
            if (result.size() >= limit) break;
            result.add(ReviewableOrderResponse.from(order));
        }
        return result;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public Review addReview(Long productId, Long userId, Long orderId, int rating, String comment, List<String> imageUrls) {
        Optional<Product> productOpt = productRepository.findById(productId);
        Optional<User> userOpt = userRepository.findById(userId);

        if (productOpt.isEmpty() || userOpt.isEmpty()) {
            throw new IllegalArgumentException("Product or User not found");
        }
        Product product = productOpt.get();
        if (product.getStatus() != null && !"ACTIVE".equalsIgnoreCase(product.getStatus())) {
            throw new IllegalStateException("Product is not available");
        }
        if (rating < 1 || rating > 5) {
            throw new IllegalArgumentException("Rating must be between 1 and 5");
        }
        String normalizedComment = normalizeReviewText(comment, normalizedMaxCommentChars(), "Comment");
        if (normalizedComment.isEmpty()) {
            throw new IllegalArgumentException("Comment is required");
        }
        List<String> normalizedImageUrls = normalizeReviewImageUrls(imageUrls);

        Order order = orderRepository.findById(orderId);
        if (order == null || !userId.equals(order.getUserId())) {
            throw new IllegalArgumentException("Order not found");
        }
        if (!"COMPLETED".equals(order.getStatus())) {
            throw new IllegalStateException("Only completed orders can be reviewed");
        }
        LocalDateTime eligibilityAnchor = order.getCompletedAt() != null
                ? order.getCompletedAt()
                : (order.getUpdatedAt() != null ? order.getUpdatedAt() : order.getCreatedAt());
        if (eligibilityAnchor == null || eligibilityAnchor.isBefore(LocalDateTime.now().minusDays(30))) {
            throw new IllegalStateException("Review period has expired");
        }
        OrderItem item = orderItemRepository.findByOrderIdAndProductId(orderId, productId);
        if (item == null) {
            throw new IllegalArgumentException("This product was not purchased in the selected order");
        }
        if (reviewRepository.existsByProduct_IdAndUser_IdAndOrderId(productId, userId, orderId)) {
            throw new IllegalStateException("This product has already been reviewed for this order");
        }

        Review review = new Review();
        review.setProduct(product);
        review.setUser(userOpt.get());
        review.setOrderId(orderId);
        review.setRating(rating);
        review.setComment(normalizedComment);
        review.setImageUrls(ReviewImageUrlCodec.toJson(normalizedImageUrls));
        review.setStatus("PENDING");

        try {
            Review saved = reviewRepository.save(review);
            if ("APPROVED".equalsIgnoreCase(saved.getStatus())) {
                reviewRepository.flush();
                syncProductRatingStats(productId);
                evictProductCache(productId);
            }
            return saved;
        } catch (DataIntegrityViolationException ex) {
            if (isDuplicateReviewConstraintViolation(ex)) {
                throw new IllegalStateException("This product has already been reviewed for this order", ex);
            }
            throw ex;
        }
    }

    private boolean isDuplicateReviewConstraintViolation(DataIntegrityViolationException ex) {
        String message = String.valueOf(ex.getMostSpecificCause() == null ? ex.getMessage() : ex.getMostSpecificCause().getMessage())
                .toLowerCase(Locale.ROOT);
        return message.contains("uk_reviews_product_user_order")
                || (message.contains("duplicate") && message.contains("review"));
    }

    private boolean isPublicProduct(Long productId) {
        if (productId == null) {
            return false;
        }
        return productRepository.findById(productId)
                .map(product -> product.getStatus() == null || "ACTIVE".equalsIgnoreCase(product.getStatus()))
                .orElse(false);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public Review replyReview(Long id, String reply) {
        Review review = reviewRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Review not found"));
        String normalizedReply = normalizeReviewText(reply, normalizedMaxReplyChars(), "Reply");
        if (normalizedReply.isEmpty()) {
            throw new IllegalArgumentException("Reply is required");
        }
        review.setAdminReply(normalizedReply);
        review.setRepliedAt(LocalDateTime.now());
        Review saved = reviewRepository.save(review);
        evictProductCache(saved.getProduct() == null ? null : saved.getProduct().getId());
        notifyReviewReplied(saved);
        return saved;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public AdminReviewResponse replyReviewForAdmin(Long id, String reply) {
        return AdminReviewResponse.from(replyReview(id, reply));
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public Review updateReviewStatus(Long id, String status) {
        Review review = reviewRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Review not found"));
        String normalized = status == null ? "" : status.trim().toUpperCase();
        if (!"PENDING".equals(normalized) && !"APPROVED".equals(normalized) && !"HIDDEN".equals(normalized)) {
            throw new IllegalArgumentException("Unsupported review status");
        }
        review.setStatus(normalized);
        Review saved = reviewRepository.save(review);
        reviewRepository.flush();
        Long productId = saved.getProductId();
        syncProductRatingStats(productId);
        evictProductCache(productId);
        return saved;
    }

    private void evictProductCache(Long productId) {
        if (productService != null && productId != null && productId > 0) {
            productService.evictProductCache(productId);
        }
    }

    private void notifyReviewReplied(Review review) {
        if (notificationService == null || review == null || review.getUser() == null || review.getUser().getId() == null) {
            return;
        }
        String productName = review.getProduct() != null && review.getProduct().getName() != null
                ? review.getProduct().getName().trim()
                : "your reviewed product";
        notificationService.tryCreateNotification(
                review.getUser().getId(),
                "SYSTEM",
                "Store replied to your review",
                "Our team replied to your review for " + productName + ": " + review.getAdminReply());
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public AdminReviewResponse updateReviewStatusForAdmin(Long id, String status) {
        return AdminReviewResponse.from(updateReviewStatus(id, status));
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> batchUpdateReviewStatus(List<Long> reviewIds, String status) {
        if (reviewIds == null || reviewIds.isEmpty()) {
            throw new IllegalArgumentException("reviewIds must not be empty");
        }
        String normalizedStatus = status == null ? "" : status.trim().toUpperCase(Locale.ROOT);
        if (!"PENDING".equals(normalizedStatus)
                && !"APPROVED".equals(normalizedStatus)
                && !"HIDDEN".equals(normalizedStatus)) {
            throw new IllegalArgumentException("Unsupported review status");
        }
        LinkedHashSet<Long> uniqueIdSet = new LinkedHashSet<>(reviewIds.size());
        for (Long id : reviewIds) {
            if (id == null || id <= 0) {
                throw new IllegalArgumentException("reviewIds must contain positive IDs");
            }
            uniqueIdSet.add(id);
        }
        if (uniqueIdSet.size() > 100) {
            throw new IllegalArgumentException("At most 100 reviews can be updated per batch");
        }
        List<Long> uniqueIds = new ArrayList<>(uniqueIdSet);
        List<Review> reviews = reviewRepository.findAllById(uniqueIds);
        int updatedCount = 0;
        Set<Long> affectedProductIds = new LinkedHashSet<>();
        if (reviews != null && !reviews.isEmpty()) {
            LocalDateTime now = LocalDateTime.now();
            for (Review review : reviews) {
                if (review == null) {
                    continue;
                }
                review.setStatus(normalizedStatus);
                review.setUpdatedAt(now);
                updatedCount++;
                Long productId = review.getProductId();
                if (productId != null && productId > 0) {
                    affectedProductIds.add(productId);
                }
            }
            reviewRepository.saveAll(reviews);
            reviewRepository.flush();
            for (Long productId : affectedProductIds) {
                syncProductRatingStats(productId);
            }
            if (!affectedProductIds.isEmpty() && productService != null) {
                productService.evictProductCaches(affectedProductIds);
            }
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("status", normalizedStatus);
        result.put("updatedCount", updatedCount);
        result.put("requestedCount", uniqueIds.size());
        return result;
    }

    private String normalizeReviewText(String value, int maxChars, String label) {
        String normalized = REVIEW_WHITESPACE_PATTERN.matcher(
                REVIEW_CONTROL_PATTERN.matcher(stripHtml(String.valueOf(value == null ? "" : value))).replaceAll(" "))
                .replaceAll(" ").trim();
        if (normalized.length() > maxChars) {
            throw new IllegalArgumentException(label + " is too long");
        }
        return normalized;
    }

    private static BigDecimal reviewStatDecimal(Number value) {
        if (value == null) {
            return ZERO_REVIEW_STAT;
        }
        return BigDecimal.valueOf(value.doubleValue()).setScale(1, RoundingMode.HALF_UP);
    }

    private List<String> normalizeReviewImageUrls(List<String> imageUrls) {
        if (imageUrls == null || imageUrls.isEmpty()) {
            return List.of();
        }
        int maxImages = normalizedMaxImages();
        if (maxImages <= 0) {
            return List.of();
        }
        LinkedHashSet<String> unique = new LinkedHashSet<>();
        for (String candidate : imageUrls) {
            String normalized = normalizeReviewImageUrl(candidate);
            if (normalized.isEmpty()) {
                continue;
            }
            unique.add(normalized);
            if (unique.size() > maxImages) {
                throw new IllegalArgumentException("Review supports up to " + maxImages + " images");
            }
        }
        return List.copyOf(unique);
    }

    private String normalizeReviewImageUrl(String value) {
        String normalized = value == null ? "" : value.trim();
        if (normalized.isEmpty()) {
            return "";
        }
        if (normalized.length() > 2048) {
            throw new IllegalArgumentException("Review image URL is too long");
        }
        String publicPath = normalizedReviewImagePublicPath();
        String prefix = publicPath + "/";
        if (!normalized.startsWith(prefix)) {
            throw new IllegalArgumentException("Review images must be uploaded before submitting");
        }
        String filename = normalized.substring(prefix.length());
        if (filename.isEmpty() || filename.contains("/") || filename.contains("\\") || filename.contains("..")) {
            throw new IllegalArgumentException("Review image URL is invalid");
        }
        if (!REVIEW_IMAGE_FILENAME_PATTERN.matcher(filename).matches()) {
            throw new IllegalArgumentException("Review image URL is invalid");
        }
        return prefix + filename;
    }

    private String stripHtml(String value) {
        String stripped = HTML_COMMENT_PATTERN.matcher(value == null ? "" : value).replaceAll(" ");
        String previous;
        do {
            previous = stripped;
            stripped = HTML_BLOCK_PATTERN.matcher(stripped).replaceAll(" ");
        } while (!previous.equals(stripped));
        stripped = HTML_TAG_PATTERN.matcher(stripped).replaceAll(" ");
        return decodeCommonHtmlEntities(stripped);
    }

    private String decodeCommonHtmlEntities(String value) {
        return value
                .replace("&nbsp;", " ")
                .replace("&amp;", "&")
                .replace("&lt;", "<")
                .replace("&gt;", ">")
                .replace("&quot;", "\"")
                .replace("&#39;", "'")
                .replace("&apos;", "'");
    }

    private String normalizeAdminStatus(String status) {
        String normalized = status == null ? "" : status.trim().toUpperCase(Locale.ROOT);
        if ("PENDING".equals(normalized) || "APPROVED".equals(normalized) || "HIDDEN".equals(normalized)) {
            return normalized;
        }
        return null;
    }

    private String normalizeAdminQuick(String quick) {
        String normalized = quick == null ? "" : quick.trim().toUpperCase(Locale.ROOT);
        if ("LOW_RATING".equals(normalized) || "NEEDS_REPLY".equals(normalized) || "REPORTED".equals(normalized)) {
            return normalized;
        }
        return null;
    }

    private long metricCount(Object[] metrics, int index) {
        if (metrics == null || metrics.length <= index || !(metrics[index] instanceof Number)) {
            return 0L;
        }
        return ((Number) metrics[index]).longValue();
    }

    private double metricAverage(Object[] metrics, int index) {
        if (metrics == null || metrics.length <= index || !(metrics[index] instanceof Number)) {
            return 0D;
        }
        return ((Number) metrics[index]).doubleValue();
    }

    private String blankToNull(String value) {
        String normalized = value == null ? "" : value.trim();
        return normalized.isEmpty() ? null : normalized;
    }

    private String searchLikeTerm(String value) {
        String normalized = blankToNull(value);
        return normalized == null ? null : normalized.replace("!", "!!")
                .replace("%", "!%")
                .replace("_", "!_");
    }

    private Long parseSearchId(String search) {
        String normalized = search == null ? "" : search.trim();
        if (!normalized.matches("\\d{1,18}")) {
            return null;
        }
        try {
            return Long.parseLong(normalized);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private int normalizedMaxCommentChars() {
        return Math.max(20, runtimeConfig.getInt("review.max-comment-chars", 1000));
    }

    private int normalizedMaxReplyChars() {
        return Math.max(20, runtimeConfig.getInt("review.max-reply-chars", 1000));
    }

    private int normalizedPublicMaxRows() {
        return Math.max(1, Math.min(runtimeConfig.getInt("review.public-max-rows", 20), 100));
    }

    private int normalizedPublicPageSize(int size) {
        int defaultSize = normalizedPublicMaxRows();
        int normalizedSize = size <= 0 ? defaultSize : size;
        return Math.max(1, Math.min(normalizedSize, 100));
    }

    private int normalizedReviewableOrderMaxRows() {
        return Math.max(1, Math.min(runtimeConfig.getInt("review.reviewable-order-max-rows", 50), 100));
    }

    private int normalizedMaxImages() {
        return Math.max(0, Math.min(runtimeConfig.getInt("review.max-images", 4), 8));
    }

    private int normalizedEditWindowDays() {
        return runtimeConfig == null ? 30 : runtimeConfig.getInt("review.edit-window-days", 30);
    }

    private boolean isEditRemoderationRequired() {
        return runtimeConfig == null || runtimeConfig.getBoolean("review.edit-requires-remoderation", true);
    }

    private String normalizedReviewImagePublicPath() {
        String configured = runtimeConfig.getString("review.image.public-path", "/uploads/reviews");
        String normalized = configured == null ? "/uploads/reviews" : configured.trim();
        if (normalized.isEmpty()) {
            normalized = "/uploads/reviews";
        }
        if (!normalized.startsWith("/")) {
            normalized = "/" + normalized;
        }
        return normalized.endsWith("/") ? normalized.substring(0, normalized.length() - 1) : normalized;
    }
}
