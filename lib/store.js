// Simple JSON-file-backed data store. This app is built for a small, private
// group of users, so a single JSON file (loaded into memory, written back on
// every mutation) is plenty — no database server to run or maintain.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// DATA_DIR is overridable so a host like Render can point it at a mounted
// persistent disk — without that, an ephemeral filesystem wipes accounts
// and messages on every deploy/restart.
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

const DEFAULT_ACCENT = '#22c55e';
const DEFAULT_BUBBLE = '#22c55e';

function emptyDb() {
  return { users: {}, conversations: {} };
}

function load() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) {
    const db = emptyDb();
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
    return db;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const db = JSON.parse(raw);
    if (!db.users) db.users = {};
    if (!db.conversations) db.conversations = {};
    return db;
  } catch (err) {
    console.error('Failed to read data/db.json, starting with an empty store:', err);
    return emptyDb();
  }
}

let db = load();
let saveTimer = null;

function persist() {
  // Debounce writes slightly so a burst of messages doesn't hammer the disk.
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
  }, 50);
}

function normalizeUsername(username) {
  return (username || '').toString().trim().toLowerCase();
}

function conversationKey(a, b) {
  return [normalizeUsername(a), normalizeUsername(b)].sort().join('::');
}

const store = {
  USERNAME_RE: /^[a-zA-Z0-9_]{3,20}$/,
  DEFAULT_ACCENT,
  DEFAULT_BUBBLE,

  getUser(username) {
    return db.users[normalizeUsername(username)] || null;
  },

  usernameTaken(username) {
    return !!db.users[normalizeUsername(username)];
  },

  createUser(username, passwordHash) {
    const key = normalizeUsername(username);
    const user = {
      id: crypto.randomUUID(),
      username: key,
      displayName: username.trim(),
      passwordHash,
      createdAt: Date.now(),
      accentColor: DEFAULT_ACCENT,
      bubbleColor: DEFAULT_BUBBLE,
      themeMode: 'dark',
      favorites: [],
      readState: {},
    };
    db.users[key] = user;
    persist();
    return user;
  },

  updateSettings(username, { accentColor, bubbleColor, themeMode }) {
    const user = store.getUser(username);
    if (!user) return null;
    if (accentColor) user.accentColor = accentColor;
    if (bubbleColor) user.bubbleColor = bubbleColor;
    if (themeMode === 'dark' || themeMode === 'light') user.themeMode = themeMode;
    persist();
    return user;
  },

  toggleFavorite(username, otherUsername) {
    const user = store.getUser(username);
    const other = normalizeUsername(otherUsername);
    if (!user || !store.getUser(other)) return null;
    const idx = user.favorites.indexOf(other);
    if (idx === -1) user.favorites.push(other);
    else user.favorites.splice(idx, 1);
    persist();
    return user.favorites;
  },

  searchUsers(query, excludeUsername, limit = 15) {
    const q = normalizeUsername(query);
    const exclude = normalizeUsername(excludeUsername);
    if (!q) return [];
    return Object.values(db.users)
      .filter((u) => u.username !== exclude && u.username.includes(q))
      .slice(0, limit)
      .map((u) => ({ username: u.username, displayName: u.displayName }));
  },

  getMessages(a, b) {
    const key = conversationKey(a, b);
    return db.conversations[key] || [];
  },

  addMessage(from, to, text) {
    const key = conversationKey(from, to);
    if (!db.conversations[key]) db.conversations[key] = [];
    const msg = {
      id: crypto.randomUUID(),
      from: normalizeUsername(from),
      to: normalizeUsername(to),
      text,
      timestamp: Date.now(),
    };
    db.conversations[key].push(msg);
    persist();
    return msg;
  },

  markRead(username, otherUsername) {
    const user = store.getUser(username);
    if (!user) return;
    user.readState[normalizeUsername(otherUsername)] = Date.now();
    persist();
  },

  // Returns every conversation this user has ever had a message in, most
  // recent first, with unread counts and favorite status for the sidebar.
  getConversationsForUser(username) {
    const user = store.getUser(username);
    if (!user) return [];
    const key = normalizeUsername(username);
    const partners = new Map();

    for (const convoKey of Object.keys(db.conversations)) {
      const [a, b] = convoKey.split('::');
      if (a !== key && b !== key) continue;
      const other = a === key ? b : a;
      const messages = db.conversations[convoKey];
      const lastMessage = messages[messages.length - 1];
      const lastRead = user.readState[other] || 0;
      const unreadCount = messages.filter((m) => m.from === other && m.timestamp > lastRead).length;
      partners.set(other, { lastMessage, unreadCount });
    }

    const result = [];
    for (const [other, info] of partners) {
      const otherUser = store.getUser(other);
      if (!otherUser) continue;
      result.push({
        username: other,
        displayName: otherUser.displayName,
        favorite: user.favorites.includes(other),
        lastMessage: info.lastMessage,
        unreadCount: info.unreadCount,
      });
    }

    result.sort((x, y) => {
      if (x.favorite !== y.favorite) return x.favorite ? -1 : 1;
      const xt = x.lastMessage ? x.lastMessage.timestamp : 0;
      const yt = y.lastMessage ? y.lastMessage.timestamp : 0;
      return yt - xt;
    });

    return result;
  },

  publicUser(user) {
    if (!user) return null;
    return {
      username: user.username,
      displayName: user.displayName,
      accentColor: user.accentColor,
      bubbleColor: user.bubbleColor,
      themeMode: user.themeMode,
      favorites: user.favorites,
    };
  },
};

module.exports = store;
