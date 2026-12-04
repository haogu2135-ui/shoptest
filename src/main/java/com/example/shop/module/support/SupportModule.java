package com.example.shop.module.support;

import com.example.shop.dto.SupportAdminSessionPageResponse;
import com.example.shop.dto.SupportAdminSummaryResponse;
import com.example.shop.entity.SupportMessage;
import com.example.shop.entity.SupportSession;

import java.util.List;

/** Customer-support session and message boundary. */
public interface SupportModule {
    SupportSession getOrCreateOpenSession(Long userId);

    SupportSession getOrCreateOpenSession(Long userId, String contextKey);

    SupportSession findOpenSession(Long userId);

    SupportSession findOpenSession(Long userId, String contextKey);

    List<SupportSession> getUserSessions(Long userId, Integer limit);

    SupportSession getSession(Long sessionId);

    List<SupportMessage> getMessages(Long sessionId, Integer limit, Long afterId);

    SupportMessage sendUserMessage(Long userId, Long sessionId, String content);

    SupportMessage sendUserMessage(Long userId, Long sessionId, String content, String contextKey);

    SupportMessage sendAdminMessage(Long adminId, Long sessionId, String content, String senderRole, boolean assignIfUnassigned);

    SupportAdminSessionPageResponse getAdminSessionPage(String status,
                                                        Boolean needsReply,
                                                        Long assignedAdminId,
                                                        String search,
                                                        Integer page,
                                                        Integer size);

    SupportAdminSummaryResponse adminSummary(Long adminId);

    SupportSession closeSession(Long sessionId);

    SupportSession assignSession(Long sessionId, Long adminId);

    SupportSession reopenSession(Long sessionId, Long adminId);

    void markRead(Long sessionId, String role);

    int countUnreadByAdmin();

    int countUnreadByUser(Long userId);

    boolean isDefaultUserSession(SupportSession session);

    default boolean isCustomerAccessibleSession(SupportSession session) {
        return isDefaultUserSession(session);
    }
}
