package com.example.shop.repository;

import com.example.shop.entity.OrderItem;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import java.util.List;

@Mapper
public interface OrderItemRepository {
    List<OrderItem> findByOrderId(Long orderId);
    List<OrderItem> findByOrderIds(@Param("orderIds") List<Long> orderIds);
    List<java.util.Map<String, Object>> findTopProductsByOrderStatuses(@Param("statuses") List<String> statuses,
                                                                        @Param("limit") int limit);
    List<java.util.Map<String, Object>> findCoPurchasedProducts(@Param("productId") Long productId,
                                                                @Param("paidStatuses") List<String> paidStatuses,
                                                                @Param("limit") int limit);
    OrderItem findByOrderIdAndProductId(@Param("orderId") Long orderId, @Param("productId") Long productId);
    int insert(OrderItem orderItem);
    int insertBatch(@Param("items") List<OrderItem> items);
    int updateReturnedQuantity(@Param("id") Long id, @Param("returnedQuantity") int returnedQuantity);
    int updateRestockedQuantity(@Param("id") Long id, @Param("restockedQuantity") int restockedQuantity);
    int resetReturnedQuantitiesByOrderId(@Param("orderId") Long orderId);
    int deleteByOrderId(Long orderId);
}
