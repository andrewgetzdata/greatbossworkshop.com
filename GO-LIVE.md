# Go-Live Guide

Checklist to run the site on **roygetz.com** with live payments, confirmation email, and the admin dashboard. Work top to bottom. Resend domain verification unblocks real recipient mail. Live Stripe keys unblock the live webhook.

This rewrite matches `main` as of the admin Report merge, workshop heading accent, and workshop share card. The stack is still Astro 5 on Netlify. Scheduled GitHub report emails are gone.

Netlify site: `great-boss-workshop`. Sandbox: https://great-boss-workshop.netlify.app.

Do not paste secret values into this file, tickets, or chat. Put them only in Netlify environment variables (and in a local gitignored `.env`).

---

## Current production snapshot

Checked against the live hosts while rewriting this guide:

- `https://roygetz.com` and `https://www.roygetz.com` already serve this Netlify site over HTTPS. `www` redirects to the apex.
- Canonical, `og:url`, `og:image`, Twitter image, and homepage JSON-LD `url` / `image` now use `https://roygetz.com` (checked 2026-12-24 after the `PUBLIC_SITE_URL` rebuild). `PUBLIC_SITE_URL` is baked in at build time (`src/layouts/Layout.astro`). After changing it, redeploy.
- `/greatbossworkshop/` already serves `/images/og-image.jpg` as the share image, and the workshop headings already show the orange accent bar.
- `GET /api/list-sessions` on roygetz.com returned **zero** upcoming sessions. Live dates still have to be created in Stripe before anyone can buy.
- `src/data/workshop.json` still has `startDate` `2026-11-22T09:00:00-05:00`, which is already past. Update that field when the next public date is known. Session cards themselves come from Stripe, not from this JSON date.

Skip any step below that the Netlify, Stripe, or Resend dashboards already show as done. Re-check the verification boxes either way.

---

## 1. Domain — roygetz.com on Netlify

`astro.config.mjs` already sets `site: "https://roygetz.com"`. The remaining domain work is DNS, HTTPS, and making the built HTML agree with that host.

1. **Netlify → Domain management.** Confirm `roygetz.com` and `www.roygetz.com` are on this site, `roygetz.com` is the primary domain, and HTTPS is on.
2. If DNS is not already pointing at Netlify, use the records Netlify shows for this site. Typical options:
   - **Netlify DNS:** set the domain’s nameservers at the registrar to the four Netlify nameservers.
   - **External DNS:** apex `A` record to Netlify’s load balancer (`75.2.60.5` on the standard network; use the value in Netlify’s Pending DNS verification panel if it differs). `www` `CNAME` to `great-boss-workshop.netlify.app`. Prefer an ALIAS/ANAME to `apex-loadbalancer.netlify.com` when the DNS host supports it.
3. Verify in a browser: `https://roygetz.com` and `https://roygetz.com/greatbossworkshop/` load, the certificate is valid, and `https://www.roygetz.com` redirects to the apex.
4. [x] After `PUBLIC_SITE_URL` is `https://roygetz.com` and the site is rebuilt (section 5), view source and confirm canonical and Open Graph URLs use `https://roygetz.com`, not the `*.netlify.app` host.

The old `greatbossworkshop.com` domain is being retired. Code fallbacks still mention it (`EMAIL_FROM` default, `resolveSiteUrl` last resort, `.ics` UID). Production must set `PUBLIC_SITE_URL` and `EMAIL_FROM` so those fallbacks never run.

`STRIPE_SETUP.md` and `.env.example` still show `greatbossworkshop.com` in places. Follow **this** file for production hostnames.

---

## 2. Resend — verify the sending domain

Until the domain is verified, Resend’s sandbox sender only delivers to the account owner.

1. In Resend, add domain `roygetz.com`.
2. [x] Add the DNS records Resend shows (SPF, DKIM, return-path) at whichever DNS host you use. Wait until Resend shows **Verified**.
3. Create a **production** Resend API key. That value becomes `RESEND_API_KEY`.
4. Choose sender addresses (set in section 5):
   - `EMAIL_FROM` — must be on the verified domain, for example `Roy Getz <workshop@roygetz.com>`
   - `EMAIL_REPLY_TO` — `src/data/workshop.json` lists `roy.getz@eosworldwide.com`. Confirm with Roy before launch.

If `EMAIL_FROM` is unset, `netlify/functions/lib/email.ts` falls back to `Great Boss Workshop <workshop@greatbossworkshop.com>`.

---

## 3. Stripe — live mode

