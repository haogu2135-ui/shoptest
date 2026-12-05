package com.example.shop.controller;

import com.example.shop.dto.SeckillCampaignResponse;
import com.example.shop.dto.SeckillCampaignWriteRequest;
import com.example.shop.entity.SeckillCampaign;
import com.example.shop.repository.SeckillCampaignRepository;
import com.example.shop.security.SecurityUtils;
import com.example.shop.service.AdminRoleService;
import com.example.shop.service.SeckillService;
import com.example.shop.service.SecurityAuditLogService;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import javax.servlet.http.HttpServletRequest;
import javax.validation.Valid;
import java.util.List;
import java.util.Locale;
import java.util.Map;

@RestController
@RequestMapping("/admin/seckill/campaigns")
@PreAuthorize("hasRole('ADMIN')")
@RequiredArgsConstructor
public class AdminSeckillController {
    private static final String DRAFT_STATUS = "DRAFT";

    private final SeckillService seckillService;
    private final AdminRoleService adminRoleService;
    private final SecurityAuditLogService auditLogService;

    @Autowired(required = false)
    private SeckillCampaignRepository seckillCampaignRepository;

    void setSeckillCampaignRepository(SeckillCampaignRepository seckillCampaignRepository) {
        this.seckillCampaignRepository = seckillCampaignRepository;
    }

    @GetMapping
    public ResponseEntity<List<SeckillCampaignResponse>> list() {
        return ResponseEntity.ok(seckillService.findAdminCampaigns());
    }

    @GetMapping("/summary")
    public ResponseEntity<Map<String, Long>> summary() {
        return ResponseEntity.ok(seckillService.adminSummary());
    }

    @GetMapping("/{campaignId}")
    public ResponseEntity<?> getById(@PathVariable Long campaignId) {
        try {
            SeckillCampaignResponse response = seckillService.findAdminCampaign(campaignId);
            return response == null ? ResponseEntity.notFound().build() : ResponseEntity.ok(response);
        } catch (IllegalArgumentException exception) {
            return ResponseEntity.badRequest().body(Map.of("error", safeMessage(exception)));
        }
    }

