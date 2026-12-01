package com.example.shop.service;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.web.server.ResponseStatusException;

import javax.imageio.ImageReader;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class LocalImageStorageServiceTest {
    private static final Path SOURCE = Path.of("src/main/java/com/example/shop/service/LocalImageStorageService.java");

    @Test
    void localImageStorageKeepsUploadValidationAndSanitizationContract() throws Exception {
        String source = Files.readString(SOURCE, StandardCharsets.UTF_8);

        assertTrue(source.contains("implements ImageStorageService"));
        assertTrue(source.contains("validateFile(file, options);"));
        assertTrue(source.contains("file == null || file.isEmpty()"));
        assertTrue(source.contains("file.getSize() > options.getMaxFileSizeBytes()"));
        assertTrue(source.contains("!options.getAllowedContentTypes().contains(contentType)"));
        assertTrue(source.contains("validateImageSignature(file, contentType, options);"));
        assertTrue(source.contains("validateImageDimensions(file, contentType, options);"));
        assertTrue(source.contains("BufferedImage image = ImageIO.read(inputStream);")
                || source.contains("ImageIO.createImageInputStream(inputStream)"));
        assertTrue(source.contains("byte[] bytes = encodeImage(decoded, outputContentType, outputFormat, options);"));
        assertTrue(source.contains("if (bytes.length > options.getMaxFileSizeBytes())"));
    }

    @Test
    void localImageStorageKeepsPathAndOutputSafetyContract() throws Exception {
        String source = Files.readString(SOURCE, StandardCharsets.UTF_8);

        assertTrue(source.contains("Paths.get(options.getUploadDir()).toAbsolutePath().normalize()"));
        assertTrue(source.contains("Path target = uploadPath.resolve(filename).normalize();"));
        assertTrue(source.contains("if (!target.startsWith(uploadPath))"));
        assertTrue(source.contains("Files.createDirectories(uploadPath);"));
        assertTrue(source.contains("Files.write(target, sanitizedImage.bytes);"));
        assertTrue(source.contains("String publicUrl = publicPath.replaceAll(\"/$\", \"\") + \"/\" + filename;"));
        assertTrue(source.contains("return new StoredImage(publicUrl, sanitizedImage.contentType, sanitizedImage.bytes.length, filename, target);"));
    }

    @Test
    void rejectsNegativePngDimensionsBeforeDecoding() {
        LocalImageStorageService service = new LocalImageStorageService();
        MockMultipartFile file = new MockMultipartFile(
                "file",
                "forged.png",
                "image/png",
                pngHeader(Integer.MIN_VALUE, 100));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.store(file, testOptions(10_000, 10_000)));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatus());
    }

    @Test
    void rejectsPixelBombExceedingTotalPixelCapBeforeDecoding() {
        LocalImageStorageService service = new LocalImageStorageService();
        MockMultipartFile file = new MockMultipartFile(
                "file",
                "bomb.png",
                "image/png",
                pngHeader(8_000, 8_000));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.store(file, testOptions(10_000, 10_000)));

        assertEquals(HttpStatus.PAYLOAD_TOO_LARGE, ex.getStatus());
    }

    @Test
    void validatesImageReaderDimensionsBeforeCallingRead() throws Exception {
        LocalImageStorageService service = new LocalImageStorageService();
        ImageReader reader = mock(ImageReader.class);
        when(reader.getWidth(0)).thenReturn(6_000);
        when(reader.getHeight(0)).thenReturn(6_000);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.validateReaderDimensions(reader, testOptions(10_000, 10_000)));

        assertEquals(HttpStatus.PAYLOAD_TOO_LARGE, ex.getStatus());
        verify(reader, never()).read(0);

        String source = Files.readString(SOURCE, StandardCharsets.UTF_8);
        int guardIndex = source.indexOf("validateReaderDimensions(reader, options);");
        int readIndex = source.indexOf("image = reader.read(0);");
        assertTrue(guardIndex > 0 && readIndex > guardIndex,
                "ImageReader dimensions must be validated before reader.read(0)");
    }

    @Test
    void rejectsNonPositiveImageReaderDimensions() throws Exception {
        LocalImageStorageService service = new LocalImageStorageService();
        ImageReader reader = mock(ImageReader.class);
        when(reader.getWidth(0)).thenReturn(0);
        when(reader.getHeight(0)).thenReturn(100);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.validateReaderDimensions(reader, testOptions(10_000, 10_000)));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatus());
    }

    private static byte[] pngHeader(int width, int height) {
        ByteBuffer buffer = ByteBuffer.allocate(33);
        buffer.put(new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A});
        buffer.putInt(13);
        buffer.put(new byte[]{'I', 'H', 'D', 'R'});
        buffer.putInt(width);
        buffer.putInt(height);
        buffer.put(new byte[]{8, 6, 0, 0, 0});
        buffer.putInt(0);
        return buffer.array();
    }

    private static ImageStorageService.ImageUploadOptions testOptions(int maxWidth, int maxHeight) {
        ImageStorageService.ImageUploadMessages messages = new ImageStorageService.ImageUploadMessages(
                "empty",
                "too-large",
                "unsupported",
                "invalid-path",
                "save-failed",
                "sanitized-too-large",
                "read-failed",
                "invalid-signature",
                "dimensions-unavailable",
                "dimensions exceed %dx%d",
                "process-failed");
        return new ImageStorageService.ImageUploadOptions(
                "/tmp/shoptest-image-upload-test",
                "/uploads",
                5 * 1024 * 1024L,
                maxWidth,
                maxHeight,
                Set.of("image/png", "image/jpeg"),
                messages);
    }
}
