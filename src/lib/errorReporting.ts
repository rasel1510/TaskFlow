/**
 * src/lib/errorReporting.ts — server-side error reporting.
 *
 * Every report is written to the server log as one structured line (searchable in Vercel → Logs,
 * prefixed "[flowsync:error]"). If ERROR_ALERT_WEBHOOK_URL is set to a Slack or Discord incoming
 * webhook, the team also gets a short alert — at most one per distinct error per 10 minutes, so an
 * outage never floods the channel. Nothing here ever throws.
 *
 * Reports never include request bodies, cookies or tokens — only the error message, where it
 * happened, and a short stack.
 */

export interface ErrorReport {
  source: 'server' | 'browser';
  message: string;
  stack?: string;
  path?: string;
  method?: string;
  digest?: string;
  extra?: Record<string, string | number | boolean | null | undefined>;
}

const recent = new Map<string, number>();
const ALERT_EVERY_MS = 10 * 60_000;

function alertUrl(): string | null {
  const raw = process.env.ERROR_ALERT_WEBHOOK_URL?.trim();
  if (!raw) return null;
  try {
    const u = new URL(raw);
    const ok =
      u.protocol === 'https:' &&
      ((u.hostname === 'hooks.slack.com' && u.pathname.startsWith('/services/')) ||
        ((u.hostname === 'discord.com' || u.hostname === 'discordapp.com') && u.pathname.startsWith('/api/webhooks/')));
    return ok ? raw : null;
  } catch {
    return null;
  }
}

const clean = (s: string | undefined, max: number) => (s || '').replace(/\s+/g, ' ').slice(0, max);

export async function reportError(report: ErrorReport): Promise<void> {
  try {
    const entry = {
      at: new Date().toISOString(),
      source: report.source,
      message: clean(report.message, 500),
      path: clean(report.path, 300),
      method: report.method,
      digest: report.digest,
      stack: (report.stack || '').split('\n').slice(0, 8).join('\n').slice(0, 2000),
      ...report.extra,
    };
    console.error('[flowsync:error]', JSON.stringify(entry));

    const url = alertUrl();
    if (!url) return;
    const key = `${entry.source}|${entry.message}|${entry.path}`;
    const last = recent.get(key) ?? 0;
    if (Date.now() - last < ALERT_EVERY_MS) return;
    recent.set(key, Date.now());
    if (recent.size > 500) recent.clear();

    const text = `⚠️ FlowSync ${entry.source} error${entry.path ? ` on ${entry.path}` : ''}: ${entry.message}`.replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]!);
    const body = url.includes('discord') ? { content: text, allowed_mentions: { parse: [] } } : { text };
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 5000);
    await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal, redirect: 'manual' })
      .catch(() => null)
      .finally(() => clearTimeout(t));
  } catch {
    /* reporting must never break the app */
  }
}
