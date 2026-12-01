/**
 * src/instrumentation.ts — Next.js hook called for every unhandled server error
 * (API routes, server components, middleware). Errors are reported once, in one place.
 */
export async function onRequestError(
  err: unknown,
  request: { path: string; method: string },
  context: { routerKind: string; routePath: string; routeType: string }
) {
  // Node.js runtime only (the reporter uses the server log and fetch)
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { reportError } = await import('@/lib/errorReporting');
  const e = err as { message?: string; stack?: string; digest?: string };
  await reportError({
    source: 'server',
    message: e?.message || String(err),
    stack: e?.stack,
    digest: e?.digest,
    path: request.path.split('?')[0],
    method: request.method,
    extra: { route: context.routePath, type: context.routeType },
  });
}
