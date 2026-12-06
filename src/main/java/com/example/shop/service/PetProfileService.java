package com.example.shop.service;

import com.example.shop.entity.PetProfile;
import com.example.shop.entity.Product;
import com.example.shop.module.user.PetProfileModule;
import com.example.shop.repository.PetProfileMapper;
import com.example.shop.repository.UserMapper;
import lombok.extern.slf4j.Slf4j;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

@Service
@RequiredArgsConstructor
@Slf4j
public class PetProfileService implements PetProfileModule {
    private static final Set<String> SUPPORTED_PET_TYPES = Set.of("DOG", "CAT", "SMALL_PET");
    private static final Set<String> SUPPORTED_SIZES = Set.of("SMALL", "MEDIUM", "LARGE");
    private static final java.math.BigDecimal DEFAULT_MAX_WEIGHT_KG = new java.math.BigDecimal("200");
    private static final Pattern CONTROL_TEXT_PATTERN = Pattern.compile("\\p{Cntrl}");
    private static final Pattern WHITESPACE_TEXT_PATTERN = Pattern.compile("\\s+");

    private final PetProfileMapper petProfileMapper;
    private final UserMapper userMapper;
    private final ProductService productService;
    private final RuntimeConfigService runtimeConfig;

    public List<PetProfile> findByUserId(Long userId) {
        if (userId == null || userId <= 0) {
            throw new IllegalArgumentException("User is required");
        }
        return petProfileMapper.findByUserId(userId, maxProfilesPerUser());
    }

    @Transactional(rollbackFor = Exception.class)
    public PetProfile save(Long userId, PetProfile request, Long id) {
        if (request == null) {
            throw new IllegalArgumentException("Pet profile is required");
        }
        if (userId == null || userId <= 0) {
            throw new IllegalArgumentException("User is required");
        }
        PetProfile pet = new PetProfile();
        pet.setId(id);
        pet.setUserId(userId);
        pet.setName(normalizeRequiredText(request.getName(), "Pet name", maxNameChars()));
        pet.setPetType(normalizePetType(request.getPetType()));
        pet.setBreed(normalizeOptionalText(request.getBreed(), "Breed", maxBreedChars()));
        pet.setBirthday(normalizeBirthday(request.getBirthday()));
        pet.setWeight(normalizeWeight(request.getWeight()));
        pet.setSize(normalizeSize(request.getSize()));
        LocalDateTime now = LocalDateTime.now();
        pet.setUpdatedAt(now);
        if (id == null) {
            lockOwnerForProfileCreate(userId);
            int maxProfiles = maxProfilesPerUser();
            if (petProfileMapper.countByUserId(userId) >= maxProfiles) {
                throw new IllegalStateException("Pet profile limit reached");
            }
            pet.setCreatedAt(now);
            petProfileMapper.insert(pet);
        } else if (petProfileMapper.update(pet) == 0) {
            throw new IllegalArgumentException("Pet profile not found");
        }
        productService.clearPersonalizedRecommendationCache(userId);
        return pet;
    }

    @Transactional(rollbackFor = Exception.class)
    public void delete(Long userId, Long id) {
        petProfileMapper.deleteByIdAndUserId(id, userId);
        productService.clearPersonalizedRecommendationCache(userId);
    }

    @Override
    @Transactional(rollbackFor = Exception.class, readOnly = true)
    public List<Product> findRecommendationsForPet(Long userId, Long petId, int limit) {
        if (userId == null || userId <= 0) {
            throw new IllegalArgumentException("User is required");
        }
        if (petId == null || petId <= 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Pet profile not found");
        }
        PetProfile target = findByUserId(userId).stream()
                .filter(p -> p != null && petId.equals(p.getId()))
                .findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Pet profile not found"));
        int safeLimit = Math.max(1, Math.min(limit, 24));
        List<String> keywords = new ArrayList<>();
        if ("CAT".equalsIgnoreCase(target.getPetType())) {
            keywords.add("cat");
        } else if ("SMALL_PET".equalsIgnoreCase(target.getPetType())) {
            keywords.add("small pet");
        } else {
            keywords.add("dog");
        }
        if (target.getBreed() != null && !target.getBreed().isBlank()) {
            keywords.add(target.getBreed().trim());
        }
        if (target.getSize() != null && !target.getSize().isBlank()) {
            keywords.add(target.getSize().trim().toLowerCase(Locale.ROOT));
        }
        String lifeStage = com.example.shop.dto.PetProfileResponse.resolveLifeStage(target.getBirthday());
        if ("JUNIOR".equals(lifeStage)) {
            keywords.add("CAT".equalsIgnoreCase(target.getPetType()) ? "kitten" : "DOG".equalsIgnoreCase(target.getPetType()) ? "puppy" : "junior");
            keywords.add("junior");
        } else if ("ADULT".equals(lifeStage)) {
            keywords.add("adult");
        } else if ("SENIOR".equals(lifeStage)) {
            keywords.add("senior");
        }
        List<Product> candidates = productService.findFinderCandidates(keywords, safeLimit);
        if (candidates != null && !candidates.isEmpty()) {
            return candidates;
        }
        List<Product> personalized = productService.findPersonalizedRecommendations(userId);
        if (personalized == null || personalized.isEmpty()) {
            return List.of();
        }
        return personalized.size() <= safeLimit ? personalized : personalized.subList(0, safeLimit);
    }

