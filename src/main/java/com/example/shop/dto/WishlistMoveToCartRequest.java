package com.example.shop.dto;

import lombok.Data;

import javax.validation.constraints.Size;
import java.util.List;

@Data
public class WishlistMoveToCartRequest {
    @Size(max = 100)
    private List<Long> productIds;
}
