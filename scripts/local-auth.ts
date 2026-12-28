// Only bundled locally for dev:pilot. The browser SDK refreshes an in-memory session.
import { AuthClient } from "npm:@supabase/auth-js@2.90.1";
import type { Connect } from "../src/features/auth/provider.ts";
export const connect: Connect = (url, key) => {
  const auth = new AuthClient({
    url: url + "/auth/v1",
    headers: { apikey: key, Authorization: "Bearer " + key },
    persistSession: false,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  });
  return {
    async login(email, password) {
      const { data, error } = await auth.signInWithPassword({ email, password });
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
