require('dotenv').config();

const path = require('path');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const http = require('http');
const { Server } = require('socket.io');

const PORT = process.env.PORT || 3000;
const OPERATOR_PASSWORD = process.env.OPERATOR_PASSWORD || 'changeme';

if (!process.env.OPERATOR_PASSWORD) {
  console.warn(
    'WARNING: OPERATOR_PASSWORD is not set. Using default password "changeme". ' +
    'Set OPERATOR_PASSWORD in your environment (see .env.example) before deploying.'
  );
}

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
    maxAge: 1000 * 60 * 60 * 12,
  },
});

app.use(sessionMiddleware);
app.use(express.urlencoded({ extended: false }));
app.use(express.static(path.join(__dirname, 'public')));

// Share the express session with every socket.io connection (including the
// websocket upgrade), so we can tell whether a given socket belongs to a
// logged-in operator.
io.engine.use(sessionMiddleware);

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/operator', (req, res) => {
  if (req.session.isOperator) {
    res.sendFile(path.join(__dirname, 'public', 'operator.html'));
  } else {
    res.sendFile(path.join(__dirname, 'public', 'operator-login.html'));
  }
});

app.post('/operator/login', (req, res) => {
  const password = req.body ? req.body.password : undefined;
  if (password && password === OPERATOR_PASSWORD) {
    req.session.isOperator = true;
    res.redirect('/operator');
  } else {
    res.redirect('/operator?error=1');
  }
});

app.post('/operator/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/operator'));
});

// ---- In-memory visitor / conversation state ----------------------------
// visitorId -> { messages: [{sender, text, timestamp}], socketIds: Set,
//                label, connectedAt, lastSeen }
const visitors = new Map();
const operatorSocketIds = new Set();

function escapeForLabel(id) {
  return id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase() || 'GUEST';
}

function visitorSummary(visitorId) {
  const v = visitors.get(visitorId);
  if (!v) return null;
  const lastMessage = v.messages.length ? v.messages[v.messages.length - 1] : null;
  return {
    visitorId,
    label: v.label,
    online: v.socketIds.size > 0,
    connectedAt: v.connectedAt,
    lastSeen: v.lastSeen,
    lastMessage,
  };
}

function broadcastVisitorList() {
  const list = Array.from(visitors.keys())
    .map(visitorSummary)
    .sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
  for (const sid of operatorSocketIds) {
    io.to(sid).emit('visitor-list', list);
  }
}

io.on('connection', (socket) => {
  const httpSession = socket.request.session;

  // ---- Visitor-side events ----
  socket.on('visitor-hello', (data) => {
    let visitorId = data && typeof data.visitorId === 'string' ? data.visitorId : null;

    if (!visitorId || !visitors.has(visitorId)) {
      visitorId = crypto.randomUUID();
      visitors.set(visitorId, {
        messages: [],
        socketIds: new Set(),
        label: 'Visitor ' + escapeForLabel(visitorId),
        connectedAt: Date.now(),
        lastSeen: Date.now(),
      });
    }

    const v = visitors.get(visitorId);
    v.socketIds.add(socket.id);
    v.lastSeen = Date.now();
    socket.data.role = 'visitor';
    socket.data.visitorId = visitorId;

    socket.emit('visitor-id', { visitorId });
    socket.emit('history', v.messages);

    broadcastVisitorList();
  });

  socket.on('visitor-message', (data) => {
    const visitorId = socket.data.visitorId;
    if (!visitorId || !visitors.has(visitorId)) return;

    const text = ((data && data.text) || '').toString().trim().slice(0, 2000);
    if (!text) return;

    const v = visitors.get(visitorId);
    const msg = { sender: 'visitor', text, timestamp: Date.now() };
    v.messages.push(msg);
    v.lastSeen = Date.now();

    for (const sid of operatorSocketIds) {
      io.to(sid).emit('new-message', { visitorId, label: v.label, ...msg });
    }
    broadcastVisitorList();
  });

  // ---- Operator-side events ----
  socket.on('register-operator', () => {
    if (!httpSession || !httpSession.isOperator) {
      socket.emit('unauthorized');
      return;
    }
    socket.data.role = 'operator';
    operatorSocketIds.add(socket.id);

    const list = Array.from(visitors.keys())
      .map(visitorSummary)
      .sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
    socket.emit('visitor-list', list);
  });

  socket.on('get-history', (data) => {
    if (socket.data.role !== 'operator') return;
    const visitorId = data && data.visitorId;
    const v = visitors.get(visitorId);
    if (!v) return;
    socket.emit('visitor-history', { visitorId, label: v.label, messages: v.messages });
  });

  socket.on('operator-reply', (data) => {
    if (socket.data.role !== 'operator') return;

    const visitorId = data && data.visitorId;
    const text = ((data && data.text) || '').toString().trim().slice(0, 4000);
    const v = visitors.get(visitorId);
    if (!v || !text) return;

    for (const sid of v.socketIds) {
      io.to(sid).emit('bot-typing');
    }

    const delay = 900 + Math.random() * 1800;
    setTimeout(() => {
      const msg = { sender: 'operator', text, timestamp: Date.now() };
      v.messages.push(msg);
      v.lastSeen = Date.now();

      for (const sid of v.socketIds) {
        io.to(sid).emit('bot-message', msg);
      }
      for (const osid of operatorSocketIds) {
        io.to(osid).emit('reply-delivered', { visitorId, ...msg });
      }
      broadcastVisitorList();
    }, delay);
  });

  socket.on('disconnect', () => {
    if (socket.data.role === 'operator') {
      operatorSocketIds.delete(socket.id);
      return;
    }
    const visitorId = socket.data.visitorId;
    if (visitorId && visitors.has(visitorId)) {
      const v = visitors.get(visitorId);
      v.socketIds.delete(socket.id);
      v.lastSeen = Date.now();
      broadcastVisitorList();
    }
  });
});

server.listen(PORT, () => {
  console.log(`AJCGPT server listening on port ${PORT}`);
});
