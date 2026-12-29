export type Session = { userId: string; token: string };
export type PublicConfig = { url: string; key: string };
export type Provider = {
  login: (identifier: string, password: string) => Promise<Session>;
  session: () => Promise<Session | null>;
  signOut: () => Promise<void>;
  onExpiry: (expire: () => void) => () => void;
};
export type Connect = (url: string, key: string) => Provider;

const supabaseHost = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.supabase\.co$/i;

function isPublicKey(key?: string): key is string {
  if (!key || /\s/.test(key)) return false;
  if (key.startsWith("sb_publishable_")) return key.length > "sb_publishable_".length;
  try {
    const parts = key.split(".");
    if (parts.length !== 3 || !parts[1]) return false;
    const payload = JSON.parse(atob(parts[1].replaceAll("-", "+").replaceAll("_", "/")));
    return payload?.role === "anon";
  } catch {
    return false;
  }
}

export function localConfig(url?: string, key?: string): PublicConfig | null {
  if (url !== "http://127.0.0.1:54321" || !isPublicKey(key)) return null;
  return { url, key };
}

export function productionConfig(url?: string, key?: string): PublicConfig | null {
  if (!url || !isPublicKey(key) || /\s/.test(url)) return null;
  try {
    const parsed = new URL(url);
    if (
      parsed.protocol !== "https:" ||
      parsed.username ||
      parsed.password ||
      (parsed.pathname !== "/" && parsed.pathname !== "") ||
      parsed.search ||
      parsed.hash ||
      parsed.port !== "" ||
      !supabaseHost.test(parsed.hostname)
    ) {
      return null;
    }
    return { url: parsed.origin, key };
  } catch {
    return null;
  }
}
