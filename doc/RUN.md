# Rectifier v1 Run Guide

Rectifier is a fully client-side JSON validation, repair, formatting,
conversion, and inspection tool. It requires no backend, database, sidecar, or
AI service.

## Prerequisites

- **Node.js** `^20.19.0 || ^22.13.0 || >=24.0.0`
- **npm** ≥ 9
- **Docker** with Compose (optional — for containerized startup)
- **Chromium for Playwright** (only for browser tests):
  `npx playwright install chromium`

## Quick Start

```bash
# Install the locked dependencies
npm ci

# Start development server
npm run dev
```

Open `http://localhost:5173` in your browser.

## Available Commands

| Command | Description |
| --- | --- |
| `npm run dev` | Start Vite development server with HMR |
| `npm run build` | Production build to `dist/` |
| `npx vite preview` | Serve the production build at `http://localhost:4173` |
| `npm test` | Run unit tests in watch mode (Vitest) |
| `npm test -- --run` | Run all unit tests once, then the speed tests |
| `npm run e2e` | Run Playwright browser tests |
| `npm run typecheck` | TypeScript type checking |
| `npm run lint` | ESLint code quality checks |
| `npm run format:check` | Prettier formatting check |
| `npx prettier --write .` | Format all files with Prettier |
| `npm run architecture` | Dependency-cruiser architecture check |

### Testing

```bash
# Run all unit tests
npm test -- --run

# Run only the speed tests (they have time limits)
npm test -- --run --project speed

# Run specific test file
npm test -- --run tests/components/App.test.tsx
```

The speed tests are in `tests/speed/`. They run after the other tests, one file at
a time. They can still fail on a machine that is busy with other work.

### End-to-End Testing

Playwright builds the app and serves it on port 4173. A server that already runs
on that port is used as it is, unless `CI` is set.

```bash
# Build and run all e2e tests
npm run e2e

# Run a specific e2e test file
npx playwright test e2e/rectifier.spec.ts

# Run e2e tests with visible browser
npx playwright test --headed
```

## Docker

```bash
# Check the Compose file
docker compose config

# Build and start the Docker Compose service
docker compose up --build

# Open http://localhost:8080
```

The Docker Compose setup uses a single `app` service that builds and serves
the static client from an nginx-based container.

## Project Structure

```
src/
  app/             Application shell (App.tsx)
  components/      React components (editor, errors, layout, result, schema, ui)
  domain/          Shared TypeScript types and contracts
  engine/          Exact JSON reader and strict repair engine
  hooks/           React hooks (workspace, repair, processing, persistence)
  lib/             Small general helpers (cn, files, sampleJson)
  state/           Workspace reducer and action eligibility
  styles/          Global CSS (Tailwind, design tokens, paper texture)
  worker/          Web Worker handlers for validation, repair, format, convert, schema
e2e/               Playwright browser tests
tests/             Vitest unit and component tests
doc/               Documentation, plans, execution reports
```

## No Backend Required

Rectifier runs entirely in the browser. No server, database, API, or AI service
is needed. All processing happens in a Web Worker. User data never leaves the
browser.

## Troubleshooting

- **Port in use:** Change the port with `npm run dev -- --port 3000`. For Docker,
  change the left number of `8080:80` in `docker-compose.yml`.
- **Tests fail:** Check `node -v` against `^20.19.0 || ^22.13.0 || >=24.0.0` and
  run `npm ci`. If only speed tests fail, run them again on an idle machine.
- **Playwright fails:** Install browsers with `npx playwright install chromium`.
- **Docker issues:** Ensure Docker is running and you have permissions.
