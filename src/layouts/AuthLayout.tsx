import { LockKeyhole } from "lucide-react";
import { Brand } from "../components/Brand";

export function AuthLayout() {
  return (
    <main className="locked">
      <div>
        <Brand />
        <LockKeyhole className="mx-auto" size={28} aria-hidden />
        <h1>Fleet inspections</h1>
        <p>This private workspace is being prepared. Sign-in is unavailable.</p>
      </div>
    </main>
  );
}
