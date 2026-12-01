package com.example.shop.service;

import com.example.shop.entity.PetGalleryPhoto;
import com.example.shop.repository.PetGalleryPhotoLikeRepository;
import com.example.shop.repository.PetGalleryPhotoRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.ArgumentCaptor;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class PetGalleryServiceTest {
    private PetGalleryPhotoRepository photoRepository;
    private RuntimeConfigService runtimeConfig;
    private PetGalleryService service;
    private PetGalleryPhotoLikeRepository likeRepository;

    @TempDir
    Path tempDir;

    @BeforeEach
    void setUp() {
        photoRepository = mock(PetGalleryPhotoRepository.class);
        runtimeConfig = mock(RuntimeConfigService.class);
        likeRepository = mock(PetGalleryPhotoLikeRepository.class);
        when(photoRepository.acquireUploadQuotaLock(anyString())).thenReturn(1L);
        when(runtimeConfig.getLong(eq("pet-gallery.max-file-size-bytes"), org.mockito.ArgumentMatchers.anyLong())).thenReturn(5242880L);
        when(runtimeConfig.getInt(eq("pet-gallery.max-image-width"), org.mockito.ArgumentMatchers.anyInt())).thenReturn(8000);
        when(runtimeConfig.getInt(eq("pet-gallery.max-image-height"), org.mockito.ArgumentMatchers.anyInt())).thenReturn(8000);
        when(runtimeConfig.getInt(eq("pet-gallery.max-photos-per-user"), org.mockito.ArgumentMatchers.anyInt())).thenReturn(3);
        when(runtimeConfig.getInt(eq("pet-gallery.max-photos-per-ip"), org.mockito.ArgumentMatchers.anyInt())).thenReturn(3);
        when(runtimeConfig.getString(eq("pet-gallery.upload-dir"), anyString())).thenReturn("target/test-pet-gallery");
        when(runtimeConfig.getString(eq("pet-gallery.public-path"), anyString())).thenReturn("/uploads/pet-gallery");
        service = new PetGalleryService(
                photoRepository,
                likeRepository,
                runtimeConfig,
                new LocalImageStorageService());
    }

    @Test
    void findPublicPhotosBoundsInvalidPageAndSize() {
        when(photoRepository.findByStatusOrderByLikeCountDescCreatedAtDescIdDesc(eq("ACTIVE"), org.mockito.ArgumentMatchers.any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(new PetGalleryPhoto())));

        service.findPublicPhotos(null, "203.0.113.10", -3, -50);

        ArgumentCaptor<Pageable> pageable = ArgumentCaptor.forClass(Pageable.class);
        verify(photoRepository).findByStatusOrderByLikeCountDescCreatedAtDescIdDesc(eq("ACTIVE"), pageable.capture());
        assertEquals(0, pageable.getValue().getPageNumber());
        assertEquals(24, pageable.getValue().getPageSize());
    }

    @Test
    void findPublicPhotosCapsLargePageSize() {
        when(photoRepository.findByStatusOrderByLikeCountDescCreatedAtDescIdDesc(eq("ACTIVE"), org.mockito.ArgumentMatchers.any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of()));

        service.findPublicPhotos(null, "203.0.113.10", 2, 500);

        ArgumentCaptor<Pageable> pageable = ArgumentCaptor.forClass(Pageable.class);
        verify(photoRepository).findByStatusOrderByLikeCountDescCreatedAtDescIdDesc(eq("ACTIVE"), pageable.capture());
        assertEquals(2, pageable.getValue().getPageNumber());
        assertEquals(50, pageable.getValue().getPageSize());
    }

    @Test
    void findPublicPhotosBatchLoadsViewerLikesForList() {
        PetGalleryPhoto first = publicSeedPhoto(31L);
        PetGalleryPhoto second = publicSeedPhoto(32L);
        when(photoRepository.findTopPublicPhotos(eq("ACTIVE"), org.mockito.ArgumentMatchers.any(Pageable.class)))
                .thenReturn(List.of(first, second));
        when(likeRepository.findPhotoIdsByViewerKeyAndPhotoIdIn(eq("user:7"), eq(List.of(31L, 32L))))
                .thenReturn(List.of(32L));

        List<PetGalleryPhoto> photos = service.findPublicPhotos(7L, "203.0.113.10");

        assertFalse(photos.get(0).getLikedByMe());
        assertTrue(photos.get(1).getLikedByMe());
        verify(likeRepository).findPhotoIdsByViewerKeyAndPhotoIdIn("user:7", List.of(31L, 32L));
        verify(likeRepository, never()).existsByPhotoIdAndViewerKey(anyLong(), anyString());
    }

    @Test
    void findPublicPhotosBatchLoadsViewerLikesForPage() {
        PetGalleryPhoto first = publicSeedPhoto(41L);
        PetGalleryPhoto second = publicSeedPhoto(42L);
        when(photoRepository.findByStatusOrderByLikeCountDescCreatedAtDescIdDesc(eq("ACTIVE"), org.mockito.ArgumentMatchers.any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(first, second)));
        when(likeRepository.findPhotoIdsByViewerKeyAndPhotoIdIn(eq("ip:203.0.113.10"), eq(List.of(41L, 42L))))
                .thenReturn(List.of(41L));

        org.springframework.data.domain.Page<PetGalleryPhoto> result =
                service.findPublicPhotos(null, "203.0.113.10", 0, 24);

        assertTrue(result.getContent().get(0).getLikedByMe());
        assertFalse(result.getContent().get(1).getLikedByMe());
        verify(likeRepository).findPhotoIdsByViewerKeyAndPhotoIdIn("ip:203.0.113.10", List.of(41L, 42L));
        verify(likeRepository, never()).existsByPhotoIdAndViewerKey(anyLong(), anyString());
    }

    @Test
    void findPublicPhotosHidesMissingLocalUploadsWithoutMutatingDatabase() {
        when(runtimeConfig.getString(eq("pet-gallery.upload-dir"), anyString())).thenReturn(tempDir.toString());
        PetGalleryPhoto missingUpload = new PetGalleryPhoto();
        missingUpload.setId(12L);
        missingUpload.setStatus("ACTIVE");
        missingUpload.setSource("USER_UPLOAD");
        missingUpload.setImageUrl("/uploads/pet-gallery/missing.webp");
        PetGalleryPhoto seedPhoto = new PetGalleryPhoto();
        seedPhoto.setId(13L);
        seedPhoto.setStatus("ACTIVE");
        seedPhoto.setSource("SEED");
        seedPhoto.setImageUrl("https://images.example.com/seed.jpg");
        when(photoRepository.findTopPublicPhotos(eq("ACTIVE"), org.mockito.ArgumentMatchers.any(Pageable.class)))
                .thenReturn(List.of(missingUpload, seedPhoto));

        List<PetGalleryPhoto> photos = service.findPublicPhotos(null, "203.0.113.10");

        assertEquals(List.of(seedPhoto), photos);
        assertEquals("ACTIVE", missingUpload.getStatus());
        ArgumentCaptor<Pageable> pageable = ArgumentCaptor.forClass(Pageable.class);
        verify(photoRepository).findTopPublicPhotos(eq("ACTIVE"), pageable.capture());
        assertEquals(0, pageable.getValue().getPageNumber());
        assertEquals(24, pageable.getValue().getPageSize());
        verify(photoRepository, never()).save(missingUpload);

        int cleaned = service.cleanupMissingLocalUploads();
        assertEquals(1, cleaned);
        assertEquals("DELETED", missingUpload.getStatus());
        verify(photoRepository).save(missingUpload);
    }

    @Test
    void deleteOwnUploadAndAdminDeleteDeferLocalFileDeletionUntilAfterCommit() throws Exception {
        when(runtimeConfig.getString(eq("pet-gallery.upload-dir"), anyString())).thenReturn(tempDir.toString());
        Path ownFile = Files.write(tempDir.resolve("own.png"), new byte[]{1, 2, 3});
        Path adminFile = Files.write(tempDir.resolve("admin.png"), new byte[]{4, 5, 6});

        PetGalleryPhoto ownPhoto = new PetGalleryPhoto();
        ownPhoto.setId(50L);
        ownPhoto.setUserId(7L);
        ownPhoto.setStatus("ACTIVE");
        ownPhoto.setSource("USER_UPLOAD");
        ownPhoto.setImageUrl("/uploads/pet-gallery/own.png");
        when(photoRepository.findById(50L)).thenReturn(Optional.of(ownPhoto));

        PetGalleryPhoto adminPhoto = new PetGalleryPhoto();
        adminPhoto.setId(51L);
        adminPhoto.setUserId(8L);
        adminPhoto.setStatus("ACTIVE");
        adminPhoto.setSource("USER_UPLOAD");
        adminPhoto.setImageUrl("/uploads/pet-gallery/admin.png");
        when(photoRepository.findById(51L)).thenReturn(Optional.of(adminPhoto));

        org.springframework.transaction.support.TransactionSynchronizationManager.initSynchronization();
        org.springframework.transaction.support.TransactionSynchronizationManager.setActualTransactionActive(true);
        try {
            service.deleteOwnUpload(50L, 7L);
            service.adminDeletePhoto(51L);

            assertTrue(Files.exists(ownFile), "Own upload file must not be deleted before DB commit");
            assertTrue(Files.exists(adminFile), "Admin deleted file must not be deleted before DB commit");

            for (org.springframework.transaction.support.TransactionSynchronization sync :
                    org.springframework.transaction.support.TransactionSynchronizationManager.getSynchronizations()) {
                sync.afterCommit();
            }

            assertFalse(Files.exists(ownFile), "Own upload file must be deleted after commit");
            assertFalse(Files.exists(adminFile), "Admin deleted file must be deleted after commit");
        } finally {
            org.springframework.transaction.support.TransactionSynchronizationManager.setActualTransactionActive(false);
            org.springframework.transaction.support.TransactionSynchronizationManager.clearSynchronization();
        }
    }

    @Test
    void uploadAcquiresIpAndUserLocksInCanonicalOrderAndReleasesBoth() {
        MockMultipartFile file = new MockMultipartFile(
                "file",
                "tiny.png",
                "image/png",
                pngHeader(8001, 100)
        );

        assertThrows(ResponseStatusException.class, () -> service.upload(7L, "mia", "203.0.113.10", file));

        org.mockito.InOrder inOrder = org.mockito.Mockito.inOrder(photoRepository);
        inOrder.verify(photoRepository).acquireUploadQuotaLock("shop_pet_gallery_upload:ip:203.0.113.10");
        inOrder.verify(photoRepository).acquireUploadQuotaLock("shop_pet_gallery_upload:user:7");
        inOrder.verify(photoRepository).releaseUploadQuotaLock("shop_pet_gallery_upload:user:7");
        inOrder.verify(photoRepository).releaseUploadQuotaLock("shop_pet_gallery_upload:ip:203.0.113.10");
    }

    @Test
    void findPublicPhotosKeepsExistingLocalUploads() throws Exception {
        when(runtimeConfig.getString(eq("pet-gallery.upload-dir"), anyString())).thenReturn(tempDir.toString());
        Files.write(tempDir.resolve("existing.webp"), new byte[]{1, 2, 3});
        PetGalleryPhoto upload = new PetGalleryPhoto();
        upload.setId(14L);
        upload.setStatus("ACTIVE");
        upload.setSource("USER_UPLOAD");
        upload.setImageUrl("/uploads/pet-gallery/existing.webp");
        when(photoRepository.findTopPublicPhotos(eq("ACTIVE"), org.mockito.ArgumentMatchers.any(Pageable.class)))
                .thenReturn(List.of(upload));

        List<PetGalleryPhoto> photos = service.findPublicPhotos(null, "203.0.113.10");

        assertEquals(List.of(upload), photos);
        verify(photoRepository).findTopPublicPhotos(eq("ACTIVE"), org.mockito.ArgumentMatchers.any(Pageable.class));
        verify(photoRepository, never()).save(upload);
    }

    @Test
    void ensureSeedPhotosBatchLoadsExistingImageUrls() {
        when(photoRepository.findImageUrlsByImageUrlIn(anyList()))
                .thenReturn(List.of("https://images.unsplash.com/photo-1537151672256-6caf2e9f8c95?auto=format&fit=crop&w=700&q=80"));

        service.ensureSeedPhotos(99L);

        verify(photoRepository).findImageUrlsByImageUrlIn(anyList());
        verify(photoRepository, times(5)).save(org.mockito.ArgumentMatchers.any(PetGalleryPhoto.class));
        verify(photoRepository, never()).existsByImageUrl(anyString());
    }

    @Test
    void findForAdminBoundsPageSizeAndAppliesFilters() {
        when(photoRepository.searchAdminPhotos(eq("DELETED"), eq("SEED"), eq("%mittens%"), org.mockito.ArgumentMatchers.any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of()));

        service.findForAdmin("deleted", "seed", "Mittens", -2, 500);

        ArgumentCaptor<Pageable> pageable = ArgumentCaptor.forClass(Pageable.class);
        verify(photoRepository).searchAdminPhotos(eq("DELETED"), eq("SEED"), eq("%mittens%"), pageable.capture());
        assertEquals(0, pageable.getValue().getPageNumber());
        assertEquals(100, pageable.getValue().getPageSize());
    }

    @Test
    void findForAdminTreatsSearchWildcardsAsLiteralCharacters() {
        String escapedKeyword = "%100!%!_!!promo%";
        when(photoRepository.searchAdminPhotos(
                eq("DELETED"), eq("SEED"), eq(escapedKeyword), org.mockito.ArgumentMatchers.any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of()));

        service.findForAdmin("deleted", "seed", "100%_!promo", 0, 20);

        verify(photoRepository).searchAdminPhotos(
                eq("DELETED"), eq("SEED"), eq(escapedKeyword), org.mockito.ArgumentMatchers.any(Pageable.class));
    }

    @Test
    void summarizeForAdminUsesOneBoundedFilteredAggregateQuery() {
        when(photoRepository.summarizeAdminMetrics(
                eq("ACTIVE"),
                eq("USER_UPLOAD"),
                eq("%203.0.113.10%"),
                eq("USER_UPLOAD"),
                eq("SEED"),
                org.mockito.ArgumentMatchers.any(LocalDateTime.class),
                eq(5L * 1024 * 1024)))
                .thenReturn(List.<Object[]>of(new Object[] {9L, 8L, 0L, 3L, 1L}));

        java.util.Map<String, Long> summary = service.summarizeForAdmin("ACTIVE", "USER_UPLOAD", "203.0.113.10");

        assertEquals(9L, summary.get("visiblePhotos"));
        assertEquals(8L, summary.get("userUploads"));
        assertEquals(0L, summary.get("seedPhotos"));
        assertEquals(3L, summary.get("recentUploads"));
        assertEquals(1L, summary.get("largeFiles"));
        verify(photoRepository).summarizeAdminMetrics(
                eq("ACTIVE"),
                eq("USER_UPLOAD"),
                eq("%203.0.113.10%"),
                eq("USER_UPLOAD"),
                eq("SEED"),
                org.mockito.ArgumentMatchers.any(LocalDateTime.class),
                eq(5L * 1024 * 1024));
    }

    @Test
    void likePersistsCountOnlyWhenAtomicLikeInsertSucceeds() throws Exception {
        PetGalleryPhoto photo = new PetGalleryPhoto();
        photo.setId(21L);
        photo.setStatus("ACTIVE");
        photo.setLikeCount(2);
        when(photoRepository.findByIdForLikeUpdate(21L)).thenReturn(Optional.of(photo));
        when(likeRepository.insertIfAbsentByPhotoIdAndViewerKey(21L, 7L, "203.0.113.10", "user:7")).thenReturn(1);
        when(likeRepository.existsByPhotoIdAndViewerKey(21L, "user:7")).thenReturn(true);
        when(photoRepository.saveAndFlush(photo)).thenReturn(photo);

        PetGalleryPhoto result = service.like(21L, 7L, "203.0.113.10");

        assertEquals(3, result.getLikeCount());
        assertTrue(result.getLikedByMe());
        verify(photoRepository).findByIdForLikeUpdate(21L);
        verify(likeRepository).insertIfAbsentByPhotoIdAndViewerKey(21L, 7L, "203.0.113.10", "user:7");
        verify(photoRepository).saveAndFlush(photo);

        String serviceSource = Files.readString(Path.of("src/main/java/com/example/shop/service/PetGalleryService.java"));
        String repositorySource = Files.readString(Path.of("src/main/java/com/example/shop/repository/PetGalleryPhotoRepository.java"));
        String likeRepositorySource = Files.readString(Path.of("src/main/java/com/example/shop/repository/PetGalleryPhotoLikeRepository.java"));
        assertTrue(serviceSource.contains("findByIdForLikeUpdate(photoId)"));
        assertTrue(serviceSource.contains("insertIfAbsentByPhotoIdAndViewerKey"));
        assertFalse(serviceSource.contains("likeRepository.save(like)"));
        assertFalse(serviceSource.contains("incrementLikeCount"));
        assertTrue(repositorySource.contains("@Lock(LockModeType.PESSIMISTIC_WRITE)"));
        assertFalse(repositorySource.contains("incrementLikeCount"));
        assertTrue(likeRepositorySource.contains("where not exists"));
    }

    @Test
    void likeTreatsDuplicateAtomicInsertAsIdempotentWithoutChangingCount() {
        PetGalleryPhoto photo = new PetGalleryPhoto();
        photo.setId(21L);
        photo.setStatus("ACTIVE");
        photo.setLikeCount(2);
        when(photoRepository.findByIdForLikeUpdate(21L)).thenReturn(Optional.of(photo));
        when(likeRepository.insertIfAbsentByPhotoIdAndViewerKey(21L, 7L, "203.0.113.10", "user:7")).thenReturn(0);
        when(likeRepository.existsByPhotoIdAndViewerKey(21L, "user:7")).thenReturn(true);

        PetGalleryPhoto result = service.like(21L, 7L, "203.0.113.10");

        assertEquals(2, result.getLikeCount());
        assertTrue(result.getLikedByMe());
        verify(photoRepository, never()).saveAndFlush(photo);
    }

    @Test
    void likeBoundsAnonymousIpAddressToPersistedColumnLength() {
        PetGalleryPhoto photo = new PetGalleryPhoto();
        photo.setId(21L);
        photo.setStatus("ACTIVE");
        photo.setLikeCount(2);
        String longIpLikeValue = "2001:db8:" + "a".repeat(80);
        String normalizedIpAddress = longIpLikeValue.substring(0, 45);
        String viewerKey = "ip:" + normalizedIpAddress;
        when(photoRepository.findByIdForLikeUpdate(21L)).thenReturn(Optional.of(photo));
        when(likeRepository.insertIfAbsentByPhotoIdAndViewerKey(21L, null, normalizedIpAddress, viewerKey)).thenReturn(0);
        when(likeRepository.existsByPhotoIdAndViewerKey(21L, viewerKey)).thenReturn(true);

        PetGalleryPhoto result = service.like(21L, null, longIpLikeValue);

        assertTrue(result.getLikedByMe());
        verify(likeRepository).insertIfAbsentByPhotoIdAndViewerKey(21L, null, normalizedIpAddress, viewerKey);
    }

    @Test
    void uploadRejectsOversizedImageDimensionsBeforeWritingMetadata() {
        MockMultipartFile file = new MockMultipartFile(
                "file",
                "huge.png",
                "image/png",
                pngHeader(8001, 100)
        );

        assertThrows(ResponseStatusException.class, () -> service.upload(7L, "mia", "203.0.113.10", file));

        verify(photoRepository, never()).saveAndFlush(org.mockito.ArgumentMatchers.any(PetGalleryPhoto.class));
    }

    @Test
    void uploadRejectsImageWhenDimensionsCannotBeRead() {
        MockMultipartFile file = new MockMultipartFile(
                "file",
                "tiny.png",
                "image/png",
                new byte[]{(byte) 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a}
        );

        assertThrows(ResponseStatusException.class, () -> service.upload(7L, "mia", "203.0.113.10", file));

        verify(photoRepository, never()).saveAndFlush(org.mockito.ArgumentMatchers.any(PetGalleryPhoto.class));
    }

    @Test
    void uploadRejectsWhenQuotaLockCannotBeAcquired() {
        MockMultipartFile file = new MockMultipartFile(
                "file",
                "tiny.png",
                "image/png",
                new byte[]{(byte) 0x89, 0x50, 0x4e, 0x47}
        );
        when(photoRepository.acquireUploadQuotaLock(anyString())).thenReturn(0L);

        assertThrows(ResponseStatusException.class, () -> service.upload(7L, "mia", "203.0.113.10", file));

        verify(photoRepository, never()).countUploadsByUserIdAndIpAddressAndStatus(
                org.mockito.ArgumentMatchers.any(), anyString(), anyString(), anyString());
        verify(photoRepository, never()).saveAndFlush(org.mockito.ArgumentMatchers.any(PetGalleryPhoto.class));
        verify(photoRepository, never()).releaseUploadQuotaLock(anyString());
    }

    private byte[] pngHeader(int width, int height) {
        byte[] bytes = new byte[33];
        bytes[0] = (byte) 0x89;
        bytes[1] = 0x50;
        bytes[2] = 0x4e;
        bytes[3] = 0x47;
        bytes[4] = 0x0d;
        bytes[5] = 0x0a;
        bytes[6] = 0x1a;
        bytes[7] = 0x0a;
        writeIntBigEndian(bytes, 16, width);
        writeIntBigEndian(bytes, 20, height);
        return bytes;
    }

    private PetGalleryPhoto publicSeedPhoto(Long id) {
        PetGalleryPhoto photo = new PetGalleryPhoto();
        photo.setId(id);
        photo.setStatus("ACTIVE");
        photo.setSource("SEED");
        photo.setImageUrl("https://images.example.com/seed-" + id + ".jpg");
        return photo;
    }

    private void writeIntBigEndian(byte[] bytes, int offset, int value) {
        bytes[offset] = (byte) ((value >>> 24) & 0xff);
        bytes[offset + 1] = (byte) ((value >>> 16) & 0xff);
        bytes[offset + 2] = (byte) ((value >>> 8) & 0xff);
        bytes[offset + 3] = (byte) (value & 0xff);
    }
}
