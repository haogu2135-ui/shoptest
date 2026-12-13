import type { PetProfile, ProductPublic as Product } from '../types';
import { estimatePetSize, type RecommendedPetSize } from './conversionConfig';

export type PetSpeciesCode = 'DOG' | 'CAT' | 'SMALL_PET';
export type PetLifeStage = 'JUNIOR' | 'ADULT' | 'SENIOR';
export type PetProductCategoryKind =
  | 'food'
  | 'treats'
  | 'hydration'
  | 'feeding_tech'
  | 'walking'
  | 'sleep'
  | 'grooming'
  | 'toys'
  | 'general';

export type PetFitStatus = 'great' | 'good' | 'caution' | 'neutral';

export type PetFitReasonCode =
  | 'speciesMatch'
  | 'speciesMismatch'
  | 'lifeStageMatch'
  | 'lifeStageMismatch'
  | 'sizeMatch'
  | 'sizeMismatch'
  | 'breedMatch'
  | 'sensitiveSkinMatch'
  | 'allergenFree';

export type PetCareScenarioKey =
  | 'new_pet'
  | 'sensitive_skin'
  | 'dental_play'
  | 'quiet_hydration'
  | 'senior_comfort';

export type PetSpecHighlights = {
  speciesTags: PetSpeciesCode[];
  lifeStages: PetLifeStage[];
  flavor?: string;
  formula?: string;
  coatType?: string;
  petSize?: string;
  material?: string;
  care?: string;
  allergens?: string;
  protein?: string;
  filterCadenceDays?: number;
  weightGrams?: number;
  volumeMl?: number;
  isGrainFree: boolean;
  isSensitiveSafe: boolean;
};

export type PetFitAssessment = {
  status: PetFitStatus;
  fits: boolean;
  scoreDelta: number;
  reasons: PetFitReasonCode[];
  cautions: PetFitReasonCode[];
  petLifeStage: PetLifeStage | null;
  recommendedSize: RecommendedPetSize | null;
};

export type PetConsumableSupplyEstimate = {
  kind: 'food' | 'treats' | 'filter' | 'shampoo';
  daysPerUnit: number;
  totalDays: number;
  dailyGrams?: number;
  recommendedIntervalWeeks: 2 | 4 | 8;
  recommendedQtyForTwoMonths: number;
};

export type PetProfileLike = Partial<PetProfile> & {
  species?: string;
  lifeStage?: string | null;
};

const SPECIES_PATTERNS: Array<{ code: PetSpeciesCode; pattern: RegExp }> = [
  { code: 'DOG', pattern: /\b(dog|dogs|puppy|puppies|canine|hound|perro|perros|cachorro|cachorros)\b|狗|犬|幼犬|汪/i },
  { code: 'CAT', pattern: /\b(cat|cats|kitten|kittens|feline|litter|scratcher|gato|gatos|gatito|gatitos)\b|猫|幼猫|喵/i },
  { code: 'SMALL_PET', pattern: /\b(small\s+pet|small\s+animal|hamster|rabbit|bunny|guinea|ferret|chinchilla|conejo|roedor)\b|小宠|仓鼠|兔|龙猫|豚鼠/i },
];

const LIFE_STAGE_PATTERNS: Array<{ stage: PetLifeStage; pattern: RegExp }> = [
  { stage: 'JUNIOR', pattern: /\b(puppy|puppies|kitten|kittens|junior|starter|cachorro|gatito)\b|幼犬|幼猫|奶糕|入门/i },
  { stage: 'SENIOR', pattern: /\b(senior|aging|older|orthopedic|joint|mobility|adulto mayor|mayor)\b|老年|高龄|护关节|骨科/i },
  { stage: 'ADULT', pattern: /\b(adult|adulto|daily|everyday)\b|成犬|成猫|成年/i },
];

const SIZE_BUCKET_PATTERNS: Array<{ bucket: 'SMALL' | 'MEDIUM' | 'LARGE'; pattern: RegExp }> = [
  { bucket: 'SMALL', pattern: /\b(xs|x-small|small|mini|toy|chico|peque[ñn]o)\b|小型|小号/i },
  { bucket: 'MEDIUM', pattern: /\b(medium|mediano)\b|中型|中号/i },
  { bucket: 'LARGE', pattern: /\b(large|xl|x-large|jumbo|grande)\b|大型|大号|超大/i },
];

