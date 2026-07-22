require('dotenv').config();

const path = require('path');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const http = require('http');
const { Server } = require('socket.io');

const store = require('./lib/store');

const PORT = process.env.PORT || 3000;

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Render/Heroku/etc. terminate TLS at a proxy and forward plain HTTP, so
// Express needs this to know the original request was HTTPS.
app.set('trust proxy', 1);

const sessionMiddleware = session({
  secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 1000 * 60 * 60 * 24 * 30,
  },
});

app.use(sessionMiddleware);
app.use(express.json());
io.engine.use(sessionMiddleware);

// ---- Page routes ---------------------------------------------------------

function requireAuth(req, res, next) {
  if (req.session.username) return next();
  res.redirect('/login');
}

app.get('/', (req, res) => {
  res.redirect(req.session.username ? '/chat' : '/login');
});

app.get('/login', (req, res) => {
  if (req.session.username) return res.redirect('/chat');
  res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

app.get('/signup', (req, res) => {
  if (req.session.username) return res.redirect('/chat');
  res.sendFile(path.join(__dirname, 'public', 'signup.html'));
});

app.get('/chat', requireAuth, (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'chat.html'));
});

// Static assets (css/js/icons). Placed after the page routes above so those
// routes control access to the HTML pages themselves.
app.use(express.static(path.join(__dirname, 'public')));

// ---- Auth API -------------------------------------------------------------

app.post('/api/signup', (req, res) => {
  const username = (req.body && req.body.username || '').toString().trim();
  const password = (req.body && req.body.password || '').toString();

  if (!store.USERNAME_RE.test(username)) {
    return res.status(400).json({ error: 'Username must be 3-20 characters: letters, numbers, or underscores.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }
  if (store.usernameTaken(username)) {
    return res.status(409).json({ error: 'That username is already taken.' });
  }

  const passwordHash = bcrypt.hashSync(password, 10);
  const user = store.createUser(username, passwordHash);
  req.session.username = user.username;
  res.json({ user: store.publicUser(user) });
});

app.post('/api/login', (req, res) => {
  const username = (req.body && req.body.username || '').toString().trim();
  const password = (req.body && req.body.password || '').toString();

  const user = store.getUser(username);
  if (!user || !bcrypt.compareSync(password, user.passwordHash)) {
    return res.status(401).json({ error: 'Incorrect username or password.' });
  }

  req.session.username = user.username;
  res.json({ user: store.publicUser(user) });
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

// ---- App API ---------------------------------------------------------------

function requireApiAuth(req, res, next) {
  if (req.session.username) return next();
  res.status(401).json({ error: 'Not signed in.' });
}

app.use('/api', (req, res, next) => {
  if (req.path === '/signup' || req.path === '/login') return next();
  requireApiAuth(req, res, next);
});

app.get('/api/me', (req, res) => {
  res.json({ user: store.publicUser(store.getUser(req.session.username)) });
});

app.get('/api/search', (req, res) => {
  const q = (req.query.q || '').toString();
  res.json({ users: store.searchUsers(q, req.session.username) });
});

app.get('/api/conversations', (req, res) => {
  res.json({ conversations: store.getConversationsForUser(req.session.username) });
});

app.get('/api/messages/:username', (req, res) => {
  const other = store.getUser(req.params.username);
  if (!other) return res.status(404).json({ error: 'User not found.' });
  const messages = store.getMessages(req.session.username, other.username);
  store.markRead(req.session.username, other.username);
  res.json({ messages, user: { username: other.username, displayName: other.displayName } });
});

app.patch('/api/settings', (req, res) => {
  const { accentColor, bubbleColor, themeMode } = req.body || {};
  const hexRe = /^#[0-9a-fA-F]{6}$/;
  if (accentColor && !hexRe.test(accentColor)) return res.status(400).json({ error: 'Invalid accent color.' });
  if (bubbleColor && !hexRe.test(bubbleColor)) return res.status(400).json({ error: 'Invalid bubble color.' });

  const user = store.updateSettings(req.session.username, { accentColor, bubbleColor, themeMode });
  res.json({ user: store.publicUser(user) });
});

app.post('/api/favorites/:username', (req, res) => {
  const other = store.getUser(req.params.username);
  if (!other) return res.status(404).json({ error: 'User not found.' });
  const favorites = store.toggleFavorite(req.session.username, other.username);
  res.json({ favorites });
});

// ---- Real-time layer --------------------------------------------------------

// username -> Set of socket ids currently connected for that user
const onlineSockets = new Map();

function isOnline(username) {
  return onlineSockets.has(username) && onlineSockets.get(username).size > 0;
}

function broadcastPresence(username, online) {
  io.emit('presence', { username, online });
}

io.on('connection', (socket) => {
  const httpSession = socket.request.session;
  const username = httpSession && httpSession.username;

  if (!username || !store.getUser(username)) {
    socket.emit('unauthorized');
    socket.disconnect(true);
    return;
  }

  socket.data.username = username;
  socket.join(`user:${username}`);

  if (!onlineSockets.has(username)) onlineSockets.set(username, new Set());
  const wasOffline = onlineSockets.get(username).size === 0;
  onlineSockets.get(username).add(socket.id);
  if (wasOffline) broadcastPresence(username, true);

  socket.emit('online-list', Array.from(onlineSockets.keys()).filter((u) => isOnline(u)));

  socket.on('send-message', (data) => {
    const to = (data && data.to || '').toString().trim().toLowerCase();
    const text = ((data && data.text) || '').toString().trim().slice(0, 4000);
    if (!text || !to || to === username) return;
    if (!store.getUser(to)) return;

    const msg = store.addMessage(username, to, text);

    io.to(`user:${to}`).to(`user:${username}`).emit('new-message', msg);
  });

  socket.on('typing', (data) => {
    const to = (data && data.to || '').toString().trim().toLowerCase();
    if (!to) return;
    io.to(`user:${to}`).emit('typing', { from: username });
  });

  socket.on('mark-read', (data) => {
    const other = (data && data.username || '').toString().trim().toLowerCase();
    if (!other) return;
    store.markRead(username, other);
    io.to(`user:${other}`).emit('read-receipt', { by: username });
  });

  socket.on('disconnect', () => {
    const set = onlineSockets.get(username);
    if (!set) return;
    set.delete(socket.id);
    if (set.size === 0) {
      onlineSockets.delete(username);
      broadcastPresence(username, false);
    }
  });
});

server.listen(PORT, () => {
  console.log(`Chat.io server listening on port ${PORT}`);
});
