package com.example.shop.service;

import com.example.shop.util.ReviewImageUrlCodec;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.core.io.Resource;
import org.springframework.core.io.UrlResource;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.net.MalformedURLException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

@Service
@RequiredArgsConstructor
@Slf4j
public class ReturnImageService {
    public static final int MAX_RETURN_IMAGES = 4;
    private static final String PUBLIC_UPLOAD_PATH = "/api/orders/return-images";
    private static final long DEFAULT_MAX_FILE_SIZE_BYTES = 5L * 1024L * 1024L;
    private static final int DEFAULT_MAX_IMAGE_WIDTH = 10000;
    private static final int DEFAULT_MAX_IMAGE_HEIGHT = 10000;
    private static final Pattern RETURN_IMAGE_FILENAME_PATTERN =
            Pattern.compile("[0-9a-f-]{36}\\.(jpg|png|gif)");
    private static final Set<String> SUPPORTED_IMAGE_CONTENT_TYPES = Set.of(
            "image/jpeg",
            "image/png",
            "image/gif"
    );
    private static final ImageStorageService.ImageUploadMessages RETURN_IMAGE_MESSAGES =
            new ImageStorageService.ImageUploadMessages(
                    "Choose a return evidence image to upload",
                    "Return evidence image must be 5 MB or smaller",
                    "Only JPG, PNG or GIF return evidence images are supported",
                    "Invalid return evidence image upload path",
                    "Could not save return evidence image",
                    "Sanitized return evidence image is too large",
                    "Could not read uploaded return evidence image",
                    "The uploaded file does not look like a valid return evidence image",
                    "Could not read uploaded return evidence image dimensions",
                    "Return evidence image dimensions must be %dx%d pixels or smaller",
                    "Could not process uploaded return evidence image");

    private final RuntimeConfigService runtimeConfig;
    private final ImageStorageService imageStorageService;

    public ImageStorageService.StoredImage upload(MultipartFile file) {
        ImageStorageService.StoredImage stored = imageStorageService.store(file, returnImageOptions());
        log.info("Stored return evidence image: filename={}, size={}", stored.getFilename(), stored.getFileSize());
        return stored;
    }

    public List<String> normalizeImageUrlsForOrder(Long orderId, List<String> rawUrls) {
        if (rawUrls == null || rawUrls.isEmpty()) {
            return List.of();
        }
        int limit = maxReturnImages();
        LinkedHashSet<String> normalized = new LinkedHashSet<>();
        for (String rawUrl : rawUrls) {
            if (rawUrl == null || rawUrl.trim().isEmpty()) {
                continue;
            }
            String filename = extractValidFilename(rawUrl);
            if (filename == null) {
                throw new IllegalArgumentException("Invalid return evidence image URL");
            }
            if (orderId != null && orderId > 0) {
                normalized.add("/api/orders/" + orderId + "/return-images/" + filename);
            } else {
                normalized.add(PUBLIC_UPLOAD_PATH + "/" + filename);
            }
            if (normalized.size() > limit) {
                throw new IllegalArgumentException("At most " + limit + " return evidence images are allowed");
            }
        }
        return new ArrayList<>(normalized);
    }

    public boolean isFilenameAttachedToOrder(String storedReturnImageUrlsJson, String filename) {
        String safeFilename = tryNormalizeFilename(filename);
        if (safeFilename == null || storedReturnImageUrlsJson == null || storedReturnImageUrlsJson.trim().isEmpty()) {
            return false;
        }
        List<String> urls = ReviewImageUrlCodec.parse(storedReturnImageUrlsJson);
        for (String url : urls) {
            String attachedFilename = extractValidFilename(url);
            if (safeFilename.equals(attachedFilename)) {
                return true;
            }
        }
        return false;
    }

