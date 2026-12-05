package com.example.shop.controller;

import com.example.shop.dto.SiteAnnouncementAdminPageResponse;
import com.example.shop.dto.SiteAnnouncementAdminSummaryResponse;
import com.example.shop.dto.SiteAnnouncementPublicResponse;
import com.example.shop.entity.SiteAnnouncement;
import com.example.shop.security.SecurityUtils;
import com.example.shop.security.UserDetailsImpl;
import com.example.shop.service.AdminRoleService;
import com.example.shop.service.SecurityAuditLogService;
import com.example.shop.service.SiteAnnouncementService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.EmptyResultDataAccessException;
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
import java.util.Map;

@RestController
@RequiredArgsConstructor
@Slf4j
public class SiteAnnouncementController {
    private final SiteAnnouncementService announcementService;
    private final SecurityAuditLogService auditLogService;
    private final AdminRoleService adminRoleService;

    @GetMapping("/announcements/active")
    public List<SiteAnnouncementPublicResponse> getActive(@RequestParam(defaultValue = "5") int limit) {
        return announcementService.findActive(limit);
    }

    @GetMapping("/admin/announcements")
    @PreAuthorize("hasRole('ADMIN')")
    public SiteAnnouncementAdminPageResponse getAll(@RequestParam(defaultValue = "1") int page,
                                                    @RequestParam(defaultValue = "20") int size,
                                                    @RequestParam(required = false) String status,
                                                    @RequestParam(required = false) String keyword) {
        return announcementService.findAdminPage(page, size, status, keyword);
    }

    @GetMapping("/admin/announcements/summary")
    @PreAuthorize("hasRole('ADMIN')")
    public SiteAnnouncementAdminSummaryResponse getSummary(@RequestParam(required = false) String status,
                                                           @RequestParam(required = false) String keyword) {
        return announcementService.adminSummary(status, keyword);
    }

    @PostMapping("/admin/announcements")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<?> create(@Valid @RequestBody(required = false) SiteAnnouncement announcement,
                                    Authentication authentication,
                                    HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.ANNOUNCEMENTS_WRITE_PERMISSION,
                "ANNOUNCEMENT_CREATE", "SITE_ANNOUNCEMENT", null, request, announcementAuditMetadata(announcement));
        if (announcement == null) {
            auditLogService.record("ANNOUNCEMENT_CREATE", "FAILURE", authentication, "SITE_ANNOUNCEMENT", null, request,
                    "Announcement payload is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "Announcement payload is required"));
        }
        try {
            announcement.setId(null);
            SiteAnnouncement savedAnnouncement = announcementService.save(announcement);
            auditLogService.record("ANNOUNCEMENT_CREATE", "SUCCESS", authentication, "SITE_ANNOUNCEMENT", savedAnnouncement.getId(), request,
                    "Announcement created", announcementAuditMetadata(savedAnnouncement));
            return ResponseEntity.ok(savedAnnouncement);
        } catch (IllegalArgumentException ex) {
            auditLogService.record("ANNOUNCEMENT_CREATE", "FAILURE", authentication, "SITE_ANNOUNCEMENT", null, request,
                    ex.getMessage(), announcementAuditMetadata(announcement));
            return ResponseEntity.badRequest().body(Map.of("error", ex.getMessage()));
        }
    }

    @PutMapping("/admin/announcements/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<?> update(@PathVariable Long id,
                                    @Valid @RequestBody(required = false) SiteAnnouncement announcement,
                                    Authentication authentication,
                                    HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.ANNOUNCEMENTS_WRITE_PERMISSION,
                "ANNOUNCEMENT_UPDATE", "SITE_ANNOUNCEMENT", id, request, announcementAuditMetadata(announcement));
        if (announcement == null) {
            auditLogService.record("ANNOUNCEMENT_UPDATE", "FAILURE", authentication, "SITE_ANNOUNCEMENT", id, request,
                    "Announcement payload is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "Announcement payload is required"));
        }
        try {
            SiteAnnouncement savedAnnouncement = announcementService.update(id, announcement);
            auditLogService.record("ANNOUNCEMENT_UPDATE", "SUCCESS", authentication, "SITE_ANNOUNCEMENT", id, request,
                    "Announcement updated", announcementAuditMetadata(savedAnnouncement));
            return ResponseEntity.ok(savedAnnouncement);
        } catch (ResponseStatusException ex) {
            auditLogService.record("ANNOUNCEMENT_UPDATE", "FAILURE", authentication, "SITE_ANNOUNCEMENT", id, request,
                    ex.getReason(), announcementAuditMetadata(announcement));
            return ResponseEntity.status(ex.getStatus())
                    .body(Map.of("error", safeErrorMessage(ex.getReason(), "Announcement not found")));
        } catch (IllegalArgumentException ex) {
            auditLogService.record("ANNOUNCEMENT_UPDATE", "FAILURE", authentication, "SITE_ANNOUNCEMENT", id, request,
                    ex.getMessage(), announcementAuditMetadata(announcement));
            return ResponseEntity.badRequest().body(Map.of("error", safeErrorMessage(ex.getMessage(), "Invalid announcement")));
        }
    }

