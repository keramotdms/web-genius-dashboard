# Deploy to Render.com

Vercel paused → move the dashboard to Render. Everything repo-side is already
prepared; you only click through the Render dashboard once.

**What is already in the repo (nothing for you to write):**

| File | Purpose |
| --- | --- |
| `render.yaml` | Render Blueprint — defines build, start, health check and env vars |
| `package-lock.json` | Frozen dependency versions so every deploy builds the same tree |
| `.env` removed from git | `DATABASE_URL`/`GEMINI_API_KEY` were tracked in git — now untracked (file stays on your laptop, never pushed again) |

---

## 1. Values you need (2 pieces of text)

| Env var | Where to get it | Required? |
| --- | --- | --- |
| `DATABASE_URL` | Your **Neon** dashboard (neon.tech) → your project → **Connect** → copy the pooled connection string. Same value the Vercel deployment used. | **Yes** |
| `GEMINI_API_KEY` | Your Gemini key (Google AI Studio, or from Vercel → Settings → Environment Variables if the Vercel dashboard still opens). | Optional — AI features only |

The database itself stays on Neon — **no data migration, no export/import**.
Render just connects to the same Postgres, so all orders, roster, targets and
messages stay exactly as they are.

## 2. Deploy — Blueprint way (recommended, ~2 clicks)

1. Sign in at <https://dashboard.render.com> with **GitHub**.
2. **New +** → **Blueprint**.
3. Pick the repo `keramotdms/web-genius-dashboard` (grant access if asked).
4. Render reads `render.yaml` and asks for the `sync: false` values:
   paste `DATABASE_URL` (Neon) and `GEMINI_API_KEY`.
5. **Apply** → the first build runs (~5–10 min: `npm ci` → `prisma generate`
   → `next build` → standalone copy).
6. When it goes live you get a URL like
   `https://web-genius-dashboard-xxxx.onrender.com`.

## 3. Deploy — manual way (if you skip the Blueprint)

**New + → Web Service** → connect the repo, then:

| Setting | Value |
| --- | --- |
| Runtime | Node |
| Branch | `main` |
| Build command | `(npm ci --no-audit --no-fund || npm install --no-audit --no-fund) && npx prisma generate && npm run build && mkdir -p .next/standalone/public .next/standalone/.next/static && cp -r public/. .next/standalone/public/ && cp -r .next/static/. .next/standalone/.next/static/` |
| Start command | `node .next/standalone/server.js` |
| Health Check Path | `/api/health` |
| Environment variables | `DATABASE_URL`, `GEMINI_API_KEY` (optional), `NODE_VERSION=22.17.0`, `NEXT_TELEMETRY_DISABLED=1`, `HOSTNAME=0.0.0.0` |

## 4. Verify after the first deploy

Open `<your-render-url>/api/health` — every check should be `ok: true`
(database, schema, sheet, AI key). Then open the dashboard itself. Render
auto-deploys **every push to `main`** from then on (same as the EC2 runner —
both can run in parallel, they don't conflict).

## 5. Free plan — know the two limits

| Limit | Effect | Fix |
| --- | --- | --- |
| **Sleeps after 15 min idle** | First visitor waits ~30–60 s while it wakes (later requests are fast) | Upgrade the service to **Starter ($7/mo)** — always on |
| **512 MB build memory** | `next build` can die with `Killed` / OOM during deploy | Upgrade to **Starter** (2 GB) — builds reliably |

Starter also removes the wake-up delay, so the dashboard feels consistently
fast. If you want to stay on $0 hosting instead, the EC2 + PM2 setup
(`docs/DEPLOY-EC2.md`) is the always-on free alternative.

## 6. Optional: custom domain

Render Dashboard → your service → **Settings → Custom Domains** → add your
domain → create the `CNAME` record it shows. HTTPS certificate is issued
automatically, also on the free plan.

## 7. Security note

`.env` (with the real Neon password and Gemini key) was committed to git in
the past; this push stops tracking it, but **old commits still contain it**.
If the GitHub repo is (or becomes) public, rotate the Neon password and the
Gemini key. On Render the secrets live only in the dashboard env vars.
