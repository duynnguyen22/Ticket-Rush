"use client";

import type { AdmissionGrant } from "@/lib/admission";
import { formatCountdown, useCountdown } from "@/lib/countdown";
import { formatHoldTime } from "@/lib/format";
import styles from "./AdmissionBanner.module.css";

interface AdmissionBannerProps {
  grant: AdmissionGrant;
  onRejoin: () => void;
}

export function AdmissionBanner({ grant, onRejoin }: AdmissionBannerProps) {
  const remainingMs = useCountdown(grant.expiresAt);
  const isExpired = grant.expiresAt !== null && remainingMs <= 0;

  if (isExpired) {
    return (
      <div className={`alert alert-error ${styles.banner}`} role="alert">
        <span>Your waiting room admission has expired.</span>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={onRejoin}
        >
          Rejoin waiting room
        </button>
      </div>
    );
  }

  return (
    <div className={`alert alert-success ${styles.banner}`} role="status">
      <span>
        <strong>Admitted to purchase.</strong>{" "}
        {grant.expiresAt ? (
          <>
            Token expires at <strong>{formatHoldTime(grant.expiresAt)}</strong>{" "}
            <span className={styles.countdown}>
              ({formatCountdown(remainingMs)} remaining)
            </span>
          </>
        ) : (
          "You can hold seats now."
        )}
      </span>
    </div>
  );
}
