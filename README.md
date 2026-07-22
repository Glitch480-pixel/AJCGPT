# AJCGPT

A 2-page real-time chat "prank" app built with Node.js + Express + Socket.io.

- **`/`** — a generic-looking AI chatbot UI (title: AJCGPT). Visitors type messages,
  see their own bubbles, and a "thinking..." typing indicator while waiting for a reply.
- **`/operator`** — a password-protected console. It lists every visitor currently
  chatting (with a short, distinct visitor ID/label), shows their messages in
  real time, and lets you type replies that are pushed back to that visitor's
  chat window — after a short artificial delay and typing indicator, so it
  looks like an AI is generating the response.

Multiple visitors can be connected at once; each gets their own session ID so
you can tell them apart on the operator page.

## Setup

```bash
npm install
cp .env.example .env
# edit .env and set OPERATOR_PASSWORD to something only you know
npm start
```

The server listens on `PORT` (default `3000`). Visit `http://localhost:3000/`
for the chat page and `http://localhost:3000/operator` for the operator
console.

## Environment variables

| Variable            | Description                                              | Default    |
|---------------------|-----------------------------------------------------------|------------|
| `PORT`               | HTTP port to listen on                                    | `3000`     |
| `OPERATOR_PASSWORD`  | Password required to access `/operator`                   | `changeme` |
| `SESSION_SECRET`     | Secret used to sign the session cookie                    | random     |

## How it works

- Each visitor's browser stores a `visitorId` in `localStorage` so refreshing
  the page keeps the same conversation thread.
- The operator page authenticates via a normal server-side session (Express
  session + password login); the same session is shared with Socket.io so
  the server can verify a socket really belongs to a logged-in operator
  before letting it read visitor messages or send replies.
- When the operator sends a reply, the server immediately emits a typing
  indicator to that visitor, waits a randomized ~1-2.7s delay, then delivers
  the message — simulating an AI "thinking" before responding.
- All conversation state is kept in memory, so restarting the server clears
  history.