    private void lockOwnerForProfileCreate(Long userId) {
        if (userMapper.findByIdForUpdate(userId) == null) {
            throw new IllegalArgumentException("User is required");
        }
    }

    private String normalizePetType(String value) {
        String normalized = value == null ? "" : value.trim().toUpperCase(Locale.ROOT);
        return SUPPORTED_PET_TYPES.contains(normalized) ? normalized : "DOG";
    }

    private String normalizeSize(String value) {
        String normalized = value == null ? "" : value.trim().toUpperCase(Locale.ROOT);
        return SUPPORTED_SIZES.contains(normalized) ? normalized : null;
    }

    private String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private String normalizeRequiredText(String value, String field, int maxLength) {
        String normalized = normalizeOptionalText(value, field, maxLength);
        if (normalized == null) {
            throw new IllegalArgumentException(field + " is required");
        }
        return normalized;
    }

    private String normalizeOptionalText(String value, String field, int maxLength) {
        String normalized = trimToNull(value == null ? null : CONTROL_TEXT_PATTERN.matcher(value).replaceAll(" "));
        if (normalized == null) {
            return null;
        }
        normalized = WHITESPACE_TEXT_PATTERN.matcher(normalized).replaceAll(" ");
        if (normalized.length() > maxLength) {
            throw new IllegalArgumentException(field + " is too long");
        }
        return normalized;
    }

    private java.time.LocalDate normalizeBirthday(java.time.LocalDate birthday) {
        if (birthday == null) {
            return null;
        }
        java.time.LocalDate today = java.time.LocalDate.now();
        if (birthday.isAfter(today)) {
            throw new IllegalArgumentException("Pet birthday cannot be in the future");
        }
        int maxAgeYears = Math.max(1, Math.min(runtimeConfig.getInt("pet-profile.max-age-years", 40), 100));
        if (birthday.isBefore(today.minusYears(maxAgeYears))) {
            throw new IllegalArgumentException("Pet birthday is too old");
        }
        return birthday;
    }

    private java.math.BigDecimal normalizeWeight(java.math.BigDecimal weight) {
        if (weight == null) {
            return null;
        }
        if (weight.compareTo(java.math.BigDecimal.ZERO) <= 0) {
            throw new IllegalArgumentException("Pet weight must be positive");
        }
        java.math.BigDecimal maxWeight = runtimeConfig.getBigDecimal("pet-profile.max-weight-kg", DEFAULT_MAX_WEIGHT_KG);
        if (maxWeight == null || maxWeight.compareTo(java.math.BigDecimal.ZERO) <= 0) {
            maxWeight = DEFAULT_MAX_WEIGHT_KG;
        }
        if (weight.compareTo(maxWeight) > 0) {
            throw new IllegalArgumentException("Pet weight is too high");
        }
        return weight.setScale(2, java.math.RoundingMode.HALF_UP);
    }

    private int maxProfilesPerUser() {
        return Math.max(1, Math.min(runtimeConfig.getInt("pet-profile.max-per-user", 10), 50));
    }

    private int maxNameChars() {
        return Math.max(1, Math.min(runtimeConfig.getInt("pet-profile.name-max-chars", 60), 120));
    }

    private int maxBreedChars() {
        return Math.max(1, Math.min(runtimeConfig.getInt("pet-profile.breed-max-chars", 80), 160));
    }
}