Stripe is the source of truth for sessions, prices, capacity, and purchases. There is no database. Recreate the catalog in **live** mode. Test-mode products do not appear when the site uses live keys.

1. Switch the Stripe Dashboard to **live mode**. Activate the account if needed (business details and payout bank).
2. Enable **US bank account / ACH Direct Debit**. Checkout sends `us_bank_account` or `card` from the payment button the visitor picked (`create-checkout-session.ts`).
3. Create one live Product per real workshop date. Follow `STRIPE_SETUP.md`, with these metadata keys:
   - Required: `workshop_type=great_boss`, `session_date` (`YYYY-MM-DD`), `session_display`, `max_seats`
   - Optional: `location`, `venue`, `address`, `maps_url` (or `webinar_url` when `location=Online`), `time`
4. Add two one-time prices per product, each with `payment_type` `ach` or `card`. Current copy prices are ACH **$950** and card **$979** (`workshop.json`).
5. Copy live keys into Netlify: secret key → `STRIPE_SECRET_KEY`. The publishable key is listed in `.env.example` as `PUBLIC_STRIPE_PUBLISHABLE_KEY`; hosted Checkout does not read it in the current app. Set the live publishable key anyway so the env matches the docs.
6. Create the **live** webhook:
   - URL: `https://roygetz.com/api/stripe-webhook`
   - Events:
     - `checkout.session.completed` — confirmation email, optional GoHighLevel post, class-status rebuild
     - `checkout.session.async_payment_succeeded`
     - `checkout.session.async_payment_failed`
     - `charge.refunded` — class-status rebuild
     - `product.created` — class-status rebuild
     - `product.updated` — class-status rebuild
   - Signing secret → `STRIPE_WEBHOOK_SECRET`
7. Archive or ignore leftover test products. Past `session_date` values are hidden automatically. Sold-out is computed from completed, non-refunded Checkout Sessions.

ACH: `checkout.session.completed` fires when the visitor finishes Checkout, and the confirmation email is sent then. Settlement success/failure arrives later on the async events (those two currently log only).

---

## 4. Optional — GoHighLevel

Purchases can POST to a GoHighLevel inbound webhook. If `GHL_WEBHOOK_URL` is unset, the handler skips the CRM call and checkout still succeeds.

1. In GoHighLevel, create a workflow with an **Inbound Webhook** trigger.
2. Put that URL in Netlify as `GHL_WEBHOOK_URL`.
3. After a live test purchase, confirm the contact/opportunity arrived. A CRM failure is logged and does **not** fail the Stripe webhook.

---

## 5. Netlify — production environment variables

**Site configuration → Environment variables.** Scope production (and deploy previews if those should hit the same APIs). Names below are the ones the code reads, plus the unused publishable key from `.env.example`.

| Variable | Production value |
|---|---|
| `PUBLIC_SITE_URL` | `https://roygetz.com` |
| `STRIPE_SECRET_KEY` | live secret key |
| `STRIPE_WEBHOOK_SECRET` | live webhook signing secret |
| `RESEND_API_KEY` | production Resend key |
| `EMAIL_FROM` | sender on the verified `roygetz.com` domain |
| `EMAIL_REPLY_TO` | reply-to Roy confirmed |
| `ADMIN_API_KEY` | fresh long random string (section 7) |
| `PUBLIC_STRIPE_PUBLISHABLE_KEY` | live publishable key (docs; unused by hosted Checkout) |
| `PUBLIC_POSTHOG_KEY` / `PUBLIC_POSTHOG_HOST` | optional analytics |
| `GHL_WEBHOOK_URL` | optional GoHighLevel inbound webhook |

Netlify injects `URL` and `DEPLOY_PRIME_URL` itself. Class-status rebuild uses those when the request host is missing. Do not add GitHub Actions secrets for reports: `.github/workflows/` on `main` contains only `ci.yml`.

`PUBLIC_*` values are compiled into the static pages. After changing `PUBLIC_SITE_URL` or PostHog keys, **trigger a production deploy**. Server-only keys are read by Functions at runtime; still redeploy after the first full set so the new build and the new function env go out together.

---

## 6. Admin class-status backfill

`/admin` reads one Netlify Blobs document (`workshop-admin` / `class-status`). The sidebar does not scan Stripe on each load. The document is rebuilt in the background after checkout, refund, or product create/update.

After the first production deploy with `ADMIN_API_KEY` set, fill the document once:

```bash
curl -X POST "https://roygetz.com/api/rebuild-class-status-background" \
  -H "x-admin-key: $ADMIN_API_KEY"
```