const GRAIN_FREE_PATTERN = /\b(grain[\s-]?free|sin granos|no grain|hypoallergenic)\b|无谷|低敏/i;
const SENSITIVE_PATTERN = /\b(sensitive|oatmeal|aloe|gentle|soothing|hypoallergenic|piel sensible)\b|敏感|燕麦|芦荟|温和|舒缓/i;

const readSpecCI = (specs: Record<string, string> | undefined, targetKey: string): string | undefined => {
  if (!specs) return undefined;
  const needle = targetKey.toLowerCase();
  for (const [key, val] of Object.entries(specs)) {
    if (key.trim().toLowerCase() === needle && String(val || '').trim()) {
      return String(val).trim();
    }
  }
  return undefined;
};

const buildSearchableText = (product: Partial<Product> & { categoryName?: string }): string => {
  const specs = product.specifications
    ? Object.entries(product.specifications)
      .filter(([key]) => !key.startsWith('i18n.') && !key.startsWith('bundle.'))
      .map(([, val]) => String(val || ''))
    : [];
  return [product.name, product.description, product.brand, product.tag, product.categoryName, ...specs]
    .filter(Boolean)
    .join(' ');
};

const parseMassGrams = (raw?: string): number | undefined => {
  if (!raw) return undefined;
  const kgMatch = raw.match(/(\d+(?:\.\d+)?)\s*kg\b/i);
  if (kgMatch) return Math.round(Number(kgMatch[1]) * 1000);
  const gMatch = raw.match(/(\d+(?:\.\d+)?)\s*(?:g|gr|grams?)\b/i);
  if (gMatch) return Math.round(Number(gMatch[1]));
  return undefined;
};

const parseVolumeMl = (raw?: string): number | undefined => {
  if (!raw) return undefined;
  const lMatch = raw.match(/(\d+(?:\.\d+)?)\s*l\b/i);
  if (lMatch) return Math.round(Number(lMatch[1]) * 1000);
  const mlMatch = raw.match(/(\d+(?:\.\d+)?)\s*ml\b/i);
  if (mlMatch) return Math.round(Number(mlMatch[1]));
  return undefined;
};

const parseDaysValue = (raw?: string): number | undefined => {
  if (!raw) return undefined;
  const match = raw.match(/(\d+)\s*(?:day|days|d[ií]as|天)/i);
  if (match) return Math.max(1, Number(match[1]));
  const weekMatch = raw.match(/(\d+)\s*(?:week|weeks|semanas|周)/i);
  if (weekMatch) return Math.max(7, Number(weekMatch[1]) * 7);
  return undefined;
};

export const normalizePetSpecies = (pet?: PetProfileLike | null): PetSpeciesCode | null => {
  const raw = String(pet?.petType || pet?.species || '').trim().toUpperCase();
  if (raw === 'DOG' || raw === 'CAT' || raw === 'SMALL_PET') return raw;
  return null;
};

export const derivePetAgeMonths = (birthday?: string | null, now = new Date()): number | null => {
  const raw = String(birthday || '').trim();
  if (!raw) return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime()) || parsed.getTime() > now.getTime()) return null;
  const months = (now.getFullYear() - parsed.getFullYear()) * 12 + (now.getMonth() - parsed.getMonth());
  return Math.max(0, months - (now.getDate() < parsed.getDate() ? 1 : 0));
};

export const derivePetLifeStage = (
  birthday?: string | null,
  explicitLifeStage?: string | null,
  now = new Date(),
): PetLifeStage | null => {
  const normalizedExplicit = String(explicitLifeStage || '').trim().toUpperCase();
  if (normalizedExplicit === 'JUNIOR' || normalizedExplicit === 'ADULT' || normalizedExplicit === 'SENIOR') {
    return normalizedExplicit;
  }
  const months = derivePetAgeMonths(birthday, now);
  if (months === null) return null;
  if (months < 12) return 'JUNIOR';
  if (months < 84) return 'ADULT';
  return 'SENIOR';
};

