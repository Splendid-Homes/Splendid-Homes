'use client';

import Link from 'next/link';
import { createContext, startTransition, useActionState, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Icon } from '@/components/icons';
import { submitLead, type LeadState } from '@/lib/leadActions';
import { useSiteInfo } from '@/components/layout/SiteContext';
import { SOURCE_KEY } from '@/payload/leadSources';

const StateCtx = createContext<LeadState>(null);
const PendingCtx = createContext(false);

/**
 * Wraps any website form: posts to the `submitLead` server action (works without JS too),
 * adds the lead type, related record IDs, the page it was sent from and a hidden honeypot,
 * shows field errors next to inputs (<FieldError />) and swaps to a confirmation on success.
 * With JS, the action is dispatched from onSubmit so React does not reset the form: after a
 * validation error the visitor keeps everything they typed (the `action` attribute still
 * covers no-JS submissions).
 */
const noop = () => () => {};

/* ---------- Cloudflare Turnstile (bot check) ----------
   Off unless NEXT_PUBLIC_TURNSTILE_SITE_KEY is set at build time. The script loads only when someone starts
   using a form (so pages stay light), runs invisibly, and shows a checkbox only when Cloudflare is unsure. */
const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '';
type Turnstile = { render: (el: HTMLElement, o: Record<string, unknown>) => string; reset: (id: string) => void };
declare global { interface Window { turnstile?: Turnstile } }

let script: Promise<void> | null = null;
const loadTurnstile = () => script ??= new Promise<void>((resolve, reject) => {
  const s = document.createElement('script');
  s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  s.async = true;
  s.onload = () => resolve();
  s.onerror = () => { script = null; reject(new Error('Turnstile failed to load')); };
  document.head.appendChild(s);
});

function useBotCheck() {
  const box = useRef<HTMLDivElement>(null);
  const w = useRef<{ id?: string; starting?: boolean; token?: string; waiters: ((t: string) => void)[] }>({ waiters: [] });
  const start = useCallback(async () => {
    const s = w.current;
    if (!SITE_KEY || s.id || s.starting || !box.current) return;
    s.starting = true;
    try {
      await loadTurnstile();
      s.id = window.turnstile!.render(box.current, {
        sitekey: SITE_KEY, appearance: 'interaction-only', size: 'flexible',
        callback: (t: string) => { s.token = t; s.waiters.splice(0).forEach(f => f(t)); },
        'expired-callback': () => { s.token = undefined; },
        'error-callback': () => { s.token = undefined; s.waiters.splice(0).forEach(f => f('')); },
      });
    } catch { /* blocked or offline: the server decides (it lets leads through if Cloudflare is unreachable) */ }
    s.starting = false;
  }, []);
  /** A fresh token for this submission ('' if none arrives within 20 s, e.g. a checkbox left unticked). */
  const token = useCallback(async () => {
    if (!SITE_KEY) return '';
    await start();
    const s = w.current;
    if (s.token) return s.token;
    if (!s.id) return '';
    return new Promise<string>(resolve => { s.waiters.push(resolve); setTimeout(() => resolve(''), 20_000); });
  }, [start]);
  /** Tokens work once: get a new one after every reply from the server. */
  const reset = useCallback(() => { const s = w.current; s.token = undefined; if (s.id) window.turnstile?.reset(s.id); }, []);
  return { box, start, token, reset };
}

