package com.example.shop.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.LinkedHashMap;
import java.util.Map;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class NotificationSummaryResponse {
    private long total;
    private long unread;
    private Map<String, Long> byType = defaultTypeCounts();
    private Map<String, Long> unreadByType = defaultTypeCounts();

    public static NotificationSummaryResponse empty() {
        return new NotificationSummaryResponse(0L, 0L, defaultTypeCounts(), defaultTypeCounts());
    }

    public static Map<String, Long> defaultTypeCounts() {
        Map<String, Long> counts = new LinkedHashMap<>();
        counts.put("ORDER", 0L);
        counts.put("DELIVERY", 0L);
        counts.put("PROMOTION", 0L);
        counts.put("STOCK_ALERT", 0L);
        counts.put("SYSTEM", 0L);
        return counts;
    }
}
