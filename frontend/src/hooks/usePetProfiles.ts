import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createApiAbortController, petProfileApi } from '../api';
import type { PetProfile } from '../types';
import { AUTH_SESSION_CHANGED_EVENT } from '../utils/authEvents';
import { dispatchDomEvent } from '../utils/domEvents';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import {
  getLocalStorageItem,
  getSessionStorageItem,
  removeSessionStorageItem,
  setSessionStorageItem,
} from '../utils/safeStorage';

export const PETS_UPDATED_EVENT = 'shop:pets-updated';
export const ACTIVE_PET_CHANGED_EVENT = 'shop:active-pet-changed';
export const ACTIVE_PET_STORAGE_KEY = 'shop-active-pet-id';

type PetProfilesCacheState = {
  token: string | null;
  pets: PetProfile[] | null;
  inflight: Promise<PetProfile[]> | null;
  generation: number;
};

const petProfilesCache: PetProfilesCacheState = {
  token: null,
  pets: null,
  inflight: null,
  generation: 0,
};

export const dispatchPetsUpdated = () => dispatchDomEvent(PETS_UPDATED_EVENT);

export const clearPetProfilesCache = () => {
  petProfilesCache.token = null;
  petProfilesCache.pets = null;
  petProfilesCache.inflight = null;
  petProfilesCache.generation += 1;
};

const readStoredToken = (): string | null => {
  const token = getLocalStorageItem('token');
  return token && token.trim() ? token.trim() : null;
};

const readStoredActivePetId = (): number | null => {
  const raw = getSessionStorageItem(ACTIVE_PET_STORAGE_KEY);
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
};

const writeStoredActivePetId = (petId: number | null) => {
  if (petId !== null && Number.isSafeInteger(petId) && petId > 0) {
    setSessionStorageItem(ACTIVE_PET_STORAGE_KEY, String(petId));
  } else {
    removeSessionStorageItem(ACTIVE_PET_STORAGE_KEY);
  }
  dispatchDomEvent(ACTIVE_PET_CHANGED_EVENT, { petId });
};

const normalizePetProfiles = (raw: unknown): PetProfile[] => {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is PetProfile => (
    Boolean(item && typeof item === 'object' && Number((item as PetProfile).id) > 0)
  ));
};

const fetchPetProfilesForToken = (token: string, forceRefresh = false): Promise<PetProfile[]> => {
  if (!forceRefresh && petProfilesCache.token === token && petProfilesCache.pets !== null) {
    return Promise.resolve(petProfilesCache.pets);
  }
  if (!forceRefresh && petProfilesCache.token === token && petProfilesCache.inflight) {
    return petProfilesCache.inflight;
  }
  if (typeof petProfileApi?.getMine !== 'function') {
    return Promise.resolve([]);
  }

  petProfilesCache.token = token;
  if (forceRefresh) {
    petProfilesCache.pets = null;
  }
  const requestGeneration = ++petProfilesCache.generation;
  const abortController = createApiAbortController();

  const request = Promise.resolve(petProfileApi.getMine({ signal: abortController.signal }))
    .then((response) => {
      const normalized = normalizePetProfiles(response?.data);
      if (petProfilesCache.generation === requestGeneration && petProfilesCache.token === token) {
        petProfilesCache.pets = normalized;
      }
      return normalized;
    })
    .catch((error: unknown) => {
      reportNonBlockingError('usePetProfiles.fetchPetProfiles', error);
      return [];
    })
    .finally(() => {
      if (petProfilesCache.generation === requestGeneration) {
        petProfilesCache.inflight = null;
      }
    });

  petProfilesCache.inflight = request;
  return request;
};

export type UsePetProfilesResult = {
  pets: PetProfile[];
  activePet: PetProfile | null;
  activePetId: number | null;
  setActivePetId: (petId: number | null) => void;
  loading: boolean;
  refresh: () => void;
};

export const usePetProfiles = (): UsePetProfilesResult => {
  const [authToken, setAuthToken] = useState<string | null>(() => readStoredToken());
  const [pets, setPets] = useState<PetProfile[]>(() => (
    authToken && petProfilesCache.token === authToken && petProfilesCache.pets !== null
      ? petProfilesCache.pets
      : []
  ));
  const [activePetIdState, setActivePetIdState] = useState<number | null>(() => readStoredActivePetId());
  const [loading, setLoading] = useState<boolean>(() => Boolean(
    authToken && (petProfilesCache.token !== authToken || petProfilesCache.pets === null),
  ));
  const [refreshTick, setRefreshTick] = useState(0);
  const forceRefreshRef = useRef(false);

  const setActivePetId = useCallback((petId: number | null) => {
    const normalized = petId !== null && Number.isSafeInteger(Number(petId)) && Number(petId) > 0
      ? Number(petId)
      : null;
    setActivePetIdState(normalized);
    writeStoredActivePetId(normalized);
  }, []);

  const refresh = useCallback(() => {
    forceRefreshRef.current = true;
    setRefreshTick((tick) => tick + 1);
  }, []);

  useEffect(() => {
    const handleAuthChanged = () => {
      const nextToken = readStoredToken();
      if (!nextToken) {
        clearPetProfilesCache();
        setPets([]);
        setActivePetIdState(null);
        removeSessionStorageItem(ACTIVE_PET_STORAGE_KEY);
      } else if (nextToken !== petProfilesCache.token) {
        clearPetProfilesCache();
      }
      setAuthToken(nextToken);
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === 'token') {
        handleAuthChanged();
      }
    };

    const handlePetsUpdated = () => {
      forceRefreshRef.current = true;
      setRefreshTick((tick) => tick + 1);
    };

    const handleActivePetChanged = () => {
      setActivePetIdState(readStoredActivePetId());
    };

    window.addEventListener(AUTH_SESSION_CHANGED_EVENT, handleAuthChanged);
    window.addEventListener('storage', handleStorage);
    window.addEventListener(PETS_UPDATED_EVENT, handlePetsUpdated);
    window.addEventListener(ACTIVE_PET_CHANGED_EVENT, handleActivePetChanged);
    return () => {
      window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, handleAuthChanged);
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener(PETS_UPDATED_EVENT, handlePetsUpdated);
      window.removeEventListener(ACTIVE_PET_CHANGED_EVENT, handleActivePetChanged);
    };
  }, []);

  useEffect(() => {
    if (!authToken) {
      setPets([]);
      setLoading(false);
      return;
    }

    const shouldForceRefresh = forceRefreshRef.current;
    forceRefreshRef.current = false;

    if (!shouldForceRefresh && petProfilesCache.token === authToken && petProfilesCache.pets !== null) {
      setPets(petProfilesCache.pets);
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    fetchPetProfilesForToken(authToken, shouldForceRefresh)
      .then((loadedPets) => {
        if (!active) return;
        setPets(loadedPets);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [authToken, refreshTick]);

  const activePet = useMemo<PetProfile | null>(() => {
    if (!pets.length) return null;
    if (activePetIdState !== null) {
      const matched = pets.find((pet) => pet.id === activePetIdState);
      if (matched) return matched;
    }
    return pets.find((pet) => Boolean(String(pet.name || '').trim())) || pets[0] || null;
  }, [activePetIdState, pets]);

  return {
    pets,
    activePet,
    activePetId: activePet?.id ?? null,
    setActivePetId,
    loading,
    refresh,
  };
};

export default usePetProfiles;
