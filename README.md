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

| Variable         | Description                              | Default    |
|-------------------|-------------------------------------------|------------|
| `PORT`            | HTTP port to listen on                    | `3000`     |
| `SESSION_SECRET`  | Secret used to sign the session cookie    | random     |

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
