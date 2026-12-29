(function initUiCore() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}`);

  ws.onopen = () => {
    const el = document.getElementById('connStatus');
    if (el) el.textContent = 'online';
  };

  ws.onclose = () => {
    const el = document.getElementById('connStatus');
    if (el) el.textContent = 'reconnect...';
  };

  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.type === 'state') AppStore.setState(msg.data);
  };

  window.Modal = {
    open(html) {
      document.getElementById('modalBox').innerHTML = html;
      document.getElementById('modal').classList.remove('hidden');
    },
    close() {
      document.getElementById('modal').classList.add('hidden');
    }
  };
})();
