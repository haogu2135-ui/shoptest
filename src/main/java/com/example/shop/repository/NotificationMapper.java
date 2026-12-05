package com.example.shop.repository;

import com.example.shop.entity.Notification;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

@Mapper
public interface NotificationMapper {

    List<Notification> findByUserIdPage(@Param("userId") Long userId,
                                        @Param("limit") int limit,
                                        @Param("offset") int offset);

    List<Notification> findByUserIdFilteredPage(@Param("userId") Long userId,
                                                @Param("type") String type,
                                                @Param("unreadOnly") Boolean unreadOnly,
                                                @Param("limit") int limit,
                                                @Param("offset") int offset);

    List<Map<String, Object>> summarizeByUserId(@Param("userId") Long userId);

    List<Map<String, Object>> summarizePlatform();

    Notification findById(Long id);

    int countUnread(Long userId);

    int insert(Notification notification);

    int insertBatch(@Param("notifications") List<Notification> notifications);

    int markAsRead(@Param("id") Long id);

    int markAllAsRead(Long userId);

    int deleteReadByUserId(@Param("userId") Long userId);

    int deleteReadOlderThan(@Param("cutoff") LocalDateTime cutoff);

    int deleteById(Long id);
}
