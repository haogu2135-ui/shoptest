package com.example.shop.module.commerce;

import com.example.shop.dto.SeckillCampaignResponse;
import com.example.shop.dto.SeckillPurchaseRequest;
import com.example.shop.entity.Order;

import java.util.List;

/** Storefront flash-sale boundary for campaign discovery and purchase. */
public interface SeckillModule {
    List<SeckillCampaignResponse> findPublicCampaigns();

    default List<SeckillCampaignResponse> findPublicCampaigns(Long userId) {
        return findPublicCampaigns();
    }

    SeckillCampaignResponse findPublicCampaign(Long campaignId);

    default SeckillCampaignResponse findPublicCampaign(Long campaignId, Long userId) {
        return findPublicCampaign(campaignId);
    }

    Order purchase(Long userId, Long campaignId, SeckillPurchaseRequest request, String idempotencyKey);
}
