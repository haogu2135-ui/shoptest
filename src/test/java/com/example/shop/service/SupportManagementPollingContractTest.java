package com.example.shop.service;

import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;

class SupportManagementPollingContractTest {

    @Test
    void supportManagementQueueLoadSkipsStateUpdatesAfterDisposal() throws Exception {
        String source = Files.readString(Path.of("frontend/src/pages/SupportManagement.tsx"), StandardCharsets.UTF_8);
        String loadSessions = sliceBetween(source,
                "const loadSessions = useCallback",
                "const handoffConversationOnMobile = useCallback");

        assertTrue(loadSessions.contains("isActive?: () => boolean"));
        assertTrue(loadSessions.contains("const shouldApply = () => mountedRef.current"));
        assertTrue(loadSessions.contains("options?.isActive?.() !== false"));
        assertTrue(loadSessions.contains("if (!shouldApply()) return;"));
        assertTrue(loadSessions.indexOf("if (!shouldApply()) return;") < loadSessions.indexOf("sortSupportSessions(sessionsRes.data.items)"));
        assertTrue(loadSessions.contains("if (shouldApply()) {"));
        assertTrue(loadSessions.contains("message.error"));
        assertTrue(loadSessions.indexOf("if (shouldApply())") < loadSessions.indexOf("message.error"));
        assertTrue(loadSessions.contains("if (shouldApply()) {\n        setQueueLoading(false);"));
    }

    @Test
    void supportManagementPollingChecksDisposedBetweenAsyncSteps() throws Exception {
        String source = Files.readString(Path.of("frontend/src/pages/SupportManagement.tsx"), StandardCharsets.UTF_8);
        String pollingEffect = sliceBetween(source,
                "const pollSupportMessages = useCallback(async () => {",
                "const send = async () => {");

        assertTrue(pollingEffect.contains("if (!mountedRef.current) return;"));
        assertTrue(pollingEffect.contains("pollAbortRef.current?.abort();"));
        assertTrue(pollingEffect.contains("await loadSessions({ isActive: () => mountedRef.current });"));
        assertTrue(pollingEffect.contains("if (!mountedRef.current || abortController.signal.aborted) return;"));
        assertTrue(pollingEffect.contains("adminSupportApi.getMessages(activeSession.id, { afterId, limit: SUPPORT_MESSAGE_WINDOW }"));
        assertTrue(pollingEffect.contains("if (!mountedRef.current || abortController.signal.aborted || selectedSessionRef.current?.id !== activeSession.id) return;"));
        assertTrue(pollingEffect.indexOf("adminSupportApi.getMessages(activeSession.id, { afterId, limit: SUPPORT_MESSAGE_WINDOW }")
                < pollingEffect.indexOf("if (!mountedRef.current || abortController.signal.aborted || selectedSessionRef.current?.id !== activeSession.id) return;"));
        assertTrue(pollingEffect.indexOf("if (!mountedRef.current || abortController.signal.aborted || selectedSessionRef.current?.id !== activeSession.id) return;")
                < pollingEffect.indexOf("setMessages((items) => mergeSupportMessages(items, res.data));"));
        assertTrue(pollingEffect.contains("useVisiblePolling({"));
        assertTrue(pollingEffect.contains("run: pollSupportMessages,"));
    }

    private static String trackedSource(String path) throws IOException, InterruptedException {
        return runGit("show", ":" + path);
    }

    private static String runGit(String... args) throws IOException, InterruptedException {
        List<String> command = new ArrayList<>();
        command.add("git");
        command.addAll(List.of(args));
        Process process = new ProcessBuilder(command)
                .redirectErrorStream(true)
                .start();
        String output = new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        int exitCode = process.waitFor();
        if (exitCode != 0) {
            throw new IllegalStateException("git command failed: " + String.join(" ", command) + "\n" + output);
        }
        return output;
    }

    private static String sliceBetween(String source, String startMarker, String endMarker) {
        int start = source.indexOf(startMarker);
        assertTrue(start >= 0, "Missing start marker: " + startMarker);
        int end = source.indexOf(endMarker, start + startMarker.length());
        assertTrue(end > start, "Missing end marker after " + startMarker + ": " + endMarker);
        return source.substring(start, end);
    }
}
