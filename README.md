# YeahBuddy Fitness

[Open YeahBuddy](https://www.hominhduc.me/) · [Screenshots](#screenshots) · [Run locally](#getting-started) · [Architecture](#architecture) · [Documentation](docs/README.md)

YeahBuddy is a fitness tracker and coaching platform for web and mobile. A coach can assign a training program, set nutrition targets for a date range and review a trainee's weekly progress. Trainees can also train independently, log sets offline and sync them when they reconnect.

The interface supports Vietnamese and English. [Install the PWA](https://www.hominhduc.me/install?lang=en) to launch it from a phone's home screen.

## Roles and features

| Role | Start page | Workflows |
| --- | --- | --- |
| Trainee | `/dashboard` | Plan sessions, log sets and meals, track weight and personal records, connect with a coach. |
| Coach | `/coach` | Build and assign programs, review logs, export program reports and compare daily intake with nutrition targets. |
| Admin | `/admin` | Review coach applications, manage accounts and shared exercise and food libraries, inspect audit logs. |

## Screenshots

These [screenshots](docs/screenshots/) show the Vietnamese interface with fictional demo accounts. See the [capture guide](scripts/screenshots/README.md) to reproduce them.

### Trainee – mobile

| Dashboard | Workout session | Meal tracking | Progress |
| --- | --- | --- | --- |
| <img src="docs/screenshots/mobile-dashboard.png" width="200" alt="Trainee dashboard with today's workout, quick actions and readiness" /> | <img src="docs/screenshots/mobile-workout-session.png" width="200" alt="Live workout session logging sets, reps, weight and RIR" /> | <img src="docs/screenshots/mobile-meals.png" width="200" alt="Daily calories and macros against the goal" /> | <img src="docs/screenshots/mobile-progress.png" width="200" alt="Weekly readiness ring and body weight trend" /> |

### Trainee – desktop

| Dashboard | Progress |
| --- | --- |
| <img src="docs/screenshots/trainee-dashboard.png" alt="Desktop dashboard: today's workout, readiness, nutrition, weekly progress and recent activity" /> | <img src="docs/screenshots/trainee-progress.png" alt="Progress: weekly summary, body weight trend and 90-day stats" /> |

### Coach and admin

| Coach dashboard | Trainee detail |
| --- | --- |
| <img src="docs/screenshots/coach-dashboard.png" alt="Coach dashboard: weekly overview, pending requests and training rhythm" /> | <img src="docs/screenshots/coach-trainee-detail.png" alt="Trainee detail: adherence, check-in, readiness and strength trends" /> |
| **Program builder** | **Admin overview** |
| <img src="docs/screenshots/coach-program-builder.png" alt="Program builder with the weekly structure of a 6-week program" /> | <img src="docs/screenshots/admin-dashboard.png" alt="Admin overview: users, activity charts, newest users and pending approvals" /> |

---

## Architecture

![YeahBuddy request paths from the PWA through Next.js and Express to Supabase and optional services](docs/architecture/system.png)

[Excalidraw source](docs/architecture/system.excalidraw) · [View SVG](docs/architecture/system.svg) · [AI use cases, sequences, ERD and classes](docs/architecture/fitness-platform-diagram.drawio)

1. **Browser and PWA.** React 19 and TanStack Query manage the interactive UI and server data. The service worker and IndexedDB support offline workout logging.
2. **Next.js 16.** The App Router renders pages on the server. Browser requests to `/backend/api/*` are [rewritten](next.config.mjs) to Express at `/api/*`. Server components [call the API directly](lib/supabase/config.ts).
3. **Express 4.** The API verifies the Supabase access token on protected requests, checks role and resource access, and runs the [domain services](backend/src/services/). The backend process also [starts background workers](backend/src/index.ts) for agent runs, notifications and scheduled syncs.
4. **Persistence.** Prisma 6 reads and writes [PostgreSQL application data](backend/prisma/schema.prisma). Supabase Auth manages identity and Supabase Storage holds assets such as profile photos.

### Optional integrations

- Anthropic or OpenAI for workout and meal planning.
- Google Sheets and Drive for importing programs and exporting reports.
- Huawei Health for activity and recovery data.
- Web Push for reminders and Cloudinary for exercise media.

## Developer guide

| Task | Reference |
| --- | --- |
| Set up a local environment | [Getting started](#getting-started) · [Environment variables](#environment-variables) · [Database setup](#database-setup) |
| Navigate the codebase | [Repository structure](#repository-structure) · [API overview](#api-overview) · [Feature plans](docs/README.md#feature-plans) |
| Develop and verify changes | [Useful scripts](#useful-scripts) · [Testing and quality](#testing-and-quality) · [Project conventions](#project-conventions) |
| Ship or contribute | [Deployment](#deployment-notes) · [Contributing](#contributing) · [Security](#security) · [License](#license) |

## Repository Structure

```text
.
├── app/                         # Next.js App Router pages and layouts
│   ├── (shell)/                 # Authenticated app shell
│   ├── auth/callback/           # Supabase OAuth/email callback
│   ├── reset-password/          # Password reset flow
│   └── page.tsx                 # Public landing page
├── components/                  # Feature UI and shadcn/ui primitives
├── lib/                         # Frontend API clients, auth, i18n, types
├── public/                      # Static assets
├── docs/                        # Architecture, screenshots and feature plans
├── backend/
│   ├── prisma/                  # Canonical Prisma schema and migrations
│   ├── src/
│   │   ├── config/              # Environment parsing
│   │   ├── lib/                 # Prisma, Supabase, AI, provider utilities
│   │   ├── middleware/          # Error handler, validation, rate limits
│   │   ├── routes/              # Express routers
│   │   ├── services/            # Business logic
│   │   └── scripts/             # Seed/admin/helper scripts
│   ├── Dockerfile
│   └── package.json
├── docker-compose.yml           # Backend production-style service
├── next.config.mjs              # Frontend config and backend rewrite
├── package.json                 # Frontend/root scripts
└── README.md
```

> Note: `backend/prisma/` is the canonical Prisma folder. Do not create new migrations in the root-level `prisma/` folder if one exists in your checkout.

---

## Getting Started

### Prerequisites

- Node.js 22 recommended
- npm
- A Supabase project with Auth and PostgreSQL enabled
- Optional: Anthropic or OpenAI key for AI features

### 1. Clone the Repository

```bash
git clone https://github.com/hominhduc-dev/fitness-webapp-platform.git
cd fitness-webapp-platform
```

### 2. Install Dependencies

```bash
npm ci
npm --prefix backend ci
```

### 3. Create Environment Files

```bash
cp .env.local.example .env.local
cp backend/.env.example backend/.env
```

Fill in the Supabase and database values described below.

### 4. Generate Prisma Client

```bash
npm run prisma:generate
```

### 5. Apply Database Migrations

For a new local/dev database:

```bash
npm run prisma:migrate
```

For production or CI deploys:

```bash
npm run prisma:deploy
```

### 6. Seed Optional Reference Data

```bash
npm run seed:exercises
npm run seed:foods
npm --prefix backend run seed:program-templates -- --dry-run --author-email coach@example.com
```

Starter program templates are also seeded on every backend deploy, once
`backend/.env` on the VPS sets `PROGRAM_TEMPLATES_AUTHOR_EMAIL` (a coach account).
Only templates new to the catalog are added. Optional: `PROGRAM_TEMPLATES_OVERRIDES`
(`slot=variationId,…`) and `PROGRAM_TEMPLATES_ACCEPT_FUZZY=true`; see
`backend/src/scripts/seed-program-templates.ts`.

### 7. Start the Apps

Open two terminals:

```bash
npm run dev
```

```bash
npm run dev:backend
```

Visit [http://localhost:3000](http://localhost:3000). Express listens on port 4000 by default. The [backend launcher](scripts/dev-backend.mjs) can also open an SSH tunnel when `DEV_DB_SSH_TUNNEL` is configured.

---

## Environment Variables

### Frontend: `.env.local`

```bash
NEXT_PUBLIC_APP_URL=http://localhost:3000
NEXT_PUBLIC_API_URL=http://localhost:4000
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-anon-or-publishable-key
NEXT_PUBLIC_TURNSTILE_SITE_KEY=your-cloudflare-turnstile-site-key
```

### Backend: `backend/.env`

Required for the core app:

```bash
PORT=4000
FRONTEND_URL=http://localhost:3000

DATABASE_URL=postgresql://...
DIRECT_URL=postgresql://...

SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SUPABASE_ANON_KEY=your-anon-or-publishable-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
```

Optional integrations:

```bash
# AI generation
AI_PROVIDER=anthropic
AI_MODEL=claude-haiku-4-5-20251001
ANTHROPIC_API_KEY=
OPENAI_API_KEY=
AI_API_KEY=
AI_BASE_URL=
AI_JSON_MODE=true

# n8n workout-log export
N8N_LOGS_WEBHOOK_URL=

# Google Sheets program import
GOOGLE_OAUTH_CLIENT_ID=
GOOGLE_OAUTH_CLIENT_SECRET=
GOOGLE_OAUTH_REDIRECT_URI=http://localhost:3000/backend/api/coach/google/callback
GOOGLE_TOKEN_ENCRYPTION_KEY=

# Huawei Health Service Kit (optional)
HUAWEI_CLIENT_ID=
HUAWEI_CLIENT_SECRET=
HUAWEI_OAUTH_REDIRECT_URI=http://localhost:3000/backend/api/integrations/huawei/callback
HUAWEI_HEALTH_API_BASE=https://health-api.cloud.huawei.com
HUAWEI_TOKEN_ENCRYPTION_KEY=

# Web push notifications (VAPID)
VAPID_PUBLIC_KEY=
VAPID_PRIVATE_KEY=
VAPID_SUBJECT=mailto:notifications@yeahbuddy.fit

# Cloudinary (exercise media hosting and sync scripts)
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
```

Never expose or commit `SUPABASE_SERVICE_ROLE_KEY`, database URLs, OAuth secrets, or AI API keys.

---

## Database Setup

This project uses Prisma migrations under `backend/prisma/migrations`.

Common commands:

```bash
npm run prisma:generate   # Generate Prisma Client
npm run prisma:migrate    # Create/apply migrations in development
npm run prisma:deploy     # Apply existing migrations in production/CI
npm run prisma:studio     # Open Prisma Studio
```

For Supabase, use:

- `DATABASE_URL`: pooled connection, usually PgBouncer on port `6543`
- `DIRECT_URL`: direct database connection, usually port `5432`, used for migrations

If the schema changes, always commit:

- `backend/prisma/schema.prisma`
- the generated migration folder under `backend/prisma/migrations`

You do not commit generated Prisma Client files from `node_modules`.

---

## Useful Scripts

### Root

| Script | Description |
|---|---|
| `npm run dev` | Start Next.js dev server on port `3000` |
| `npm run build` | Build the frontend |
| `npm run start` | Start the built frontend |
| `npm run lint` | Run ESLint |
| `npm run typecheck` | Generate Next types and run TypeScript checks |
| `npm run test` | Run Vitest tests |
| `npm run dev:backend` | Start the backend through the root script |
| `npm run build:backend` | Build the backend |
| `npm run prisma:generate` | Generate Prisma Client for backend |
| `npm run prisma:migrate` | Run Prisma migration dev |
| `npm run prisma:deploy` | Deploy Prisma migrations |
| `npm run seed:exercises` | Seed exercise data |
| `npm run seed:foods` | Seed food data |
| `npm --prefix backend run seed:program-templates` | Seed starter program templates (`--dry-run` / `--apply`) |
| `npm run create:admin` | Create an admin account |
| `npm run screenshots` | Retake the README screenshots with demo data ([details](scripts/screenshots/README.md)) |

### Backend

| Script | Description |
|---|---|
| `npm --prefix backend run dev` | Start Express with `tsx watch` |
| `npm --prefix backend run build` | Compile TypeScript to `backend/dist` |
| `npm --prefix backend run start` | Run the compiled backend |
| `npm --prefix backend run typecheck` | Backend TypeScript check |
| `npm --prefix backend run test` | Backend Vitest suite |
| `npm --prefix backend run prisma:validate` | Validate Prisma schema |

---

## Testing and Quality

Recommended checks before opening a PR:

```bash
npm run lint
npm run typecheck
npm run test
npm --prefix backend run typecheck
npm --prefix backend run test
npm run build
npm run build:backend
```

The backend test suite covers:

- environment parsing and production fail-fast behavior
- error envelope formatting
- request validation
- auth and registration behavior
- AI output validation
- nutrition helpers
- workout and coach-domain business logic

Tests are designed to avoid reading your real `.env` during test runs.

---

## API Overview

The [Express router](backend/src/routes/index.ts) mounts these route groups under `/api`. Browser requests use the `/backend` prefix.

### Health and authentication

- `GET /api/health`
- `GET /api/health/database`
- `GET /api/health/supabase`
- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/refresh`
- `POST /api/auth/forgot-password`

### Trainee endpoints

- `/api/dashboard`
- `/api/workouts`
- `/api/meals`
- `/api/foods`
- `/api/progress`
- `/api/integrations/huawei` (Huawei Health connection and sync)
- `/api/exercises`
- `/api/notifications`
- `/api/ai`

### Coach endpoints

- `/api/coach/dashboard`
- `/api/coach/programs`
- `/api/coach/trainees`
- `/api/coach/trainees/:traineeId/program-reports`
- `/api/coach/trainees/:traineeId/nutrition/weeks`
- `/api/coach/exercises`
- `/api/coach/requests`
- `/api/coach/workout-logs/:id/comments`
- `/api/coach/google` (Google Sheets connect and import)

### Admin endpoints

- `/api/admin/dashboard`
- `/api/admin/users`
- `/api/admin/connections`
- `/api/admin/programs`
- `/api/admin/exercises`
- `/api/admin/audit-logs`

### Response format

Most API responses follow this shape.

```json
{
  "data": null,
  "error": null,
  "meta": null
}
```

Some legacy/auth endpoints return flatter resource payloads. New endpoints should prefer the envelope.

---

## Project Conventions

- Use Prisma for database access. Raw SQL belongs in migration files only.
- Keep database migrations in `backend/prisma/migrations`.
- Backend errors should use `AppError` or a subclass.
- 5xx errors should not expose internal details to clients.
- Frontend components use named exports where practical.
- Keep service-role keys and provider secrets server-side only.
- Commit messages follow Conventional Commits, for example `feat(workout): add weekly schedule view`.

---

## Deployment Notes

The frontend and backend can be deployed separately.

### Frontend

The frontend is a standard Next.js app. Set:

```bash
NEXT_PUBLIC_APP_URL=https://your-domain.example
NEXT_PUBLIC_SITE_URL=https://your-domain.example
NEXT_PUBLIC_API_URL=https://your-backend-domain.example
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=...
NEXT_PUBLIC_TURNSTILE_SITE_KEY=...
```

`NEXT_PUBLIC_TURNSTILE_SITE_KEY` is public. Store its matching secret only in Supabase Dashboard → Authentication → Attack Protection. Deploy the frontend variable before enabling CAPTCHA protection in Supabase.

### Backend

The repository includes a production-style Docker setup:

```bash
docker compose build backend
docker compose run --rm backend npx prisma migrate deploy
docker compose up -d backend
```

After every schema change, deploy code and Prisma migrations together. A common production failure is running migrations against the database while the backend container still uses an older generated Prisma Client.

---

## Contributing

Contributions are welcome.

Good first areas:

- UI polish and accessibility
- Vietnamese and English copy improvements
- test coverage around coach and trainee workflows
- documentation improvements
- import/export integrations
- performance improvements for Prisma queries

Suggested workflow:

1. Fork the repository.
2. Create a branch from `main`.
3. Make a focused change.
4. Run the checks in [Testing and Quality](#testing-and-quality).
5. Open a pull request with a clear description and screenshots for UI changes.

Please do not include real user data, credentials, screenshots with private data, or production `.env` values in issues or pull requests.

---

## Security

If you find a security issue, please do not open a public issue with exploit details. Contact the maintainer privately first.

Important reminders for local and production setups:

- Never commit `.env`, database URLs, API keys, or OAuth secrets.
- Never expose `SUPABASE_SERVICE_ROLE_KEY` to browser code.
- Review Supabase RLS and table access before exposing a new table through public APIs.
- Keep auth and authorization checks server-side.

---

## Third-party Assets

The body map SVG data used by `components/body/` is derived from [`react-native-body-highlighter`](https://github.com/HichamELBSI/react-native-body-highlighter), MIT licensed.

Generated files should be regenerated through the project scripts instead of edited by hand.

---

## License

This repository does not currently include a project license.
