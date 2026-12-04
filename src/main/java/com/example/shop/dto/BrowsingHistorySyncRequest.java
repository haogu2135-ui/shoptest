package com.example.shop.dto;

import lombok.Data;

import javax.validation.constraints.NotNull;
import javax.validation.constraints.Positive;
import javax.validation.constraints.Size;
import java.util.List;

@Data
public class BrowsingHistorySyncRequest {
    @NotNull(message = "productIds must not be null")
    @Size(max = 100, message = "Cannot sync more than 100 browsing history items")
    private List<@NotNull(message = "productId must not be null") @Positive(message = "productId must be positive") Long> productIds;
}
