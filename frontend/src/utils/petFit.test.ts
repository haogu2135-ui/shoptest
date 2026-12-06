import {
  assessProductForPet,
  classifyPetProductCategory,
  derivePetLifeStage,
  estimateConsumableSupply,
  extractProductPetSpecs,
  matchesPetCareScenario,
} from './petFit';

describe('petFit domain engine', () => {
  const catFood = {
    id: 7,
    name: 'NutriTail Grain-Free Salmon Cat Food 2kg',
    description: 'Complete dry cat food with salmon protein, taurine and balanced minerals for adult cats.',
    categoryId: 9,
    specifications: {
      'Pet Size': 'Cat',
      Weight: '2 kg',
      Flavor: 'Salmon',
      'Life Stage': 'Adult',
    },
  };

  const puppyTreats = {
    id: 8,
    name: 'CanineCore Puppy Training Treats',
    description: 'Soft bite-size chicken treats for puppy training.',
    categoryId: 8,
    specifications: {
      'Pet Size': 'Small, Medium',
      Weight: '300 g',
      Flavor: 'Chicken',
      Texture: 'Soft',
    },
  };

  const largeBed = {
    id: 4,
    name: 'CloudNap Orthopedic Calming Bed',
    description: 'Bolstered pet bed with orthopedic foam support.',
    categoryId: 4,
    specifications: {
      'Pet Size': 'Medium, Large',
      Material: 'Orthopedic foam, plush cover',
    },
  };

  it('derives life stages accurately from birthday', () => {
    const now = new Date('2026-12-06T00:00:00Z');
    expect(derivePetLifeStage('2026-06-01', null, now)).toBe('JUNIOR');
    expect(derivePetLifeStage('2023-05-01', null, now)).toBe('ADULT');
    expect(derivePetLifeStage('2018-01-01', null, now)).toBe('SENIOR');
    expect(derivePetLifeStage('2028-01-01', null, now)).toBeNull();
  });

  it('assesses species, life-stage, and size compatibility with explainable reasons and cautions', () => {
    const adultCat = {
      id: 1,
      name: 'Milo',
      petType: 'CAT' as const,
      birthday: '2023-01-10',
      weight: 4.5,
      size: 'SMALL' as const,
    };

    const fitFood = assessProductForPet(catFood, adultCat);
    expect(fitFood.status).toBe('great');
    expect(fitFood.fits).toBe(true);
    expect(fitFood.reasons).toContain('speciesMatch');
    expect(fitFood.reasons).toContain('lifeStageMatch');
    expect(fitFood.reasons).toContain('allergenFree');

    const mismatchTreats = assessProductForPet(puppyTreats, adultCat);
    expect(mismatchTreats.status).toBe('caution');
    expect(mismatchTreats.fits).toBe(false);
    expect(mismatchTreats.cautions).toContain('speciesMismatch');
    expect(mismatchTreats.cautions).toContain('lifeStageMismatch');

    const smallDog = { id: 2, name: 'Coco', petType: 'DOG' as const, size: 'SMALL' as const, weight: 4 };
    const sizeMismatchBed = assessProductForPet(largeBed, smallDog);
    expect(sizeMismatchBed.status).toBe('caution');
    expect(sizeMismatchBed.cautions).toContain('sizeMismatch');
  });

  it('estimates daily portion and supply days for consumables and filters', () => {
    const cat = { id: 1, name: 'Milo', petType: 'CAT' as const, birthday: '2023-01-10', weight: 4 };
    const supply = estimateConsumableSupply(catFood, cat, 1);
    expect(supply).not.toBeNull();
    expect(supply?.kind).toBe('food');
    expect(supply?.dailyGrams).toBe(56);
    expect(supply?.daysPerUnit).toBe(36);
    expect(supply?.recommendedIntervalWeeks).toBe(4);

    const fountain = {
      id: 2,
      name: 'HydraWhisk Quiet Cat Water Fountain',
      categoryId: 11,
      specifications: { Filter: 'Replace every 30 days' },
    };
    const filterSupply = estimateConsumableSupply(fountain, cat, 2);
    expect(filterSupply?.kind).toBe('filter');
    expect(filterSupply?.daysPerUnit).toBe(30);
    expect(filterSupply?.totalDays).toBe(60);
  });

  it('extracts pet spec highlights, categories, and care scenarios', () => {
    const specs = extractProductPetSpecs(catFood);
    expect(specs.speciesTags).toEqual(['CAT']);
    expect(specs.lifeStages).toEqual(['ADULT']);
    expect(specs.isGrainFree).toBe(true);
    expect(classifyPetProductCategory(catFood)).toBe('food');
    expect(matchesPetCareScenario(largeBed, 'senior_comfort')).toBe(true);
    expect(matchesPetCareScenario(puppyTreats, 'new_pet')).toBe(true);
  });
});
