package com.example.shop.service;

import org.springframework.context.i18n.LocaleContextHolder;

import java.util.Locale;

/**
 * Localized title/body templates for customer order lifecycle notifications (in-app + email).
 * English copy stays stable for existing commercial contracts; zh/es cover storefront languages.
 */
public final class OrderLifecycleNotificationCopy {
    public static final class Notice {
        private final String title;
        private final String message;

        public Notice(String title, String message) {
            this.title = title;
            this.message = message;
        }

        public String getTitle() {
            return title;
        }

        public String getMessage() {
            return message;
        }
    }

    private enum Language {
        EN, ZH, ES
    }

    private static final Locale SPANISH_LOCALE = Locale.forLanguageTag("es");

    private OrderLifecycleNotificationCopy() {
    }

    public static Locale resolveLocale() {
        try {
            Locale locale = LocaleContextHolder.getLocale();
            if (locale != null) {
                String language = locale.getLanguage();
                if (language.isEmpty()) {
                    return Locale.ENGLISH;
                }
                language = language.toLowerCase(Locale.ROOT);
                if (language.startsWith("zh")) {
                    return Locale.SIMPLIFIED_CHINESE;
                }
                if (language.startsWith("es")) {
                    return SPANISH_LOCALE;
                }
                if (language.startsWith("en")) {
                    return Locale.ENGLISH;
                }
            }
        } catch (RuntimeException ignored) {
            // Non-request threads may lack a locale context; default to English.
            return Locale.ENGLISH;
        }
        return Locale.ENGLISH;
    }

    public static Notice paymentReceived(Locale locale, String orderNo, String amountPlain) {
        String safeOrderNo = safe(orderNo);
        Language language = languageOf(locale);
        String amount = safe(amountPlain);
        String amountText = "";
        if (!amount.isEmpty()) {
            if (language == Language.ZH) {
                amountText = " 金额：" + amount + "。";
            } else if (language == Language.ES) {
                amountText = " Monto: " + amount + ".";
            } else {
                amountText = " Amount: " + amount + ".";
            }
        }
        if (language == Language.ZH) {
            return new Notice("已收到付款", "订单 " + safeOrderNo + " 的付款已到账。" + amountText + " 我们将尽快为您备货发货。");
        }
        if (language == Language.ES) {
            return new Notice("Pago recibido", "Se recibió el pago del pedido " + safeOrderNo + "." + amountText + " Prepararemos el envío a continuación.");
        }
        return new Notice(
                "Payment received",
                "Payment for order " + safeOrderNo + " has been received." + amountText + " We will prepare shipment next."
        );
    }

    public static Notice orderShipped(Locale locale, String orderNo, String trackingNumber, String carrierName) {
        String safeOrderNo = safe(orderNo);
        String tracking = safe(trackingNumber);
        String carrier = safe(carrierName);
        Language language = languageOf(locale);
        if (tracking.isEmpty()) {
            if (language == Language.ZH) {
                return new Notice("订单已发货", "订单 " + safeOrderNo + " 已发货。");
            }
            if (language == Language.ES) {
                return new Notice("Pedido enviado", "El pedido " + safeOrderNo + " ha sido enviado.");
            }
            return new Notice("Order shipped", "Order " + safeOrderNo + " has shipped.");
        }
        if (language == Language.ZH) {
            return new Notice(
                    "订单已发货",
                    "订单 " + safeOrderNo + " 已发货"
                            + (carrier.isEmpty() ? "" : "，承运商 " + carrier)
                            + "。运单号：" + tracking + "。"
            );
        }
        if (language == Language.ES) {
            return new Notice(
                    "Pedido enviado",
                    "El pedido " + safeOrderNo + " ha sido enviado"
                            + (carrier.isEmpty() ? "" : " por " + carrier)
                            + ". Número de guía: " + tracking + "."
            );
        }
        return new Notice(
                "Order shipped",
                "Order " + safeOrderNo + " has shipped"
                        + (carrier.isEmpty() ? "" : " via " + carrier)
                        + ". Tracking number: " + tracking + "."
        );
    }