export function LeadForm({ type, hidden = {}, className, encType, success, children }: {
  type: string;
  hidden?: Record<string, string | number | undefined>;
  className?: string;
  encType?: 'multipart/form-data';
  success?: (message: string) => React.ReactNode;
  children: React.ReactNode;
}) {
  const [state, action, sending] = useActionState(submitLead, null);
  const { box: botBox, start: startBotCheck, token: botToken, reset: resetBotCheck } = useBotCheck();
  const [checking, setChecking] = useState(false);
  const pending = sending || checking;
  // After each reply (e.g. a field error), the used token is spent: start a fresh check.
  useEffect(() => { if (state) resetBotCheck(); }, [state, resetBotCheck]);
  // Read in the browser, so the form never blocks prerendering of new CMS pages.
  const path = useSyncExternalStore(noop, () => location.pathname, () => '');
  if (state?.ok) {
    return success ? success(state.message) : (
      <div role="status" className="rounded-card bg-mint/60 px-5 py-7 text-center motion-safe:animate-[sh-fade-up_.5s_cubic-bezier(.16,1,.3,1)]">
        <span className="mx-auto mb-3 grid size-12 place-items-center rounded-full bg-white text-forest"><Icon name="check" className="size-6" /></span>
        <p className="text-ink-2">{state.message}</p>
        {state.download && (
          <a href={state.download} target="_blank" rel="noopener" download
            className="mt-4 inline-flex items-center justify-center gap-2 rounded-full bg-forest px-6 py-3 font-bold text-white shadow-btn transition hover:brightness-110">
            Download the brochure
          </a>
        )}
      </div>
    );
  }
  return (
    <StateCtx value={state}>
      <PendingCtx value={pending}>
      <form action={action} className={className} encType={encType}
        onFocusCapture={startBotCheck} onPointerDownCapture={startBotCheck}
        onSubmit={async e => {
          e.preventDefault();
          if (pending) return;
          const fd = new FormData(e.currentTarget);
          try { fd.set('leadSource', sessionStorage.getItem(SOURCE_KEY) ?? ''); } catch { /* storage unavailable */ }
          setChecking(true);
          fd.set('cf-turnstile-response', await botToken());
          setChecking(false);
          startTransition(() => action(fd));
        }}>
        <input type="hidden" name="type" value={type} />
        <input type="hidden" name="sourcePage" value={path} />
        {Object.entries(hidden).map(([k, v]) => v !== undefined && <input key={k} type="hidden" name={k} value={String(v)} />)}
        {/* Honeypot: hidden from people and assistive tech; bots fill it in. */}
        <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
          <label>Company website<input type="text" name="company_website" tabIndex={-1} autoComplete="off" /></label>
        </div>
        {children}
        {/* Turnstile draws here only if it needs the visitor to tick a box. */}
        {SITE_KEY && <div ref={botBox} className="empty:hidden mt-3" />}
        {state && !state.ok && <p role="alert" className="mt-3 text-[0.86rem] font-semibold text-[#B42318]">{state.message}</p>}
      </form>
      </PendingCtx>
    </StateCtx>
  );
}

/** Red * after a required field's label (the input itself carries `required` for screen readers). */
export function Req() {
  return <span aria-hidden="true" className="ml-0.5 text-[#B42318]">*</span>;
}

/** Inline error for one field, announced to screen readers. */
export function FieldError({ name }: { name: string }) {
  const msg = useContext(StateCtx)?.fieldErrors?.[name];
  return msg ? <p id={`err-${name}`} className="mt-1 text-[0.8rem] font-semibold text-[#B42318]">{msg}</p> : null;
}
export const useFieldInvalid = (name: string) => Boolean(useContext(StateCtx)?.fieldErrors?.[name]);

/** Submit button that disables itself while the request is in flight. */
export function SubmitButton({ className, children }: { className?: string; children: React.ReactNode }) {
  const pending = useContext(PendingCtx);
  return (
    <button type="submit" disabled={pending} aria-disabled={pending} className={`${className ?? ''} disabled:cursor-wait disabled:opacity-70`}>
      {pending ? 'Sending…' : children}
    </button>
  );
}

/** Standard privacy consent checkbox (Document 5: consent recorded with every lead). */
export function Consent({ className = '' }: { className?: string }) {
  const c = useSiteInfo().consent ?? { text: 'I agree to the {link} and to be contacted by Splendid Homes.', link: 'privacy policy', href: '/legal/privacy' };
  const [before, after = ''] = c.text.split('{link}');
  return (
    <div className={className}>
      <label className="flex items-start gap-2.5 text-[0.8rem] text-muted">
        <input type="checkbox" name="consent" required className="mt-0.5 accent-forest" />
        <span>{before}<Link href={c.href} className="underline underline-offset-2 hover:text-forest">{c.link}</Link>{after}</span>
      </label>
      <FieldError name="consent" />
    </div>
  );
}
