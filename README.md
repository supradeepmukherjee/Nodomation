# Nodomation

Nodomation is a visual workflow automation app for connecting triggers, AI, routing logic, and external actions. Build workflows on a canvas, run them manually or from a webhook, and monitor each execution step.

## Features

- Drag-and-drop workflow canvas built with React Flow
- Manual, webhook, Telegram, and GitHub triggers
- OpenAI and Google Gemini AI nodes
- HTTP requests and data mapping
- IF and switch routing
- Telegram, GitHub Issues, Notion, and Google Calendar actions
- Ready-to-use workflow templates
- GitHub and Google OAuth sign-in
- Persistent workflows and execution history with PostgreSQL
- Background workflow execution with Inngest

## Tech stack

- Next.js 16 with the App Router
- React 19
- TypeScript
- React Flow
- Tailwind CSS and shadcn/ui
- PostgreSQL and Prisma
- Better Auth
- Inngest
- LangChain model integrations

## Getting started

### Prerequisites

- Node.js 22.12+ (22.x or 24.x recommended)
- npm
- A PostgreSQL database
- Optional provider credentials for the integrations you want to use

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Copy `.env.example` to `.env.local`. Set the database URL, app URLs, a random Better Auth secret of at least 32 bytes, and OAuth credentials for sign-in. Configure AI and action providers only as needed. Prisma loads shell variables first, then `.env.local`, then `.env`.

Set the corresponding webhook secret for GitHub and Telegram. Both reject requests when their secret is missing. Use a public HTTPS webhook URL and reactivate Telegram workflows after rotating the secret. For a development tunnel, put its hostname in `ALLOWED_DEV_ORIGINS`.

For Google sign-in, the app requests the `https://www.googleapis.com/auth/calendar.events` scope.

### 3. Initialize the database

```bash
npx prisma generate
npx prisma migrate deploy
```

### 4. Start the app

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

To run workflow functions through the local Inngest development environment, start it alongside the Next.js server:

```bash
npx inngest dev
```

Use the committed migrations on a fresh database. If an existing database was initialized with db push, baseline its schema before applying migrations. For production, remove INNGEST_DEV and configure the Inngest event and signing keys.

## Request limits

Webhook bodies must be JSON objects. Configure a generic webhook node secret and send it in the x-webhook-secret header to require authentication. A blank generic secret leaves the endpoint public. Each process accepts up to 120 deliveries per minute per workflow endpoint or shared provider endpoint. Use a gateway for shared limits across replicas and request size limits.

HTTP nodes allow public HTTP and HTTPS destinations, reject redirects and embedded credentials, and use a 15-second timeout and a 5 MiB response limit. Server-level integration tokens are shared by workflow authors. Restrict access to trusted users.

## Workflow nodes

### Triggers

- **Manual Trigger** - Run a workflow with test JSON
- **Webhook Trigger** - Start from `POST`/`PUT` requests sent to a workflow URL
- **Telegram Trigger** - Start from Telegram messages
- **GitHub Trigger** - Start from GitHub webhook events

### Transform and routing

- **Set Fields** - Map or rename values between nodes
- **IF** - Route execution based on an exact value match
- **Switch** - Route execution to named cases or a default branch

### AI

- **AI** - Generate content with OpenAI or Google Gemini

### Actions

- **HTTP Request** - Call a REST API
- **Telegram Send** - Send a Telegram message
- **GitHub Create Issue** - Create an issue in a repository
- **Notion Create Page** - Create a Notion page
- **Google Calendar Event** - Create a connected Google Calendar event

## Scripts

```bash
npm run dev    # Start the Next.js development server
npm run build  # Create a production build
npm run start  # Start the production server
npm run lint   # Run ESLint
npm run typecheck
npm test       # Unit and mocked integration tests
npm run test:e2e # Production browser and API tests
```

## End-to-end tests

Use a disposable local PostgreSQL instance at `postgresql://tester@127.0.0.1:55439/postgres` as in the CI workflow. Set DATABASE_URL to that exact URL in the shell, run `npx prisma migrate deploy`, then `npm run build` and `npx playwright install chromium`. Run `npm run test:e2e`. Playwright starts Next.js on port 3198 and Inngest on 18288. The tests create temporary users and workflows and remove them afterward. If npm skipped the Inngest installer, run `npm rebuild --ignore-scripts=false inngest-cli`.
