package com.example.shop.controller;

import com.example.shop.config.ApiErrorResponseFactory;
import com.example.shop.config.GlobalApiExceptionHandler;
import com.example.shop.dto.SeckillCampaignResponse;
import com.example.shop.dto.SeckillCampaignWriteRequest;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.AdminRoleService;
import com.example.shop.service.SeckillService;
import com.example.shop.service.SecurityAuditLogService;
import com.example.shop.service.SystemAlertService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class AdminSeckillControllerTest {
    private static final String VALID_CAMPAIGN_JSON = "{"
            + "\"title\":\"Weekend Flash\","
            + "\"status\":\"DRAFT\","
            + "\"startAt\":\"2026-12-01T10:00:00\","
            + "\"endAt\":\"2026-12-01T12:00:00\","
            + "\"items\":[{\"productId\":3,\"seckillPrice\":9.90,\"quota\":20,\"limitPerUser\":1}]"
            + "}";

    private SeckillService seckillService;
    private AdminRoleService adminRoleService;
    private SecurityAuditLogService auditLogService;
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        seckillService = mock(SeckillService.class);
        adminRoleService = mock(AdminRoleService.class);
        auditLogService = mock(SecurityAuditLogService.class);
        AdminSeckillController controller = new AdminSeckillController(
                seckillService, adminRoleService, auditLogService);
        mockMvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(new GlobalApiExceptionHandler(
                        new ApiErrorResponseFactory(),
                        mock(SystemAlertService.class)))
                .build();
    }

    @Test
    void listReturnsAdminCampaigns() throws Exception {
        SeckillCampaignResponse campaign = new SeckillCampaignResponse();
        campaign.setId(5L);
        campaign.setTitle("Weekend Flash");
        when(seckillService.findAdminCampaigns()).thenReturn(List.of(campaign));

        mockMvc.perform(get("/admin/seckill/campaigns").principal(adminAuth()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(5));
    }

    @Test
    void createRequiresSeckillWritePermissionAndAuditsSuccess() throws Exception {
        when(adminRoleService.hasPermission(1L, AdminRoleService.SECKILL_WRITE_PERMISSION)).thenReturn(false);

        mockMvc.perform(post("/admin/seckill/campaigns")
                        .principal(adminAuth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(VALID_CAMPAIGN_JSON))
                .andExpect(status().isForbidden());

        verify(seckillService, never()).createCampaign(any());
        verify(auditLogService).record(eq("SECKILL_CAMPAIGN_CREATE"), eq("FAILURE"), any(),
                eq("SECKILL_CAMPAIGN"), isNull(), any(), eq("Missing admin action permission"),
                contains(AdminRoleService.SECKILL_WRITE_PERMISSION));

        when(adminRoleService.hasPermission(1L, AdminRoleService.SECKILL_WRITE_PERMISSION)).thenReturn(true);
        SeckillCampaignResponse saved = new SeckillCampaignResponse();
        saved.setId(12L);
        saved.setTitle("Weekend Flash");
        saved.setStatus("DRAFT");
        when(seckillService.createCampaign(any(SeckillCampaignWriteRequest.class))).thenReturn(saved);

        mockMvc.perform(post("/admin/seckill/campaigns")
                        .principal(adminAuth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(VALID_CAMPAIGN_JSON))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(12));

        verify(auditLogService).record(eq("SECKILL_CAMPAIGN_CREATE"), eq("SUCCESS"), any(),
                eq("SECKILL_CAMPAIGN"), eq(12L), any(), eq("Seckill campaign created"), any());
    }

    @Test
    void createRejectsNullPayloadWithFailureAudit() throws Exception {
        when(adminRoleService.hasPermission(1L, AdminRoleService.SECKILL_WRITE_PERMISSION)).thenReturn(true);

        mockMvc.perform(post("/admin/seckill/campaigns")
                        .principal(adminAuth())
                        .contentType(MediaType.APPLICATION_JSON))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("Seckill campaign payload is required"));

        verify(seckillService, never()).createCampaign(any());
        verify(auditLogService).record(eq("SECKILL_CAMPAIGN_CREATE"), eq("FAILURE"), any(),
                eq("SECKILL_CAMPAIGN"), isNull(), any(), eq("Seckill campaign payload is required"), isNull());
    }

    @Test
    void updateEnforcesPermissionAndAuditsMissingCampaign() throws Exception {
        when(adminRoleService.hasPermission(1L, AdminRoleService.SECKILL_WRITE_PERMISSION)).thenReturn(true);
        when(seckillService.updateCampaign(eq(99L), any(SeckillCampaignWriteRequest.class))).thenReturn(null);

        mockMvc.perform(put("/admin/seckill/campaigns/99")
                        .principal(adminAuth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(VALID_CAMPAIGN_JSON))
                .andExpect(status().isNotFound());

        verify(auditLogService).record(eq("SECKILL_CAMPAIGN_UPDATE"), eq("FAILURE"), any(),
                eq("SECKILL_CAMPAIGN"), eq(99L), any(), eq("Seckill campaign not found"), any());
    }

    @Test
    void createAndUpdateEnforceSeckillStatusPermissionWhenNonDraftOrChangingStatus() throws Exception {
        String publishedJson = VALID_CAMPAIGN_JSON.replace("\"status\":\"DRAFT\"", "\"status\":\"PUBLISHED\"");
        String pausedJson = VALID_CAMPAIGN_JSON.replace("\"status\":\"DRAFT\"", "\"status\":\"PAUSED\"");

        when(adminRoleService.hasPermission(1L, AdminRoleService.SECKILL_WRITE_PERMISSION)).thenReturn(true);
        when(adminRoleService.hasPermission(1L, AdminRoleService.SECKILL_STATUS_PERMISSION)).thenReturn(false);

        // Creating PUBLISHED without seckill:status is forbidden
        mockMvc.perform(post("/admin/seckill/campaigns")
                        .principal(adminAuth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(publishedJson))
                .andExpect(status().isForbidden());
        verify(seckillService, never()).createCampaign(any());
        verify(auditLogService).record(eq("SECKILL_CAMPAIGN_CREATE"), eq("FAILURE"), any(),
                eq("SECKILL_CAMPAIGN"), isNull(), any(), eq("Missing admin action permission"),
                contains(AdminRoleService.SECKILL_STATUS_PERMISSION));

        // Updating DRAFT -> PAUSED without seckill:status is forbidden
        SeckillCampaignResponse existingDraft = new SeckillCampaignResponse();
        existingDraft.setId(21L);
        existingDraft.setStatus("DRAFT");
        when(seckillService.findAdminCampaigns()).thenReturn(List.of(existingDraft));

        mockMvc.perform(put("/admin/seckill/campaigns/21")
                        .principal(adminAuth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(pausedJson))
                .andExpect(status().isForbidden());
        verify(seckillService, never()).updateCampaign(eq(21L), any());

        // Updating DRAFT -> DRAFT without seckill:status succeeds with seckill:write
        when(seckillService.updateCampaign(eq(21L), any(SeckillCampaignWriteRequest.class))).thenReturn(existingDraft);
        mockMvc.perform(put("/admin/seckill/campaigns/21")
                        .principal(adminAuth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(VALID_CAMPAIGN_JSON))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(21));

        // With seckill:status granted, creating PUBLISHED succeeds
        when(adminRoleService.hasPermission(1L, AdminRoleService.SECKILL_STATUS_PERMISSION)).thenReturn(true);
        SeckillCampaignResponse createdPublished = new SeckillCampaignResponse();
        createdPublished.setId(22L);
        createdPublished.setStatus("PUBLISHED");
        when(seckillService.createCampaign(any(SeckillCampaignWriteRequest.class))).thenReturn(createdPublished);

        mockMvc.perform(post("/admin/seckill/campaigns")
                        .principal(adminAuth())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(publishedJson))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("PUBLISHED"));
    }

    @Test
    void updateStatusRequiresSeckillStatusPermissionAndAuditsSuccess() throws Exception {
        when(adminRoleService.hasPermission(1L, AdminRoleService.SECKILL_STATUS_PERMISSION)).thenReturn(false);

        mockMvc.perform(post("/admin/seckill/campaigns/12/status")
                        .principal(adminAuth())
                        .param("status", "PUBLISHED"))
                .andExpect(status().isForbidden());

        verify(seckillService, never()).updateStatus(any(), any());
        verify(auditLogService).record(eq("SECKILL_CAMPAIGN_STATUS"), eq("FAILURE"), any(),
                eq("SECKILL_CAMPAIGN"), eq(12L), any(), eq("Missing admin action permission"),
                contains(AdminRoleService.SECKILL_STATUS_PERMISSION));

        when(adminRoleService.hasPermission(1L, AdminRoleService.SECKILL_STATUS_PERMISSION)).thenReturn(true);
        SeckillCampaignResponse updated = new SeckillCampaignResponse();
        updated.setId(12L);
        updated.setStatus("PUBLISHED");
        when(seckillService.updateStatus(12L, "PUBLISHED")).thenReturn(updated);

        mockMvc.perform(post("/admin/seckill/campaigns/12/status")
                        .principal(adminAuth())
                        .param("status", "PUBLISHED"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("PUBLISHED"));

        verify(auditLogService).record(eq("SECKILL_CAMPAIGN_STATUS"), eq("SUCCESS"), any(),
                eq("SECKILL_CAMPAIGN"), eq(12L), any(), eq("Seckill campaign status updated"),
                eq("status=PUBLISHED"));
    }

    @Test
    void deleteEnforcesPermissionHandlesNotFoundConflictAndAuditsSuccess() throws Exception {
        when(adminRoleService.hasPermission(1L, AdminRoleService.SECKILL_WRITE_PERMISSION)).thenReturn(false);

        mockMvc.perform(delete("/admin/seckill/campaigns/12").principal(adminAuth()))
                .andExpect(status().isForbidden());

        verify(seckillService, never()).deleteCampaign(any());
        verify(auditLogService).record(eq("SECKILL_CAMPAIGN_DELETE"), eq("FAILURE"), any(),
                eq("SECKILL_CAMPAIGN"), eq(12L), any(), eq("Missing admin action permission"),
                contains(AdminRoleService.SECKILL_WRITE_PERMISSION));

        when(adminRoleService.hasPermission(1L, AdminRoleService.SECKILL_WRITE_PERMISSION)).thenReturn(true);
        when(seckillService.deleteCampaign(99L)).thenReturn(false);
        mockMvc.perform(delete("/admin/seckill/campaigns/99").principal(adminAuth()))
                .andExpect(status().isNotFound());
        verify(auditLogService).record(eq("SECKILL_CAMPAIGN_DELETE"), eq("FAILURE"), any(),
                eq("SECKILL_CAMPAIGN"), eq(99L), any(), eq("Seckill campaign not found"), isNull());

        when(seckillService.deleteCampaign(13L)).thenThrow(new IllegalStateException("Only DRAFT campaigns can be deleted"));
        mockMvc.perform(delete("/admin/seckill/campaigns/13").principal(adminAuth()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("Only DRAFT campaigns can be deleted"));
        verify(auditLogService).record(eq("SECKILL_CAMPAIGN_DELETE"), eq("FAILURE"), any(),
                eq("SECKILL_CAMPAIGN"), eq(13L), any(), eq("Only DRAFT campaigns can be deleted"), isNull());

        when(seckillService.deleteCampaign(12L)).thenReturn(true);
        mockMvc.perform(delete("/admin/seckill/campaigns/12").principal(adminAuth()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.message").value("Seckill campaign deleted"));
        verify(auditLogService).record(eq("SECKILL_CAMPAIGN_DELETE"), eq("SUCCESS"), any(),
                eq("SECKILL_CAMPAIGN"), eq(12L), any(), eq("Seckill campaign deleted"), isNull());
    }

    private Authentication adminAuth() {
        UserDetailsImpl admin = new UserDetailsImpl(
                1L, "admin", "admin@example.com", "ACTIVE", "encoded",
                List.of(new SimpleGrantedAuthority("ROLE_ADMIN")));
        return new UsernamePasswordAuthenticationToken(admin, null, admin.getAuthorities());
    }
}