    public static Notice orderCompleted(Locale locale, String orderNo) {
        String safeOrderNo = safe(orderNo);
        Language language = languageOf(locale);
        if (language == Language.ZH) {
            return new Notice("订单已完成", "订单 " + safeOrderNo + " 已完成。在退货窗口内，您可在订单追踪页申请退货。");
        }
        if (language == Language.ES) {
            return new Notice(
                    "Pedido completado",
                    "El pedido " + safeOrderNo + " se completó. Puedes solicitar una devolución desde el seguimiento mientras la ventana esté abierta."
            );
        }
        return new Notice(
                "Order completed",
                "Order " + safeOrderNo + " has been completed. You can request a return from order tracking while the return window is open."
        );
    }

    public static Notice orderCancelled(Locale locale, String orderNo) {
        String safeOrderNo = safe(orderNo);
        Language language = languageOf(locale);
        if (language == Language.ZH) {
            return new Notice("订单已取消", "订单 " + safeOrderNo + " 已取消。");
        }
        if (language == Language.ES) {
            return new Notice("Pedido cancelado", "El pedido " + safeOrderNo + " ha sido cancelado.");
        }
        return new Notice("Order cancelled", "Order " + safeOrderNo + " has been cancelled.");
    }

    public static Notice orderRefunded(Locale locale, String orderNo) {
        String safeOrderNo = safe(orderNo);
        Language language = languageOf(locale);
        if (language == Language.ZH) {
            return new Notice("订单已退款", "订单 " + safeOrderNo + " 的退款已完成。");
        }
        if (language == Language.ES) {
            return new Notice("Pedido reembolsado", "Se completó el reembolso del pedido " + safeOrderNo + ".");
        }
        return new Notice("Order refunded", "Refund for order " + safeOrderNo + " has been completed.");
    }

    public static Notice returnRequested(Locale locale, String orderNo) {
        String safeOrderNo = safe(orderNo);
        Language language = languageOf(locale);
        if (language == Language.ZH) {
            return new Notice("已收到退货申请", "订单 " + safeOrderNo + " 的退货申请已提交，等待审核。");
        }
        if (language == Language.ES) {
            return new Notice("Solicitud de devolución recibida", "La solicitud de devolución del pedido " + safeOrderNo + " se envió a revisión.");
        }
        return new Notice("Return request received", "Return request for order " + safeOrderNo + " has been submitted for review.");
    }

    public static Notice returnApproved(Locale locale, String orderNo) {
        String safeOrderNo = safe(orderNo);
        Language language = languageOf(locale);
        if (language == Language.ZH) {
            return new Notice("退货已批准", "订单 " + safeOrderNo + " 的退货申请已批准。请寄回商品并提交退货运单号。");
        }
        if (language == Language.ES) {
            return new Notice(
                    "Devolución aprobada",
                    "La devolución del pedido " + safeOrderNo + " fue aprobada. Envía el paquete de retorno y registra el número de guía."
            );
        }
        return new Notice(
                "Return approved",
                "Return request for order " + safeOrderNo + " has been approved. Please send the return shipment and submit the tracking number."
        );
    }

    public static Notice returnRejected(Locale locale, String orderNo) {
        return returnRejected(locale, orderNo, null);
    }

    public static Notice returnRejected(Locale locale, String orderNo, String rejectionReason) {
        String safeOrderNo = safe(orderNo);
        String safeReason = safe(rejectionReason);
        Language language = languageOf(locale);
        if (language == Language.ZH) {
            String suffix = safeReason.isEmpty() ? "" : " 原因：" + safeReason + "。";
            return new Notice("退货申请已关闭", "订单 " + safeOrderNo + " 的退货申请未通过，订单已恢复为已完成。" + suffix);
        }
        if (language == Language.ES) {
            String suffix = safeReason.isEmpty() ? "" : " Motivo: " + safeReason + ".";
            return new Notice(
                    "Solicitud de devolución cerrada",
                    "La devolución del pedido " + safeOrderNo + " no fue aprobada. El pedido volvió a completado." + suffix
            );
        }
        String suffix = safeReason.isEmpty() ? "" : " Reason: " + safeReason + ".";
        return new Notice(
                "Return request closed",
                "Return request for order " + safeOrderNo + " was not approved. The order is now back to completed status." + suffix
        );
    }

    public static Notice returnCancelled(Locale locale, String orderNo) {
        String safeOrderNo = safe(orderNo);
        Language language = languageOf(locale);
        if (language == Language.ZH) {
            return new Notice("已撤回退货申请", "您已撤回订单 " + safeOrderNo + " 的退货申请，订单已恢复为已完成状态。");
        }
        if (language == Language.ES) {
            return new Notice("Solicitud de devolución cancelada", "Cancelaste la solicitud de devolución del pedido " + safeOrderNo + ". El pedido volvió a completado.");
        }
        return new Notice(
                "Return request withdrawn",
                "Your return request for order " + safeOrderNo + " has been withdrawn. The order remains completed."
        );
    }

