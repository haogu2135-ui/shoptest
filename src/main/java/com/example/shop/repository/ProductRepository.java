package com.example.shop.repository;

import com.example.shop.entity.Product;
import javax.persistence.LockModeType;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;
import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;

@Repository
public interface ProductRepository extends JpaRepository<Product, Long>, JpaSpecificationExecutor<Product> {
    List<Product> findByIsFeaturedTrueOrderByIdAsc(Pageable pageable);
    @Query("select p from Product p where p.isFeatured = true"
            + " and (p.status is null or upper(p.status) = 'ACTIVE')"
            + " and p.name is not null and p.name <> ''"
            + " and p.price is not null and p.price > 0"
            + " and p.categoryId is not null and p.categoryId > 0"
            + " and (p.stock is null or p.stock > 0)"
            + " order by p.id asc")
    List<Product> findPublicFeaturedProducts(Pageable pageable);
    boolean existsByCategoryId(Long categoryId);
    boolean existsByCategoryIdAndNameIgnoreCase(Long categoryId, String name);
    boolean existsByCategoryIdAndNameIgnoreCaseAndIdNot(Long categoryId, String name, Long id);
    @Query("select p from Product p where p.categoryId = :categoryId"
            + " and (p.status is null or upper(p.status) = 'ACTIVE')"
            + " and p.name is not null and p.name <> ''"
            + " and p.price is not null and p.price > 0"
            + " and (p.stock is null or p.stock > 0)"
            + " order by p.id asc")
    List<Product> findActiveByCategoryId(@Param("categoryId") Long categoryId, Pageable pageable);
    @Query("select p from Product p where (p.status is null or upper(p.status) = 'ACTIVE')"
            + " and p.name is not null and p.name <> ''"
            + " and p.price is not null and p.price > 0"
            + " and p.categoryId is not null and p.categoryId > 0"
            + " and (p.stock is null or p.stock > 0)"
            + " order by case when p.isFeatured = true then 0 else 1 end, p.id asc")
    List<Product> findPublicSellableCandidateWindow(Pageable pageable);
    @Query("select p from Product p where (p.status is null or upper(p.status) = 'ACTIVE')"
            + " and p.name is not null and p.name <> ''"
            + " and p.price is not null and p.price > 0"
            + " and p.categoryId is not null and p.categoryId > 0"
            + " and (p.stock is null or p.stock > 0)"
            + " and p.price >= :floorPrice"
            + " and (p.price <= :ceilingPrice or p.price >= :targetPrice)"
            + " order by case when p.price >= :targetPrice then 0 else 1 end, p.price asc, p.id asc")
    List<Product> findPublicAddOnCandidateWindow(@Param("floorPrice") BigDecimal floorPrice,
                                                 @Param("ceilingPrice") BigDecimal ceilingPrice,
                                                 @Param("targetPrice") BigDecimal targetPrice,
                                                 Pageable pageable);
    @Query("select p from Product p where (p.status is null or upper(p.status) = 'ACTIVE')"
            + " and p.name is not null and p.name <> ''"
            + " and p.price is not null and p.price > 0"
            + " and p.categoryId is not null and p.categoryId > 0"
            + " and (p.stock is null or p.stock > 0)"
            + " and (lower(coalesce(p.name, '')) like concat('%', :keyword, '%') escape '!'"
            + " or lower(coalesce(p.description, '')) like concat('%', :keyword, '%') escape '!'"
            + " or lower(coalesce(p.brand, '')) like concat('%', :keyword, '%') escape '!'"
            + " or lower(coalesce(p.tag, '')) like concat('%', :keyword, '%') escape '!')"
            + " order by case when p.isFeatured = true then 0 else 1 end, p.id asc")
    List<Product> findPublicKeywordCandidateWindow(@Param("keyword") String keyword, Pageable pageable);
    Page<Product> findAll(Pageable pageable);
    @Query("select count(p) as totalProducts,"
            + " sum(case when upper(coalesce(p.status, '')) = 'ACTIVE' then 1 else 0 end) as activeProducts,"
            + " sum(case when upper(coalesce(p.status, '')) = 'INACTIVE' then 1 else 0 end) as inactiveProducts,"
            + " sum(case when upper(coalesce(p.status, '')) = 'PENDING_REVIEW' then 1 else 0 end) as pendingProducts,"
            + " sum(case when p.stock is not null and p.stock < 10 then 1 else 0 end) as lowStockProducts"
            + " from Product p")
    ProductDashboardCounts countDashboardProductCounts();
    @Query("select count(p) as totalProducts,"
            + " sum(case when p.stock is null or p.stock <= 0 then 1 else 0 end) as outOfStock,"
            + " sum(case when p.stock between 1 and 5 then 1 else 0 end) as critical,"
            + " sum(case when p.stock between 6 and 9 then 1 else 0 end) as low,"
            + " sum(case when p.stock >= 10 then 1 else 0 end) as healthy,"
            + " sum(case when p.stock is null or p.stock < 0 then 0 else p.stock end) as totalUnits"
            + " from Product p")
    ProductInventorySummary getInventorySummary();
    @Query("select count(p) from Product p where upper(coalesce(p.status, '')) = 'ACTIVE'")
    long countActiveProducts();

