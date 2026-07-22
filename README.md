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

This repo includes a `render.yaml` blueprint targeting Render's **Free**
plan, so the easiest path is:

1. Make sure you're deploying the branch that actually has this app —
   Render deploys whatever branch you point it at, not necessarily the
   repo's default branch.
2. In the Render dashboard: **New > Blueprint**, pick this repo and that
   branch, and Render will read `render.yaml` and create the web service
   for you, including an auto-generated `SESSION_SECRET`.
3. Or set it up by hand: **New > Web Service**, connect this repo/branch,
   build command `npm install`, start command `npm start`, and set a
   random `SESSION_SECRET` environment variable.

**A note on data persistence:** Render's Free plan doesn't support
persistent disks, and free services spin down after 15 minutes of
inactivity. Every time the service spins back up (or you push a new
deploy), it starts from a fresh filesystem — so `data/db.json` resets and
every account/message is lost. That's an acceptable trade-off for testing
or a casual demo, but if you want accounts and chat history to actually
stick around, you have two options later on:
  - Upgrade the Render service to a **Starter** plan or higher, which adds
    a **Disks** section in the dashboard — mount a disk at, say,
    `/var/data`, and set the `DATA_DIR` environment variable to that path
    (the app already reads `DATA_DIR` if it's set).
  - Or swap the storage layer (`lib/store.js`) for a free hosted database
    (e.g. MongoDB Atlas, Turso, Supabase) instead of a local JSON file.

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
