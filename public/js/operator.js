(function () {
  const socket = io();

  const visitorListEl = document.getElementById('visitor-list');
  const mainHeaderEl = document.getElementById('main-header');
  const messagesEl = document.getElementById('operator-messages');
  const inputAreaEl = document.getElementById('input-area');
  const replyInput = document.getElementById('reply-input');
  const replySendBtn = document.getElementById('reply-send');

  let selectedVisitorId = null;
  let visitorSummaries = [];
  const unreadCounts = {};
  const pendingReplies = {};

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function formatTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function renderVisitorList() {
    if (!visitorSummaries.length) {
      visitorListEl.innerHTML = '<div class="visitor-empty">Waiting for visitors...</div>';
      return;
    }

    visitorListEl.innerHTML = '';
    for (const v of visitorSummaries) {
      const item = document.createElement('div');
      item.className = 'visitor-item' + (v.visitorId === selectedVisitorId ? ' active' : '');
      item.dataset.visitorId = v.visitorId;

      const unread = unreadCounts[v.visitorId] || 0;
      const preview = v.lastMessage
        ? (v.lastMessage.sender === 'operator' ? 'You: ' : '') + v.lastMessage.text
        : 'No messages yet';

      item.innerHTML = `
        <div class="visitor-item-top">
          <span class="visitor-name">
            <span class="status-dot ${v.online ? 'online' : ''}"></span>
            ${escapeHtml(v.label)}
          </span>
          ${unread > 0 ? `<span style="background:#10a37f;color:#fff;font-size:11px;border-radius:10px;padding:1px 7px;">${unread}</span>` : ''}
        </div>
        <div class="visitor-preview">${escapeHtml(preview)}</div>
      `;

      item.addEventListener('click', () => selectVisitor(v.visitorId));
      visitorListEl.appendChild(item);
    }
  }

  function selectVisitor(visitorId) {
    selectedVisitorId = visitorId;
    unreadCounts[visitorId] = 0;

    const v = visitorSummaries.find((x) => x.visitorId === visitorId);
    mainHeaderEl.textContent = v ? v.label : 'Conversation';
    inputAreaEl.style.display = 'block';
    messagesEl.innerHTML = '<div class="no-selection">Loading conversation...</div>';

    socket.emit('get-history', { visitorId });
    renderVisitorList();
  }

  function addBubble(sender, text, pending) {
    const row = document.createElement('div');
    row.className = 'bubble-row ' + (sender === 'operator' ? 'user' : 'bot');
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    bubble.innerHTML = escapeHtml(text);
    row.appendChild(bubble);

    if (pending) {
      const tag = document.createElement('div');
      tag.className = 'pending-tag';
      tag.style.textAlign = 'right';
      tag.textContent = 'Sending...';
      row.appendChild(tag);
      row._pendingTag = tag;
    }

    messagesEl.appendChild(row);
    messagesEl.scrollTop = messagesEl.scrollHeight;
    return row;
  }

  function renderHistory(messages) {
    messagesEl.innerHTML = '';
    if (!messages.length) {
      messagesEl.innerHTML = '<div class="no-selection">No messages yet</div>';
      return;
    }
    for (const msg of messages) {
      addBubble(msg.sender, msg.text, false);
    }
  }

  function autoResize() {
    replyInput.style.height = 'auto';
    replyInput.style.height = Math.min(replyInput.scrollHeight, 140) + 'px';
  }

  replyInput.addEventListener('input', autoResize);
  replyInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendReply();
    }
  });
  replySendBtn.addEventListener('click', sendReply);

  function sendReply() {
    const text = replyInput.value.trim();
    if (!text || !selectedVisitorId) return;

    const row = addBubble('operator', text, true);
    if (!pendingReplies[selectedVisitorId]) pendingReplies[selectedVisitorId] = [];
    pendingReplies[selectedVisitorId].push(row);

    socket.emit('operator-reply', { visitorId: selectedVisitorId, text });

    replyInput.value = '';
    autoResize();
  }

  socket.on('connect', () => {
    socket.emit('register-operator');
  });

  socket.on('unauthorized', () => {
    window.location.href = '/operator';
  });

  socket.on('visitor-list', (list) => {
    visitorSummaries = list;
    renderVisitorList();
  });

  socket.on('new-message', (data) => {
    if (data.visitorId === selectedVisitorId) {
      addBubble('visitor', data.text, false);
    } else {
      unreadCounts[data.visitorId] = (unreadCounts[data.visitorId] || 0) + 1;
      renderVisitorList();
    }
  });

  socket.on('visitor-history', (data) => {
    if (data.visitorId === selectedVisitorId) {
      renderHistory(data.messages);
    }
  });

  socket.on('reply-delivered', (data) => {
    const queue = pendingReplies[data.visitorId];
    if (queue && queue.length) {
      const row = queue.shift();
      if (row && row._pendingTag) row._pendingTag.remove();
    }
  });
})();
