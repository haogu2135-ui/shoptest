package com.example.shop.repository;

import com.example.shop.entity.Category;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface CategoryRepository extends JpaRepository<Category, Long> {
    // Strip JSON keys so names like "es" and "description" are not search hits.
    String KEYWORD_MATCH = " where lower(coalesce(c.name, '')) like concat('%', :keyword, '%') escape '!'"
            + " or lower(coalesce(c.description, '')) like concat('%', :keyword, '%') escape '!'"
            + " or function('regexp_replace', lower(c.localizedContent), '\"[a-z0-9_.-]+\" *:', ' ')"
            + " like concat('%', :keyword, '%') escape '!'";
    List<Category> findAllByOrderByLevelAscParentIdAscNameAscIdAsc(Pageable pageable);
    List<Category> findByParentIdIsNullOrderByNameAscIdAsc(Pageable pageable);
    List<Category> findByParentIdOrderByNameAscIdAsc(Long parentId, Pageable pageable);
    List<Category> findByParentIdIn(List<Long> parentIds);
    List<Category> findByLevelOrderByNameAscIdAsc(Integer level, Pageable pageable);
    @Query("select c.id from Category c" + KEYWORD_MATCH)
    List<Long> findIdsByKeyword(@Param("keyword") String keyword, Pageable pageable);
    @Query("select c from Category c" + KEYWORD_MATCH
            + " order by case when lower(coalesce(c.name, '')) like concat(:keyword, '%') escape '!' then 0 else 1 end, c.level asc, c.name asc, c.id asc")
    List<Category> findByKeyword(@Param("keyword") String keyword, Pageable pageable);
    boolean existsByParentId(Long parentId);
} 
