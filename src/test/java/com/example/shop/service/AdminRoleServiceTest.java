package com.example.shop.service;

import com.example.shop.entity.User;
import com.example.shop.repository.UserMapper;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.jdbc.core.JdbcTemplate;

import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class AdminRoleServiceTest {
    @Test
    void roleListExposesOnlyBoundedLookup() throws Exception {
        String source = Files.readString(
                Path.of("src/main/java/com/example/shop/service/AdminRoleService.java"),
                StandardCharsets.UTF_8);

        assertFalse(source.contains("public List<AdminRole> findAll()"));
        assertTrue(source.contains("public List<AdminRole> findAll(int maxRows)"));
        assertTrue(source.contains("ORDER BY id ASC LIMIT ?"));
    }

    @Test
    void permissionSeedingUsesSetBasedReadsBatchWritesAndNoGlobalEscalation() throws Exception {
        String source = Files.readString(
                Path.of("src/main/java/com/example/shop/service/AdminRoleService.java"),
                StandardCharsets.UTF_8);

        assertTrue(source.contains("jdbcTemplate.batchUpdate"));
        assertTrue(source.contains("SELECT permission_key FROM admin_role_permissions WHERE role_code = ?"));
        assertFalse(source.contains("grantAllPermissionsToActiveAdminRoles"));
        assertFalse(source.contains("SELECT COUNT(*) FROM admin_role_permissions WHERE role_code = ? AND permission_key = ?"));
        assertFalse(source.contains("jdbcTemplate.update(\"INSERT INTO admin_role_permissions"));
        assertFalse(source.contains(".forEach(code -> addMissingPermissions(code, ALL_ADMIN_PERMISSIONS)"));
    }

    @Test
    void activeRoleNormalizationUsesOneJoinedUpdate() throws Exception {
        String source = Files.readString(
                Path.of("src/main/java/com/example/shop/service/AdminRoleService.java"),
                StandardCharsets.UTF_8);

        assertTrue(source.contains("UPDATE users u "));
        assertTrue(source.contains("JOIN admin_roles r ON UPPER(u.role_code) = UPPER(r.code)"));
        assertFalse(source.contains(".forEach(code -> jdbcTemplate.update"));
    }

    @Test
    void assignRoleAcceptsUserDemotionWithoutAdminRoleRow() {
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        UserMapper userMapper = mock(UserMapper.class);
        User user = new User();
        user.setId(7L);
        when(userMapper.findById(7L)).thenReturn(user);
        AdminRoleService service = new AdminRoleService(jdbcTemplate, userMapper);

        service.assignRole(7L, " user ");

        verify(userMapper).updateRoleAccess(eq(7L), eq("USER"), isNull(), any(LocalDateTime.class));
        verifyNoInteractions(jdbcTemplate);
    }

    @Test
    @SuppressWarnings("unchecked")
    void ensureSchemaSeedsScopedDefaultRolesWithoutEscalatingCustomRoles() {
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        UserMapper userMapper = mock(UserMapper.class);
        when(jdbcTemplate.queryForObject(contains("information_schema.columns"), eq(Integer.class), anyString(), anyString()))
                .thenReturn(1);
        when(jdbcTemplate.queryForList(contains("information_schema.columns"), anyString(), anyString()))
                .thenReturn(List.of(Map.of("COLLATION_NAME", "utf8mb4_unicode_ci")));
        when(jdbcTemplate.queryForObject(contains("information_schema.table_constraints"), eq(Integer.class), anyString()))
                .thenReturn(1);
        when(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM admin_roles WHERE code = ?", Integer.class, AdminRoleService.SUPER_ADMIN))
                .thenReturn(0);
        when(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM admin_roles WHERE code = ?", Integer.class, AdminRoleService.ADMIN))
                .thenReturn(0);
        when(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM admin_roles WHERE code = ?", Integer.class, AdminRoleService.CUSTOMER_SERVICE))
                .thenReturn(0);

        AdminRoleService service = new AdminRoleService(jdbcTemplate, userMapper);
        service.ensureSchema();

        ArgumentCaptor<List<Object[]>> batchCaptor = ArgumentCaptor.forClass(List.class);
        verify(jdbcTemplate, atLeastOnce()).batchUpdate(
                eq("INSERT INTO admin_role_permissions (role_code, permission_key) VALUES (?, ?)"),
                batchCaptor.capture());

        Map<String, List<String>> seededByRole = batchCaptor.getAllValues().stream()
                .flatMap(List::stream)
                .collect(Collectors.groupingBy(
                        row -> String.valueOf(row[0]),
                        Collectors.mapping(row -> String.valueOf(row[1]), Collectors.toList())));

        assertTrue(seededByRole.get(AdminRoleService.SUPER_ADMIN).contains("permissions"));
        assertTrue(seededByRole.get(AdminRoleService.SUPER_ADMIN).contains("config-center"));
        assertTrue(seededByRole.get(AdminRoleService.SUPER_ADMIN).contains("docker"));
        assertTrue(seededByRole.get(AdminRoleService.SUPER_ADMIN).contains(AdminRoleService.DOCKER_ACTION_PERMISSION));
        assertTrue(seededByRole.get(AdminRoleService.SUPER_ADMIN).contains(AdminRoleService.AUDIT_LOGS_PURGE_PERMISSION));
        assertFalse(seededByRole.get(AdminRoleService.ADMIN).contains("permissions"));
        assertFalse(seededByRole.get(AdminRoleService.ADMIN).contains("docker"));
        assertFalse(seededByRole.get(AdminRoleService.ADMIN).contains(AdminRoleService.DOCKER_READ_PERMISSION));
        assertFalse(seededByRole.get(AdminRoleService.ADMIN).contains(AdminRoleService.DOCKER_ACTION_PERMISSION));
        assertFalse(seededByRole.get(AdminRoleService.ADMIN).contains("config-center"));
        assertFalse(seededByRole.get(AdminRoleService.ADMIN).contains(AdminRoleService.CONFIG_CENTER_APPLY_PERMISSION));
        assertFalse(seededByRole.get(AdminRoleService.ADMIN).contains(AdminRoleService.CONFIG_CENTER_PUBLISH_PERMISSION));
        assertFalse(seededByRole.get(AdminRoleService.ADMIN).contains("logs"));
        assertFalse(seededByRole.get(AdminRoleService.ADMIN).contains(AdminRoleService.LOGS_DEBUG_PERMISSION));
        assertFalse(seededByRole.get(AdminRoleService.ADMIN).contains(AdminRoleService.LOGS_DOWNLOAD_PERMISSION));
        assertFalse(seededByRole.get(AdminRoleService.ADMIN).contains("system"));
        assertFalse(seededByRole.get(AdminRoleService.ADMIN).contains(AdminRoleService.SYSTEM_STATUS_PERMISSION));
        assertFalse(seededByRole.get(AdminRoleService.ADMIN).contains(AdminRoleService.AUDIT_LOGS_PURGE_PERMISSION));
        assertTrue(seededByRole.get(AdminRoleService.SUPER_ADMIN).contains("system"));
        assertTrue(seededByRole.get(AdminRoleService.SUPER_ADMIN).contains(AdminRoleService.SYSTEM_STATUS_PERMISSION));
        assertTrue(seededByRole.get(AdminRoleService.SUPER_ADMIN).contains(AdminRoleService.LOYALTY_PAGE_PERMISSION));
        assertTrue(seededByRole.get(AdminRoleService.SUPER_ADMIN).contains(AdminRoleService.LOYALTY_ADJUST_PERMISSION));
        assertTrue(seededByRole.get(AdminRoleService.ADMIN).contains(AdminRoleService.LOYALTY_PAGE_PERMISSION));
        assertTrue(seededByRole.get(AdminRoleService.ADMIN).contains(AdminRoleService.LOYALTY_ADJUST_PERMISSION));
        assertTrue(seededByRole.get(AdminRoleService.ADMIN).contains("orders"));

        List<String> csPermissions = seededByRole.get(AdminRoleService.CUSTOMER_SERVICE);
        assertTrue(csPermissions.contains("orders"));
        assertTrue(csPermissions.contains("support"));
        assertTrue(csPermissions.contains(AdminRoleService.SUPPORT_REPLY_PERMISSION));
        assertFalse(csPermissions.contains("permissions"));
        assertFalse(csPermissions.contains("config-center"));
        assertFalse(csPermissions.contains("system"));
        assertFalse(csPermissions.contains("users"));
        assertFalse(csPermissions.contains(AdminRoleService.CONFIG_CENTER_PUBLISH_PERMISSION));
        verify(jdbcTemplate, never()).queryForList("SELECT code FROM admin_roles WHERE status = 'ACTIVE'", String.class);
    }

    @Test
    void ensureSchemaPreservesCustomizedCustomerServiceRoleOnRestart() {
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        UserMapper userMapper = mock(UserMapper.class);
        when(jdbcTemplate.queryForObject(contains("information_schema.columns"), eq(Integer.class), anyString(), anyString()))
                .thenReturn(1);
        when(jdbcTemplate.queryForList(contains("information_schema.columns"), anyString(), anyString()))
                .thenReturn(List.of(Map.of("COLLATION_NAME", "utf8mb4_unicode_ci")));
        when(jdbcTemplate.queryForObject(contains("information_schema.table_constraints"), eq(Integer.class), anyString()))
                .thenReturn(1);
        when(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM admin_roles WHERE code = ?", Integer.class, AdminRoleService.SUPER_ADMIN))
                .thenReturn(1);
        when(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM admin_roles WHERE code = ?", Integer.class, AdminRoleService.ADMIN))
                .thenReturn(1);
        when(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM admin_roles WHERE code = ?", Integer.class, AdminRoleService.CUSTOMER_SERVICE))
                .thenReturn(1);
        when(jdbcTemplate.queryForList("SELECT permission_key FROM admin_role_permissions WHERE role_code = ?", String.class, AdminRoleService.SUPER_ADMIN))
                .thenReturn(List.of());
        when(jdbcTemplate.queryForList("SELECT permission_key FROM admin_role_permissions WHERE role_code = ?", String.class, AdminRoleService.ADMIN))
                .thenReturn(List.of());

        AdminRoleService service = new AdminRoleService(jdbcTemplate, userMapper);
        service.ensureSchema();

        verify(jdbcTemplate, never()).queryForList(
                "SELECT permission_key FROM admin_role_permissions WHERE role_code = ?",
                String.class,
                AdminRoleService.CUSTOMER_SERVICE);
        verify(jdbcTemplate, never()).update(
                eq("UPDATE admin_roles SET name = ?, description = ?, status = 'ACTIVE', updated_at = NOW() WHERE code = ?"),
                any(),
                any(),
                eq(AdminRoleService.CUSTOMER_SERVICE));
    }

    @Test
    void getPermissionsForUserRespectsLeastPrivilegeCustomRole() {
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        UserMapper userMapper = mock(UserMapper.class);
        User user = new User();
        user.setId(9L);
        user.setRole("ADMIN");
        user.setRoleCode("SUPPORT_ONLY");
        when(userMapper.findById(9L)).thenReturn(user);
        when(jdbcTemplate.queryForList(
                contains("FROM admin_role_permissions p"),
                eq(String.class),
                eq("SUPPORT_ONLY")))
                .thenReturn(List.of("support", AdminRoleService.SUPPORT_REPLY_PERMISSION));

        AdminRoleService service = new AdminRoleService(jdbcTemplate, userMapper);

        assertEquals(List.of("support", AdminRoleService.SUPPORT_REPLY_PERMISSION), service.getPermissionsForUser(9L));
        assertTrue(service.canAccess(9L, "/admin/support"));
        assertFalse(service.canAccess(9L, "/admin/config-center"));
        assertFalse(service.canAccess(9L, "/admin/roles"));
        assertFalse(service.canAccess(9L, "/admin/analytics/abandoned-carts"));
        assertEquals("dashboard", service.permissionForPath("/admin/analytics/abandoned-carts"));
        assertEquals(AdminRoleService.LOYALTY_PAGE_PERMISSION, service.permissionForPath("/admin/loyalty/summary"));
        assertEquals(AdminRoleService.LOYALTY_PAGE_PERMISSION, service.permissionForPath("/admin/users/42/loyalty"));
        assertEquals(AdminRoleService.LOYALTY_ADJUST_PERMISSION, service.permissionForPath("/admin/users/42/loyalty/adjust"));
        assertFalse(service.hasPermission(9L, AdminRoleService.CONFIG_CENTER_PUBLISH_PERMISSION));
    }

    @Test
    @SuppressWarnings("unchecked")
    void saveCustomRoleStripsPermissionsPageKey() {
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        UserMapper userMapper = mock(UserMapper.class);
        when(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM admin_roles WHERE code = ?", Integer.class, "MERCHANDISER"))
                .thenReturn(0);
        when(jdbcTemplate.queryForObject(eq("SELECT * FROM admin_roles WHERE code = ?"), any(org.springframework.jdbc.core.RowMapper.class), eq("MERCHANDISER")))
                .thenReturn(new com.example.shop.entity.AdminRole());

        AdminRoleService service = new AdminRoleService(jdbcTemplate, userMapper);
        com.example.shop.entity.AdminRole role = new com.example.shop.entity.AdminRole();
        role.setCode("merchandiser");
        role.setName("Merchandiser");
        role.setPermissions(List.of(
                "permissions",
                "system",
                AdminRoleService.SYSTEM_STATUS_PERMISSION,
                "docker",
                AdminRoleService.DOCKER_ACTION_PERMISSION,
                "config-center",
                AdminRoleService.CONFIG_CENTER_PUBLISH_PERMISSION,
                "logs",
                AdminRoleService.LOGS_DOWNLOAD_PERMISSION,
                AdminRoleService.AUDIT_LOGS_PURGE_PERMISSION,
                "products",
                "loyalty",
                AdminRoleService.LOYALTY_ADJUST_PERMISSION));

        service.save(role);

        ArgumentCaptor<List<Object[]>> batchCaptor = ArgumentCaptor.forClass(List.class);
        verify(jdbcTemplate).batchUpdate(
                eq("INSERT INTO admin_role_permissions (role_code, permission_key) VALUES (?, ?)"),
                batchCaptor.capture());
        List<String> persistedPermissions = batchCaptor.getValue().stream()
                .map(row -> String.valueOf(row[1]))
                .collect(Collectors.toList());
        assertFalse(persistedPermissions.contains("permissions"));
        assertFalse(persistedPermissions.contains("system"));
        assertFalse(persistedPermissions.contains(AdminRoleService.SYSTEM_STATUS_PERMISSION));
        assertFalse(persistedPermissions.contains("docker"));
        assertFalse(persistedPermissions.contains(AdminRoleService.DOCKER_ACTION_PERMISSION));
        assertFalse(persistedPermissions.contains("config-center"));
        assertFalse(persistedPermissions.contains(AdminRoleService.CONFIG_CENTER_PUBLISH_PERMISSION));
        assertFalse(persistedPermissions.contains("logs"));
        assertFalse(persistedPermissions.contains(AdminRoleService.LOGS_DOWNLOAD_PERMISSION));
        assertFalse(persistedPermissions.contains(AdminRoleService.AUDIT_LOGS_PURGE_PERMISSION));
        assertTrue(persistedPermissions.contains("products"));
        assertTrue(persistedPermissions.contains("loyalty"));
        assertTrue(persistedPermissions.contains(AdminRoleService.LOYALTY_ADJUST_PERMISSION));
        assertEquals(AdminRoleService.ALERTS_PAGE_PERMISSION, service.permissionForPath("/admin/email-deliveries"));
        assertEquals(AdminRoleService.ALERTS_PAGE_PERMISSION, service.permissionForPath("/admin/email-deliveries/42/replay"));
        assertEquals(AdminRoleService.PRODUCTS_PAGE_PERMISSION, service.permissionForPath("/admin/inventory/ledger"));
        assertEquals(AdminRoleService.PRODUCTS_PAGE_PERMISSION, service.permissionForPath("/admin/inventory/ledger/export"));
    }
}