    @PostMapping
    public ResponseEntity<?> create(@Valid @RequestBody(required = false) SeckillCampaignWriteRequest request,
                                    Authentication authentication,
                                    HttpServletRequest httpRequest) {
        requireAdminActionPermission(authentication, AdminRoleService.SECKILL_WRITE_PERMISSION,
                "SECKILL_CAMPAIGN_CREATE", null, httpRequest, campaignAuditMetadata(request));
        if (request == null) {
            auditLogService.record("SECKILL_CAMPAIGN_CREATE", "FAILURE", authentication, "SECKILL_CAMPAIGN", null,
                    httpRequest, "Seckill campaign payload is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "Seckill campaign payload is required"));
        }
        String requestedStatus = normalizeRequestedStatus(request.getStatus());
        if (requestedStatus != null && !DRAFT_STATUS.equals(requestedStatus)) {
            requireAdminActionPermission(authentication, AdminRoleService.SECKILL_STATUS_PERMISSION,
                    "SECKILL_CAMPAIGN_CREATE", null, httpRequest, campaignAuditMetadata(request));
        }
        try {
            SeckillCampaignResponse saved = seckillService.createCampaign(request);
            auditLogService.record("SECKILL_CAMPAIGN_CREATE", "SUCCESS", authentication, "SECKILL_CAMPAIGN",
                    saved == null ? null : saved.getId(), httpRequest, "Seckill campaign created",
                    campaignResponseAuditMetadata(saved));
            return ResponseEntity.ok(saved);
        } catch (IllegalArgumentException | IllegalStateException exception) {
            String message = safeMessage(exception);
            auditLogService.record("SECKILL_CAMPAIGN_CREATE", "FAILURE", authentication, "SECKILL_CAMPAIGN", null,
                    httpRequest, message, campaignAuditMetadata(request));
            return ResponseEntity.badRequest().body(Map.of("error", message));
        }
    }

    @PutMapping("/{campaignId}")
    public ResponseEntity<?> update(@PathVariable Long campaignId,
                                    @Valid @RequestBody(required = false) SeckillCampaignWriteRequest request,
                                    Authentication authentication,
                                    HttpServletRequest httpRequest) {
        requireAdminActionPermission(authentication, AdminRoleService.SECKILL_WRITE_PERMISSION,
                "SECKILL_CAMPAIGN_UPDATE", campaignId, httpRequest, campaignAuditMetadata(request));
        if (request == null) {
            auditLogService.record("SECKILL_CAMPAIGN_UPDATE", "FAILURE", authentication, "SECKILL_CAMPAIGN", campaignId,
                    httpRequest, "Seckill campaign payload is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "Seckill campaign payload is required"));
        }
        String existingStatus = resolveExistingCampaignStatus(campaignId);
        if (requiresSeckillStatusPermissionForUpdate(request.getStatus(), existingStatus)) {
            requireAdminActionPermission(authentication, AdminRoleService.SECKILL_STATUS_PERMISSION,
                    "SECKILL_CAMPAIGN_UPDATE", campaignId, httpRequest, campaignAuditMetadata(request));
        }
        try {
            SeckillCampaignResponse response = seckillService.updateCampaign(campaignId, request);
            if (response == null) {
                auditLogService.record("SECKILL_CAMPAIGN_UPDATE", "FAILURE", authentication, "SECKILL_CAMPAIGN",
                        campaignId, httpRequest, "Seckill campaign not found", campaignAuditMetadata(request));
                return ResponseEntity.notFound().build();
            }
            auditLogService.record("SECKILL_CAMPAIGN_UPDATE", "SUCCESS", authentication, "SECKILL_CAMPAIGN",
                    campaignId, httpRequest, "Seckill campaign updated", campaignResponseAuditMetadata(response));
            return ResponseEntity.ok(response);
        } catch (IllegalArgumentException | IllegalStateException exception) {
            String message = safeMessage(exception);
            auditLogService.record("SECKILL_CAMPAIGN_UPDATE", "FAILURE", authentication, "SECKILL_CAMPAIGN",
                    campaignId, httpRequest, message, campaignAuditMetadata(request));
            return ResponseEntity.badRequest().body(Map.of("error", message));
        }
    }

    @PostMapping("/{campaignId}/status")
    public ResponseEntity<?> updateStatus(@PathVariable Long campaignId,
                                          @RequestParam String status,
                                          Authentication authentication,
                                          HttpServletRequest httpRequest) {
        requireAdminActionPermission(authentication, AdminRoleService.SECKILL_STATUS_PERMISSION,
                "SECKILL_CAMPAIGN_STATUS", campaignId, httpRequest, "status=" + status);
        try {
            SeckillCampaignResponse response = seckillService.updateStatus(campaignId, status);
            if (response == null) {
                auditLogService.record("SECKILL_CAMPAIGN_STATUS", "FAILURE", authentication, "SECKILL_CAMPAIGN",
                        campaignId, httpRequest, "Seckill campaign not found", "status=" + status);
                return ResponseEntity.notFound().build();
            }
            auditLogService.record("SECKILL_CAMPAIGN_STATUS", "SUCCESS", authentication, "SECKILL_CAMPAIGN",
                    campaignId, httpRequest, "Seckill campaign status updated", "status=" + response.getStatus());
            return ResponseEntity.ok(response);
        } catch (IllegalArgumentException exception) {
            String message = safeMessage(exception);
            auditLogService.record("SECKILL_CAMPAIGN_STATUS", "FAILURE", authentication, "SECKILL_CAMPAIGN",
                    campaignId, httpRequest, message, "status=" + status);
            return ResponseEntity.badRequest().body(Map.of("error", message));
        }
    }

    @DeleteMapping("/{campaignId}")
    public ResponseEntity<?> delete(@PathVariable Long campaignId,
                                    Authentication authentication,
                                    HttpServletRequest httpRequest) {
        requireAdminActionPermission(authentication, AdminRoleService.SECKILL_WRITE_PERMISSION,
                "SECKILL_CAMPAIGN_DELETE", campaignId, httpRequest, null);
        try {
            boolean deleted = seckillService.deleteCampaign(campaignId);
            if (!deleted) {
                auditLogService.record("SECKILL_CAMPAIGN_DELETE", "FAILURE", authentication, "SECKILL_CAMPAIGN",
                        campaignId, httpRequest, "Seckill campaign not found", null);
                return ResponseEntity.notFound().build();
            }
            auditLogService.record("SECKILL_CAMPAIGN_DELETE", "SUCCESS", authentication, "SECKILL_CAMPAIGN",
                    campaignId, httpRequest, "Seckill campaign deleted", null);
            return ResponseEntity.ok(Map.of("message", "Seckill campaign deleted"));
        } catch (IllegalArgumentException | IllegalStateException exception) {
            String message = safeMessage(exception);
            auditLogService.record("SECKILL_CAMPAIGN_DELETE", "FAILURE", authentication, "SECKILL_CAMPAIGN",
                    campaignId, httpRequest, message, null);
            return ResponseEntity.badRequest().body(Map.of("error", message));
        }
    }

    private void requireAdminActionPermission(Authentication authentication,
                                              String permission,
                                              String auditAction,
                                              Long resourceId,
                                              HttpServletRequest request,
                                              String metadata) {
        Long userId = SecurityUtils.requireUser(authentication).getId();
        if (adminRoleService.hasPermission(userId, permission)) {
            return;
        }
        String auditMetadata = metadata == null || metadata.isBlank()
                ? "permission=" + permission
                : metadata + ",permission=" + permission;
        auditLogService.record(auditAction, "FAILURE", authentication, "SECKILL_CAMPAIGN", resourceId, request,
                "Missing admin action permission", auditMetadata);
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Missing admin action permission");
    }

    private String campaignAuditMetadata(SeckillCampaignWriteRequest request) {
        if (request == null) {
            return null;
        }
        int itemCount = request.getItems() == null ? 0 : request.getItems().size();
        return "title=" + request.getTitle() + ",status=" + request.getStatus() + ",items=" + itemCount;
    }

    private String campaignResponseAuditMetadata(SeckillCampaignResponse response) {
        if (response == null) {
            return null;
        }
        int itemCount = response.getItems() == null ? 0 : response.getItems().size();
        return "title=" + response.getTitle() + ",status=" + response.getStatus() + ",items=" + itemCount;
    }

    private String resolveExistingCampaignStatus(Long campaignId) {
        if (campaignId == null || campaignId <= 0) {
            return null;
        }
        if (seckillCampaignRepository != null) {
            SeckillCampaign existing = seckillCampaignRepository.findById(campaignId).orElse(null);
            return existing == null ? null : normalizeRequestedStatus(existing.getStatus());
        }
        List<SeckillCampaignResponse> campaigns = seckillService.findAdminCampaigns();
        if (campaigns != null) {
            for (SeckillCampaignResponse campaign : campaigns) {
                if (campaign != null && campaignId.equals(campaign.getId())) {
                    return normalizeRequestedStatus(campaign.getStatus());
                }
            }
        }
        return null;
    }

    private boolean requiresSeckillStatusPermissionForUpdate(String rawRequestedStatus, String existingStatus) {
        String requestedStatus = normalizeRequestedStatus(rawRequestedStatus);
        if (requestedStatus == null) {
            // SeckillService.applyCampaignFields defaults null status to DRAFT, which would unpublish a non-DRAFT campaign.
            return existingStatus != null && !DRAFT_STATUS.equals(existingStatus);
        }
        if (existingStatus != null) {
            return !requestedStatus.equals(existingStatus);
        }
        return !DRAFT_STATUS.equals(requestedStatus);
    }

    private String normalizeRequestedStatus(String rawStatus) {
        if (rawStatus == null) {
            return null;
        }
        String trimmed = rawStatus.trim();
        return trimmed.isEmpty() ? null : trimmed.toUpperCase(Locale.ROOT);
    }

    private String safeMessage(RuntimeException exception) {
        return exception.getMessage() == null ? "Seckill operation failed" : exception.getMessage();
    }
}
