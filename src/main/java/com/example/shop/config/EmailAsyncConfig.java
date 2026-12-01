package com.example.shop.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

import java.util.concurrent.ThreadPoolExecutor;

@Configuration
public class EmailAsyncConfig {
    public static final String EMAIL_NOTIFICATION_EXECUTOR = "emailNotificationExecutor";

    private final int corePoolSize;
    private final int maxPoolSize;
    private final int queueCapacity;
    private final int awaitTerminationSeconds;

    public EmailAsyncConfig(
            @Value("${app.mail.async.core-pool-size:2}") int corePoolSize,
            @Value("${app.mail.async.max-pool-size:4}") int maxPoolSize,
            @Value("${app.mail.async.queue-capacity:200}") int queueCapacity,
            @Value("${app.mail.async.await-termination-seconds:10}") int awaitTerminationSeconds) {
        this.corePoolSize = Math.max(1, corePoolSize);
        this.maxPoolSize = Math.max(this.corePoolSize, maxPoolSize);
        this.queueCapacity = Math.max(1, queueCapacity);
        this.awaitTerminationSeconds = Math.max(1, awaitTerminationSeconds);
    }

    @Bean(name = EMAIL_NOTIFICATION_EXECUTOR)
    public ThreadPoolTaskExecutor emailNotificationExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setThreadNamePrefix("email-notify-");
        executor.setCorePoolSize(corePoolSize);
        executor.setMaxPoolSize(maxPoolSize);
        executor.setQueueCapacity(queueCapacity);
        executor.setWaitForTasksToCompleteOnShutdown(true);
        executor.setAwaitTerminationSeconds(awaitTerminationSeconds);
        executor.setRejectedExecutionHandler(new ThreadPoolExecutor.AbortPolicy());
        executor.initialize();
        return executor;
    }
}
