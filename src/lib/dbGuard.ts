/**
 * src/lib/dbGuard.ts — keeps development and production databases completely separate.
 *
 * PRODUCTION_DB_HOSTS lists the production database endpoint(s), e.g. "ep-dry-recipe-b33g93rj"
 * (the Neon endpoint id — an address, never a password). Set it on every machine and in Vercel's
 * Preview environment. Anywhere except the real production deployment (VERCEL_ENV=production),
 * connecting to one of those endpoints is refused with a clear error, so local testing, preview
 * deployments and scripts can never read or change production data by mistake.
 */

function endpointOf(url: string): { host: string; endpoint: string } | null {
  try {
    const host = new URL(url).hostname.toLowerCase();
    // Neon hosts look like ep-xxx-yyy-pooler.c-4.region.aws.neon.tech → endpoint id "ep-xxx-yyy"
    const endpoint = host.split('.')[0].replace(/-pooler$/, '');
    return { host, endpoint };
  } catch {
    return null;
  }
}

export function productionHosts(): string[] {
  return (process.env.PRODUCTION_DB_HOSTS || '')
    .split(',')
    .map(s => s.trim().toLowerCase().replace(/-pooler$/, ''))
    .filter(Boolean);
}

/** True when `url` points at one of the production database endpoints. */
export function isProductionDatabase(url: string | undefined, hosts = productionHosts()): boolean {
  if (!url || hosts.length === 0) return false;
  const e = endpointOf(url);
  if (!e) return false;
  return hosts.some(h => e.endpoint === h || e.host === h || e.host.startsWith(`${h}.`) || e.host.startsWith(`${h}-pooler.`));
}

/** Throws when a non-production environment is pointed at the production database. */
export function assertSafeDatabase(url: string | undefined = process.env.DATABASE_URL): void {
  if (process.env.VERCEL_ENV === 'production') return; // the live site is the only place allowed
  if (!isProductionDatabase(url)) return;
  throw new Error(
    '[FlowSync] Refusing to connect: DATABASE_URL points at the PRODUCTION database, but this is not the ' +
      'production deployment. Use the development database (Neon branch "development") in .env.local ' +
      '— see docs/ENVIRONMENTS.md.'
  );
}
