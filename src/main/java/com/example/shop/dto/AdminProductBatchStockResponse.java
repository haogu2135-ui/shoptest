package com.example.shop.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

@Data
public class AdminProductBatchStockResponse {
    private int success;
    private int failed;
    private int requested;
    private int max;
    private List<Long> updatedIds = new ArrayList<>();
    private List<Long> failedIds = new ArrayList<>();

    public static AdminProductBatchStockResponse of(List<Long> updatedIds,
                                                    List<Long> failedIds,
                                                    int max) {
        AdminProductBatchStockResponse response = new AdminProductBatchStockResponse();
        List<Long> safeUpdated = updatedIds == null ? List.of() : List.copyOf(updatedIds);
        List<Long> safeFailed = failedIds == null ? List.of() : List.copyOf(failedIds);
        response.setUpdatedIds(new ArrayList<>(safeUpdated));
        response.setFailedIds(new ArrayList<>(safeFailed));
        response.setSuccess(safeUpdated.size());
        response.setFailed(safeFailed.size());
        response.setRequested(safeUpdated.size() + safeFailed.size());
        response.setMax(max);
        return response;
    }
}
