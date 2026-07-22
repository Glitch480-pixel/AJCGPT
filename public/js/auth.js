(function () {
  const scriptTag = document.currentScript;
  const mode = scriptTag.dataset.mode;
  const errorEl = document.getElementById('error');

  function showError(msg) {
    errorEl.textContent = msg;
    errorEl.classList.add('show');
  }

  function clearError() {
    errorEl.classList.remove('show');
  }

  async function submitJson(url, body, submitBtn) {
    submitBtn.disabled = true;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        showError(data.error || 'Something went wrong.');
        submitBtn.disabled = false;
        return;
      }
      window.location.href = '/chat';
    } catch (err) {
      showError('Could not reach the server. Try again.');
      submitBtn.disabled = false;
    }
  }

  if (mode === 'login') {
    const form = document.getElementById('login-form');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      clearError();
      const username = document.getElementById('username').value.trim();
      const password = document.getElementById('password').value;
      submitJson('/api/login', { username, password }, document.getElementById('submit-btn'));
    });
  }

  if (mode === 'signup') {
    const form = document.getElementById('signup-form');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      clearError();
      const username = document.getElementById('username').value.trim();
      const password = document.getElementById('password').value;
      const confirm = document.getElementById('confirm').value;
      if (password !== confirm) {
        showError('Passwords do not match.');
        return;
      }
      submitJson('/api/signup', { username, password }, document.getElementById('submit-btn'));
    });
  }
})();
