package com.example.shop.config;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ProductionSecretStartupValidatorTest {

    @Test
    void rejectsWeakSecretsInProductionAndStagingModes() {
        for (String mode : new String[]{"production", "prod", "staging", "stage"}) {
            ProductionSecretStartupValidator validator = new ProductionSecretStartupValidator();
            MockEnvironment env = new MockEnvironment()
                    .withProperty("app.runtime-mode", mode)
                    .withProperty("app.jwtSecret", "your-secret-key")
                    .withProperty("spring.datasource.password", "shop_password")
                    .withProperty("spring.redis.password", "password")
                    .withProperty("payment.callback-secret", "dev-payment-secret")
                    .withProperty("app.mail.code-pepper", "mail-code-pepper");
            validator.setEnvironment(env);

            IllegalStateException ex = assertThrows(IllegalStateException.class,
                    () -> validator.postProcessBeanFactory(null));
            assertTrue(ex.getMessage().contains("app.jwtSecret"));
        }
    }

    @Test
    void acceptsStrongSecretsInStagingAndSkipsValidationInDevMode() {
        ProductionSecretStartupValidator stagingValidator = new ProductionSecretStartupValidator();
        MockEnvironment stagingEnv = new MockEnvironment()
                .withProperty("app.runtime-mode", "staging")
                .withProperty("app.jwtSecret", "a9f8e7d6c5b4a3928172635445362718ab")
                .withProperty("spring.datasource.password", "StrongDbPass#2026!")
                .withProperty("spring.redis.password", "StrongRedisPass#2026!")
                .withProperty("payment.callback-secret", "cb9876543210fedcba9876543210fedcba")
                .withProperty("app.mail.code-pepper", "pepper1234567890abcdef1234567890ab");
        stagingValidator.setEnvironment(stagingEnv);
        assertDoesNotThrow(() -> stagingValidator.postProcessBeanFactory(null));

        ProductionSecretStartupValidator devValidator = new ProductionSecretStartupValidator();
        MockEnvironment devEnv = new MockEnvironment()
                .withProperty("app.runtime-mode", "dev")
                .withProperty("app.jwtSecret", "short");
        devValidator.setEnvironment(devEnv);
        assertDoesNotThrow(() -> devValidator.postProcessBeanFactory(null));
    }
}