export const extractProductPetSpecs = (product: Partial<Product> & { categoryName?: string }): PetSpecHighlights => {
  const specs = product.specifications;
  const text = buildSearchableText(product);
  const speciesTags = SPECIES_PATTERNS
    .filter(({ pattern }) => pattern.test(text))
    .map(({ code }) => code);

  const explicitLifeStage = readSpecCI(specs, 'Life Stage');
  const lifeStageHaystack = `${explicitLifeStage || ''} ${product.name || ''} ${product.description || ''}`;
  const lifeStages = LIFE_STAGE_PATTERNS
    .filter(({ pattern }) => pattern.test(lifeStageHaystack))
    .map(({ stage }) => stage);

  const weightSpec = readSpecCI(specs, 'Weight') || product.name;
  const volumeSpec = readSpecCI(specs, 'Volume') || readSpecCI(specs, 'Capacity');
  const filterSpec = readSpecCI(specs, 'Filter') || readSpecCI(specs, 'Replenishment');

  return {
    speciesTags,
    lifeStages,
    flavor: readSpecCI(specs, 'Flavor'),
    formula: readSpecCI(specs, 'Formula') || readSpecCI(specs, 'Main Ingredient'),
    coatType: readSpecCI(specs, 'Coat Type'),
    petSize: readSpecCI(specs, 'Pet Size'),
    material: readSpecCI(specs, 'Material'),
    care: readSpecCI(specs, 'Care'),
    allergens: readSpecCI(specs, 'Allergens'),
    protein: readSpecCI(specs, 'Protein'),
    filterCadenceDays: parseDaysValue(filterSpec),
    weightGrams: parseMassGrams(weightSpec),
    volumeMl: parseVolumeMl(volumeSpec),
    isGrainFree: GRAIN_FREE_PATTERN.test(text),
    isSensitiveSafe: SENSITIVE_PATTERN.test(text),
  };
};

export const classifyPetProductCategory = (
  product: Partial<Product> & { categoryName?: string },
): PetProductCategoryKind => {
  const catId = Number(product.categoryId || 0);
  const text = buildSearchableText(product).toLowerCase();
  if (/\b(treat|treats|snack|chew treat|premio|premios|biscuit)\b|零食|训练奖励/.test(text)) return 'treats';
  if (catId === 8 || catId === 9 || catId === 2 || /\b(kibble|dry food|wet food|cat food|dog food|alimento)\b|主粮|猫粮|狗粮/.test(text)) return 'food';
  if (catId === 11 || /\b(fountain|waterer|hydration|fuente|bebedero)\b|饮水机/.test(text)) return 'hydration';
  if (catId === 10 || /\b(feeder|automatic feeder|comedero)\b|喂食器/.test(text)) return 'feeding_tech';
  if (catId === 13 || catId === 7 || /\b(harness|leash|collar|carrier|correa|arn[eé]s)\b|牵引|胸背|项圈/.test(text)) return 'walking';
  if (catId === 4 || /\b(bed|mat|blanket|orthopedic|calming|cama|colch[oó]n)\b|窝|床|垫/.test(text)) return 'sleep';
  if (catId === 6 || /\b(shampoo|brush|groom|litter|comb|champ[uú])\b|洗护|沐浴|梳|猫砂/.test(text)) return 'grooming';
  if (catId === 12 || catId === 5 || /\b(toy|chew|puzzle|teaser|juguete)\b|玩具|磨牙/.test(text)) return 'toys';
  return 'general';
};

const resolvePetSizeBucket = (pet: PetProfileLike, recommendedSize: RecommendedPetSize | null): 'SMALL' | 'MEDIUM' | 'LARGE' | null => {
  const rawSize = String(pet.size || '').trim().toUpperCase();
  if (rawSize === 'SMALL' || rawSize === 'MEDIUM' || rawSize === 'LARGE') return rawSize;
  if (recommendedSize === 'XS' || recommendedSize === 'S') return 'SMALL';
  if (recommendedSize === 'M') return 'MEDIUM';
  if (recommendedSize === 'L' || recommendedSize === 'XL') return 'LARGE';
  return null;
};

