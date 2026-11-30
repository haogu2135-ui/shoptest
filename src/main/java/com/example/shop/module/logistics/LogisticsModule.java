package com.example.shop.module.logistics;

import com.example.shop.dto.LogisticsTrackResponse;
import org.springframework.security.core.Authentication;

/** Order logistics tracking boundary used by storefront endpoints. */
public interface LogisticsModule {
    LogisticsTrackResponse track(String trackingNumber,
                                  String carrier,
                                  Long orderId,
                                  String guestEmail,
                                  String orderNo,
                                  Authentication authentication);

    LogisticsTrackResponse track(String trackingNumber,
                                  String carrier,
                                  Long orderId,
                                  String guestEmail,
                                  String orderNo,
                                  String guestAccessToken,
                                  Authentication authentication);
}
