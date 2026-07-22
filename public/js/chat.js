(function () {
  const socket = io();

  const messagesEl = document.getElementById('messages');
  const emptyStateEl = document.getElementById('empty-state');
  const form = document.getElementById('chat-form');
  const input = document.getElementById('chat-input');
  const sendBtn = document.getElementById('send-btn');

  const STORAGE_KEY = 'ajcgpt-visitor-id';
  let thinkingEl = null;

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function hideEmptyState() {
    if (emptyStateEl) emptyStateEl.remove();
  }

  function scrollToBottom() {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function addBubble(sender, text) {
    hideEmptyState();
    const row = document.createElement('div');
    row.className = 'bubble-row ' + (sender === 'visitor' ? 'user' : 'bot');
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    bubble.innerHTML = escapeHtml(text);
    row.appendChild(bubble);
    messagesEl.appendChild(row);
    scrollToBottom();
  }

  function showThinking() {
    if (thinkingEl) return;
    hideEmptyState();
    const row = document.createElement('div');
    row.className = 'bubble-row bot';
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    bubble.innerHTML = '<span class="typing-dots"><span></span><span></span><span></span></span>';
    row.appendChild(bubble);
    messagesEl.appendChild(row);
    thinkingEl = row;
    scrollToBottom();
  }

  function hideThinking() {
    if (thinkingEl) {
      thinkingEl.remove();
      thinkingEl = null;
    }
  }

  function autoResize() {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 140) + 'px';
  }

  input.addEventListener('input', autoResize);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;

    addBubble('visitor', text);
    socket.emit('visitor-message', { text });

    input.value = '';
    autoResize();
    showThinking();
  });

  socket.on('connect', () => {
    const storedId = localStorage.getItem(STORAGE_KEY);
    socket.emit('visitor-hello', { visitorId: storedId });
  });

  socket.on('visitor-id', (data) => {
    if (data && data.visitorId) {
      localStorage.setItem(STORAGE_KEY, data.visitorId);
    }
  });

  socket.on('history', (messages) => {
    if (!Array.isArray(messages) || !messages.length) return;
    hideEmptyState();
    messagesEl.innerHTML = '';
    for (const msg of messages) {
      addBubble(msg.sender, msg.text);
    }
  });

  socket.on('bot-typing', () => {
    showThinking();
  });

  socket.on('bot-message', (msg) => {
    hideThinking();
    addBubble('operator', msg.text);
  });
})();
