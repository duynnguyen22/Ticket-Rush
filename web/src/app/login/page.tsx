import { Suspense } from "react";
import { LoginForm } from "@/components/LoginForm";

export default function LoginPage() {
  return (
    <Suspense fallback={<p className="muted">Loading login...</p>}>
      <LoginForm />
    </Suspense>
  );
}
