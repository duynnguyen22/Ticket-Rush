import { useSyncExternalStore } from "react";
import type { AuthUser } from "@/types/api";

const TOKEN_KEY = "ticketrush.accessToken";
const USER_KEY = "ticketrush.user";
const SESSION_EVENT = "ticketrush:session-change";

export interface SessionState {
  accessToken: string;
  user: AuthUser;
}

let cachedToken: string | null = null;
let cachedUserJson: string | null = null;
let cachedSnapshot: SessionState | null = null;

function isAuthUser(value: unknown): value is AuthUser {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    typeof (value as { id: unknown }).id === "string" &&
    "email" in value &&
    typeof (value as { email: unknown }).email === "string" &&
    "role" in value &&
    typeof (value as { role: unknown }).role === "string"
  );
}

function notifySessionChange(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(SESSION_EVENT));
  }
}

export function saveSession(accessToken: string, user: AuthUser): void {
  sessionStorage.setItem(TOKEN_KEY, accessToken);
  sessionStorage.setItem(USER_KEY, JSON.stringify(user));
  notifySessionChange();
}

export function clearSession(): void {
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(USER_KEY);
  notifySessionChange();
}

export function getAccessToken(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  return sessionStorage.getItem(TOKEN_KEY);
}

export function getSessionSnapshot(): SessionState | null {
  if (typeof window === "undefined") {
    return null;
  }
  const token = sessionStorage.getItem(TOKEN_KEY);
  const userJson = sessionStorage.getItem(USER_KEY);

  if (!token || !userJson) {
    cachedToken = null;
    cachedUserJson = null;
    cachedSnapshot = null;
    return null;
  }

  if (token === cachedToken && userJson === cachedUserJson) {
    return cachedSnapshot;
  }

  try {
    const parsed: unknown = JSON.parse(userJson);
    if (!isAuthUser(parsed)) {
      cachedSnapshot = null;
      return null;
    }
    cachedToken = token;
    cachedUserJson = userJson;
    cachedSnapshot = { accessToken: token, user: parsed };
    return cachedSnapshot;
  } catch {
    cachedSnapshot = null;
    return null;
  }
}

function getServerSnapshot(): SessionState | null {
  return null;
}

function subscribeSession(callback: () => void): () => void {
  window.addEventListener(SESSION_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(SESSION_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

export function useSession(): SessionState | null {
  return useSyncExternalStore(
    subscribeSession,
    getSessionSnapshot,
    getServerSnapshot,
  );
}