    public static Notice orderCreated(Locale locale, String orderNo, String amountPlain, String paymentMethod, boolean zeroPayable) {
        String safeOrderNo = safe(orderNo);
        String amount = safe(amountPlain);
        String method = safe(paymentMethod).toUpperCase(Locale.ROOT);
        Language language = languageOf(locale);
        if (zeroPayable) {
            if (language == Language.ZH) {
                return new Notice("订单已确认", "订单 " + safeOrderNo + " 已通过优惠券全额抵扣确认，无需额外付款，我们将尽快为您安排发货。");
            }
            if (language == Language.ES) {
                return new Notice("Pedido confirmado", "Tu pedido " + safeOrderNo + " quedó confirmado con descuento total. Prepararemos el envío a continuación.");
            }
            return new Notice("Order confirmed", "Order " + safeOrderNo + " has been confirmed with full coupon coverage. We will prepare shipment next.");
        }
        boolean offlineMethod = "OXXO".equals(method) || "SPEI".equals(method) || "BANK_TRANSFER".equals(method);
        if (language == Language.ZH) {
            String amountText = amount.isEmpty() ? "" : " 应付金额：" + amount + "。";
            String paymentHint = offlineMethod
                    ? " 请使用支付方式 " + method + " 按页面提示尽快完成线下付款，以便及时发货。"
                    : " 请尽快完成付款以便我们为您备货发货。";
            return new Notice("订单已创建", "订单 " + safeOrderNo + " 已创建。" + amountText + paymentHint);
        }
        if (language == Language.ES) {
            String amountText = amount.isEmpty() ? "" : " Total a pagar: " + amount + ".";
            String paymentHint = offlineMethod
                    ? " Completa tu pago con " + method + " siguiendo las instrucciones de referencia para confirmar tu pedido."
                    : " Completa el pago para preparar el envío de tu pedido.";
            return new Notice("Pedido creado", "Tu pedido " + safeOrderNo + " ha sido creado." + amountText + paymentHint);
        }
        String amountText = amount.isEmpty() ? "" : " Amount due: " + amount + ".";
        String paymentHint = offlineMethod
                ? " Please follow your " + method + " payment instructions and reference details to complete offline payment."
                : " Please complete payment so we can prepare your shipment.";
        return new Notice("Order created", "Order " + safeOrderNo + " has been created." + amountText + paymentHint);
    }

    public static Notice returnShipped(Locale locale, String orderNo, String trackingNumber) {
        String safeOrderNo = safe(orderNo);
        String tracking = safe(trackingNumber);
        Language language = languageOf(locale);
        if (language == Language.ZH) {
            return new Notice("已登记退货运单", "退货运单号 " + tracking + " 已保存到订单 " + safeOrderNo + "。");
        }
        if (language == Language.ES) {
            return new Notice(
                    "Guía de devolución registrada",
                    "Se guardó la guía de devolución " + tracking + " para el pedido " + safeOrderNo + "."
            );
        }
        return new Notice(
                "Return shipment submitted",
                "Return tracking number " + tracking + " was saved for order " + safeOrderNo + "."
        );
    }

    public static Notice returnCompleted(Locale locale, String orderNo) {
        String safeOrderNo = safe(orderNo);
        Language language = languageOf(locale);
        if (language == Language.ZH) {
            return new Notice("退货退款已完成", "订单 " + safeOrderNo + " 的退货退款已完成。");
        }
        if (language == Language.ES) {
            return new Notice("Devolución completada", "Se completó el reembolso por devolución del pedido " + safeOrderNo + ".");
        }
        return new Notice("Return completed", "Return refund for order " + safeOrderNo + " has been completed.");
    }

    private static Language languageOf(Locale locale) {
        if (locale == null) {
            return Language.EN;
        }
        String language = locale.getLanguage();
        if (language.isEmpty()) {
            return Language.EN;
        }
        String normalized = language.toLowerCase(Locale.ROOT);
        if (normalized.startsWith("zh")) {
            return Language.ZH;
        }
        if (normalized.startsWith("es")) {
            return Language.ES;
        }
        return Language.EN;
    }

    private static String safe(String value) {
        return value == null ? "" : value.trim();
    }
}
