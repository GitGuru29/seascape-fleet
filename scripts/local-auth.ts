// Only bundled locally for dev:pilot. Persists the session across browser refreshes.
import { AuthClient } from "npm:@supabase/auth-js@2.90.1";
import type { Connect } from "../src/features/auth/provider.ts";
export const connect: Connect = (url, key) => {
  const auth = new AuthClient({
    url: url + "/auth/v1",
    headers: { apikey: key, Authorization: "Bearer " + key },
    persistSession: true,
    storageKey: "seascape.fleet.auth",
    autoRefreshToken: true,
    detectSessionInUrl: false,
  });
  return {
    async login(identifier, password) {
      const clean = identifier.trim();
      if (!clean) throw new Error("Sign-in failed");
      if (clean.includes("@")) {
        const email = clean.toLowerCase();
        if (email.endsWith("@auth.seascape.invalid")) throw new Error("Sign-in failed");
        const { data, error } = await auth.signInWithPassword({ email, password });
        if (error || !data.session) throw new Error("Sign-in failed");
        return { userId: data.session.user.id, token: data.session.access_token };
      }
      const res = await fetch(url + "/functions/v1/sign-in", {
        method: "POST",
        headers: { apikey: key, "Content-Type": "application/json" },
        body: JSON.stringify({ employeeCode: clean.toUpperCase(), password }),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(25000),
      });
      const body = await res.json().catch(() => null);
      if (res.status === 429 && typeof body?.error?.message === "string") {
        throw new Error(body.error.message);
      }
      if (
        !res.ok ||
        typeof body?.accessToken !== "string" ||
        typeof body?.refreshToken !== "string"
      ) {
        throw new Error("Sign-in failed");
      }
      const { data, error } = await auth.setSession({
        access_token: body.accessToken,
        refresh_token: body.refreshToken,
      });
      if (error || !data.session) throw new Error("Sign-in failed");
      return { userId: data.session.user.id, token: data.session.access_token };
    },
    async session() {
      const { data, error } = await auth.getSession();
      if (error || !data.session) return null;
      return { userId: data.session.user.id, token: data.session.access_token };
    },
    async signOut() {
      const { error } = await auth.signOut({ scope: "local" });
      if (error) throw new Error("Could not revoke session");
    },
    onExpiry(expire) {
      const { data } = auth.onAuthStateChange((event) => {
        if (event === "SIGNED_OUT") expire();
      });
      return () => data.subscription.unsubscribe();
    },
  };
};
