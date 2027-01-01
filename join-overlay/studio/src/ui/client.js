/* JoIn™ Creator Studio interactive client module (CSP-safe external JS).
 * Zero inline style mutations. © 2027 Demure Platforms Inc.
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
    el.classList.toggle('toast-err', isErr);
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 4200);
  }

  async function apiJson(url, opts = {}) {
    const res = await fetch(url, {
      credentials: 'same-origin',
      headers: {
        ...(opts.body && !(opts.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
        ...(opts.headers || {}),
      },
      ...opts,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  function activateTab(target) {
    document.querySelectorAll('[data-tab-target]').forEach((b) => b.classList.toggle('active', b.dataset.tabTarget === target));
    document.querySelectorAll('[data-tab-panel]').forEach((p) => p.classList.toggle('hidden', p.dataset.tabPanel !== target));
    const u = new URL(window.location.href);
    u.searchParams.set('tab', target);
    window.history.replaceState({}, '', u.toString());
  }

  // Dashboard tabs
  document.querySelectorAll('[data-tab-target]').forEach((btn) => {
    btn.addEventListener('click', () => activateTab(btn.dataset.tabTarget));
  });

  // Upload price & schedule field visibility
  function bindTierAndStatus(tierEl, priceWrapEl, statusEl, scheduleWrapEl) {
    if (tierEl && priceWrapEl) {
      const syncTier = () => priceWrapEl.classList.toggle('hidden', tierEl.value !== 'ppv');
      tierEl.addEventListener('change', syncTier);
      syncTier();
    }
    if (statusEl && scheduleWrapEl) {
      const syncStatus = () => scheduleWrapEl.classList.toggle('hidden', statusEl.value !== 'scheduled');
      statusEl.addEventListener('change', syncStatus);
      syncStatus();
    }
  }
  bindTierAndStatus(
    document.getElementById('video-access-tier'),
    document.getElementById('video-price-wrap'),
    document.getElementById('video-status'),
    document.getElementById('video-schedule-wrap'),
  );
  bindTierAndStatus(
    document.getElementById('edit-video-tier'),
    document.getElementById('edit-price-wrap'),
    document.getElementById('edit-video-status'),
    document.getElementById('edit-schedule-wrap'),
  );

  // Vault filtering & search
  let activeVaultFilter = 'all';
  const vaultSearch = document.getElementById('vault-search-input');
  function applyVaultFilters() {
    const q = (vaultSearch?.value || '').trim().toLowerCase();
    document.querySelectorAll('[data-vault-card]').forEach((card) => {
      const tier = card.dataset.vaultTier || '';
      const status = card.dataset.vaultStatus || 'published';
      const hay = card.dataset.vaultSearch || '';
      const matchFilter =
        activeVaultFilter === 'all' ||
        tier === activeVaultFilter ||
        status === activeVaultFilter;
      const matchQuery = !q || hay.includes(q);
      card.classList.toggle('hidden', !(matchFilter && matchQuery));
    });
  }
  document.querySelectorAll('[data-vault-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeVaultFilter = btn.dataset.vaultFilter || 'all';
      document.querySelectorAll('[data-vault-filter]').forEach((b) => b.classList.toggle('active', b === btn));
      applyVaultFilters();
    });
  });
  if (vaultSearch) vaultSearch.addEventListener('input', applyVaultFilters);

  // Subscriber status filters
  document.querySelectorAll('[data-sub-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const f = btn.dataset.subFilter || 'all';
      document.querySelectorAll('[data-sub-filter]').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('[data-sub-row]').forEach((row) => {
        row.classList.toggle('hidden', f !== 'all' && row.dataset.subStatus !== f);
      });
    });
  });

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
        toast('Saved to your Vault!');
        setTimeout(() => window.location.reload(), 600);
      } catch (err) {
        toast(err.message, true);
        btn.disabled = false;
        btn.textContent = orig;
      }
    });
  }

  // Edit Video Form
  const editForm = document.getElementById('join-edit-video-form');
  if (editForm) {
    editForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('edit-video-id').value;
      const fd = new FormData(editForm);
      const btn = editForm.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        await apiJson(`/api/creators/videos/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            title: fd.get('title'),
            description: fd.get('description'),
            access_tier: fd.get('access_tier'),
            price_usd: fd.get('price_usd'),
            vault_folder: fd.get('vault_folder'),
            status: fd.get('status'),
            publish_at: fd.get('publish_at'),
          }),
        });
        toast('Video updated!');
        setTimeout(() => window.location.reload(), 450);
      } catch (err) {
        toast(err.message, true);
        btn.disabled = false;
      }
    });
  }

  // Save monetization settings (X + OnlyFans)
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
          promo_discount_percent: fd.get('promo_discount_percent'),
          promo_label: fd.get('promo_label'),
          welcome_message: fd.get('welcome_message'),
          tip_menu_text: fd.get('tip_menu_text'),
          bio: fd.get('bio'),
          accept_monetization_terms: fd.get('accept_monetization_terms') === 'on',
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

  // Fan note forms
  document.addEventListener('submit', async (e) => {
    const form = e.target.closest('[data-fan-note-form]');
    if (!form) return;
    e.preventDefault();
    const id = form.dataset.fanNoteForm;
    const input = form.querySelector('input[name="fan_note"]');
    try {
      await apiJson(`/api/creators/subscribers/${encodeURIComponent(id)}/note`, {
        method: 'PATCH',
        body: JSON.stringify({ fan_note: input?.value || '' }),
      });
      toast('Fan note saved.');
    } catch (err) {
      toast(err.message, true);
    }
  });

  // Delegated click handlers
  document.addEventListener('click', async (e) => {
    const jumpBtn = e.target.closest('[data-jump-tab]');
    if (jumpBtn) {
      activateTab(jumpBtn.dataset.jumpTab);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const copyBtn = e.target.closest('[data-copy-text]');
    if (copyBtn) {
      const raw = copyBtn.dataset.copyText || '';
      const full = raw.startsWith('/') ? `${window.location.origin}${raw}` : raw;
      try {
        await navigator.clipboard.writeText(full);
        toast('Link copied to clipboard.');
      } catch {
        toast('Could not copy automatically.');
      }
      return;
    }

    const editBtn = e.target.closest('[data-edit-video]');
    if (editBtn) {
      const dlg = document.getElementById('join-edit-video-modal');
      if (!dlg) return;
      document.getElementById('edit-video-id').value = editBtn.dataset.editVideo || '';
      document.getElementById('edit-video-title').value = editBtn.dataset.videoTitle || '';
      document.getElementById('edit-video-desc').value = editBtn.dataset.videoDesc || '';
      document.getElementById('edit-video-tier').value = editBtn.dataset.videoTier || 'free';
      document.getElementById('edit-video-price').value = editBtn.dataset.videoPrice || '4.99';
      document.getElementById('edit-video-folder').value = editBtn.dataset.videoFolder || 'General';
      document.getElementById('edit-video-status').value = editBtn.dataset.videoStatus || 'published';
      document.getElementById('edit-video-publish-at').value = editBtn.dataset.videoPublishAt || '';
      document.getElementById('edit-price-wrap')?.classList.toggle('hidden', editBtn.dataset.videoTier !== 'ppv');
      document.getElementById('edit-schedule-wrap')?.classList.toggle('hidden', editBtn.dataset.videoStatus !== 'scheduled');
      dlg.showModal();
      return;
    }

    const pubBtn = e.target.closest('[data-publish-now]');
    if (pubBtn) {
      try {
        await apiJson(`/api/creators/videos/${encodeURIComponent(pubBtn.dataset.publishNow)}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'published' }),
        });
        toast('Video published!');
        setTimeout(() => window.location.reload(), 450);
      } catch (err) {
        toast(err.message, true);
      }
      return;
    }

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
      if (dlg) {
        const amt = openTip.dataset.tipPresetAmount;
        const lbl = openTip.dataset.tipPresetLabel;
        if (amt) document.getElementById('tip-amount').value = amt;
        if (lbl) document.getElementById('tip-msg').value = lbl;
        dlg.showModal();
      }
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

  // Reset player on dialog close / Escape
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

  // Display / Light mode toggle (X-style Settings > Accessibility, display, and languages > Display)
  // Synced across Studio & main JoIn shell via localStorage('join-theme') + join_theme cookie.
  const mql = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function readCookieTheme() {
    try {
      const m = document.cookie.match(/(?:^|;\s*)join_theme=(light|dark)\b/);
      return m ? m[1] : '';
    } catch {
      return '';
    }
  }
  function persistTheme(theme) {
    try { window.localStorage.setItem('join-theme', theme); } catch {}
    try { document.cookie = `join_theme=${theme}; Path=/; Max-Age=31536000; SameSite=Lax`; } catch {}
  }
  function currentTheme() {
    const attr = document.documentElement.dataset.theme;
    if (attr === 'light' || attr === 'dark') return attr;
    return mql && mql.matches ? 'dark' : 'light';
  }
  function syncThemeControls() {
    const theme = currentTheme();
    const isLight = theme === 'light';
    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
      if (btn.getAttribute('role') === 'switch') {
        btn.setAttribute('aria-checked', String(isLight));
      }
      btn.classList.toggle('is-on', isLight);
    });
    document.querySelectorAll('[data-theme-label]').forEach((lbl) => {
      lbl.textContent = isLight ? 'Light mode is on' : 'Lights out is on';
    });
    document.querySelectorAll('[data-theme-choice]').forEach((card) => {
      const active = card.dataset.themeChoice === theme;
      card.classList.toggle('active', active);
      card.setAttribute('aria-checked', String(active));
    });
  }
  function applyTheme(next) {
    if (next !== 'light' && next !== 'dark') return;
    document.documentElement.dataset.theme = next;
    document.documentElement.dataset.colorScheme = next;
    persistTheme(next);
    syncThemeControls();
  }
  try {
    const saved = window.localStorage.getItem('join-theme') || readCookieTheme();
    if (saved === 'light' || saved === 'dark') {
      document.documentElement.dataset.theme = saved;
      document.documentElement.dataset.colorScheme = saved;
    }
  } catch {}
  syncThemeControls();
  if (mql && typeof mql.addEventListener === 'function') {
    mql.addEventListener('change', syncThemeControls);
  }
  document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyTheme(currentTheme() === 'light' ? 'dark' : 'light');
    });
  });
  document.querySelectorAll('[data-theme-choice]').forEach((card) => {
    card.addEventListener('click', () => {
      applyTheme(card.dataset.themeChoice);
    });
  });

  // X-style Compose Post modal open, live counter & clean /publish handoff
  const composeDlg = document.getElementById('join-compose-modal');
  const composeText = document.getElementById('join-compose-text');
  const composeCount = document.getElementById('join-compose-count');
  const composeForm = document.getElementById('join-compose-form');
  document.querySelectorAll('[data-open-compose]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (composeDlg && typeof composeDlg.showModal === 'function') {
        composeDlg.showModal();
        if (composeText) composeText.focus();
      } else {
        window.location.href = '/publish';
      }
    });
  });
  if (composeText && composeCount) {
    const syncCount = () => { composeCount.textContent = `${composeText.value.length}/500`; };
    composeText.addEventListener('input', syncCount);
    syncCount();
  }
  if (composeForm) {
    composeForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = (composeText?.value || '').trim();
      if (text && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        try { await navigator.clipboard.writeText(text); } catch {}
      }
      const target = text ? `/publish?text=${encodeURIComponent(text)}` : '/publish';
      window.location.href = target;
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
