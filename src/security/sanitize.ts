const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
export const MAX_SANITIZE_DEPTH = 12;

export class PayloadDepthError extends Error {
  constructor(maxDepth: number) {
    super(`Request payload exceeds maximum nesting depth of ${maxDepth}.`);
  }
}

/**
 * Recursively strips MongoDB operator keys (`$...`), dotted keys (`a.b`),
 * and prototype-pollution keys from untrusted JSON payloads.
 * Throws PayloadDepthError if nesting exceeds MAX_SANITIZE_DEPTH.
 */
export function stripUnsafeKeys(value: unknown, depth = 0): unknown {
  if (value === null || typeof value !== "object") {
    return value;
  }

  if (depth > MAX_SANITIZE_DEPTH) {
    throw new PayloadDepthError(MAX_SANITIZE_DEPTH);
  }

  if (Array.isArray(value)) {
    return value.map((item) => stripUnsafeKeys(item, depth + 1));
  }

  const sanitized: Record<string, unknown> = Object.create(null);
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (key.startsWith("$") || key.includes(".") || FORBIDDEN_KEYS.has(key)) {
      continue;
    }
    sanitized[key] = stripUnsafeKeys(entry, depth + 1);
  }

  return sanitized;
}

/**
 * Normalizes plain-text input by stripping control characters and trimming whitespace.
 */
export function sanitizePlainText(value: string, options: { multiline?: boolean } = {}): string {
  const normalized = value.normalize("NFC");
  const stripped = Array.from(normalized)
    .map((ch) => {
      const code = ch.charCodeAt(0);
      if (code === 0x7f) {
        return options.multiline ? "" : " ";
      }
      if (code < 0x20) {
        if (options.multiline && (code === 0x09 || code === 0x0a || code === 0x0d)) {
          return ch;
        }
        return options.multiline ? "" : " ";
      }
      return ch;
    })
    .join("");

  return stripped.replace(/[ \t]{2,}/g, " ").trim();
}
