# EC2 Auto-Deploy (CI/CD) — Banglish Guide

Push to GitHub `main` → **auto deploy** on your AWS EC2 instance. SSH key GitHub Secrets e rakha lage **na** — EC2 ei ekta GitHub Actions **runner** bosano ache, o tai job gulo nije pull kore.

```
git push (main)
      │
      ▼
GitHub Actions  (.github/workflows/deploy.yml)
      │  job ta pathay EC2-er nijer runner e  (label: web-genius)
      ▼
scripts/deploy-ec2.sh  (EC2 te)
      1. checkout → releases/<timestamp>-<sha>/ folder e copy
      2. npm ci + prisma generate + next build   ← build EC2 ei
      3. `current` symlink flip + pm2 restart
      4. /api/health check — fail korle age-er release e auto rollback
      5. purano release prune (last 5 ta)
      │
      ▼
nginx (port 80) → pm2/next (port 3000) → http://<EC2_PUBLIC_IP>/
```

## Folder layout (EC2 te)

```
~/apps/web-genius-dashboard/
├── shared/.env                  ← DATABASE_URL etc. (git e NEI, ekbar bosano)
├── releases/<ts>-<sha>/         ← prottek deploy er immutable build
├── current -> releases/<...>    ← pm2 eita serve kore
└── deploy.log                   ← prottek deploy er log
~/actions-runner/                ← GitHub Actions runner
```

---

## Step 0 — Prerequisites

1. Ubuntu 22.04/24.04 EC2 instance (t2.micro holei cholbe — script swap boshabe; t2.small+ hole aro smooth).
2. **Security Group**: port **22** (SSH) + port **80** (HTTP) open. Port 3000 kholar dorkar nei — nginx pichone theke connect kore.
3. Database: **ekhon ja use hocche sei Postgres** (Neon/Vercel er) — EC2 teo same `DATABASE_URL` use hobe, data thik ei thakbe.

## Step 1 — One-time setup (EC2 te, EKBAR)

```bash
ssh -i <apnar-key.pem> ubuntu@<EC2_PUBLIC_IP>

git clone https://github.com/keramotdms/web-genius-dashboard.git
cd web-genius-dashboard
bash scripts/ec2-one-time-setup.sh
```

Script ta nije-i kore: swap, Node 20, pm2, nginx, first build, pm2 boot-persist.

## Step 2 — DATABASE_URL boshano

```bash
nano ~/apps/web-genius-dashboard/shared/.env
# DATABASE_URL=postgresql://…  (ekhon Neon/Vercel te ja use hocche)
```

Save kore: `pm2 restart web-genius` — tarpor `curl http://127.0.0.1:3000/api/health` diye check korun.

## Step 2.5 — Workflow file check (`deploy.yml`)

CI ta cholte hole repo te `.github/workflows/deploy.yml` thakte hobe. Repo e **e file ta na thakle** (git token er `workflow` scope na thakle push kora jay na), GitHub web UI diye 1 minute e add koren:

1. Repo → **Add file → Create new file**
2. File name: `.github/workflows/deploy.yml`
3. Content: `deploy.yml` file er puro content paste koren (assistant er diye given copy)
4. **Commit changes** (main branch e)

## Step 3 — GitHub runner install (5 minute)

1. Browser: **GitHub repo → Settings → Actions → Runners → New self-hosted runner → Linux x64**
2. GitHub UI je exact version + token dekhay, EC2 te oi command gulo chalan:

```bash
mkdir -p ~/actions-runner && cd ~/actions-runner
curl -o actions-runner-linux-x64-<VERSION>.tar.gz -L \
  https://github.com/actions/runner/releases/download/v<VERSION>/actions-runner-linux-x64-<VERSION>.tar.gz
tar xzf ./actions-runner-linux-x64-<VERSION>.tar.gz
./config.sh --url https://github.com/keramotdms/web-genius-dashboard \
  --token <GH_UI_THEKE_TOKEN> \
  --labels web-genius          # ← ei label ta KINTU lagbe

# persistent service (boot ei auto-start):
sudo ./svc.sh install && sudo ./svc.sh start
```

`--labels web-genius` na dile workflow ta runner khuje pabe na (`runs-on: [self-hosted, web-genius]`).

## Step 4 — Deploy test

```bash
git commit --allow-empty -m "ci: ec2 deploy test" && git push
```

GitHub **Actions** tab → "Deploy to EC2" job green hole → `http://<EC2_PUBLIC_IP>/` e notun code live. Erpor theke **normal push dilei** auto deploy.

---

## Rollback (jodi manually age-er version e jete chao)

```bash
ls -1dt ~/apps/web-genius-dashboard/releases/*/ | head -3   # releases dekhen
ln -sfn ~/apps/web-genius-dashboard/releases/<AGE_ER_TA> ~/apps/web-genius-dashboard/current
pm2 restart web-genius
```

Deploy script health check fail korle **nijei** age-er release e ferot jay.

## Troubleshooting

| Symptom | Karon / fix |
| --- | --- |
| Actions job `Queued` e atke thake | Runner offline ba label mismatch. EC2 te: `cd ~/actions-runner && sudo ./svc.sh status` — label `web-genius` ache kina dekhen |
| Job e `npm ci`/`next build` e `Killed` | RAM shesh → swap ache kina: `swapon --show`. Na thakle `sudo fallocate -l 2G /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile` |
| Site `502 Bad Gateway` | App down: `pm2 status`, `pm2 logs web-genius --lines 50` |
| Health check fail + rollback | `pm2 logs web-genius` — bashi khojon. DB URL bhul hole Step 2 abar korun |
| DB connection error (P1001 etc.) | `~/apps/web-genius-dashboard/shared/.env` er DATABASE_URL + Postgres firewall (Neon IP allow) check |
| Deploy OK kintu purano site | `readlink ~/apps/web-genius-dashboard/current` — notun release dekhacche kina; nginx: `sudo systemctl status nginx` |

## Notes

- **Vercel** ekhono ager moto cholbe — duita alada host, ek e repo theke. EC2 ke main banate chaile Vercel project disconnect kore diben.
- `shared/.env` kokhono git e jabe na — release folder e shudhu symlink hoy.
- Port/domain pore add korle: nginx config e `server_name` + certbot SSL (docs ba chat e bolo, add kore dibo).
- GitHub free plan e public repo runner **free**; private repo hole 2,000 free minutes/month er moddhe e thakbe (runner-minute e x1 multiplier).
