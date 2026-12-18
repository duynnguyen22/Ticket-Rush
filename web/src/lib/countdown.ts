"use client";

import { useEffect, useState } from "react";

export function getRemainingMs(expiresAt: string | null): number {
  if (!expiresAt) {
    return 0;
  }
  const target = new Date(expiresAt).getTime();
  if (Number.isNaN(target)) {
    return 0;
  }
  return Math.max(0, target - Date.now());
}

export function formatCountdown(ms: number): string {
  const totalSeconds = Math.ceil(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function useCountdown(expiresAt: string | null): number {
  const [remainingMs, setRemainingMs] = useState(() =>
    getRemainingMs(expiresAt),
  );

  useEffect(() => {
    if (!expiresAt) {
      return;
    }
    const id = window.setInterval(() => {
      const next = getRemainingMs(expiresAt);
      setRemainingMs(next);
      if (next <= 0) {
        window.clearInterval(id);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [expiresAt]);

  return expiresAt ? remainingMs : 0;
}
