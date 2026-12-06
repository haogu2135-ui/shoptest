package com.example.shop.dto;

import lombok.Data;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.Period;

@Data
public class PetProfileResponse {
    private Long id;
    private String name;
    private String petType;
    private String breed;
    private LocalDate birthday;
    private BigDecimal weight;
    private String size;
    private String lifeStage;
    private Integer ageMonths;

    public static PetProfileResponse from(com.example.shop.entity.PetProfile pet) {
        PetProfileResponse dto = new PetProfileResponse();
        dto.setId(pet.getId());
        dto.setName(pet.getName());
        dto.setPetType(pet.getPetType());
        dto.setBreed(pet.getBreed());
        dto.setBirthday(pet.getBirthday());
        dto.setWeight(pet.getWeight());
        dto.setSize(pet.getSize());
        dto.setLifeStage(resolveLifeStage(pet.getBirthday()));
        dto.setAgeMonths(resolveAgeMonths(pet.getBirthday()));
        return dto;
    }

    public static String resolveLifeStage(LocalDate birthday) {
        if (birthday == null) {
            return null;
        }
        LocalDate today = LocalDate.now();
        if (birthday.isAfter(today)) {
            return null;
        }
        int years = Period.between(birthday, today).getYears();
        if (years < 1) {
            return "JUNIOR";
        }
        if (years < 7) {
            return "ADULT";
        }
        return "SENIOR";
    }

    public static Integer resolveAgeMonths(LocalDate birthday) {
        if (birthday == null) {
            return null;
        }
        LocalDate today = LocalDate.now();
        if (birthday.isAfter(today)) {
            return null;
        }
        Period period = Period.between(birthday, today);
        return Math.max(0, period.getYears() * 12 + period.getMonths());
    }
}
