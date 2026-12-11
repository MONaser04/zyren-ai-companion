/**
 * Zero-Trust Security Helpers:
 * - Constant-time Bearer token verification (Web Crypto SHA-256 + fixed-length XOR compare)
 * - Strict Content-Security-Policy & security headers for API responses
 * - Same-origin CORS enforcement for PWA routes
 */

export const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "microphone=(self), camera=(self), geolocation=()",
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self' https://generativelanguage.googleapis.com wss://generativelanguage.googleapis.com; media-src 'self' blob:; frame-src 'self' blob: data:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
};

async function sha256Bytes(input: string): Promise<Uint8Array> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return new Uint8Array(digest);
}

/** Constant-time token comparison via SHA-256 hashing (eliminates length leakage). */
export async function timingSafeTokenEqual(
  provided: string,
  expected: string
): Promise<boolean> {
  if (!provided || !expected) return false;
  const [a, b] = await Promise.all([sha256Bytes(provided), sha256Bytes(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function extractBearerToken(request: Request): string | null {
  const authHeader = request.headers.get("Authorization") ?? "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export async function verifyBearerAuth(
  request: Request,
  expectedToken: string | undefined
): Promise<{ ok: boolean; status: number; error?: string }> {
  const expected = expectedToken?.trim() ?? "";
  if (!expected) {
    return {
      ok: false,
      status: 503,
      error: "Server misconfigured: COMPANION_BEARER_TOKEN secret is not set.",
    };
  }
  const provided = extractBearerToken(request);
  if (!provided) {
    // IMPORTANT: Do NOT include `resource_metadata=...` in WWW-Authenticate so MCP clients
    // configured with static Bearer headers never trigger false OAuth discovery!
    return { ok: false, status: 401, error: "Missing Authorization: Bearer token." };
  }
  const valid = await timingSafeTokenEqual(provided, expected);
  if (!valid) {
    return { ok: false, status: 403, error: "Invalid Bearer token." };
  }
  return { ok: true, status: 200 };
}

export function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>
): Response {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...SECURITY_HEADERS,
    ...(extraHeaders ?? {}),
  });
  return new Response(JSON.stringify(body), { status, headers });
}

export function checkSameOrigin(request: Request): boolean {
  const origin = request.headers.get("Origin");
  if (!origin) return true; // Non-browser clients (MCP, curl) send no Origin header
  const reqOrigin = new URL(request.url).origin;
  return origin === reqOrigin;
}
