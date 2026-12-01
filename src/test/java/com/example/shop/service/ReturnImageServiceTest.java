package com.example.shop.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class ReturnImageServiceTest {

    @TempDir
    Path tempDir;

    @Test
    void uploadDelegatesToImageStorageServiceWithReturnsDirectoryAnd5MbLimit() {
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        ImageStorageService imageStorageService = mock(ImageStorageService.class);
        when(runtimeConfig.getString(anyString(), anyString())).thenAnswer(inv -> inv.getArgument(1));
        when(runtimeConfig.getLong(anyString(), anyLong())).thenAnswer(inv -> inv.getArgument(1));
        when(runtimeConfig.getInt(anyString(), anyInt())).thenAnswer(inv -> inv.getArgument(1));

        String filename = UUID.randomUUID() + ".png";
        ImageStorageService.StoredImage expected = new ImageStorageService.StoredImage(
                "/api/orders/return-images/" + filename, "image/png", 1024L, filename, tempDir.resolve(filename));
        when(imageStorageService.store(any(), any())).thenAnswer(inv -> {
            ImageStorageService.ImageUploadOptions options = inv.getArgument(1);
            assertEquals("uploads/returns", options.getUploadDir());
            assertEquals("/api/orders/return-images", options.getPublicPath());
            assertEquals(5L * 1024L * 1024L, options.getMaxFileSizeBytes());
            assertTrue(options.getAllowedContentTypes().contains("image/jpeg"));
            assertTrue(options.getAllowedContentTypes().contains("image/png"));
            assertTrue(options.getAllowedContentTypes().contains("image/gif"));
            return expected;
        });

        ReturnImageService service = new ReturnImageService(runtimeConfig, imageStorageService);
        MockMultipartFile file = new MockMultipartFile("file", "photo.png", "image/png", new byte[]{1, 2, 3});
        ImageStorageService.StoredImage stored = service.upload(file);
        assertEquals(filename, stored.getFilename());
        assertEquals("/api/orders/return-images/" + filename, stored.getPublicUrl());
        org.mockito.Mockito.verify(runtimeConfig).getString("return.image.upload-dir", "uploads/returns");
    }

    @Test
    void normalizeImageUrlsForOrderCanonicalizesDeduplicatesAndEnforcesMaxFour() {
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        ImageStorageService imageStorageService = mock(ImageStorageService.class);
        when(runtimeConfig.getInt("order.return-image-max-count", 4)).thenReturn(4);

        ReturnImageService service = new ReturnImageService(runtimeConfig, imageStorageService);
        String f1 = UUID.randomUUID() + ".jpg";
        String f2 = UUID.randomUUID() + ".png";
        String f3 = UUID.randomUUID() + ".jpg";
        String f4 = UUID.randomUUID() + ".png";
        String f5 = UUID.randomUUID() + ".jpg";

        List<String> normalized = service.normalizeImageUrlsForOrder(
                88L,
                List.of("/api/orders/return-images/" + f1, f2, "/api/orders/88/return-images/" + f1));
        assertEquals(List.of(
                "/api/orders/88/return-images/" + f1,
                "/api/orders/88/return-images/" + f2), normalized);

        assertThrows(IllegalArgumentException.class, () -> service.normalizeImageUrlsForOrder(
                88L, List.of(f1, f2, f3, f4, f5)));
        assertThrows(IllegalArgumentException.class, () -> service.normalizeImageUrlsForOrder(
                88L, List.of("https://evil.example.com/" + f1)));
        assertThrows(IllegalArgumentException.class, () -> service.normalizeImageUrlsForOrder(
                88L, List.of("../" + f1)));
    }

    @Test
    void loadReturnsStoredFileAndRejectsTraversalOrMissingFiles() throws Exception {
        RuntimeConfigService runtimeConfig = mock(RuntimeConfigService.class);
        ImageStorageService imageStorageService = mock(ImageStorageService.class);
        when(runtimeConfig.getString("return.image.upload-dir", "uploads/returns"))
                .thenReturn(tempDir.toString());

        String filename = UUID.randomUUID() + ".jpg";
        Files.write(tempDir.resolve(filename), new byte[]{(byte) 0xFF, (byte) 0xD8, (byte) 0xFF});

        ReturnImageService service = new ReturnImageService(runtimeConfig, imageStorageService);
        ReturnImageService.ReturnImageResource loaded = service.load(filename);
        assertNotNull(loaded);
        assertEquals("image/jpeg", loaded.getContentType());
        assertEquals(filename, loaded.getFilename());
        assertTrue(loaded.getResource().exists());

        assertTrue(service.isFilenameAttachedToOrder("[\"/api/orders/77/return-images/" + filename + "\"]", filename));
        assertFalse(service.isFilenameAttachedToOrder("[\"/api/orders/77/return-images/" + filename + "\"]", UUID.randomUUID() + ".jpg"));

        ResponseStatusException traversal = assertThrows(ResponseStatusException.class,
                () -> service.load("../" + filename));
        assertEquals(404, traversal.getRawStatusCode());

        ResponseStatusException missing = assertThrows(ResponseStatusException.class,
                () -> service.load(UUID.randomUUID() + ".png"));
        assertEquals(404, missing.getRawStatusCode());
    }
}
