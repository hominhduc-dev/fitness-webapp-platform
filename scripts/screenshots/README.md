# README screenshots

Retakes the screenshots in [`docs/screenshots/`](../../docs/screenshots) from the running app with fictional demo data.

```bash
npm run screenshots                 # first run, on an empty demo database
npm run screenshots -- --reset      # later runs: drop and recreate the demo database
npm run screenshots -- --locale en  # English UI
npm run screenshots -- --only mobile-dashboard,admin-dashboard
```

A full run takes about 3 minutes, most of it `next dev` compiling each route the first time.

## Requirements

- `npm install` in the root and in `backend/`, then `npm run prisma:generate`.
- A local PostgreSQL. The script creates and seeds `yeahbuddy_screenshots` at `postgresql://postgres:postgres@127.0.0.1:5432`; set `SCREENSHOT_DATABASE_URL` to use another one. It refuses any host other than localhost, so it cannot write demo data into a real database.
- Playwright with Chromium, local or global: `npm i -g playwright && npx playwright install chromium`.
- Ports 3010, 4010 and 54329 free. Stop your own `npm run dev` first if Next.js complains about another dev server in the same folder.

No Supabase project, API key or network service is needed.

## What it does

| Step | File |
| --- | --- |
| Applies the migrations, then the part of `schema.prisma` the migrations do not have yet, then `seed:foods` | `run.mjs` |
| Starts a fake Supabase Auth that signs tokens for the demo users only | `fake-auth.mjs` |
| Starts the Express API and `next dev` with explicit env values, so `backend/.env` cannot point them at real services (AI, SMTP, push, n8n, Huawei and the schedulers are off) | `run.mjs` |
| Seeds users, an exercise library, a 6-week program, body weight and two weeks of meals through Prisma | `seed.mjs` |
| Creates workout logs, recovery check-ins and a coach comment through the API, so streaks, PRs, volume and readiness are the app's own numbers | `seed.mjs` |
| Signs in by cookie as trainee, coach or admin, screenshots each screen and writes palette PNGs (mobile 585 px wide, desktop 1440 × 900) | `run.mjs` |

Dates are relative to today (Asia/Ho_Chi_Minh): the program starts on the Monday three weeks ago, so today is in week 4 and always has a workout. `next-env.d.ts`, which `next dev` rewrites, is restored at the end.

## Demo accounts

All fictional, on `@demo.yeahbuddy.fit`:

| Role | Name | Notes |
| --- | --- | --- |
| Trainee | Nguyễn Văn An | Main account: program, 14 logs, meals, weight, check-ins |
| Trainee | Lê Thu Hà, Phạm Quốc Bảo | Same program, fewer logs |
| Trainee | Đỗ Minh Châu | Coached, no program yet |
| Trainee | Võ Hoàng Long | Pending coach request |
| Coach | Trần Minh Khoa | Owns the programs |
| Admin | Quản trị viên | |

## Adding a screen

Add a row to `SHOTS` in `run.mjs` (`[file name, role, "mobile" | "desktop", path]`), run with `--reset --only <file name>`, then reference the PNG from the main README.