    public ReturnImageResource load(String filename) {
        String safeFilename = normalizeFilenameOrNotFound(filename);
        Path uploadPath = Paths.get(uploadDir()).toAbsolutePath().normalize();
        Path target = uploadPath.resolve(safeFilename).normalize();
        if (!target.startsWith(uploadPath) || !Files.isRegularFile(target)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Return evidence image not found");
        }
        try {
            return new ReturnImageResource(new UrlResource(target.toUri()), contentTypeFor(safeFilename), safeFilename);
        } catch (MalformedURLException e) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Return evidence image not found", e);
        }
    }

    public String extractValidFilename(String rawUrlOrFilename) {
        if (rawUrlOrFilename == null) {
            return null;
        }
        String trimmed = rawUrlOrFilename.trim();
        if (trimmed.isEmpty() || trimmed.contains("..") || trimmed.contains("\\")
                || trimmed.contains("?") || trimmed.contains("#") || trimmed.contains("://")) {
            return null;
        }
        String candidate = trimmed;
        if (candidate.startsWith("/")) {
            int lastSlash = candidate.lastIndexOf('/');
            String prefix = candidate.substring(0, lastSlash);
            String leaf = candidate.substring(lastSlash + 1);
            if (!isAllowedReturnImagePrefix(prefix)) {
                return null;
            }
            candidate = leaf;
        } else if (candidate.contains("/")) {
            return null;
        }
        return tryNormalizeFilename(candidate);
    }

    private boolean isAllowedReturnImagePrefix(String prefix) {
        if ("/api/orders/return-images".equals(prefix) || "/orders/return-images".equals(prefix)) {
            return true;
        }
        return prefix.matches("^(/api)?/orders/\\d+/return-images$");
    }

    private ImageStorageService.ImageUploadOptions returnImageOptions() {
        return new ImageStorageService.ImageUploadOptions(
                uploadDir(),
                PUBLIC_UPLOAD_PATH,
                maxFileSizeBytes(),
                maxImageWidth(),
                maxImageHeight(),
                SUPPORTED_IMAGE_CONTENT_TYPES,
                RETURN_IMAGE_MESSAGES);
    }

    private String uploadDir() {
        return runtimeConfig == null
                ? "uploads/returns"
                : runtimeConfig.getString("order.return-image-upload-dir", "uploads/returns");
    }

    private long maxFileSizeBytes() {
        long configured = runtimeConfig == null
                ? DEFAULT_MAX_FILE_SIZE_BYTES
                : runtimeConfig.getLong("order.return-image-max-file-size-bytes", DEFAULT_MAX_FILE_SIZE_BYTES);
        return Math.max(1L, configured);
    }

    private int maxImageWidth() {
        int configured = runtimeConfig == null
                ? DEFAULT_MAX_IMAGE_WIDTH
                : runtimeConfig.getInt("order.return-image-max-width", DEFAULT_MAX_IMAGE_WIDTH);
        return Math.max(1, configured);
    }

    private int maxImageHeight() {
        int configured = runtimeConfig == null
                ? DEFAULT_MAX_IMAGE_HEIGHT
                : runtimeConfig.getInt("order.return-image-max-height", DEFAULT_MAX_IMAGE_HEIGHT);
        return Math.max(1, configured);
    }

    private int maxReturnImages() {
        int configured = runtimeConfig == null
                ? MAX_RETURN_IMAGES
                : runtimeConfig.getInt("order.return-image-max-count", MAX_RETURN_IMAGES);
        return Math.max(1, Math.min(configured, MAX_RETURN_IMAGES));
    }

    private String normalizeFilenameOrNotFound(String filename) {
        String normalized = tryNormalizeFilename(filename);
        if (normalized == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Return evidence image not found");
        }
        return normalized;
    }

    private String tryNormalizeFilename(String filename) {
        if (filename == null) {
            return null;
        }
        String trimmed = filename.trim();
        if (trimmed.length() != 40) {
            return null;
        }
        String lower = trimmed.toLowerCase(Locale.ROOT);
        return RETURN_IMAGE_FILENAME_PATTERN.matcher(lower).matches() ? lower : null;
    }

    private String contentTypeFor(String filename) {
        if (filename.endsWith(".jpg")) {
            return "image/jpeg";
        }
        if (filename.endsWith(".gif")) {
            return "image/gif";
        }
        return "image/png";
    }

    public static final class ReturnImageResource {
        private final Resource resource;
        private final String contentType;
        private final String filename;

        public ReturnImageResource(Resource resource, String contentType, String filename) {
            this.resource = resource;
            this.contentType = contentType;
            this.filename = filename;
        }

        public Resource getResource() {
            return resource;
        }

        public String getContentType() {
            return contentType;
        }

        public String getFilename() {
            return filename;
        }
    }
}
