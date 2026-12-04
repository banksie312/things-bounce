/* Dashboard app launcher + reminder setup, shared by / and /dashboard/.
   - Opened from a reminder (?open=todos): go straight to the dashboard's To-dos.
   - Opened as the installed app: if reminders aren't on for this device yet, offer to turn them on
     (one pairing code, typed once); otherwise forward to the dashboard as before. */
(function () {
  var DASH = 'https://claude.ai/artifact/FNuGD5HHZbWop1YTXg3Hcr';
  var ROOT = new URL('./', document.currentScript.src).href;          // https://banksie312.github.io/things-bounce/
  var CFG = window.DASH_PUSH_CONFIG || {};
  var store = {
    get: function (k) { try { return localStorage.getItem('dp-' + k) || ''; } catch (e) { return ''; } },
    set: function (k, v) { try { v ? localStorage.setItem('dp-' + k, v) : localStorage.removeItem('dp-' + k); } catch (e) {} },
  };
  var worker = function () { return (CFG.worker || store.get('worker') || '').replace(/\/+$/, ''); };
  var standalone = (navigator.standalone === true) || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  var supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  var isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
  var device = isIOS ? (/iPad/.test(navigator.userAgent) || navigator.maxTouchPoints > 1 && !/iPhone/.test(navigator.userAgent) ? 'iPad' : 'iPhone') : /Mac/.test(navigator.platform) ? 'Mac' : 'Other';

  function go(hash) { location.replace(DASH + (hash || '')); }

  function b64uToBytes(s) {
    s = s.replace(/-/g, '+').replace(/_/g, '/'); s += '==='.slice((s.length + 3) % 4);
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function post(path, body) {
    return fetch(worker() + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || ('Error ' + r.status)); return j; }); });
  }

  function registration() {
    return navigator.serviceWorker.register(ROOT + 'sw.js', { scope: ROOT }).then(function () { return navigator.serviceWorker.ready; });
  }

  function currentSub() {
    if (!supported || Notification.permission !== 'granted') return Promise.resolve(null);
    return registration().then(function (reg) { return reg.pushManager.getSubscription(); }).catch(function () { return null; });
  }

  function enable(code) {
    if (!worker()) return Promise.reject(new Error('Add the reminder service address first.'));
    return Notification.requestPermission().then(function (p) {
      if (p !== 'granted') throw new Error(p === 'denied' ? 'Notifications are blocked for this app. Turn them on in Settings → Notifications → Dashboard, then try again.' : 'Notifications weren’t allowed.');
      return Promise.all([registration(), fetch(worker() + '/vapid').then(function (r) { return r.json(); })]);
    }).then(function (x) {
      var reg = x[0], key = x[1].key;
      return reg.pushManager.getSubscription().then(function (old) {
        return old || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(key) });
      });
    }).then(function (sub) {
      return post('/subscribe', { code: code, device: device, subscription: sub.toJSON() }).then(function () {
        store.set('code', code); store.set('on', '1'); store.set('skip', ''); return sub;
      });
    });
  }

  /* Quietly re-register an existing subscription (push addresses can change). */
  function refresh(sub) {
    var code = store.get('code');
    if (sub && code && worker()) post('/subscribe', { code: code, device: device, subscription: sub.toJSON() }).catch(function () {});
  }

  /* ---------- the setup panel ---------- */
  function el(tag, attrs, text) { var e = document.createElement(tag); for (var k in attrs || {}) e.setAttribute(k, attrs[k]); if (text) e.textContent = text; return e; }

  function panel(mount, onDone) {
    var css = el('style');
    css.textContent = '.dp{max-width:34ch;margin:0 auto;text-align:center}.dp h1{font:600 15px/1.4 inherit;letter-spacing:.14em;color:#fff;margin:0 0 10px}' +
      '.dp p{margin:0 0 14px;text-transform:none;letter-spacing:.02em;font-size:14px;line-height:1.55}' +
      '.dp input{display:block;width:100%;box-sizing:border-box;font:16px ui-monospace,monospace;padding:12px;margin:0 0 10px;background:#161616;color:#fff;border:1px solid #444;border-radius:0}' +
      '.dp button,.dp a.b{display:block;width:100%;box-sizing:border-box;margin:8px 0 0;padding:13px 18px;border:1px solid #fff;background:#fff;color:#0B0B0B;font:inherit;letter-spacing:.14em;text-transform:uppercase;cursor:pointer;text-decoration:none}' +
      '.dp .sec{background:transparent;color:#fff;border-color:#555}.dp .msg{min-height:1.5em;color:#E8A27F}.dp .ok{color:#9fd3a8}' +
      '.dp button:disabled{opacity:.5}';
    document.head.appendChild(css);
    var box = el('div', { class: 'dp' });
    box.appendChild(el('h1', {}, 'Reminders'));
    var lead = el('p', {}, 'Get a notification on this ' + device + ' when a to-do’s reminder comes due. Tapping it opens the dashboard here.');
    box.appendChild(lead);
    var form = el('form');
    var wIn = null;
    if (!CFG.worker) { wIn = el('input', { type: 'url', placeholder: 'Reminder service address', value: store.get('worker'), autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' }); form.appendChild(wIn); }
    var cIn = el('input', { type: 'password', placeholder: 'Pairing code', autocomplete: 'off', value: store.get('code') });
    form.appendChild(cIn);
    var go1 = el('button', { type: 'submit' }, 'Turn on reminders');
    form.appendChild(go1);
    var msg = el('p', { class: 'msg', role: 'status' });
    form.appendChild(msg);
    box.appendChild(form);
    var later = el('button', { type: 'button', class: 'sec' }, 'Not now — open dashboard');
    box.appendChild(later);
    mount.innerHTML = ''; mount.appendChild(box);

    later.addEventListener('click', function () { store.set('skip', String(Date.now())); onDone(); });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (wIn) store.set('worker', wIn.value.trim());
      var code = cIn.value.trim();
      if (!code) { msg.textContent = 'Enter your pairing code.'; return; }
      go1.disabled = true; msg.className = 'msg'; msg.textContent = 'Turning on…';
      enable(code).then(function (sub) {
        msg.className = 'msg ok'; msg.textContent = 'Reminders are on. Sending a test…';
        return post('/test', { code: code, endpoint: sub.endpoint }).then(function () {
          msg.textContent = 'Reminders are on. A test notification is on its way.';
          form.querySelector('button').remove(); if (wIn) wIn.remove(); cIn.remove();
          later.textContent = 'Open dashboard'; later.className = '';
        });
      }).catch(function (err) { msg.className = 'msg'; msg.textContent = err.message || String(err); go1.disabled = false; });
    });
  }

  /* ---------- entry point ---------- */
  window.DashPush = {
    launch: function (mount, opts) {
      opts = opts || {};
      var params = new URLSearchParams(location.search);
      if (params.get('open') === 'todos') { go('#todos'); currentSub().then(refresh); return; }
      var wantsSetup = params.has('reminders');
      if (!standalone && !wantsSetup) return;               // plain browser visit: leave the install page as it is
      if (!supported) {                                    // e.g. iPhone Safari before Add to Home Screen
        if (wantsSetup) { mount.textContent = isIOS ? 'Reminders are turned on from the Dashboard app itself: open the Dashboard icon on your Home Screen. (Not there yet? In Safari tap Share → Add to Home Screen first.)' : 'This browser can’t show reminders. On a Mac, use Safari: open this page and choose File → Add to Dock, then open the Dashboard app.'; return; }
        go(); return;
      }
      currentSub().then(function (sub) {
        if (sub && store.get('on')) { refresh(sub); if (!wantsSetup) { go(); return; } }
        else if (!wantsSetup && store.get('skip') && Date.now() - +store.get('skip') < 14 * 864e5) { go(); return; }
        panel(mount, function () { go(); });
      });
    },
  };
})();
