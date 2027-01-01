/* JoIn™ Creator Studio interactive client module (CSP-safe external JS).
 * © 2027 Demure Platforms Inc.
 */
(() => {
  'use strict';

  function toast(msg, isErr = false) {
    let el = document.getElementById('join-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'join-toast';
      el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.style.background = isErr ? '#991b1b' : '#0f1020';
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 4200);
  }

  async function apiJson(url, opts = {}) {
    const res = await fetch(url, {
      credentials: 'same-origin',
      headers: { ...(opts.body && !(opts.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers || {}) },
      ...opts,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  // Dashboard tabs
  document.querySelectorAll('[data-tab-target]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tabTarget;
      document.querySelectorAll('[data-tab-target]').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('[data-tab-panel]').forEach((p) => p.classList.toggle('hidden', p.dataset.tabPanel !== target));
      const u = new URL(window.location.href);
      u.searchParams.set('tab', target);
      window.history.replaceState({}, '', u.toString());
    });
  });

  // Video price input visibility
  const tierSelect = document.getElementById('video-access-tier');
  const priceWrap = document.getElementById('video-price-wrap');
  if (tierSelect && priceWrap) {
    const sync = () => priceWrap.classList.toggle('hidden', tierSelect.value !== 'ppv');
    tierSelect.addEventListener('change', sync);
    sync();
  }

  // Upload Video Form
  const uploadForm = document.getElementById('join-upload-video-form');
  if (uploadForm) {
    uploadForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = uploadForm.querySelector('button[type="submit"]');
      const orig = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Uploading…';
      try {
        const fd = new FormData(uploadForm);
        await apiJson('/api/creators/videos', { method: 'POST', body: fd });
        toast('Video published to JoIn!');
        setTimeout(() => window.location.reload(), 650);
      } catch (err) {
        toast(err.message, true);
        btn.disabled = false;
        btn.textContent = orig;
      }
    });
  }

  // Save monetization settings
  const settingsForm = document.getElementById('join-settings-form');
  if (settingsForm) {
    settingsForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = settingsForm.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        const fd = new FormData(settingsForm);
        const payload = {
          monetization_enabled: fd.get('monetization_enabled') === 'on',
          tips_enabled: fd.get('tips_enabled') === 'on',
          subscription_price_usd: fd.get('subscription_price_usd'),
          subscription_title: fd.get('subscription_title'),
          subscription_benefits: fd.get('subscription_benefits'),
          bio: fd.get('bio'),
        };
        await apiJson('/api/creators/settings', { method: 'PATCH', body: JSON.stringify(payload) });
        toast('Creator monetization settings saved.');
      } catch (err) {
        toast(err.message, true);
      } finally {
        btn.disabled = false;
      }
    });
  }

  // Toggle video publish / delete
  document.addEventListener('click', async (e) => {
    const delBtn = e.target.closest('[data-delete-video]');
    if (delBtn) {
      if (!window.confirm('Delete this video permanently?')) return;
      try {
        await apiJson(`/api/creators/videos/${encodeURIComponent(delBtn.dataset.deleteVideo)}`, { method: 'DELETE' });
        toast('Video deleted.');
        setTimeout(() => window.location.reload(), 400);
      } catch (err) {
        toast(err.message, true);
      }
      return;
    }

    const playBtn = e.target.closest('[data-play-video]');
    if (playBtn) {
      const dlg = document.getElementById('join-video-modal');
      const vid = document.getElementById('join-modal-player');
      const title = document.getElementById('join-modal-title');
      if (!dlg || !vid) return;
      title.textContent = playBtn.dataset.videoTitle || 'Video';
      vid.src = `/api/creators/media/${encodeURIComponent(playBtn.dataset.playVideo)}/stream`;
      dlg.showModal();
      vid.play().catch(() => {});
      return;
    }

    const closeBtn = e.target.closest('[data-close-modal]');
    if (closeBtn) {
      const dlg = closeBtn.closest('dialog');
      if (dlg) {
        const vid = dlg.querySelector('video');
        if (vid) { vid.pause(); vid.removeAttribute('src'); vid.load(); }
        dlg.close();
      }
      return;
    }

    const subBtn = e.target.closest('[data-subscribe-username]');
    if (subBtn) {
      subBtn.disabled = true;
      try {
        const data = await apiJson(`/api/creators/subscribe/${encodeURIComponent(subBtn.dataset.subscribeUsername)}`, { method: 'POST' });
        if (data.url) window.location.href = data.url;
      } catch (err) {
        toast(err.message, true);
      } finally {
        subBtn.disabled = false;
      }
      return;
    }

    const unlockBtn = e.target.closest('[data-unlock-video]');
    if (unlockBtn) {
      unlockBtn.disabled = true;
      try {
        const data = await apiJson(`/api/creators/videos/${encodeURIComponent(unlockBtn.dataset.unlockVideo)}/unlock`, { method: 'POST' });
        if (data.url) window.location.href = data.url;
      } catch (err) {
        toast(err.message, true);
      } finally {
        unlockBtn.disabled = false;
      }
      return;
    }

    const openTip = e.target.closest('[data-open-tip]');
    if (openTip) {
      const dlg = document.getElementById('join-tip-modal');
      if (dlg) dlg.showModal();
      return;
    }

    const connectBtn = e.target.closest('[data-stripe-connect]');
    if (connectBtn) {
      connectBtn.disabled = true;
      try {
        const data = await apiJson('/api/creators/stripe/connect', { method: 'POST' });
        if (data.url) window.location.href = data.url;
      } catch (err) {
        toast(err.message, true);
      } finally {
        connectBtn.disabled = false;
      }
      return;
    }

    const payoutBtn = e.target.closest('[data-request-payout]');
    if (payoutBtn) {
      payoutBtn.disabled = true;
      try {
        await apiJson('/api/creators/payouts/request', { method: 'POST' });
        toast('Payout requested!');
        setTimeout(() => window.location.reload(), 650);
      } catch (err) {
        toast(err.message, true);
      } finally {
        payoutBtn.disabled = false;
      }
    }
  });

  // Close video modal safely on backdrop click / Escape
  document.querySelectorAll('dialog.modal').forEach((dlg) => {
    dlg.addEventListener('close', () => {
      const vid = dlg.querySelector('video');
      if (vid) { vid.pause(); vid.removeAttribute('src'); vid.load(); }
    });
  });

  // Tip submit form
  const tipForm = document.getElementById('join-tip-form');
  if (tipForm) {
    tipForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = tipForm.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        const fd = new FormData(tipForm);
        const username = tipForm.dataset.username;
        const data = await apiJson(`/api/creators/tips/${encodeURIComponent(username)}`, {
          method: 'POST',
          body: JSON.stringify({ amount_usd: fd.get('amount_usd'), message: fd.get('message') }),
        });
        if (data.url) window.location.href = data.url;
      } catch (err) {
        toast(err.message, true);
      } finally {
        btn.disabled = false;
      }
    });
  }

  // Logout
  const logoutBtn = document.getElementById('join-logout-btn');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', async () => {
      await apiJson('/api/creators/auth/logout', { method: 'POST' });
      window.location.href = '/creators';
    });
  }
})();
