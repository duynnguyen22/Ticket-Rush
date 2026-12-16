"use client";

import Link from "next/link";
import { clearSession, useSession } from "@/lib/session";

export function HeaderAuth() {
  const session = useSession();

  if (!session) {
    return (
      <div className="header-auth">
        <Link href="/login" className="btn btn-secondary">
          Login
        </Link>
      </div>
    );
  }

  return (
    <div className="header-auth">
      <span className="header-email">{session.user.email}</span>
      <button
        type="button"
        className="btn btn-secondary"
        onClick={() => clearSession()}
      >
        Logout
      </button>
    </div>
  );
}
