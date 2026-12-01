/**
 * src/lib/reportClientError.ts — sends a browser crash to /api/telemetry/error (fire and forget).
 * Only the message, a short stack and the page path are sent — never form data or tokens.
 */
let sent = 0;

export function reportClientError(error: unknown, view?: string) {
  if (typeof window === 'undefined' || sent >= 10) return; // at most 10 reports per page load
  sent++;
  const e = error as { message?: string; stack?: string };
  const body = JSON.stringify({
    message: String(e?.message || error || 'Unknown error').slice(0, 500),
    stack: (e?.stack || '').split('\n').slice(0, 8).join('\n').slice(0, 4000),
    path: window.location.pathname,
    view: view?.slice(0, 60),
  });
  try {
    if (navigator.sendBeacon) {
      navigator.sendBeacon('/api/telemetry/error', new Blob([body], { type: 'application/json' }));
    } else {
      void fetch('/api/telemetry/error', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
    }
  } catch {
    /* never break the page */
  }
}
