(function () {
  const ACCENT_PRESETS = ['#22c55e', '#16a34a', '#84cc16', '#2dd4bf', '#0ea5e9', '#a855f7', '#f43f5e', '#f59e0b'];
  const BUBBLE_PRESETS = ['#22c55e', '#16a34a', '#0ea5e9', '#a855f7', '#f43f5e', '#f59e0b'];
  const NOTIF_DISMISS_KEY = 'chatio-notif-dismissed';

  let me = null;
  let conversations = [];
  let activeUser = null; // { username, displayName }
  let onlineUsers = new Set();
  let unreadTotal = 0;
  let typingHideTimer = null;
  let searchDebounce = null;
  let socket = null;

  // ---- Element refs ----
  const meAvatar = document.getElementById('me-avatar');
  const meName = document.getElementById('me-name');
  const convoListEl = document.getElementById('convo-list');
  const searchInput = document.getElementById('search-input');
  const searchResultsEl = document.getElementById('search-results');
  const messagesEl = document.getElementById('messages');
  const mainHeaderEl = document.getElementById('main-header');
  const headerAvatar = document.getElementById('header-avatar');
  const headerName = document.getElementById('header-name');
  const headerStatusDot = document.getElementById('header-status-dot');
  const headerStatusText = document.getElementById('header-status-text');
  const favoriteBtn = document.getElementById('favorite-btn');
  const favoriteIcon = document.getElementById('favorite-icon');
  const inputAreaEl = document.getElementById('input-area');
  const chatInput = document.getElementById('chat-input');
  const sendBtn = document.getElementById('send-btn');
  const typingIndicatorEl = document.getElementById('typing-indicator');
  const appEl = document.getElementById('app');
  const backBtn = document.getElementById('back-btn');
  const logoutBtn = document.getElementById('logout-btn');
  const settingsLogoutBtn = document.getElementById('settings-logout');
  const notifBanner = document.getElementById('notif-banner');
  const notifEnableBtn = document.getElementById('notif-enable');
  const notifDismissBtn = document.getElementById('notif-dismiss');

  const settingsBtn = document.getElementById('settings-btn');
  const settingsPanel = document.getElementById('settings-panel');
  const settingsClose = document.getElementById('settings-close');
  const overlay = document.getElementById('overlay');
  const accentSwatchesEl = document.getElementById('accent-swatches');
  const bubbleSwatchesEl = document.getElementById('bubble-swatches');
  const accentPicker = document.getElementById('accent-picker');
  const bubblePicker = document.getElementById('bubble-picker');
  const modeDarkBtn = document.getElementById('mode-dark');
  const modeLightBtn = document.getElementById('mode-light');

  function initials(name) {
    return (name || '?').slice(0, 2).toUpperCase();
  }

  function formatTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) {
      return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    }
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }

  // ---- Bootstrapping ----

  async function init() {
    const meRes = await fetch('/api/me');
    const meData = await meRes.json();
    if (!meData.user) {
      window.location.href = '/login';
      return;
    }
    me = meData.user;
    meAvatar.textContent = initials(me.displayName);
    meName.textContent = me.displayName;

    applyTheme(me.accentColor, me.bubbleColor, me.themeMode);
    setupSettingsUI();

    await loadConversations();
    connectSocket();
    setupNotifBanner();
    wireEvents();
  }

  // ---- Theming ----

  function applyTheme(accent, bubble, mode) {
    if (accent) {
      document.documentElement.style.setProperty('--accent', accent);
      localStorage.setItem('chatio-accent', accent);
    }
    if (bubble) {
      document.documentElement.style.setProperty('--bubble', bubble);
      localStorage.setItem('chatio-bubble', bubble);
    }
    if (mode) {
      document.documentElement.dataset.mode = mode;
      localStorage.setItem('chatio-mode', mode);
    }
  }

  async function saveSettings(patch) {
    const res = await fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (data.user) me = data.user;
  }

  function buildSwatches(container, colors, current, onPick) {
    container.innerHTML = '';
    for (const color of colors) {
      const el = document.createElement('div');
      el.className = 'swatch' + (color.toLowerCase() === (current || '').toLowerCase() ? ' selected' : '');
      el.style.background = color;
      el.addEventListener('click', () => onPick(color));
      container.appendChild(el);
    }
  }

  function setupSettingsUI() {
    rewireSwatches();

    accentPicker.value = me.accentColor || '#22c55e';
    bubblePicker.value = me.bubbleColor || '#22c55e';

    accentPicker.addEventListener('input', () => applyTheme(accentPicker.value, null, null));
    accentPicker.addEventListener('change', () => {
      saveSettings({ accentColor: accentPicker.value });
      buildSwatches(accentSwatchesEl, ACCENT_PRESETS, accentPicker.value, pickAccent);
    });

    bubblePicker.addEventListener('input', () => applyTheme(null, bubblePicker.value, null));
    bubblePicker.addEventListener('change', () => {
      saveSettings({ bubbleColor: bubblePicker.value });
      buildSwatches(bubbleSwatchesEl, BUBBLE_PRESETS, bubblePicker.value, pickBubble);
    });

    updateModeButtons(me.themeMode || 'dark');
  }

  function pickAccent(color) {
    applyTheme(color, null, null);
    saveSettings({ accentColor: color });
    buildSwatches(accentSwatchesEl, ACCENT_PRESETS, color, pickAccent);
    accentPicker.value = color;
  }

  function pickBubble(color) {
    applyTheme(null, color, null);
    saveSettings({ bubbleColor: color });
    buildSwatches(bubbleSwatchesEl, BUBBLE_PRESETS, color, pickBubble);
    bubblePicker.value = color;
  }

  function updateModeButtons(mode) {
    modeDarkBtn.classList.toggle('active', mode === 'dark');
    modeLightBtn.classList.toggle('active', mode === 'light');
  }

  // Rebuild swatch handlers using named functions instead of arguments.callee
  // (kept simple: re-run setup once with the correct functions wired in).
  function rewireSwatches() {
    buildSwatches(accentSwatchesEl, ACCENT_PRESETS, me.accentColor, pickAccent);
    buildSwatches(bubbleSwatchesEl, BUBBLE_PRESETS, me.bubbleColor, pickBubble);
  }

  // ---- Conversations / sidebar ----

  async function loadConversations() {
    const res = await fetch('/api/conversations');
    const data = await res.json();
    conversations = data.conversations || [];
    renderConvoList();
    updateUnreadTotal();
  }

  function updateUnreadTotal() {
    unreadTotal = conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0);
    document.title = unreadTotal > 0 ? `(${unreadTotal}) Chat.io` : 'Chat.io';
  }

  function renderConvoList() {
    if (!conversations.length) {
      convoListEl.innerHTML = '<div class="convo-empty">No conversations yet. Search for a username above to start chatting.</div>';
      return;
    }
    convoListEl.innerHTML = '';
    for (const c of conversations) {
      const item = document.createElement('div');
      item.className = 'convo-item' + (activeUser && activeUser.username === c.username ? ' active' : '');
      item.dataset.username = c.username;

      const preview = c.lastMessage
        ? (c.lastMessage.from === me.username ? 'You: ' : '') + c.lastMessage.text
        : 'No messages yet';

      item.innerHTML = `
        <div class="convo-avatar-wrap">
          <div class="avatar">${initials(c.displayName)}</div>
          <div class="status-dot ${onlineUsers.has(c.username) ? 'online' : ''}"></div>
        </div>
        <div class="convo-body">
          <div class="convo-top">
            <span class="convo-name">${c.favorite ? '<span class="favorite-star">★</span>' : ''}${escapeHtml(c.displayName)}</span>
            <span class="convo-time">${c.lastMessage ? formatTime(c.lastMessage.timestamp) : ''}</span>
          </div>
          <div class="convo-top">
            <span class="convo-preview">${escapeHtml(preview)}</span>
            ${c.unreadCount ? `<span class="unread-badge">${c.unreadCount}</span>` : ''}
          </div>
        </div>
      `;

      item.addEventListener('click', () => openConversation(c.username, c.displayName));
      convoListEl.appendChild(item);
    }
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str || '';
    return div.innerHTML;
  }

  function upsertConversation(username, displayName, patch) {
    let convo = conversations.find((c) => c.username === username);
    if (!convo) {
      convo = { username, displayName, favorite: false, lastMessage: null, unreadCount: 0 };
      conversations.push(convo);
    }
    Object.assign(convo, patch);
    conversations.sort((a, b) => {
      if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
      const at = a.lastMessage ? a.lastMessage.timestamp : 0;
      const bt = b.lastMessage ? b.lastMessage.timestamp : 0;
      return bt - at;
    });
    renderConvoList();
    updateUnreadTotal();
  }

  // ---- Search ----

  function wireSearch() {
    searchInput.addEventListener('input', () => {
      clearTimeout(searchDebounce);
      const q = searchInput.value.trim();
      if (!q) {
        searchResultsEl.classList.remove('show');
        return;
      }
      searchDebounce = setTimeout(() => runSearch(q), 200);
    });

    document.addEventListener('click', (e) => {
      if (!searchResultsEl.contains(e.target) && e.target !== searchInput) {
        searchResultsEl.classList.remove('show');
      }
    });
  }

  async function runSearch(q) {
    const res = await fetch('/api/search?q=' + encodeURIComponent(q));
    const data = await res.json();
    const users = data.users || [];

    if (!users.length) {
      searchResultsEl.innerHTML = '<div class="search-empty">No users found.</div>';
    } else {
      searchResultsEl.innerHTML = '';
      for (const u of users) {
        const item = document.createElement('div');
        item.className = 'search-result-item';
        item.innerHTML = `<div class="avatar">${initials(u.displayName)}</div><span>${escapeHtml(u.displayName)}</span>`;
        item.addEventListener('click', () => {
          searchInput.value = '';
          searchResultsEl.classList.remove('show');
          openConversation(u.username, u.displayName);
        });
        searchResultsEl.appendChild(item);
      }
    }
    searchResultsEl.classList.add('show');
  }

  // ---- Conversation view ----

  async function openConversation(username, displayName) {
    activeUser = { username, displayName };
    appEl.classList.add('conversation-open');

    mainHeaderEl.style.display = 'flex';
    inputAreaEl.style.display = 'block';
    headerAvatar.textContent = initials(displayName);
    headerName.textContent = displayName;
    setHeaderPresence(onlineUsers.has(username));

    const convo = conversations.find((c) => c.username === username);
    setFavoriteIcon(convo ? convo.favorite : false);

    messagesEl.innerHTML = '<div class="no-selection">Loading...</div>';
    typingIndicatorEl.innerHTML = '';

    const res = await fetch('/api/messages/' + encodeURIComponent(username));
    if (!res.ok) {
      messagesEl.innerHTML = '<div class="no-selection">Could not load this conversation.</div>';
      return;
    }
    const data = await res.json();
    renderMessages(data.messages || []);

    upsertConversation(username, displayName, { unreadCount: 0 });
    if (socket) socket.emit('mark-read', { username });

    renderConvoList();
    chatInput.focus();
  }

  function setHeaderPresence(online) {
    headerStatusDot.classList.toggle('online', online);
    headerStatusText.textContent = online ? 'Online' : 'Offline';
  }

  function setFavoriteIcon(isFavorite) {
    favoriteIcon.setAttribute('fill', isFavorite ? 'currentColor' : 'none');
    favoriteBtn.style.color = isFavorite ? 'var(--accent)' : '';
  }

  function renderMessages(messages) {
    messagesEl.innerHTML = '';
    if (!messages.length) {
      messagesEl.innerHTML = '<div class="no-selection">No messages yet. Say hello!</div>';
      return;
    }
    for (const msg of messages) {
      addBubble(msg);
    }
    scrollToBottom();
  }

  function addBubble(msg) {
    const mine = msg.from === me.username;
    const row = document.createElement('div');
    row.className = 'bubble-row ' + (mine ? 'mine' : 'theirs');
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    bubble.textContent = msg.text;
    const time = document.createElement('div');
    time.className = 'bubble-time';
    time.textContent = formatTime(msg.timestamp);
    const wrap = document.createElement('div');
    wrap.appendChild(bubble);
    wrap.appendChild(time);
    row.appendChild(wrap);
    messagesEl.appendChild(row);
  }

  function scrollToBottom() {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function isMessagesEmptyState() {
    return messagesEl.querySelector('.no-selection');
  }

  // ---- Sending ----

  function autoResize() {
    chatInput.style.height = 'auto';
    chatInput.style.height = Math.min(chatInput.scrollHeight, 140) + 'px';
  }

  let lastTypingSent = 0;
  function sendTypingPing() {
    if (!activeUser || !socket) return;
    const now = Date.now();
    if (now - lastTypingSent < 1500) return;
    lastTypingSent = now;
    socket.emit('typing', { to: activeUser.username });
  }

  function sendMessage() {
    const text = chatInput.value.trim();
    if (!text || !activeUser || !socket) return;
    socket.emit('send-message', { to: activeUser.username, text });
    chatInput.value = '';
    autoResize();
  }

  // ---- Socket / realtime ----

  function connectSocket() {
    socket = io();

    socket.on('connect', () => {});

    socket.on('unauthorized', () => {
      window.location.href = '/login';
    });

    socket.on('online-list', (list) => {
      onlineUsers = new Set(list);
      renderConvoList();
      if (activeUser) setHeaderPresence(onlineUsers.has(activeUser.username));
    });

    socket.on('presence', ({ username, online }) => {
      if (online) onlineUsers.add(username);
      else onlineUsers.delete(username);
      renderConvoList();
      if (activeUser && activeUser.username === username) setHeaderPresence(online);
    });

    socket.on('new-message', (msg) => {
      const otherUsername = msg.from === me.username ? msg.to : msg.from;
      const convo = conversations.find((c) => c.username === otherUsername);
      const displayName = convo ? convo.displayName : otherUsername;

      const isActiveConvo = activeUser && activeUser.username === otherUsername;
      const isFocused = document.hasFocus() && !document.hidden;

      if (isActiveConvo) {
        if (isMessagesEmptyState()) messagesEl.innerHTML = '';
        addBubble(msg);
        scrollToBottom();
      }

      const shouldCountUnread = msg.from !== me.username && !(isActiveConvo && isFocused);
      upsertConversation(otherUsername, displayName, {
        lastMessage: msg,
        unreadCount: shouldCountUnread
          ? ((convo ? convo.unreadCount : 0) + 1)
          : (isActiveConvo ? 0 : (convo ? convo.unreadCount : 0)),
      });

      if (isActiveConvo && isFocused && socket) {
        socket.emit('mark-read', { username: otherUsername });
      }

      if (msg.from !== me.username && shouldCountUnread) {
        notifyNewMessage(displayName, msg.text);
      }
    });

    socket.on('typing', ({ from }) => {
      if (!activeUser || activeUser.username !== from) return;
      typingIndicatorEl.innerHTML = `<span class="typing-dots"><span></span><span></span><span></span></span> ${escapeHtml(activeUser.displayName)} is typing`;
      clearTimeout(typingHideTimer);
      typingHideTimer = setTimeout(() => {
        typingIndicatorEl.innerHTML = '';
      }, 2500);
    });
  }

  // ---- Notifications ----

  function setupNotifBanner() {
    if (!('Notification' in window)) return;
    if (Notification.permission === 'default' && !localStorage.getItem(NOTIF_DISMISS_KEY)) {
      notifBanner.classList.add('show');
    }
  }

  function notifyNewMessage(displayName, text) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    if (document.hasFocus() && !document.hidden) return;
    try {
      const n = new Notification(displayName, { body: text, tag: 'chatio-message' });
      n.onclick = () => {
        window.focus();
        n.close();
      };
    } catch (err) {
      // Notifications can throw in some contexts (e.g. insecure origins); ignore.
    }
  }

  // ---- Wiring ----

  function wireEvents() {
    wireSearch();

    chatInput.addEventListener('input', () => {
      autoResize();
      sendTypingPing();
    });

    // Mobile keyboards (autocorrect/predictive text) run composition through
    // the same Enter keydown we use for "send" — without this guard, a
    // keyboard's mid-word composition events get treated as the user
    // pressing Enter, splitting a single message into one send per
    // character/word.
    let isComposing = false;
    chatInput.addEventListener('compositionstart', () => {
      isComposing = true;
    });
    chatInput.addEventListener('compositionend', () => {
      isComposing = false;
    });
    chatInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !isComposing && e.keyCode !== 229) {
        e.preventDefault();
        sendMessage();
      }
    });
    sendBtn.addEventListener('click', sendMessage);

    backBtn.addEventListener('click', () => {
      appEl.classList.remove('conversation-open');
      activeUser = null;
    });

    favoriteBtn.addEventListener('click', async () => {
      if (!activeUser) return;
      const res = await fetch('/api/favorites/' + encodeURIComponent(activeUser.username), { method: 'POST' });
      const data = await res.json();
      const isFav = (data.favorites || []).includes(activeUser.username);
      setFavoriteIcon(isFav);
      upsertConversation(activeUser.username, activeUser.displayName, { favorite: isFav });
    });

    async function logout() {
      await fetch('/api/logout', { method: 'POST' });
      window.location.href = '/login';
    }
    logoutBtn.addEventListener('click', logout);
    settingsLogoutBtn.addEventListener('click', logout);

    settingsBtn.addEventListener('click', () => {
      settingsPanel.classList.add('show');
      overlay.classList.add('show');
    });
    function closeSettings() {
      settingsPanel.classList.remove('show');
      overlay.classList.remove('show');
    }
    settingsClose.addEventListener('click', closeSettings);
    overlay.addEventListener('click', closeSettings);

    modeDarkBtn.addEventListener('click', () => {
      applyTheme(null, null, 'dark');
      saveSettings({ themeMode: 'dark' });
      updateModeButtons('dark');
    });
    modeLightBtn.addEventListener('click', () => {
      applyTheme(null, null, 'light');
      saveSettings({ themeMode: 'light' });
      updateModeButtons('light');
    });

    notifEnableBtn.addEventListener('click', () => {
      Notification.requestPermission().then(() => {
        notifBanner.classList.remove('show');
      });
    });
    notifDismissBtn.addEventListener('click', () => {
      localStorage.setItem(NOTIF_DISMISS_KEY, '1');
      notifBanner.classList.remove('show');
    });

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && activeUser && socket) {
        socket.emit('mark-read', { username: activeUser.username });
        upsertConversation(activeUser.username, activeUser.displayName, { unreadCount: 0 });
      }
    });
  }

  init();
})();
