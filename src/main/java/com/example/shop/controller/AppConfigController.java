package com.example.shop.controller;

import com.example.shop.config.MailAccountProperties;
import com.example.shop.dto.AppConfigResponse;
import com.example.shop.service.RuntimeConfigService;
import lombok.extern.slf4j.Slf4j;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

@RestController
@RequestMapping("/app")
@Slf4j
public class AppConfigController {
    private static final BigDecimal DEFAULT_FX_USD = new BigDecimal("0.055");
    private static final BigDecimal DEFAULT_FX_EUR = new BigDecimal("0.051");
    private static final BigDecimal DEFAULT_FX_GBP = new BigDecimal("0.044");
    private static final BigDecimal DEFAULT_FX_CAD = new BigDecimal("0.075");
    private static final BigDecimal MAX_FX_RATE = new BigDecimal("10000");

    private final RuntimeConfigService runtimeConfig;
    private final MailAccountProperties mailAccountProperties;
    private volatile Map<String, BigDecimal> lastObservedFxRates;
    private volatile String lastObservedFxUpdatedAt;

    public AppConfigController(RuntimeConfigService runtimeConfig, MailAccountProperties mailAccountProperties) {
        this.runtimeConfig = runtimeConfig;
        this.mailAccountProperties = mailAccountProperties;
        this.lastObservedFxUpdatedAt = Instant.now().truncatedTo(ChronoUnit.SECONDS).toString();
    }

    @GetMapping("/config")
    public AppConfigResponse config() {
        int configuredReturnWindowDays = runtimeConfig.getInt("order.return-window-days", 7);
        int returnWindowDays = configuredReturnWindowDays > 0 ? configuredReturnWindowDays : 7;
        Map<String, BigDecimal> fxRates = resolveFxRates();
        String fxUpdatedAt = resolveFxUpdatedAt(fxRates);
        return new AppConfigResponse(
                mailAccountProperties.hasConfiguredAccount(),
                positiveMoney(runtimeConfig.getBigDecimal("order.default-shipping-fee", new BigDecimal("30.00"))),
                positiveMoney(runtimeConfig.getBigDecimal("order.free-shipping-threshold", new BigDecimal("899.00"))),
                returnWindowDays,
                AppConfigResponse.DEFAULT_BASE_CURRENCY,
                fxRates,
                fxUpdatedAt
        );
    }

    private Map<String, BigDecimal> resolveFxRates() {
        Map<String, BigDecimal> rates = new LinkedHashMap<>(5);
        rates.put("MXN", BigDecimal.ONE);
        rates.put("USD", positiveFxRate(runtimeConfig.getBigDecimal("app.fx-rate.usd", DEFAULT_FX_USD), DEFAULT_FX_USD));
        rates.put("EUR", positiveFxRate(runtimeConfig.getBigDecimal("app.fx-rate.eur", DEFAULT_FX_EUR), DEFAULT_FX_EUR));
        rates.put("GBP", positiveFxRate(runtimeConfig.getBigDecimal("app.fx-rate.gbp", DEFAULT_FX_GBP), DEFAULT_FX_GBP));
        rates.put("CAD", positiveFxRate(runtimeConfig.getBigDecimal("app.fx-rate.cad", DEFAULT_FX_CAD), DEFAULT_FX_CAD));
        return Collections.unmodifiableMap(rates);
    }

    private String resolveFxUpdatedAt(Map<String, BigDecimal> currentRates) {
        String configured = runtimeConfig.getString("app.fx-rate.updated-at", "");
        if (configured != null && !configured.trim().isEmpty()) {
            return configured.trim();
        }
        Map<String, BigDecimal> previous = this.lastObservedFxRates;
        if (previous == null) {
            this.lastObservedFxRates = currentRates;
            return this.lastObservedFxUpdatedAt;
        }
        if (!fxRatesEqual(previous, currentRates)) {
            this.lastObservedFxRates = currentRates;
            this.lastObservedFxUpdatedAt = Instant.now().truncatedTo(ChronoUnit.SECONDS).toString();
            log.info("Detected live FX rate configuration update: {}", currentRates);
        }
        return this.lastObservedFxUpdatedAt;
    }

    private boolean fxRatesEqual(Map<String, BigDecimal> left, Map<String, BigDecimal> right) {
        if (left.size() != right.size()) {
            return false;
        }
        for (Map.Entry<String, BigDecimal> entry : left.entrySet()) {
            BigDecimal other = right.get(entry.getKey());
            if (other == null || entry.getValue() == null || entry.getValue().compareTo(other) != 0) {
                return false;
            }
        }
        return true;
    }

    private BigDecimal positiveFxRate(BigDecimal value, BigDecimal fallback) {
        if (value == null || value.compareTo(BigDecimal.ZERO) <= 0 || value.compareTo(MAX_FX_RATE) > 0) {
            return fallback;
        }
        return value;
    }

    private BigDecimal positiveMoney(BigDecimal value) {
        return value == null || value.compareTo(BigDecimal.ZERO) < 0 ? BigDecimal.ZERO : value;
    }
}
