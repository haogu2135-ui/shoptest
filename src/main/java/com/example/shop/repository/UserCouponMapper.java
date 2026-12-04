package com.example.shop.repository;

import com.example.shop.entity.UserCoupon;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;
import java.util.Map;

@Mapper
public interface UserCouponMapper {
    UserCoupon findById(Long id);
    UserCoupon findByIdAndUserId(@Param("id") Long id, @Param("userId") Long userId);
    UserCoupon findByCouponIdAndUserId(@Param("couponId") Long couponId, @Param("userId") Long userId);
    UserCoupon findUnusedByCouponIdAndUserId(@Param("couponId") Long couponId, @Param("userId") Long userId);
    int countByCouponIdAndUserId(@Param("couponId") Long couponId, @Param("userId") Long userId);
    List<Map<String, Object>> countClaimsByCouponIdsAndUserId(@Param("couponIds") List<Long> couponIds,
                                                              @Param("userId") Long userId);
    List<Long> findUserIdsByCouponIdAndUserIdIn(@Param("couponId") Long couponId,
                                               @Param("userIds") List<Long> userIds);
    List<UserCoupon> findByUserIdLimited(@Param("userId") Long userId, @Param("limit") int limit);
    List<UserCoupon> findUnusedByUserIdLimited(@Param("userId") Long userId, @Param("limit") int limit);
    int insert(UserCoupon userCoupon);
    int markUsed(@Param("id") Long id, @Param("orderId") Long orderId);
    int releaseUsed(@Param("id") Long id, @Param("orderId") Long orderId);
    int countUsedByCouponId(@Param("couponId") Long couponId);
    int deleteUnusedByCouponId(@Param("couponId") Long couponId);
    int deleteUnusedByCouponIdAndUserId(@Param("couponId") Long couponId, @Param("userId") Long userId);
}