export const assessProductForPet = (
  product: Partial<Product> & { categoryName?: string },
  pet?: PetProfileLike | null,
): PetFitAssessment => {
  const petName = String(pet?.name || '').trim();
  const petSpecies = normalizePetSpecies(pet);
  const petLifeStage = derivePetLifeStage(pet?.birthday, pet?.lifeStage);
  const weightKg = Number(pet?.weight);
  const recommendedSize = pet
    ? estimatePetSize(String(pet.breed || ''), Number.isFinite(weightKg) && weightKg > 0 ? weightKg : null, petSpecies)
    : null;

  if (!pet || (!petName && !petSpecies)) {
    return {
      status: 'neutral',
      fits: false,
      scoreDelta: 0,
      reasons: [],
      cautions: [],
      petLifeStage,
      recommendedSize,
    };
  }

  const highlights = extractProductPetSpecs(product);
  const reasons: PetFitReasonCode[] = [];
  const cautions: PetFitReasonCode[] = [];
  let scoreDelta = 0;

  if (petSpecies && highlights.speciesTags.length > 0) {
    if (highlights.speciesTags.includes(petSpecies)) {
      reasons.push('speciesMatch');
      scoreDelta += 32;
    } else {
      cautions.push('speciesMismatch');
      scoreDelta -= 48;
    }
  }

  if (petLifeStage && highlights.lifeStages.length > 0) {
    if (highlights.lifeStages.includes(petLifeStage)) {
      reasons.push('lifeStageMatch');
      scoreDelta += 18;
    } else {
      cautions.push('lifeStageMismatch');
      scoreDelta -= 22;
    }
  }

  const petSizeBucket = resolvePetSizeBucket(pet, recommendedSize);
  const petSizeText = highlights.petSize || '';
  if (petSizeBucket && petSizeText && !/\ball\s*size/i.test(petSizeText)) {
    const productBuckets = SIZE_BUCKET_PATTERNS
      .filter(({ pattern }) => pattern.test(petSizeText))
      .map(({ bucket }) => bucket);
    if (productBuckets.length > 0) {
      if (productBuckets.includes(petSizeBucket)) {
        reasons.push('sizeMatch');
        scoreDelta += 14;
      } else {
        cautions.push('sizeMismatch');
        scoreDelta -= 20;
      }
    }
  }

  const breed = String(pet.breed || '').trim().toLowerCase();
  if (breed.length >= 3 && buildSearchableText(product).toLowerCase().includes(breed)) {
    reasons.push('breedMatch');
    scoreDelta += 10;
  }

  if (highlights.isSensitiveSafe) {
    reasons.push('sensitiveSkinMatch');
    scoreDelta += 5;
  }
  if (highlights.isGrainFree) {
    reasons.push('allergenFree');
    scoreDelta += 5;
  }

  const status: PetFitStatus = cautions.length > 0
    ? 'caution'
    : reasons.length >= 2
      ? 'great'
      : reasons.length === 1
        ? 'good'
        : 'neutral';

  return {
    status,
    fits: status === 'great' || status === 'good',
    scoreDelta,
    reasons: reasons.slice(0, 3),
    cautions,
    petLifeStage,
    recommendedSize,
  };
};

