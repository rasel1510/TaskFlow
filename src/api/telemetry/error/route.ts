/**
 * src/api/telemetry/error/route.ts — POST /api/telemetry/error
 *
 * Browser crashes (screens that hit the error boundary, unhandled errors) are sent here and go to
 * the same reporter as server errors. Small payloads only, limited per visitor, nothing stored.
 */
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { reportError } from '@/lib/errorReporting';

export const dynamic = 'force-dynamic';

const Schema = z.object({
  message: z.string().max(500),
  stack: z.string().max(4000).optional(),
  path: z.string().max(300).optional(),
  view: z.string().max(60).optional(),
});

// Per-instance limit: at most 20 reports per visitor per minute
const hits = new Map<string, { n: number; at: number }>();

export async function POST(req: Request) {
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
  const now = Date.now();
  const h = hits.get(ip);
  if (h && now - h.at < 60_000 && h.n >= 20) return new NextResponse(null, { status: 429 });
  hits.set(ip, h && now - h.at < 60_000 ? { n: h.n + 1, at: h.at } : { n: 1, at: now });
  if (hits.size > 5000) hits.clear();

  if (Number(req.headers.get('content-length') || 0) > 10_000) return new NextResponse(null, { status: 413 });
  const parsed = Schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return new NextResponse(null, { status: 400 });
  const { message, stack, path, view } = parsed.data;
  await reportError({ source: 'browser', message, stack, path, extra: { view: view ?? null } });
  return new NextResponse(null, { status: 204 });
}
