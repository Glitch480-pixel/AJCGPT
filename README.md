# Chat.io

A small, private, real-time messaging app. Built with Node.js, Express, and
Socket.io — no external accounts, no email required. Sign up with just a
username and password, search for other people by username, and chat in
real time.

- **`/signup`** / **`/login`** — create an account or log in with a
  username and password.
- **`/chat`** — the main app: search for people, start conversations, chat
  in real time, and customize the look of the app.

## Features

- Simple username + password accounts (passwords are hashed with bcrypt).
- Search for other users by username and start a conversation instantly.
- Real-time messaging over WebSockets, with typing indicators and online
  status.
- Unread message badges, browser notifications, and a live unread count in
  the tab title, so you always know when a message comes in.
- Favorite conversations to pin them to the top of your list.
- Fully customizable appearance: pick an accent color, a chat bubble color,
  or dark/light mode, from presets or a custom color picker. Preferences
  are saved to your account.
- Responsive layout that works on both desktop and mobile.

## Setup

```bash
npm install
cp .env.example .env
# edit .env and set SESSION_SECRET to a long random string
npm start
```

The server listens on `PORT` (default `3000`). Visit `http://localhost:3000/`
— you'll be redirected to sign up or log in, then land on `/chat`.

## Environment variables

| Variable         | Description                                              | Default            |
|-------------------|------------------------------------------------------------|---------------------|
| `PORT`            | HTTP port to listen on                                      | `3000`              |
| `SESSION_SECRET`  | Secret used to sign the session cookie                      | random              |
| `DATA_DIR`        | Directory the JSON data store is written to                 | `./data`            |

## Deploying to Render

This repo includes a `render.yaml` blueprint, so the easiest path is:

1. Push this branch to GitHub (already done if you're reading this from the
   repo) and make sure it's the branch/PR you actually want Render to build
   — Render deploys whatever branch you point it at, not necessarily the
   repo's default branch.
2. In the Render dashboard: **New > Blueprint**, pick this repo, and Render
   will read `render.yaml` and create the web service for you — including a
   1GB persistent disk mounted at `/var/data` (set via `DATA_DIR`) so
   accounts and messages survive deploys and restarts, and an
   auto-generated `SESSION_SECRET`.
3. If you'd rather set it up by hand instead of using the blueprint: **New
   > Web Service**, connect this repo/branch, build command `npm install`,
   start command `npm start`, add a disk mounted at `/var/data`, and set
   `DATA_DIR=/var/data` plus a random `SESSION_SECRET` in the environment
   variables.

Without a persistent disk, Render's filesystem is wiped on every deploy —
you'd lose every account and message each time you push. The `DATA_DIR` env
var exists specifically so the JSON store can live on a mounted disk instead
of the ephemeral container filesystem.

## How it works

- Accounts and messages are stored in `data/db.json`, a small JSON file
  loaded into memory and written back on every change. This app is built
  for a small, private group of people, so there's no database server to
  run — just don't delete `data/db.json` if you want to keep your history.
- Auth uses a normal server-side session (Express session + password
  login, passwords hashed with bcrypt); the same session is shared with
  Socket.io so the server can verify a socket belongs to a logged-in user
  before letting it send or receive messages.
- Each pair of users has one running conversation. Messages are delivered
  instantly over Socket.io to every open tab/device for both people.
- Unread counts and read state are tracked per-user so badges and browser
  notifications stay accurate across devices.
- Appearance settings (accent color, bubble color, light/dark mode) are
  saved to your account, so they follow you across devices; they're also
  cached in `localStorage` for an instant, flash-free load.