export const estimateConsumableSupply = (
  product: Partial<Product> & { categoryName?: string },
  pet?: PetProfileLike | null,
  quantity = 1,
): PetConsumableSupplyEstimate | null => {
  const kind = classifyPetProductCategory(product);
  const highlights = extractProductPetSpecs(product);
  const safeQty = Math.max(1, Math.floor(Number(quantity) || 1));
  const petSpecies = normalizePetSpecies(pet);
  const lifeStage = derivePetLifeStage(pet?.birthday, pet?.lifeStage);
  const rawWeight = Number(pet?.weight);
  const petWeightKg = Number.isFinite(rawWeight) && rawWeight > 0
    ? rawWeight
    : petSpecies === 'CAT'
      ? 4.5
      : petSpecies === 'SMALL_PET'
        ? 1.5
        : 12;

  if (kind === 'hydration' || highlights.filterCadenceDays) {
    const daysPerUnit = highlights.filterCadenceDays || 30;
    const totalDays = daysPerUnit * safeQty;
    const recommendedIntervalWeeks: 2 | 4 | 8 = daysPerUnit <= 18 ? 2 : daysPerUnit <= 45 ? 4 : 8;
    return {
      kind: 'filter',
      daysPerUnit,
      totalDays,
      recommendedIntervalWeeks,
      recommendedQtyForTwoMonths: Math.max(1, Math.min(6, Math.ceil(60 / daysPerUnit))),
    };
  }

  if (kind === 'food' && highlights.weightGrams) {
    const stageFactor = lifeStage === 'JUNIOR' ? 1.15 : lifeStage === 'SENIOR' ? 0.92 : 1;
    const baseDaily = petSpecies === 'CAT'
      ? Math.max(35, Math.min(110, petWeightKg * 14))
      : petSpecies === 'SMALL_PET'
        ? Math.max(25, Math.min(120, petWeightKg * 30))
        : Math.max(60, Math.min(550, petWeightKg * 18));
    const dailyGrams = Math.round(baseDaily * stageFactor);
    const daysPerUnit = Math.max(7, Math.round(highlights.weightGrams / dailyGrams));
    const recommendedIntervalWeeks: 2 | 4 | 8 = daysPerUnit <= 20 ? 2 : daysPerUnit <= 45 ? 4 : 8;
    return {
      kind: 'food',
      daysPerUnit,
      totalDays: daysPerUnit * safeQty,
      dailyGrams,
      recommendedIntervalWeeks,
      recommendedQtyForTwoMonths: Math.max(1, Math.min(6, Math.ceil(60 / daysPerUnit))),
    };
  }

  if (kind === 'treats' && highlights.weightGrams) {
    const dailyGrams = petSpecies === 'CAT' || petSpecies === 'SMALL_PET' ? 10 : 18;
    const daysPerUnit = Math.max(7, Math.round(highlights.weightGrams / dailyGrams));
    return {
      kind: 'treats',
      daysPerUnit,
      totalDays: daysPerUnit * safeQty,
      dailyGrams,
      recommendedIntervalWeeks: daysPerUnit <= 20 ? 2 : 4,
      recommendedQtyForTwoMonths: Math.max(1, Math.min(6, Math.ceil(60 / daysPerUnit))),
    };
  }

  if (kind === 'grooming' && highlights.volumeMl) {
    const daysPerUnit = Math.max(28, Math.round((highlights.volumeMl / 25) * 14));
    return {
      kind: 'shampoo',
      daysPerUnit,
      totalDays: daysPerUnit * safeQty,
      recommendedIntervalWeeks: 8,
      recommendedQtyForTwoMonths: 1,
    };
  }

  return null;
};

export const PET_CARE_SCENARIO_KEYS: PetCareScenarioKey[] = [
  'new_pet',
  'sensitive_skin',
  'dental_play',
  'quiet_hydration',
  'senior_comfort',
];

const SCENARIO_PATTERNS: Record<PetCareScenarioKey, RegExp> = {
  new_pet: /\b(puppy|kitten|starter|training|bundle|beginner)\b|幼犬|幼猫|入门|新手/i,
  sensitive_skin: /\b(sensitive|oatmeal|aloe|grain[\s-]?free|gentle|hypoallergenic)\b|敏感|燕麦|无谷|温和/i,
  dental_play: /\b(dental|chew|toy|interactive|puzzle|gum)\b|磨牙|洁齿|玩具|互动/i,
  quiet_hydration: /\b(fountain|water|hydration|filter|quiet|automatic|feeder)\b|饮水|喂食|滤芯|静音/i,
  senior_comfort: /\b(orthopedic|calming|foam|joint|senior|washable|bolster)\b|骨科|护关节|舒缓|老年|窝/i,
};

export const matchesPetCareScenario = (
  product: Partial<Product> & { categoryName?: string },
  scenario: PetCareScenarioKey,
): boolean => SCENARIO_PATTERNS[scenario].test(buildSearchableText(product));
