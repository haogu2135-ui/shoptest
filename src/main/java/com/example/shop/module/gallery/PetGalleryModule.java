package com.example.shop.module.gallery;

import com.example.shop.dto.PetGalleryQuota;
import com.example.shop.entity.PetGalleryPhoto;
import org.springframework.data.domain.Page;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;

/** Customer pet-gallery boundary for public browsing and user uploads. */
public interface PetGalleryModule {
    List<PetGalleryPhoto> findPublicPhotos(Long viewerId, String ipAddress);

    Page<PetGalleryPhoto> findPublicPhotos(Long viewerId, String ipAddress, int page, int size);

    default List<PetGalleryPhoto> findOwnPhotos(Long userId, String ipAddress) {
        return List.of();
    }

    default Page<PetGalleryPhoto> findOwnPhotos(Long userId, String ipAddress, int page, int size) {
        return Page.empty();
    }

    PetGalleryQuota getQuota(Long userId, String ipAddress);

    PetGalleryPhoto upload(Long userId, String username, String ipAddress, MultipartFile file);

    PetGalleryPhoto like(Long photoId, Long userId, String ipAddress);

    void deleteOwnUpload(Long photoId, Long userId);

    default PetGalleryPhoto adminUpdatePhotoStatus(Long photoId, String status) {
        throw new UnsupportedOperationException("Pet gallery status update is not supported");
    }
}
