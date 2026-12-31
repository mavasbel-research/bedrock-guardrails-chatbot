# bedrock-guardrails-chatbot

A local Bedrock chatbot with Guardrails: CLI, web UI, SQLite sessions, and resource teardown.

## Screens

Actual local UI running on `127.0.0.1:4020`:

| Light                                                  | Dark                                                 |
| ------------------------------------------------------ | ---------------------------------------------------- |
| ![Running UI light](docs/design/app-running-light.png) | ![Running UI dark](docs/design/app-running-dark.png) |

## Design

Source: [`docs/design/sessions-frontend-design.fig`](docs/design/sessions-frontend-design.fig)

### Desktop screens

![OpenPencil desktop screens](docs/design/sessions-frontend-design-desktop-screens.png)

### States

![OpenPencil states](docs/design/sessions-frontend-design-states.png)

### Components

![OpenPencil components](docs/design/sessions-frontend-design-components.png)

## Run

Requires Node.js >= 26.13.1.

```sh
npm run backend:install
npm run frontend:install
cp backend/.env.example backend/.env
npm run frontend:build
npm run server
```

Open `http://127.0.0.1:3000` (or the `PORT` set in `backend/.env`).

### Development servers

```sh
PORT=4020 npm run server
npm run frontend:dev
```

The frontend dev server runs on `http://127.0.0.1:4021` and proxies `/api` to `http://127.0.0.1:4020`. Set `BACKEND_URL` to override the proxy target.

### CLI

```sh
npm run chat -- --prompt "Hello"
npm run guardrail -- create
npm run teardown -- --prove
```
