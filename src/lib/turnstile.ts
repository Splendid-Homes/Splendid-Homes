import { headers } from 'next/headers';

/**
 * Cloudflare Turnstile check for website forms. Off until the TURNSTILE_SECRET_KEY Worker secret is set
 * (with NEXT_PUBLIC_TURNSTILE_SITE_KEY at build time for the widget), so forms keep working without it.
 * Each token is valid once, for 5 minutes.
 */
export async function verifyHuman(token: string): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return true;
  if (!token) return false;
  const body = new URLSearchParams({ secret, response: token });
  const ip = (await headers()).get('cf-connecting-ip');
  if (ip) body.set('remoteip', ip);
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body, signal: AbortSignal.timeout(8000) });
    const out = (await res.json()) as { success?: boolean };
    return out.success === true;
  } catch {
    // Cloudflare unreachable: let the lead through rather than lose a real enquiry (the spam filter still runs).
    return true;
  }
}
