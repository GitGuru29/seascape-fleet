export type Session = { userId: string; token: string };
export type Provider = {
  login: (identifier: string, password: string) => Promise<Session>;
  session: () => Promise<Session | null>;
  signOut: () => Promise<void>;
  onExpiry: (expire: () => void) => () => void;
};
export type Connect = (url: string, key: string) => Provider;

export function localConfig(url?: string, key?: string) {
  if (url !== "http://127.0.0.1:54321" || !key) return null;
  try {
    if (!key.startsWith("sb_publishable_")) {
      const payload = key.split(".")[1]!;
      if (JSON.parse(atob(payload.replaceAll("-", "+").replaceAll("_", "/"))).role !== "anon")
        return null;
    }
    return { url, key };
  } catch {
    return null;
  }
}
