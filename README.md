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

- Node.js 20 or later
- npm
- A PostgreSQL database
- Optional provider credentials for the integrations you want to use

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Create a `.env.local` file in the project root:

```dotenv
# Application
NEXT_PUBLIC_APP_URL=http://localhost:3000
BETTER_AUTH_URL=http://localhost:3000

# PostgreSQL
DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/DATABASE

# Better Auth social providers
GITHUB_CLIENT_ID=your_github_oauth_client_id
GITHUB_CLIENT_SECRET=your_github_oauth_client_secret
GOOGLE_CLIENT_ID=your_google_oauth_client_id
GOOGLE_CLIENT_SECRET=your_google_oauth_client_secret

# AI providers
OPENAI_API_KEY=your_openai_api_key
GOOGLE_API_KEY=your_google_api_key

# Integrations
GITHUB_TOKEN=your_github_personal_access_token
GITHUB_WEBHOOK_SECRET=your_github_webhook_secret
TELEGRAM_BOT_TOKEN=your_telegram_bot_token
TELEGRAM_WEBHOOK_SECRET=your_telegram_webhook_secret
NOTION_TOKEN=your_notion_integration_token
NOTION_PARENT_PAGE_ID=your_notion_parent_page_id

# Public URL used for Telegram and GitHub webhook registration
WEBHOOK_BASE_URL=http://localhost:3000
```

`DATABASE_URL`, `BETTER_AUTH_URL`, and at least one configured AI provider are needed for the core app. Other credentials are only required by the integrations that use them.

For Google sign-in, the app requests the `https://www.googleapis.com/auth/calendar.events` scope.

### 3. Initialize the database

```bash
npx prisma generate
npx prisma db push
```

### 4. Start the app

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

To run workflow functions through the local Inngest development environment, start it alongside the Next.js server:

```bash
npx inngest-cli@latest dev
```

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
```
