const secretKeyPattern =
  /(password|secret|token|email|authorization|cookie|credential|refresh|apikey|api_key|drive_file|drivefile|spreadsheet|lease|worker)/i;
const secretValuePattern =
  /^(sb_secret_|ghp_|github_pat_|AIza|sk-|ya29\.|1\/\/|bearer |eyJ[A-Za-z0-9_-]{15,})/i;
const emailValuePattern = /[^\s@]+@[^\s@]+\.[^\s@]+/;

export function sanitizeMetadata(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return null;
  if (depth > 4) return "[truncated]";
  if (Array.isArray(value)) {
    const out = value.slice(0, 25).map((v) => sanitizeMetadata(v, depth + 1));
    if (value.length > 25) out.push("[truncated]");
    return out;
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    let count = 0;
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      count++;
      if (count > 40) {
        out._truncated = true;
        break;
      }
      out[k] = secretKeyPattern.test(k)
        ? "[redacted]"
        : sanitizeMetadata(v, depth + 1);
    }
    return out;
  }
  if (typeof value === "string") {
    if (secretValuePattern.test(value) || emailValuePattern.test(value)) {
      return "[redacted]";
    }
    return value.length > 300 ? value.slice(0, 300) + "..." : value;
  }
  return value;
}
