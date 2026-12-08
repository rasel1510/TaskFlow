# FlowSync environments — production and development, completely separate

## The rule

Production data is touched **only** by the live site. Everything else — your computer, preview
deployments, tests and scripts — uses the development database. A safety lock in the code
(`src/lib/dbGuard.ts`) refuses to start anywhere except the live site if it is pointed at production.

| | Production | Development |
|---|---|---|
| GitHub branch | `main` | `dev` |
| Vercel | **Production** deployment (flow-sync-ruby.vercel.app) | **Preview** deployments of `dev` |
| Neon branch | `production` | `development` |
| Your computer | never | always (`.env.local`) |
| Stripe | live keys (when charging) | test keys |
| Google sign-in | production OAuth client | development OAuth client |
| `AUTH_SECRET` | its own value | a different value |
| Error alerts | yes (`ERROR_ALERT_WEBHOOK_URL`) | no |

How work flows: build and test on `dev` (local + Preview, development database) → open a pull
request `dev → main` → GitHub CI must pass → merge → Vercel deploys Production.

---

## Vercel: give each environment its own values

Vercel → project → **Settings → Environment Variables**. Each variable has checkboxes for
**Production**, **Preview** and **Development**. Never tick Production and Preview for the same value
of a secret — add the variable twice, once per environment, with different values.

| Variable | Production | Preview (branch `dev`) |
|---|---|---|
| `DATABASE_URL` / `DIRECT_URL` | Neon **production** branch | Neon **development** branch |
| `PRODUCTION_DB_HOSTS` | *(not needed)* | the production endpoint id, e.g. `ep-dry-recipe-b33g93rj` |
| `AUTH_SECRET` | value A | value B (different) |
| `NEXTAUTH_URL`, `APP_URL` | `https://flow-sync-ruby.vercel.app` | *leave unset* (previews use their own URL) |
| `STRIPE_*` | live keys + live price + live webhook secret (later) | test keys + test price + test webhook secret |
| `AUTH_GOOGLE_*` / `GOOGLE_*` | production OAuth client | development OAuth client |
| `OPENROUTER_API_KEY` | production key | development key (low spending limit) |
| `ERROR_ALERT_WEBHOOK_URL` | Slack/Discord channel | *leave unset* |
| `SMTP_*` | same on both is acceptable | ideally a test inbox service so test emails never reach real people |

For Preview you can limit a value to the `dev` branch (the "Preview" checkbox → *Select branch* → `dev`).
After changing variables, **redeploy** that environment.

## Neon: the two branches

- **production** (default) — the live data. Only Vercel Production connects to it.
- **development** — test data only. Local and Preview connect to it.
  It should contain **no copies of real customer data** (emails, names, password hashes).

Each branch has its own `neondb_owner` password and its own connection strings
(Neon → **Connect** → choose the branch → pooled = `DATABASE_URL`, unpooled = `DIRECT_URL`).

Database changes (new tables or columns) are applied to **development first**, tested, then applied to
production as a separate, reviewed step.

Vercel's production build applies the reviewed, additive `prisma/deploy/flowai-history.sql` before building
FlowAi. The script can run again safely and stops deployment if the schema step fails. Preview builds
use the development schema and skip this step.

## Your computer

`.env.local` holds **development** values only (copy `.env.example`), and `.env` must not contain
production values either (Prisma commands read `.env`). Set `PRODUCTION_DB_HOSTS` so the lock is active.

## GitHub

- Protect `main`: Settings → Branches → ruleset for `main` → require a pull request and the **CI / check**
  status. Nobody pushes to `main` directly; `dev` is merged into it after CI passes.
- Never commit `.env*` files (only `.env.example`, which has no values).
