import { useCallback, useSyncExternalStore } from "react";

const STORAGE_PREFIX = "ticketrush.admission.";
const ADMISSION_EVENT = "ticketrush:admission-change";

export interface AdmissionGrant {
  token: string;
  expiresAt: string | null;
}

interface StoredAdmission extends AdmissionGrant {
  userId: string;
}

const snapshotCache = new Map<
  string,
  { raw: string; userId: string; grant: AdmissionGrant }
>();

function storageKey(eventId: string): string {
  return `${STORAGE_PREFIX}${eventId}`;
}

function isStoredAdmission(value: unknown): value is StoredAdmission {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  const validExpiry =
    obj.expiresAt === null || typeof obj.expiresAt === "string";
  return (
    typeof obj.token === "string" &&
    obj.token.length > 0 &&
    typeof obj.userId === "string" &&
    validExpiry
  );
}

export function isGrantExpired(grant: AdmissionGrant): boolean {
  if (!grant.expiresAt) {
    return false;
  }
  const expiry = new Date(grant.expiresAt).getTime();
  return !Number.isNaN(expiry) && expiry <= Date.now();
}

function notifyAdmissionChange(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(ADMISSION_EVENT));
  }
}

export function saveAdmissionGrant(
  eventId: string,
  userId: string,
  grant: AdmissionGrant,
): void {
  if (typeof window === "undefined") {
    return;
  }
  const payload: StoredAdmission = { userId, ...grant };
  sessionStorage.setItem(storageKey(eventId), JSON.stringify(payload));
  notifyAdmissionChange();
}

export function clearAdmissionGrant(eventId: string): void {
  if (typeof window === "undefined") {
    return;
  }
  const key = storageKey(eventId);
  sessionStorage.removeItem(key);
  snapshotCache.delete(key);
  notifyAdmissionChange();
}

export function getAdmissionGrant(
  eventId: string,
  userId: string | null,
): AdmissionGrant | null {
  if (typeof window === "undefined" || !userId) {
    return null;
  }
  const key = storageKey(eventId);
  const raw = sessionStorage.getItem(key);
  if (!raw) {
    snapshotCache.delete(key);
    return null;
  }
  const cached = snapshotCache.get(key);
  if (cached && cached.raw === raw && cached.userId === userId) {
    return isGrantExpired(cached.grant) ? null : cached.grant;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isStoredAdmission(parsed) || parsed.userId !== userId) {
      return null;
    }
    const grant: AdmissionGrant = {
      token: parsed.token,
      expiresAt: parsed.expiresAt,
    };
    if (isGrantExpired(grant)) {
      return null;
    }
    snapshotCache.set(key, { raw, userId, grant });
    return grant;
  } catch {
    return null;
  }
}

function getServerSnapshot(): AdmissionGrant | null {
  return null;
}

function subscribeAdmission(callback: () => void): () => void {
  window.addEventListener(ADMISSION_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(ADMISSION_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

export function useAdmissionGrant(
  eventId: string,
  userId: string | null,
): AdmissionGrant | null {
  const getSnapshot = useCallback(
    () => getAdmissionGrant(eventId, userId),
    [eventId, userId],
  );
  return useSyncExternalStore(
    subscribeAdmission,
    getSnapshot,
    getServerSnapshot,
  );
}
