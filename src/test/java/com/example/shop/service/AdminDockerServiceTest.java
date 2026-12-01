package com.example.shop.service;

import com.example.shop.dto.AdminDockerActionResponse;
import com.example.shop.dto.AdminDockerContainer;
import com.example.shop.dto.AdminDockerStatusResponse;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class AdminDockerServiceTest {

    @Test
    void listContainersParsesDockerOutputAndHealthStates() {
        String output = String.join("\n",
                "abc123\tshop-api\tshop:latest\trunning\tUp 2 hours (healthy)\t0.0.0.0:8081->8081/tcp\t2026-12-01 01:00:00 +0000 UTC",
                "def456\tshop-redis\tredis:7\trunning\tUp 5 minutes (unhealthy)\t6379/tcp\t2026-12-01 02:00:00 +0000 UTC",
                "ghi789\tshop-worker\tworker:1\trunning\tUp 3 seconds (health: starting)\t\t2026-12-01 03:00:00 +0000 UTC",
                "jkl012\tshop-nginx\tnginx:alpine\texited\tExited (0) 1 minute ago\t80/tcp\t2026-12-01 04:00:00 +0000 UTC",
                "mno345\tfail2ban-dashboard\tf2b:latest\trunning\tUp 1 day\t8080/tcp\t2026-12-01 04:00:00 +0000 UTC",
                "malformed-line");
        AdminDockerService service = stubService(new AdminDockerService.CommandResult(0, output), new AtomicReference<>());

        AdminDockerStatusResponse response = service.listContainers();

        assertTrue(response.isAvailable());
        assertEquals("Docker daemon is available", response.getMessage());
        assertNotNull(response.getCheckedAt());
        assertEquals(4, response.getContainers().size());
        assertTrue(response.getContainers().stream().noneMatch(c -> "fail2ban-dashboard".equals(c.getName())));

        AdminDockerContainer api = response.getContainers().get(0);
        assertEquals("abc123", api.getId());
        assertEquals("shop-api", api.getName());
        assertEquals("healthy", api.getHealth());
        assertEquals("unhealthy", response.getContainers().get(1).getHealth());
        assertEquals("starting", response.getContainers().get(2).getHealth());
        assertEquals("none", response.getContainers().get(3).getHealth());
    }

    @Test
    void listContainersReturnsUnavailableWhenDockerExitsNonZero() {
        AdminDockerService service = stubService(
                new AdminDockerService.CommandResult(1, "Cannot connect\tto daemon\npermission denied"),
                new AtomicReference<>());

        AdminDockerStatusResponse response = service.listContainers();

        assertFalse(response.isAvailable());
        assertEquals("Cannot connect to daemon permission denied", response.getMessage());
        assertTrue(response.getContainers().isEmpty());
    }

    @Test
    void executeActionValidatesContainerNameAndSupportedActions() {
        AdminDockerService service = stubService(new AdminDockerService.CommandResult(0, ""), new AtomicReference<>());

        assertThrows(IllegalArgumentException.class, () -> service.executeAction("", "restart"));
        assertThrows(IllegalArgumentException.class, () -> service.executeAction("-bad", "restart"));
        assertThrows(IllegalArgumentException.class, () -> service.executeAction("shop;rm -rf /", "restart"));
        assertThrows(IllegalArgumentException.class, () -> service.executeAction("shop-api", "rm"));
        assertThrows(IllegalArgumentException.class, () -> service.executeAction("shop-api", ""));
        assertThrows(IllegalArgumentException.class, () -> service.executeAction("fail2ban-dashboard", "restart"));
        assertThrows(IllegalArgumentException.class, () -> service.executeAction("sub2api", "stop"));
        assertThrows(IllegalArgumentException.class, () -> service.executeAction("shop-nginx", "stop"));
        assertThrows(IllegalArgumentException.class, () -> service.executeAction("shop-mysql", "stop"));
    }

    @Test
    void executeActionNormalizesActionAndReportsCommandResult() {
        AtomicReference<List<String>> capturedCommand = new AtomicReference<>();
        AdminDockerService service = stubService(new AdminDockerService.CommandResult(0, "shop-api"), capturedCommand);

        AdminDockerActionResponse response = service.executeAction(" shop-api ", " ReStart ");

        assertTrue(response.isSuccess());
        assertEquals("restart", response.getAction());
        assertEquals("shop-api", response.getContainer());
        assertEquals("Docker action completed", response.getMessage());
        assertEquals(List.of("docker", "restart", "shop-api"), capturedCommand.get());
    }

    private static AdminDockerService stubService(AdminDockerService.CommandResult result,
                                                  AtomicReference<List<String>> capturedCommand) {
        return new AdminDockerService() {
            @Override
            protected CommandResult execute(List<String> command, int timeoutSeconds) {
                capturedCommand.set(command);
                return result;
            }
        };
    }
}