    @PutMapping("/admin/announcements/{id}/status")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<?> updateStatus(@PathVariable Long id,
                                          @RequestBody(required = false) Map<String, String> body,
                                          Authentication authentication,
                                          HttpServletRequest request) {
        String rawStatus = body == null ? null : body.get("status");
        requireAdminActionPermission(authentication, AdminRoleService.ANNOUNCEMENTS_WRITE_PERMISSION,
                "ANNOUNCEMENT_STATUS_UPDATE", "SITE_ANNOUNCEMENT", id, request, "status=" + rawStatus);
        if (body == null || rawStatus == null || rawStatus.isBlank()) {
            auditLogService.record("ANNOUNCEMENT_STATUS_UPDATE", "FAILURE", authentication, "SITE_ANNOUNCEMENT", id, request,
                    "Announcement status is required", null);
            return ResponseEntity.badRequest().body(Map.of("error", "status must be ACTIVE or INACTIVE"));
        }
        try {
            SiteAnnouncement updated = announcementService.updateStatus(id, rawStatus);
            auditLogService.record("ANNOUNCEMENT_STATUS_UPDATE", "SUCCESS", authentication, "SITE_ANNOUNCEMENT", id, request,
                    "Announcement status updated", announcementAuditMetadata(updated));
            return ResponseEntity.ok(updated);
        } catch (ResponseStatusException ex) {
            auditLogService.record("ANNOUNCEMENT_STATUS_UPDATE", "FAILURE", authentication, "SITE_ANNOUNCEMENT", id, request,
                    ex.getReason(), "status=" + rawStatus);
            return ResponseEntity.status(ex.getStatus())
                    .body(Map.of("error", safeErrorMessage(ex.getReason(), "Announcement not found")));
        } catch (IllegalArgumentException ex) {
            auditLogService.record("ANNOUNCEMENT_STATUS_UPDATE", "FAILURE", authentication, "SITE_ANNOUNCEMENT", id, request,
                    ex.getMessage(), "status=" + rawStatus);
            return ResponseEntity.badRequest().body(Map.of("error", safeErrorMessage(ex.getMessage(), "Invalid announcement status")));
        }
    }

    @PostMapping("/admin/announcements/batch-status")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<?> batchUpdateStatus(@RequestBody(required = false) Map<String, Object> body,
                                               Authentication authentication,
                                               HttpServletRequest request) {
        String rawStatus = body == null || body.get("status") == null ? null : String.valueOf(body.get("status"));
        Object rawIdsObj = body == null ? null : body.get("ids");
        int requestedCount = rawIdsObj instanceof List<?> ? ((List<?>) rawIdsObj).size() : 0;
        String metadata = "status=" + rawStatus + ",requested=" + requestedCount;
        requireAdminActionPermission(authentication, AdminRoleService.ANNOUNCEMENTS_WRITE_PERMISSION,
                "ANNOUNCEMENT_BATCH_STATUS_UPDATE", "SITE_ANNOUNCEMENT", null, request, metadata);
        if (body == null || !(rawIdsObj instanceof List<?>)) {
            auditLogService.record("ANNOUNCEMENT_BATCH_STATUS_UPDATE", "FAILURE", authentication, "SITE_ANNOUNCEMENT", null, request,
                    "ids and status are required", metadata);
            return ResponseEntity.badRequest().body(Map.of("error", "ids and status are required"));
        }
        List<Long> ids = new java.util.ArrayList<>();
        for (Object item : (List<?>) rawIdsObj) {
            if (item instanceof Number) {
                ids.add(((Number) item).longValue());
            } else if (item != null) {
                try {
                    ids.add(Long.parseLong(String.valueOf(item).trim()));
                } catch (NumberFormatException ex) {
                    ids.add(-1L);
                }
            } else {
                ids.add(-1L);
            }
        }
        try {
            Map<String, Object> result = announcementService.batchUpdateStatus(ids, rawStatus, 100);
            auditLogService.record("ANNOUNCEMENT_BATCH_STATUS_UPDATE",
                    Integer.valueOf(0).equals(result.get("failed")) ? "SUCCESS" : "FAILURE",
                    authentication, "SITE_ANNOUNCEMENT", null, request,
                    "Announcement batch status updated",
                    metadata + ",updated=" + result.get("updated") + ",failed=" + result.get("failed"));
            return ResponseEntity.ok(result);
        } catch (IllegalArgumentException ex) {
            auditLogService.record("ANNOUNCEMENT_BATCH_STATUS_UPDATE", "FAILURE", authentication, "SITE_ANNOUNCEMENT", null, request,
                    ex.getMessage(), metadata);
            return ResponseEntity.badRequest().body(Map.of("error", safeErrorMessage(ex.getMessage(), "Invalid batch status payload")));
        }
    }