    long countByIsFeaturedTrue();
    @Query("select p.categoryId, count(p) from Product p where p.categoryId in :categoryIds"
            + " and (p.status is null or upper(p.status) = 'ACTIVE')"
            + " and p.name is not null and p.name <> ''"
            + " and p.price is not null and p.price > 0"
            + " and p.categoryId is not null and p.categoryId > 0"
            + " group by p.categoryId")
    List<Object[]> countPublicProductsByCategoryIds(@Param("categoryIds") List<Long> categoryIds);

    @Query("select lower(trim(p.brand)), count(p) from Product p"
            + " where (p.status is null or upper(p.status) = 'ACTIVE')"
            + " and p.brand is not null and trim(p.brand) <> ''"
            + " and p.name is not null and p.name <> ''"
            + " and p.price is not null and p.price > 0"
            + " and p.categoryId is not null and p.categoryId > 0"
            + " group by lower(trim(p.brand))")
    List<Object[]> countPublicProductsGroupedByBrand();
    @Query("select count(p) from Product p where upper(coalesce(p.status, '')) = 'PENDING_REVIEW'")
    long countPendingReviewProducts();
    @Query("select count(p) from Product p where p.stock is not null and p.stock < 10")
    long countLowStockProducts();
    @Query("select p from Product p where p.stock is not null and p.stock < 10 order by p.stock asc, p.id asc")
    List<Product> findLowStockProducts(Pageable pageable);

    @Query("select p.id, p.variants from Product p where p.variants is not null and p.variants <> '' order by p.id asc")
    List<Object[]> findVariantSkuOwnerRows(Pageable pageable);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select p from Product p where p.id in :ids")
    List<Product> findAllByIdForUpdate(@Param("ids") List<Long> ids);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select p from Product p where p.id = :id")
    Product findByIdForUpdate(@Param("id") Long id);

    @Modifying
    @Query(value = "update products set is_featured = case when stock <= :quantity then false else is_featured end,"
            + " stock = stock - :quantity,"
            + " updated_at = current_timestamp"
            + " where id = :productId and stock >= :quantity",
            nativeQuery = true)
    int decreaseStock(@Param("productId") Long productId, @Param("quantity") Integer quantity);

    @Modifying
    @Query(value = "update products set stock = coalesce(stock, 0) + :quantity, updated_at = current_timestamp"
            + " where id = :productId",
            nativeQuery = true)
    int increaseStock(@Param("productId") Long productId, @Param("quantity") Integer quantity);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("update Product p set p.status = :status, p.updatedAt = CURRENT_TIMESTAMP where p.id in :ids")
    int updateStatusByIdIn(@Param("ids") List<Long> ids, @Param("status") String status);

    @Query("select coalesce(p.stock, 0) from Product p where p.id = :id")
    Optional<Integer> findStockById(@Param("id") Long id);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(value = "update products set"
            + " average_rating = coalesce((select round(avg(cast(r.rating as decimal(10,4))), 2) from reviews r where r.product_id = :productId and r.status = 'APPROVED'), 0.00),"
            + " review_count = (select count(*) from reviews r where r.product_id = :productId and r.status = 'APPROVED'),"
            + " positive_rate = coalesce((select round(avg(case when r.rating >= 4 then 100.0000 else 0.0000 end), 2) from reviews r where r.product_id = :productId and r.status = 'APPROVED'), 0.00)"
            + " where id = :productId",
            nativeQuery = true)
    int syncRatingStatsByProductId(@Param("productId") Long productId);

    interface ProductDashboardCounts {
        Long getTotalProducts();
        Long getActiveProducts();
        Long getInactiveProducts();
        Long getPendingProducts();
        Long getLowStockProducts();
    }

    interface ProductInventorySummary {
        Long getTotalProducts();
        Long getOutOfStock();
        Long getCritical();
        Long getLow();
        Long getHealthy();
        Long getTotalUnits();
    }
}
