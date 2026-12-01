# FlowSync — go-live checklist (account steps)

These steps need your own Neon, Vercel, Stripe and GitHub accounts, so they are done by hand.
Do them in this order. Each takes 5–15 minutes.

---

## 1. Change the Neon database password

The old password was saved in a local script, so treat it as exposed.

1. Neon console → your project → **Branches → main → Roles** → `neondb_owner` → **Reset password**.
2. Copy the new connection strings (Neon shows a *pooled* one and a *direct* one).
3. Vercel → FlowSync project → **Settings → Environment Variables**:
   - `DATABASE_URL` = the pooled string
   - `DIRECT_URL` = the direct string
   Set both for **Production** (and Preview if you use it).
4. Vercel → **Deployments → … → Redeploy** the latest production deployment.
5. Open the live site and sign in — if it loads your dashboard, the new password works.

## 2. Give development its own database

Today your computer and the live site use the **same** database, so local testing changes real data.

1. Neon console → **Branches → Create branch** → name it `dev`, parent `main` (a copy of today's data).
2. Open the `dev` branch → **Connection details** → copy its pooled and direct strings.
3. On your computer, in `.env.local` (never committed):
   ```
   DATABASE_URL="<dev branch pooled string>"
   DIRECT_URL="<dev branch direct string>"
   ```
   Also update the same two lines in `.env` if they point at the production database.
4. Restart the dev server (`npm run dev`).
5. Check: create a test task locally — it must **not** appear on the live site.

From now on, database changes are tried on `dev` first, then applied to `main`.

## 3. Switch Stripe to real payments (when you are ready to charge)

Keep the test keys in `.env.local` for development; only Vercel gets the live keys.

1. Stripe dashboard → switch **Test mode off** → complete **Activate account** (business details, bank account).
2. **Product catalog → Add product**: “FlowSync Pro”, recurring, **$20 / month** → copy the **price id** (`price_…`).
3. **Developers → API keys** → copy the live **Secret key** (`sk_live_…`) and **Publishable key** (`pk_live_…`).
4. **Developers → Webhooks → Add endpoint**:
   - URL: `https://flow-sync-ruby.vercel.app/api/webhooks/stripe`
   - Events: `checkout.session.completed`, `invoice.payment_succeeded`, `invoice.payment_failed`,
     `customer.subscription.updated`, `customer.subscription.deleted`
   - Copy the **Signing secret** (`whsec_…`).
5. Vercel → Environment Variables (**Production** only):
   - `STRIPE_SECRET_KEY` = `sk_live_…`
   - `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` = `pk_live_…`
   - `STRIPE_PRO_PRICE_ID` = the live `price_…`
   - `STRIPE_WEBHOOK_SECRET` = the live `whsec_…`
6. Redeploy, then sign in as Super Admin and open `/api/billing/health` — it must say `"paymentsReady":true` and `"mode":"live"`.

## 4. Error alerts (recommended)

1. Create a Slack or Discord **incoming webhook** for a private channel (e.g. `#flowsync-errors`).
2. Vercel → Environment Variables → `ERROR_ALERT_WEBHOOK_URL` = that URL → Redeploy.

Every server error and browser crash is logged in **Vercel → Logs** (search `[flowsync:error]`); with the
webhook you also get a message — at most once per distinct error every 10 minutes.

## 5. Protect the `main` branch with the automatic checks

GitHub runs type-checks, unit tests and a dependency audit on every push (`.github/workflows/ci.yml`).

1. GitHub → repository → **Settings → Branches → Add branch ruleset** for `main`.
2. Turn on **Require status checks to pass** and choose **CI / check**.

---

### Notes

- Integration tokens (GitHub, Vercel, chat webhooks) are encrypted with a key derived from `AUTH_SECRET`.
  If you ever change `AUTH_SECRET`, companies must reconnect those services in Engineering → Settings.
- The FlowAi helpers need `OPENROUTER_API_KEY` in Vercel (already used by the FlowAi assistant).