    @DeleteMapping("/admin/announcements/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<?> delete(@PathVariable Long id,
                                    Authentication authentication,
                                    HttpServletRequest request) {
        requireAdminActionPermission(authentication, AdminRoleService.ANNOUNCEMENTS_DELETE_PERMISSION,
                "ANNOUNCEMENT_DELETE", "SITE_ANNOUNCEMENT", id, request, null);
        try {
            announcementService.deleteById(id);
            auditLogService.record("ANNOUNCEMENT_DELETE", "SUCCESS", authentication, "SITE_ANNOUNCEMENT", id, request,
                    "Announcement deleted", null);
            return ResponseEntity.ok(Map.of("message", "Deleted"));
        } catch (ResponseStatusException ex) {
            auditLogService.record("ANNOUNCEMENT_DELETE", "FAILURE", authentication, "SITE_ANNOUNCEMENT", id, request,
                    ex.getReason(), null);
            return ResponseEntity.status(ex.getStatus())
                    .body(Map.of("error", safeErrorMessage(ex.getReason(), "Announcement not found")));
        } catch (EmptyResultDataAccessException ex) {
            auditLogService.record("ANNOUNCEMENT_DELETE", "FAILURE", authentication, "SITE_ANNOUNCEMENT", id, request,
                    "Announcement not found", null);
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", "Announcement not found"));
        } catch (IllegalArgumentException ex) {
            auditLogService.record("ANNOUNCEMENT_DELETE", "FAILURE", authentication, "SITE_ANNOUNCEMENT", id, request,
                    ex.getMessage(), null);
            return ResponseEntity.badRequest().body(Map.of("error", safeErrorMessage(ex.getMessage(), "Invalid announcement ID")));
        } catch (RuntimeException ex) {
            auditLogService.record("ANNOUNCEMENT_DELETE", "FAILURE", authentication, "SITE_ANNOUNCEMENT", id, request,
                    ex.getMessage(), null);
            throw ex;
        }
    }

    private String safeErrorMessage(String message, String fallback) {
        return message == null || message.isBlank() ? fallback : message;
    }

    private void requireAdminActionPermission(Authentication authentication,
                                              String permission,
                                              String auditAction,
                                              String resourceType,
                                              Long resourceId,
                                              HttpServletRequest request,
                                              String metadata) {
        UserDetailsImpl user = SecurityUtils.requireUser(authentication);
        if (adminRoleService.hasPermission(user.getId(), permission)) {
            return;
        }
        String auditMetadata = metadata == null || metadata.isBlank()
                ? "permission=" + permission
                : metadata + ",permission=" + permission;
        auditLogService.record(auditAction, "FAILURE", authentication, resourceType, resourceId, request,
                "Missing admin action permission", auditMetadata);
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Missing admin action permission");
    }

    private String announcementAuditMetadata(SiteAnnouncement announcement) {
        if (announcement == null) {
            return null;
        }
        return "title=" + announcement.getTitle()
                + ",status=" + announcement.getStatus()
                + ",sortOrder=" + announcement.getSortOrder();
    }
}