The HTTP response is **202** as soon as Netlify starts the background function. Wait until the function log says `Class status rebuilt`, then open `/admin`. A wrong key fails in that log and does not fill the document. The same call accepts `?key=` instead of the header.

Then sign in at `https://roygetz.com/admin/` with `ADMIN_API_KEY`. Confirm:

- Session cards show date, location, and seat counts (past classes included)
- Opening a class loads the attendee table
- **Export CSV** downloads that class
- **Report** shows the yearly view (two switchable charts) and the download control for the annual CSV
- **Refund** on a paid row issues a full remaining refund in Stripe

`/admin` is `noindex`. The key is kept in `sessionStorage` and sent as `?key=` on admin API calls.

---

## 7. Rotate credentials used during development

- [ ] New `ADMIN_API_KEY` (`openssl rand -hex 32` or equivalent). Set it in Netlify. Update the backfill command to match.
- [ ] Live Stripe keys only in production. Remove leftover test keys from Netlify production.
- [ ] New production Resend key. Do not reuse a development key.
- [ ] If registrar or dashboard passwords were shared in email or chat during development, rotate them and stop sending credentials that way.
- [ ] Confirm `.env` is gitignored and was never committed.

---

## 8. Pre-launch verification

Use a real card and a real ACH payment on live mode, then refund both.

- [ ] `https://roygetz.com/greatbossworkshop/` lists the live dates, hours, and street address. Empty grid slots stay empty.
- [ ] Pick a date, complete the registration modal, pay by **card**. Stripe Checkout should return to `https://roygetz.com/success/?session_id=…&product=…`.
- [ ] Confirmation email arrives from the `EMAIL_FROM` address, with the `.ics` attachment, correct date, venue or join link, and amount.
- [ ] Stripe webhook delivery for that event is **200**.
- [ ] If GoHighLevel is enabled, the purchase appears there.
- [ ] `/admin` shows the purchase after the class-status rebuild. CSV export works.
- [ ] Refund from `/admin` (or a full refund in Stripe). The seat frees after rebuild. Public seat counts can lag up to the one-hour `list-sessions` cache; `?fresh=1` bypasses that cache.
- [ ] Repeat with **ACH**. Confirmation mail still sends on `checkout.session.completed`.
- [ ] Sold-out: a full session returns **HTTP 409** `{ "error": "sold_out", "remaining": 0 }` from `/api/create-checkout-session`.
- [x] View source on `/` and `/greatbossworkshop/`: canonical and `og:image` use `https://roygetz.com`. Workshop shares use `/images/og-image.jpg`.
- [ ] Cancel from Stripe Checkout currently returns to `{PUBLIC_SITE_URL}/#pricing`. Pricing lives on `/greatbossworkshop/`, so confirm where that cancel link actually lands before announcing.

README test cases §1–8 are the local/full-stack version of these checks.

---

## 9. Content before announcing

- [ ] Replace placeholder testimonials in `src/data/workshop.json`. Current quotes are attributed to “Workshop Attendee”.
- [ ] Set `startDate` in `workshop.json` to the next public workshop datetime (JSON-LD on `/greatbossworkshop/` uses it).
- [ ] Proof live Stripe dates, prices, `max_seats`, and locations against what Roy is actually running.
- [ ] Confirm `EMAIL_FROM` display name and reply-to in a real inbox.
- [ ] Share-card image is already in `public/images/og-image.jpg`. Re-check a social debugger after `PUBLIC_SITE_URL` is `https://roygetz.com`.

The August checklist item about certificate wording (“facilitator” vs “Expert EOS Implementer”) has no matching certificate asset in this repo. Drop it unless a certificate file is added later.

---

## 10. Hand-off

When the boxes above are green, the site, checkout, confirmation mail, and `/admin` are the pieces marketing traffic should hit: `https://roygetz.com` and `https://roygetz.com/greatbossworkshop/`.

---

### What lives where

- **Site + `/api/*`:** Netlify. Pushes to `main` deploy production. Build is `npm run build`, publish `dist`.
- **Sessions, prices, capacity, purchases:** Stripe.
- **Admin class status:** Netlify Blobs, rebuilt from Stripe.
- **Confirmation email:** Resend.
- **Optional CRM:** GoHighLevel inbound webhook.
- **CI:** GitHub Actions `ci.yml` (typecheck, tests, build). No scheduled export or weekly PDF workflow.
- **Secrets:** Netlify environment variables only. This repo does not need GitHub Actions secrets for go-live.
