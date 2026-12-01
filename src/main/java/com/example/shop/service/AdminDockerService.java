package com.example.shop.service;

import com.example.shop.dto.AdminDockerActionResponse;
import com.example.shop.dto.AdminDockerContainer;
import com.example.shop.dto.AdminDockerStatusResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

@Service
public class AdminDockerService {
    private static final Logger log = LoggerFactory.getLogger(AdminDockerService.class);
    private static final String FORMAT = "{{.ID}}\\t{{.Names}}\\t{{.Image}}\\t{{.State}}\\t{{.Status}}\\t{{.Ports}}\\t{{.CreatedAt}}";
    private static final Pattern CONTAINER_NAME = Pattern.compile("[A-Za-z0-9][A-Za-z0-9_.-]{0,127}");
    private static final List<String> ACTIONS = List.of("start", "stop", "restart");
    private static final int LIST_TIMEOUT_SECONDS = 5;
    private static final int ACTION_TIMEOUT_SECONDS = 20;
    private static final int MAX_OUTPUT_LENGTH = 1_000_000;

    public AdminDockerStatusResponse listContainers() {
        CommandResult result = execute(List.of("docker", "ps", "--all", "--no-trunc", "--format", FORMAT), LIST_TIMEOUT_SECONDS);
        AdminDockerStatusResponse response = new AdminDockerStatusResponse();
        response.setAvailable(result.exitCode == 0);
        response.setMessage(result.exitCode == 0 ? "Docker daemon is available" : safeMessage(result.output));
        response.setCheckedAt(Instant.now().toString());
        response.setContainers(result.exitCode == 0 ? parseContainers(result.output) : Collections.emptyList());
        return response;
    }

    public AdminDockerActionResponse executeAction(String container, String action) {
        String normalizedContainer = container == null ? "" : container.trim();
        String normalizedAction = action == null ? "" : action.trim().toLowerCase();
        if (!CONTAINER_NAME.matcher(normalizedContainer).matches()) {
            throw new IllegalArgumentException("Invalid container name");
        }
        if (!ACTIONS.contains(normalizedAction)) {
            throw new IllegalArgumentException("Unsupported Docker action");
        }
        CommandResult result = execute(List.of("docker", normalizedAction, normalizedContainer), ACTION_TIMEOUT_SECONDS);
        AdminDockerActionResponse response = new AdminDockerActionResponse();
        response.setSuccess(result.exitCode == 0);
        response.setAction(normalizedAction);
        response.setContainer(normalizedContainer);
        response.setMessage(result.exitCode == 0 ? "Docker action completed" : safeMessage(result.output));
        response.setCheckedAt(Instant.now().toString());
        return response;
    }

    private List<AdminDockerContainer> parseContainers(String output) {
        List<AdminDockerContainer> containers = new ArrayList<>();
        for (String line : output.split("\\R")) {
            String[] fields = line.split("\\t", -1);
            if (fields.length < 7 || fields[0].trim().isEmpty()) continue;
            AdminDockerContainer container = new AdminDockerContainer();
            container.setId(limit(fields[0], 128));
            container.setName(limit(fields[1], 128));
            container.setImage(limit(fields[2], 500));
            container.setState(limit(fields[3], 40));
            container.setStatus(limit(fields[4], 500));
            container.setHealth(extractHealth(fields[4]));
            container.setPorts(limit(fields[5], 1000));
            container.setCreatedAt(limit(fields[6], 120));
            containers.add(container);
        }
        return containers;
    }

    private String extractHealth(String status) {
        String value = status == null ? "" : status.toLowerCase();
        if (value.contains("(healthy)")) return "healthy";
        if (value.contains("(unhealthy)")) return "unhealthy";
        if (value.contains("(health: starting)")) return "starting";
        return "none";
    }

    protected CommandResult execute(List<String> command, int timeoutSeconds) {
        try {
            final Process process = new ProcessBuilder(command).redirectErrorStream(true).start();
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            Thread outputReader = new Thread(() -> drainOutput(process.getInputStream(), output), "shop-docker-command-output");
            outputReader.setDaemon(true);
            outputReader.start();
            boolean finished = process.waitFor(timeoutSeconds, TimeUnit.SECONDS);
            if (!finished) {
                process.destroyForcibly();
                joinOutputReader(outputReader);
                log.warn("Docker command timed out after {}s: {}", timeoutSeconds, command);
                return new CommandResult(-1, "Docker command timed out");
            }
            joinOutputReader(outputReader);
            return new CommandResult(process.exitValue(), output.toString(StandardCharsets.UTF_8.name()));
        } catch (IOException e) {
            log.warn("Docker command failed to start: {}", e.getMessage());
            return new CommandResult(-1, "Docker is unavailable");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            log.warn("Docker command interrupted", e);
            return new CommandResult(-1, "Docker command interrupted");
        }
    }

    private void drainOutput(InputStream input, ByteArrayOutputStream output) {
        byte[] buffer = new byte[8192];
        int captured = 0;
        try (InputStream stream = input) {
            int read;
            while ((read = stream.read(buffer)) >= 0) {
                if (captured >= MAX_OUTPUT_LENGTH) continue;
                int writable = Math.min(read, MAX_OUTPUT_LENGTH - captured);
                output.write(buffer, 0, writable);
                captured += writable;
            }
        } catch (IOException e) {
            log.debug("Stopped draining Docker command output stream", e);
        }
    }

    private void joinOutputReader(Thread outputReader) throws InterruptedException {
        outputReader.join(1000);
    }

    private String safeMessage(String output) {
        String value = output == null ? "Docker command failed" : output.replaceAll("[\\r\\n\\t]+", " ").trim();
        return limit(value.isEmpty() ? "Docker command failed" : value, 500);
    }

    private String limit(String value, int max) {
        if (value == null) return "";
        return value.length() <= max ? value : value.substring(0, max);
    }

    protected static final class CommandResult {
        private final int exitCode;
        private final String output;

        protected CommandResult(int exitCode, String output) {
            this.exitCode = exitCode;
            this.output = output;
        }
    }
}
