package com.example.shop.module.payment;

import com.example.shop.config.PaymentChannelConfig;
import com.example.shop.dto.PaymentCallbackRequest;
import com.example.shop.dto.PaymentCreateRequest;
import com.example.shop.entity.Payment;

import java.util.List;

/** Public payment boundary used by storefront and provider callback controllers. */
public interface PaymentModule {
    boolean isChannelAvailableForCheckout(PaymentChannelConfig.Channel channelConfig);

    Payment createPayment(PaymentCreateRequest request);

    Payment simulatePaid(Long paymentId);

    Payment simulateCallback(Long paymentId);

    Payment syncPayment(Long paymentId);

    List<Payment> syncPaymentsByOrderId(Long orderId);

    Payment handleCallback(PaymentCallbackRequest request);

    Payment handleStripeWebhook(String payload, String signatureHeader);

    Payment handleMercadoPagoWebhook(String payload,
                                     String signatureHeader,
                                     String requestIdHeader,
                                     String topicQuery,
                                     String dataIdQuery);

    List<Payment> findStoredByOrderId(Long orderId);

    Payment findStoredLatestByOrderId(Long orderId);

    Payment findById(Long paymentId);
}
