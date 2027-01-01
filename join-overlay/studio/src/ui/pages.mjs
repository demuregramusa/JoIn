import { esc } from './layout.mjs';
import { formatUsd } from '../config.mjs';
import { parseTipMenu, VAULT_FOLDERS } from '../db.mjs';

function formatScheduleLabel(iso) {
  if (!iso) return '';
  const dt = new Date(iso);
  if (!Number.isFinite(dt.getTime())) return '';
  return dt.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function renderVideoCard(v, { isOwner = false, showManage = false, canPlay = false, ppvStats = null } = {}) {
  const tierLabel = v.access_tier === 'free'
    ? 'Free'
    : v.access_tier === 'subscribers'
      ? 'Subscribers'
      : `PPV ${formatUsd(v.price_cents)}`;
  const status = v.status || (v.published ? 'published' : 'draft');
  const locked = !canPlay && v.access_tier !== 'free';
  const thumbSrc = v.thumbnail_key
    ? `/api/creators/media/${encodeURIComponent(v.id)}/thumbnail`
    : '/default-header.png';

  let actions = '';
  if (canPlay) {
    actions += `<button type="button" class="btn btn-primary btn-xs" data-play-video="${esc(v.id)}" data-video-title="${esc(v.title)}">Play</button>`;
  } else if (v.access_tier === 'ppv') {
    actions += `<button type="button" class="btn btn-primary btn-xs" data-unlock-video="${esc(v.id)}">Unlock ${esc(formatUsd(v.price_cents))}</button>`;
  } else if (v.access_tier === 'subscribers') {
    actions += `<button type="button" class="btn btn-primary btn-xs" data-subscribe-username="${esc(v.username)}">Subscribe</button>`;
  }
  if (showManage && isOwner) {
    actions += `<button type="button" class="btn btn-ghost btn-xs" data-edit-video="${esc(v.id)}" data-video-title="${esc(v.title)}" data-video-desc="${esc(v.description || '')}" data-video-tier="${esc(v.access_tier)}" data-video-price="${esc(((v.price_cents || 0) / 100).toFixed(2))}" data-video-folder="${esc(v.vault_folder || 'General')}" data-video-status="${esc(status)}" data-video-publish-at="${esc(v.publish_at ? new Date(v.publish_at).toISOString().slice(0, 16) : '')}">Edit</button>`;
    if (status !== 'published') {
      actions += `<button type="button" class="btn btn-secondary btn-xs" data-publish-now="${esc(v.id)}">Publish Now</button>`;
    }
    actions += `<button type="button" class="btn btn-ghost btn-xs" data-copy-text="/creators/u/${encodeURIComponent(v.username)}#video-${encodeURIComponent(v.id)}">Copy Link</button>`;
    actions += `<button type="button" class="btn btn-danger btn-xs" data-delete-video="${esc(v.id)}">Delete</button>`;
  }

  const statusBadge = showManage && status !== 'published'
    ? `<span class="video-status-badge">${status === 'scheduled' ? `Scheduled · ${esc(formatScheduleLabel(v.publish_at))}` : 'Draft'}</span>`
    : '';

  return `
    <article class="video-card" id="video-${esc(v.id)}" data-vault-card data-vault-tier="${esc(v.access_tier)}" data-vault-status="${esc(status)}" data-vault-folder="${esc(v.vault_folder || 'General')}" data-vault-search="${esc(`${v.title} ${v.description || ''} ${v.vault_folder || ''}`.toLowerCase())}">
      <div class="video-thumb ${locked ? 'locked' : ''}">
        <img src="${esc(thumbSrc)}" alt="${esc(v.title)}" loading="lazy" />
        <span class="tier-pill ${esc(v.access_tier)}">${esc(tierLabel)}</span>
        ${statusBadge}
        ${locked ? `<div class="video-lock-overlay"><span>Locked · ${esc(tierLabel)}</span><small>${v.access_tier === 'subscribers' ? 'Subscriber-only video' : 'One-time unlock'}</small></div>` : ''}
      </div>
      <div class="video-body">
        <h3 class="video-title">${esc(v.title)}</h3>
        <div class="video-meta">
          <a href="/creators/u/${encodeURIComponent(v.username)}">@${esc(v.username)}</a>
          <span>· ${Number(v.views_count || 0)} views</span>
          ${ppvStats && ppvStats.sales > 0 ? `<span>· ${ppvStats.sales} sales (${esc(formatUsd(ppvStats.grossCents))})</span>` : ''}
          ${showManage ? `<span class="folder-tag">${esc(v.vault_folder || 'General')}</span>` : ''}
        </div>
        ${v.description ? `<div class="video-desc">${esc(v.description.slice(0, 110))}</div>` : ''}
        <div class="video-actions">${actions}</div>
      </div>
    </article>
  `;
}

export function renderVideosPage({ videos, filter, query, session }) {
  const tabs = [
    ['all', 'All Videos'],
    ['free', 'Free'],
    ['subscribers', 'Subscribers'],
    ['ppv', 'Pay-Per-View'],
  ];

  return `
    <header class="col-header">
      <div class="col-header-row">
        <div>
          <h1>Videos</h1>
          <div class="col-subtitle">Free clips, subscriber exclusives &amp; pay-per-view releases</div>
        </div>
        <a class="btn btn-primary btn-xs mobile-post-btn" href="/publish">+ New Post</a>
      </div>
      <form class="search-bar" action="/videos" method="GET">
        <input type="hidden" name="tier" value="${esc(filter)}" />
        <input type="search" name="q" value="${esc(query)}" placeholder="Search creator videos…" aria-label="Search videos" />
      </form>
      <div class="tabs" role="tablist">
        ${tabs.map(([id, label]) => `<a class="tab ${filter === id ? 'active' : ''}" href="/videos?tier=${esc(id)}${query ? `&q=${encodeURIComponent(query)}` : ''}">${esc(label)}</a>`).join('')}
      </div>
    </header>
    <div class="col-body">
      ${videos.length === 0
        ? `
          <div class="empty-state">
            <img src="/favicon.svg?v=4" alt="JoIn" class="empty-brand-mark" />
            <h3>No videos published yet</h3>
            <p>Upload free previews, subscriber-only exclusives, or pay-per-view videos in Creators and keep 90% of verified revenue.</p>
            <a class="btn btn-brand" href="/creators">${session ? 'Upload to Vault' : 'Open Creators'}</a>
          </div>
        `
        : `<div class="video-grid">${videos.map((v) => renderVideoCard(v, { canPlay: Boolean(v._canPlay), isOwner: session && session.account_id === v.creator_account_id })).join('')}</div>`}
    </div>
  `;
}

export function renderCreatorLoginPage({ cfg, readiness, authNotice = '' }) {
  const noticeBanner = authNotice === 'canceled'
    ? `<div class="banner banner-info">Sign-in was canceled. No permissions were granted. Click below whenever you're ready to connect your JoIn account.</div>`
    : authNotice === 'error'
      ? `<div class="banner banner-warn">Sign-in could not be completed. Please try signing in again from this page.</div>`
      : '';

  return `
    <header class="col-header">
      <div class="col-header-row">
        <div>
          <h1>Creators</h1>
          <div class="col-subtitle">Monetization, Analytics, Vault, Queue &amp; Payout Wallet</div>
        </div>
        <button type="button" class="btn btn-brand btn-xs mobile-post-btn" data-open-compose>Post</button>
      </div>
    </header>
    <div class="col-body">
      ${noticeBanner}
      <div class="empty-state">
        <img src="/favicon.svg?v=4" alt="${esc(cfg.brandTm)}" class="empty-brand-mark" />
        <h3>Monetize your audience on ${esc(cfg.brandTm)}</h3>
        <p>Manage everything in one place: Original Content Rewards eligibility, monthly Subscriptions, Pay-Per-View Vault, scheduled Queue, Analytics, and your Creator Payout Wallet. Creators keep <strong>${esc(cfg.creatorSharePercent)}%</strong>.</p>
        ${readiness.oauthConfigured
          ? `<a class="btn btn-contrast" href="/api/creators/auth/login?next=/creators">Sign in with your JoIn account</a>`
          : `<div class="banner banner-warn">OAuth sign-in is awaiting provisioning (${esc(readiness.missingOAuth.join(', '))}).</div>`}
      </div>

      <div class="program-grid">
        <div class="program-card">
          <div class="program-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.5l2.6 5.3 5.9.9-4.3 4.1 1 5.9L12 16l-5.2 2.7 1-5.9-4.3-4.1 5.9-.9z"/></svg>
          </div>
          <h3>Original Content Rewards</h3>
          <p>Bi-weekly payout eligibility tracking across account, profile, original video, terms, and wallet readiness.</p>
        </div>
        <div class="program-card">
          <div class="program-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
          </div>
          <h3>Creator Subscriptions</h3>
          <p>Monthly memberships ($1–$500/mo) with promo offers, subscriber lists, and fan notes. You keep ${esc(cfg.creatorSharePercent)}%.</p>
        </div>
        <div class="program-card">
          <div class="program-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="4.5" width="19" height="15" rx="3.5"/><path d="M10 9.2l5.2 2.8L10 14.8z" fill="currentColor" stroke="none"/></svg>
          </div>
          <h3>Vault &amp; PPV Queue</h3>
          <p>Organize clips into folders, save drafts, schedule releases, and sell unlocks ($1–$1,000).</p>
        </div>
        <div class="program-card">
          <div class="program-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M16 14h2"/></svg>
          </div>
          <h3>Payout Wallet &amp; Tips</h3>
          <p>Track available balance, $30 minimum payout status, quick-tip presets, direct bank deposits, and CSV statements.</p>
        </div>
      </div>
    </div>
  `;
}

export function renderCreatorDashboard({
  cfg,
  readiness,
  profile,
  earnings,
  analytics,
  eligibility,
  videos,
  subscribers,
  ledger,
  payouts,
  activeTab = 'overview',
}) {
  const tabs = [
    ['overview', 'Overview'],
    ['analytics', 'Analytics'],
    ['vault', 'Vault'],
    ['queue', 'Queue'],
    ['subscribers', 'Subscribers'],
    ['wallet', 'Wallet'],
    ['settings', 'Settings'],
  ];

  const queueVideos = videos.filter((v) => {
    const st = v.status || (v.published ? 'published' : 'draft');
    return st === 'draft' || st === 'scheduled' || !v.published;
  });

  const tipMenu = parseTipMenu(profile.tip_menu_json);
  const tipMenuText = tipMenu.map((t) => `${t.label}: ${(t.amount_cents / 100).toFixed(2)}`).join('\n');

  const stripeBanner = readiness.stripeConfigured
    ? `<div class="banner banner-ok"><div><strong>Live Billing &amp; Payouts Active</strong> — Subscriptions, pay-per-view unlocks, and tips process live. You keep <strong>${esc(cfg.creatorSharePercent)}%</strong> (${esc(cfg.platformFeePercent)}% platform fee).</div></div>`
    : `<div class="banner banner-warn"><div><strong>Billing Activation Pending</strong> — Upload videos, schedule your Queue, manage Vault folders, and configure pricing now. Live charges &amp; payouts activate once <code>${esc(readiness.missingStripe.join(', '))}</code> are configured on the server. No payments are ever simulated.</div></div>`;

  return `
    <header class="col-header">
      <div class="col-header-row">
        <div>
          <h1>Creators</h1>
          <div class="col-subtitle">@${esc(profile.username)} · ${esc(cfg.creatorSharePercent)}% creator share</div>
        </div>
        <div class="creator-head-actions">
          <button type="button" class="btn btn-brand btn-xs mobile-post-btn" data-open-compose>Post</button>
          <a class="btn btn-ghost btn-sm" href="/creators/u/${encodeURIComponent(profile.username)}">Storefront</a>
        </div>
      </div>
      <div class="tabs" role="tablist">
        ${tabs.map(([id, label]) => `<button type="button" class="tab ${activeTab === id ? 'active' : ''}" data-tab-target="${esc(id)}">${esc(label)}</button>`).join('')}
      </div>
    </header>
    <div class="col-body">
      ${stripeBanner}

      <!-- 1. OVERVIEW (Creators Hub) -->
      <section data-tab-panel="overview" class="${activeTab === 'overview' ? '' : 'hidden'}">
        <div class="kpi-grid">
          <div class="kpi-card">
            <div class="kpi-label">Net Earnings</div>
            <div class="kpi-val">${esc(formatUsd(earnings.netCents))}</div>
            <div class="kpi-sub">Gross ${esc(formatUsd(earnings.grossCents))} · ${esc(cfg.creatorSharePercent)}% share</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Wallet Balance</div>
            <div class="kpi-val">${esc(formatUsd(earnings.availableCents))}</div>
            <div class="kpi-sub">Withdrawn ${esc(formatUsd(earnings.withdrawnCents))}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Active Subscribers</div>
            <div class="kpi-val">${earnings.activeSubscribers}</div>
            <div class="kpi-sub">${esc(formatUsd(profile.subscription_price_cents))}/mo tier</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Videos &amp; Views</div>
            <div class="kpi-val">${earnings.videoCount}</div>
            <div class="kpi-sub">${earnings.totalViews} total views</div>
          </div>
        </div>

        <div class="program-grid">
          <div class="program-card">
            <div class="program-head">
              <h3>Subscriptions</h3>
              <span class="status-pill ${profile.monetization_enabled ? 'ok' : 'draft'}">${profile.monetization_enabled ? 'Enabled' : 'Off'}</span>
            </div>
            <p>${esc(profile.subscription_title)} at <strong>${esc(formatUsd(profile.subscription_price_cents))}/mo</strong>${profile.promo_discount_percent > 0 ? ` · ${profile.promo_discount_percent}% promo` : ''}.</p>
            <button type="button" class="btn btn-ghost btn-xs" data-jump-tab="settings">Configure Tier</button>
          </div>
          <div class="program-card">
            <div class="program-head">
              <h3>Pay-Per-View Vault</h3>
              <span class="status-pill scheduled">${earnings.videoCount} clips</span>
            </div>
            <p>${earnings.ppvCount} verified PPV unlock${earnings.ppvCount === 1 ? '' : 's'} totaling ${esc(formatUsd(earnings.ppvGrossCents))} gross.</p>
            <button type="button" class="btn btn-ghost btn-xs" data-jump-tab="vault">Open Vault</button>
          </div>
          <div class="program-card">
            <div class="program-head">
              <h3>Direct Fan Tips</h3>
              <span class="status-pill ${profile.tips_enabled ? 'ok' : 'draft'}">${profile.tips_enabled ? 'Enabled' : 'Off'}</span>
            </div>
            <p>${earnings.tipCount} tip${earnings.tipCount === 1 ? '' : 's'} received · ${tipMenu.length} tip menu preset${tipMenu.length === 1 ? '' : 's'} configured.</p>
            <button type="button" class="btn btn-ghost btn-xs" data-jump-tab="settings">Edit Tip Menu</button>
          </div>
          <div class="program-card">
            <div class="program-head">
              <h3>Queue &amp; Wallet</h3>
              <span class="status-pill pending">${queueVideos.length} queued</span>
            </div>
            <p>${analytics.draftCount} draft · ${analytics.scheduledCount} scheduled · ${esc(formatUsd(earnings.availableCents))} available.</p>
            <button type="button" class="btn btn-ghost btn-xs" data-jump-tab="wallet">Open Wallet</button>
          </div>
        </div>

        <div class="panel">
          <h2>Original Content Rewards — Eligibility Checklist</h2>
          <p class="panel-sub">Real database &amp; server readiness checks for your JoIn creator account. Minimum payout threshold is $30.00 on a bi-weekly cycle.</p>
          <ul class="checklist">
            ${eligibility.map((item) => `
              <li>
                <span class="check-dot ${item.met ? 'met' : ''}">${item.met ? '✓' : '·'}</span>
                <div>
                  <div class="check-title">${esc(item.label)}</div>
                  <div class="check-detail">${esc(item.detail)}</div>
                </div>
              </li>
            `).join('')}
          </ul>
        </div>

        <div class="panel">
          <h2>Your Public Monetization Link</h2>
          <p class="panel-sub">Share in your JoIn bio and posts so followers can subscribe, unlock PPV videos, or tip you.</p>
          <div class="share-row">
            <code class="share-code">${esc(cfg.baseUrl)}/creators/u/${esc(profile.username)}</code>
            <button type="button" class="btn btn-secondary btn-sm" data-copy-text="${esc(cfg.baseUrl)}/creators/u/${esc(profile.username)}">Copy URL</button>
            <a class="btn btn-primary btn-sm" href="/creators/u/${encodeURIComponent(profile.username)}">Open</a>
          </div>
        </div>
      </section>

      <!-- 2. ANALYTICS / STATISTICS (X Analytics + OnlyFans Statistics) -->
      <section data-tab-panel="analytics" class="${activeTab === 'analytics' ? '' : 'hidden'}">
        <div class="kpi-grid">
          <div class="kpi-card"><div class="kpi-label">Total Views</div><div class="kpi-val">${earnings.totalViews}</div><div class="kpi-sub">All video plays</div></div>
          <div class="kpi-card"><div class="kpi-label">Published</div><div class="kpi-val">${analytics.publishedCount}</div><div class="kpi-sub">${analytics.draftCount} draft · ${analytics.scheduledCount} scheduled</div></div>
          <div class="kpi-card"><div class="kpi-label">Gross Revenue</div><div class="kpi-val">${esc(formatUsd(analytics.totalGrossCents))}</div><div class="kpi-sub">Verified ledger total</div></div>
          <div class="kpi-card"><div class="kpi-label">Active Sub MRR (Net)</div><div class="kpi-val">${esc(formatUsd(earnings.activeMrrNetCents || 0))}</div><div class="kpi-sub">${earnings.activeSubscribers} active subs</div></div>
        </div>

        <div class="panel">
          <h2>Revenue by Stream</h2>
          <p class="panel-sub">Breakdown across Subscriptions, Pay-Per-View Videos, and Fan Tips from verified Postgres records.</p>
          <div class="stream-list">
            ${analytics.streams.map((s) => `
              <div class="stream-row">
                <div class="stream-meta">
                  <strong>${esc(s.label)} <span class="col-subtitle">(${esc(s.count)})</span></strong>
                  <span>${esc(formatUsd(s.grossCents))} · ${s.percent}%</span>
                </div>
                <progress class="stream-meter" max="100" value="${s.percent}">${s.percent}%</progress>
              </div>
            `).join('')}
          </div>
        </div>

        <div class="panel">
          <h2>Top Performing Videos</h2>
          <p class="panel-sub">Ranked by verified PPV revenue and stream views.</p>
          ${analytics.topVideos.length === 0
            ? `<div class="empty-state empty-state-compact"><p>Upload videos to see view and unlock statistics here.</p></div>`
            : `<div class="table-wrap"><table class="data-table"><thead><tr><th>Video</th><th>Tier</th><th>Views</th><th>PPV Sales</th><th>Gross</th></tr></thead><tbody>${analytics.topVideos.map((v) => `<tr><td><strong>${esc(v.title)}</strong><div class="col-subtitle">${esc(v.vault_folder || 'General')}</div></td><td>${esc(v.access_tier)}</td><td>${Number(v.views_count || 0)}</td><td>${v.ppv_sales}</td><td>${esc(formatUsd(v.ppv_gross_cents))}</td></tr>`).join('')}</tbody></table></div>`}
        </div>
      </section>

      <!-- 3. VAULT (OnlyFans Media Library & Uploader) -->
      <section data-tab-panel="vault" class="${activeTab === 'vault' ? '' : 'hidden'}">
        <div class="panel">
          <h2>Upload to Vault</h2>
          <p class="panel-sub">MP4, WebM, or MOV (up to 250 MB). Paid videos are stored privately and streamed via HTTP 206 Range only after server-side entitlement verification.</p>
          <form id="join-upload-video-form" enctype="multipart/form-data">
            <div class="form-grid">
              <div class="field field-full">
                <label for="video-title">Title</label>
                <input id="video-title" name="title" type="text" required maxlength="140" placeholder="Behind the scenes — Episode 1" />
              </div>
              <div class="field">
                <label for="video-access-tier">Access Tier</label>
                <select id="video-access-tier" name="access_tier">
                  <option value="free">Free (public preview)</option>
                  <option value="subscribers">Subscribers Only (monthly tier)</option>
                  <option value="ppv">Pay-Per-View (one-time unlock)</option>
                </select>
              </div>
              <div class="field" id="video-price-wrap">
                <label for="video-price-usd">PPV Unlock Price (USD)</label>
                <input id="video-price-usd" name="price_usd" type="number" step="0.01" min="1" max="1000" value="4.99" />
              </div>
              <div class="field">
                <label for="video-folder">Vault Folder</label>
                <input id="video-folder" name="vault_folder" list="vault-folder-options" maxlength="40" value="General" />
                <datalist id="vault-folder-options">
                  ${VAULT_FOLDERS.map((f) => `<option value="${esc(f)}"></option>`).join('')}
                </datalist>
              </div>
              <div class="field">
                <label for="video-status">Release Status</label>
                <select id="video-status" name="status">
                  <option value="published">Publish Now</option>
                  <option value="draft">Save as Draft (Vault only)</option>
                  <option value="scheduled">Schedule Release (Queue)</option>
                </select>
              </div>
              <div class="field field-full hidden" id="video-schedule-wrap">
                <label for="video-publish-at">Scheduled Publish Date &amp; Time</label>
                <input id="video-publish-at" name="publish_at" type="datetime-local" />
              </div>
              <div class="field">
                <label for="video-file">Video File (MP4 / WebM / MOV)</label>
                <input id="video-file" name="video" type="file" accept="video/mp4,video/webm,video/quicktime" required />
              </div>
              <div class="field">
                <label for="video-thumb">Cover Thumbnail (optional)</label>
                <input id="video-thumb" name="thumbnail" type="file" accept="image/jpeg,image/png,image/webp" />
              </div>
              <div class="field field-full">
                <label for="video-desc">Description</label>
                <textarea id="video-desc" name="description" rows="2" maxlength="1000" placeholder="Describe what viewers unlock…"></textarea>
              </div>
            </div>
            <button type="submit" class="btn btn-primary">Save to Vault</button>
          </form>
        </div>

        <div class="panel-head-row">
          <h2 class="section-heading">Your Vault (${videos.length})</h2>
        </div>
        <div class="search-bar">
          <input type="search" id="vault-search-input" placeholder="Filter Vault by title or folder…" aria-label="Filter Vault" />
        </div>
        <div class="filter-pills" id="vault-filter-pills">
          <button type="button" class="pill-btn active" data-vault-filter="all">All</button>
          <button type="button" class="pill-btn" data-vault-filter="free">Free</button>
          <button type="button" class="pill-btn" data-vault-filter="subscribers">Subscribers</button>
          <button type="button" class="pill-btn" data-vault-filter="ppv">PPV</button>
          <button type="button" class="pill-btn" data-vault-filter="draft">Drafts</button>
          <button type="button" class="pill-btn" data-vault-filter="scheduled">Scheduled</button>
        </div>
        ${videos.length === 0
          ? `<div class="empty-state empty-state-compact"><p>No media in your Vault yet.</p></div>`
          : `<div class="video-grid">${videos.map((v) => renderVideoCard({ ...v, username: profile.username }, { isOwner: true, showManage: true, canPlay: true, ppvStats: earnings.ppvByVideo?.[v.id] || null })).join('')}</div>`}
      </section>

      <!-- 4. QUEUE (OnlyFans Drafts & Scheduled Releases) -->
      <section data-tab-panel="queue" class="${activeTab === 'queue' ? '' : 'hidden'}">
        <div class="panel">
          <div class="panel-head-row">
            <h2>Release Queue (${queueVideos.length})</h2>
            <button type="button" class="btn btn-primary btn-xs" data-jump-tab="vault">+ Schedule Video</button>
          </div>
          <p class="panel-sub">Drafts and scheduled videos stay hidden from public feeds and your storefront until released.</p>
          ${queueVideos.length === 0
            ? `<div class="empty-state empty-state-compact"><p>Your Queue is clear. Save a draft or pick "Schedule Release" when uploading in Vault.</p></div>`
            : `<div class="video-grid">${queueVideos.map((v) => renderVideoCard({ ...v, username: profile.username }, { isOwner: true, showManage: true, canPlay: true })).join('')}</div>`}
        </div>
      </section>

      <!-- 5. SUBSCRIBERS / COLLECTIONS (OnlyFans Fan Lists & Notes) -->
      <section data-tab-panel="subscribers" class="${activeTab === 'subscribers' ? '' : 'hidden'}">
        <div class="panel">
          <h2>Subscribers &amp; Fan Notes (${subscribers.length})</h2>
          <p class="panel-sub">Active subscribers unlock all "Subscribers Only" videos automatically. Add private notes to organize fans.</p>
          <div class="filter-pills" id="sub-filter-pills">
            <button type="button" class="pill-btn active" data-sub-filter="all">All</button>
            <button type="button" class="pill-btn" data-sub-filter="active">Active</button>
            <button type="button" class="pill-btn" data-sub-filter="canceled">Canceled</button>
            <button type="button" class="pill-btn" data-sub-filter="past_due">Past Due</button>
          </div>
          ${subscribers.length === 0
            ? `<div class="empty-state empty-state-compact"><p>No subscribers yet. Share your storefront link to grow recurring monthly revenue.</p></div>`
            : `<div class="table-wrap"><table class="data-table"><thead><tr><th>Subscriber ID</th><th>Status</th><th>Price/mo</th><th>Period End</th><th>Fan Note</th></tr></thead><tbody>${subscribers.map((s) => `<tr data-sub-row data-sub-status="${esc(s.status)}"><td>${esc(s.subscriber_account_id)}</td><td><span class="status-pill ${s.status === 'active' ? 'ok' : 'draft'}">${esc(s.status)}</span></td><td>${esc(formatUsd(s.price_cents))}</td><td>${s.current_period_end ? esc(new Date(s.current_period_end).toLocaleDateString('en-US')) : '—'}</td><td><form class="note-form" data-fan-note-form="${esc(s.id)}"><input type="text" name="fan_note" maxlength="300" value="${esc(s.fan_note || '')}" placeholder="VIP, top fan…" aria-label="Fan note" /><button type="submit" class="btn btn-ghost btn-xs">Save</button></form></td></tr>`).join('')}</tbody></table></div>`}
        </div>
      </section>

      <!-- 6. WALLET (Payout Wallet, Balances, Ledger & Direct Bank Rail) -->
      <section data-tab-panel="wallet" class="${activeTab === 'wallet' ? '' : 'hidden'}">
        <div class="kpi-grid">
          <div class="kpi-card"><div class="kpi-label">Available Balance</div><div class="kpi-val">${esc(formatUsd(earnings.availableCents))}</div><div class="kpi-sub">Net creator share (${esc(cfg.creatorSharePercent)}%)</div></div>
          <div class="kpi-card"><div class="kpi-label">Minimum Payout</div><div class="kpi-val">$30.00</div><div class="kpi-sub">Bi-weekly payout cycle</div></div>
          <div class="kpi-card"><div class="kpi-label">Withdrawn</div><div class="kpi-val">${esc(formatUsd(earnings.withdrawnCents))}</div><div class="kpi-sub">Completed &amp; requested</div></div>
          <div class="kpi-card"><div class="kpi-label">Gross Volume</div><div class="kpi-val">${esc(formatUsd(earnings.grossCents))}</div><div class="kpi-sub">Fees: ${esc(formatUsd(earnings.feeCents))} (${esc(cfg.platformFeePercent)}%)</div></div>
        </div>

        <div class="panel">
          <h2>Payout Wallet &amp; Bank Rail</h2>
          <p class="panel-sub">Connect your bank account via Stripe Express for direct deposits of your ${esc(cfg.creatorSharePercent)}% net earnings. Payouts run on a bi-weekly cycle once your available balance reaches $30.00.</p>
          <div class="share-row">
            <span class="banner banner-inline ${profile.stripe_connect_onboarded ? 'banner-ok' : 'banner-info'}">
              ${profile.stripe_connect_onboarded ? 'Connected & Payouts Enabled' : profile.stripe_connect_account_id ? 'Onboarding In Progress' : 'Not Connected'}
            </span>
            <button type="button" class="btn btn-brand btn-sm" data-stripe-connect>${profile.stripe_connect_account_id ? 'Manage Payout Account' : 'Connect Bank Account'}</button>
            <button type="button" class="btn btn-ghost btn-sm" data-request-payout ${earnings.availableCents < 3000 ? 'disabled' : ''}>Withdraw (${esc(formatUsd(earnings.availableCents))})</button>
          </div>
          ${payouts.length > 0
            ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Date</th><th>Amount</th><th>Status</th><th>Transfer ID</th></tr></thead><tbody>${payouts.map((p) => `<tr><td>${esc(new Date(p.requested_at).toLocaleDateString('en-US'))}</td><td>${esc(formatUsd(p.amount_cents))}</td><td>${esc(p.status)}</td><td>${esc(p.stripe_transfer_id || 'pending')}</td></tr>`).join('')}</tbody></table></div>`
            : ''}
        </div>

        <div class="panel">
          <div class="panel-head-row">
            <h2>Statements Ledger</h2>
            <a class="btn btn-ghost btn-sm" href="/api/creators/earnings/export.csv">Export CSV</a>
          </div>
          <p class="panel-sub">Itemized subscriptions, pay-per-view unlocks, and fan tips.</p>
          ${ledger.length === 0
            ? `<div class="empty-state empty-state-compact"><p>No paid transactions recorded yet.</p></div>`
            : `<div class="table-wrap"><table class="data-table"><thead><tr><th>Date</th><th>Type</th><th>Detail</th><th>Gross</th><th>Fee</th><th>Your Net</th></tr></thead><tbody>${ledger.map((r) => `<tr><td>${esc(new Date(r.created_at).toLocaleDateString('en-US'))}</td><td>${esc(r.kind)}</td><td>${esc(r.detail || '—')}</td><td>${esc(formatUsd(r.gross_cents))}</td><td>${esc(formatUsd(r.platform_fee_cents))}</td><td><strong>${esc(formatUsd(r.creator_net_cents))}</strong></td></tr>`).join('')}</tbody></table></div>`}
        </div>
      </section>

      <!-- 7. SETTINGS (OnlyFans Price, Promos, Welcome Message, Tip Menu & Terms) -->
      <section data-tab-panel="settings" class="${activeTab === 'settings' ? '' : 'hidden'}">
        <div class="panel">
          <h2>Subscription Price, Promos &amp; Tip Menu</h2>
          <p class="panel-sub">Configure your monthly membership tier, promotional offer, automatic welcome note, and tip presets.</p>
          <form id="join-settings-form">
            <div class="form-grid">
              <div class="field">
                <label class="check-label"><input type="checkbox" name="monetization_enabled" ${profile.monetization_enabled ? 'checked' : ''} /> Enable Paid Subscriptions</label>
              </div>
              <div class="field">
                <label class="check-label"><input type="checkbox" name="tips_enabled" ${profile.tips_enabled ? 'checked' : ''} /> Enable Direct Fan Tips</label>
              </div>
              <div class="field">
                <label for="sub-price">Monthly Subscription Price (USD)</label>
                <input id="sub-price" name="subscription_price_usd" type="number" step="0.01" min="1" max="500" value="${esc((profile.subscription_price_cents / 100).toFixed(2))}" />
              </div>
              <div class="field">
                <label for="sub-title">Tier Name</label>
                <input id="sub-title" name="subscription_title" type="text" maxlength="80" value="${esc(profile.subscription_title)}" />
              </div>
              <div class="field">
                <label for="promo-discount">Promotional Discount (%)</label>
                <input id="promo-discount" name="promo_discount_percent" type="number" min="0" max="80" step="1" value="${esc(profile.promo_discount_percent || 0)}" />
                <small>0 disables the promo badge on your storefront.</small>
              </div>
              <div class="field">
                <label for="promo-label">Promo Label</label>
                <input id="promo-label" name="promo_label" type="text" maxlength="80" value="${esc(profile.promo_label || '')}" placeholder="Founding member offer" />
              </div>
              <div class="field field-full">
                <label for="sub-benefits">Subscriber Benefits</label>
                <textarea id="sub-benefits" name="subscription_benefits" rows="2" maxlength="500">${esc(profile.subscription_benefits)}</textarea>
              </div>
              <div class="field field-full">
                <label for="welcome-msg">Subscriber Welcome Message</label>
                <textarea id="welcome-msg" name="welcome_message" rows="2" maxlength="500" placeholder="Welcome! Thanks for joining — check the Vault for weekly exclusives.">${esc(profile.welcome_message || '')}</textarea>
              </div>
              <div class="field field-full">
                <label for="tip-menu-text">Tip Menu Presets (one per line: Label: Amount)</label>
                <textarea id="tip-menu-text" name="tip_menu_text" rows="3" placeholder="Coffee: 5&#10;Shoutout: 25&#10;Custom Video Request: 50">${esc(tipMenuText)}</textarea>
                <small>Up to 6 quick-tip buttons displayed on your storefront ($1–$1,000 each).</small>
              </div>
              <div class="field field-full">
                <label for="creator-bio">Creator Storefront Bio</label>
                <textarea id="creator-bio" name="bio" rows="3" maxlength="600">${esc(profile.bio)}</textarea>
              </div>
              <div class="field field-full">
                <label class="check-label">
                  <input type="checkbox" name="accept_monetization_terms" ${profile.monetization_terms_accepted_at ? 'checked' : ''} />
                  <span>I accept the <a href="/legal" target="_blank">JoIn™ Creator Monetization Terms</a> (90% creator share / 10% platform fee; I own rights to all uploaded videos).${profile.monetization_terms_accepted_at ? ` Accepted ${esc(new Date(profile.monetization_terms_accepted_at).toLocaleDateString('en-US'))}.` : ''}</span>
                </label>
              </div>
            </div>
            <button type="submit" class="btn btn-primary">Save Settings</button>
          </form>
        </div>

        <div id="display">
          ${renderDisplaySettingsCard({ cfg })}
        </div>
      </section>
    </div>

    <!-- Edit Vault Video Modal -->
    <dialog id="join-edit-video-modal" class="modal modal-sm" aria-label="Edit video">
      <div class="modal-head">
        <h3>Edit Video</h3>
        <button type="button" class="btn btn-ghost btn-sm" data-close-modal>Close</button>
      </div>
      <div class="modal-body">
        <form id="join-edit-video-form">
          <input type="hidden" name="video_id" id="edit-video-id" />
          <div class="field">
            <label for="edit-video-title">Title</label>
            <input id="edit-video-title" name="title" type="text" required maxlength="140" />
          </div>
          <div class="field">
            <label for="edit-video-tier">Access Tier</label>
            <select id="edit-video-tier" name="access_tier">
              <option value="free">Free</option>
              <option value="subscribers">Subscribers Only</option>
              <option value="ppv">Pay-Per-View</option>
            </select>
          </div>
          <div class="field" id="edit-price-wrap">
            <label for="edit-video-price">PPV Price (USD)</label>
            <input id="edit-video-price" name="price_usd" type="number" step="0.01" min="1" max="1000" />
          </div>
          <div class="field">
            <label for="edit-video-folder">Vault Folder</label>
            <input id="edit-video-folder" name="vault_folder" list="vault-folder-options" maxlength="40" />
          </div>
          <div class="field">
            <label for="edit-video-status">Status</label>
            <select id="edit-video-status" name="status">
              <option value="published">Published</option>
              <option value="draft">Draft</option>
              <option value="scheduled">Scheduled</option>
            </select>
          </div>
          <div class="field hidden" id="edit-schedule-wrap">
            <label for="edit-video-publish-at">Scheduled Date &amp; Time</label>
            <input id="edit-video-publish-at" name="publish_at" type="datetime-local" />
          </div>
          <div class="field">
            <label for="edit-video-desc">Description</label>
            <textarea id="edit-video-desc" name="description" rows="2" maxlength="1000"></textarea>
          </div>
          <button type="submit" class="btn btn-primary btn-block">Save Changes</button>
        </form>
      </div>
    </dialog>
  `;
}

export function renderStorefrontPage({ creator, videos, tierFilter = 'all', session, isSubscribed, subscriberCount, readiness, notice }) {
  const banner = notice === 'subscribed'
    ? `<div class="banner banner-ok">Welcome! Your subscription is processing via Stripe and unlocks automatically once confirmed.</div>`
    : notice === 'tipped'
      ? `<div class="banner banner-ok">Thank you for supporting @${esc(creator.username)}!</div>`
      : notice === 'unlocked'
        ? `<div class="banner banner-ok">Purchase complete! Refresh shortly if your unlock is finalizing via Stripe webhook.</div>`
        : notice === 'canceled'
          ? `<div class="banner banner-info">Checkout canceled. No charge was made.</div>`
          : '';

  const isOwner = session && session.account_id === creator.account_id;
  const tipMenu = parseTipMenu(creator.tip_menu_json);
  const totalViews = videos.reduce((sum, v) => sum + Number(v.views_count || 0), 0);
  const visibleVideos = tierFilter === 'all' ? videos : videos.filter((v) => v.access_tier === tierFilter);
  const tabs = [
    ['all', `All (${videos.length})`],
    ['free', `Free (${videos.filter((v) => v.access_tier === 'free').length})`],
    ['subscribers', `Subscribers (${videos.filter((v) => v.access_tier === 'subscribers').length})`],
    ['ppv', `PPV (${videos.filter((v) => v.access_tier === 'ppv').length})`],
  ];

  return `
    <div class="creator-hero">
      <img class="creator-banner" src="${esc(creator.header_url || '/default-header.png')}" alt="${esc(creator.username)} banner" />
      <div class="creator-head">
        <img class="creator-avatar" src="${esc(creator.avatar_url || '/default-avatar.png')}" alt="${esc(creator.username)}" />
        <div class="creator-head-actions">
          <a class="btn btn-ghost btn-sm" href="/@${encodeURIComponent(creator.username)}">Profile Feed</a>
          ${creator.tips_enabled ? `<button type="button" class="btn btn-secondary btn-sm" data-open-tip>Send Tip</button>` : ''}
          ${isOwner
            ? `<a class="btn btn-primary btn-sm" href="/creators">Manage Studio</a>`
            : isSubscribed
              ? `<span class="btn btn-secondary btn-sm sub-chip-static">Subscribed</span>`
              : creator.monetization_enabled
                ? `<button type="button" class="btn btn-primary btn-sm" data-subscribe-username="${esc(creator.username)}">Subscribe ${esc(formatUsd(creator.subscription_price_cents))}/mo</button>`
                : ''}
        </div>
      </div>
      <div class="creator-info">
        <h1>${esc(creator.display_name || creator.username)}</h1>
        <div class="creator-handle">@${esc(creator.username)}</div>
        ${creator.bio ? `<p class="creator-bio">${esc(creator.bio)}</p>` : ''}
        <div class="creator-stats">
          <span><strong>${videos.length}</strong> videos</span>
          <span><strong>${subscriberCount}</strong> subscribers</span>
          <span><strong>${totalViews}</strong> views</span>
          ${creator.monetization_enabled ? `<span><strong>${esc(creator.subscription_title)}</strong> · ${esc(formatUsd(creator.subscription_price_cents))}/mo</span>` : ''}
        </div>
      </div>
    </div>

    <div class="tabs" role="tablist">
      ${tabs.map(([id, label]) => `<a class="tab ${tierFilter === id ? 'active' : ''}" href="/creators/u/${encodeURIComponent(creator.username)}?tier=${esc(id)}">${esc(label)}</a>`).join('')}
    </div>

    <div class="col-body">
      ${banner}
      ${!readiness.stripeConfigured && (creator.monetization_enabled || videos.some((v) => v.access_tier !== 'free'))
        ? `<div class="banner banner-warn">Live checkout is awaiting Stripe activation on this server. Free videos play immediately.</div>`
        : ''}
      ${isSubscribed && creator.welcome_message
        ? `<div class="banner banner-info"><div><strong>From @${esc(creator.username)}:</strong> ${esc(creator.welcome_message)}</div></div>`
        : ''}
      ${creator.monetization_enabled
        ? `<div class="panel sub-bundle-card">
            <div>
              <h2>${esc(creator.subscription_title)} — ${esc(formatUsd(creator.subscription_price_cents))}/mo${creator.promo_discount_percent > 0 ? `<span class="promo-pill">${creator.promo_discount_percent}% OFF${creator.promo_label ? ` · ${esc(creator.promo_label)}` : ''}</span>` : ''}</h2>
              <p class="panel-sub">${esc(creator.subscription_benefits)}</p>
            </div>
            ${!isSubscribed && !isOwner ? `<button type="button" class="btn btn-primary" data-subscribe-username="${esc(creator.username)}">Subscribe Now</button>` : ''}
          </div>`
        : ''}
      ${creator.tips_enabled && tipMenu.length > 0
        ? `<div class="panel">
            <h2>Quick Tip Menu</h2>
            <p class="panel-sub">Support @${esc(creator.username)} directly via Stripe Checkout.</p>
            <div class="tip-menu-row">
              ${tipMenu.map((item) => `<button type="button" class="btn btn-secondary btn-sm" data-open-tip data-tip-preset-amount="${esc((item.amount_cents / 100).toFixed(2))}" data-tip-preset-label="${esc(item.label)}">${esc(item.label)} · ${esc(formatUsd(item.amount_cents))}</button>`).join('')}
            </div>
          </div>`
        : ''}

      ${visibleVideos.length === 0
        ? `<div class="empty-state empty-state-compact"><p>No videos in this tier yet.</p></div>`
        : `<div class="video-grid">${visibleVideos.map((v) => renderVideoCard({ ...v, username: creator.username }, { canPlay: Boolean(v._canPlay), isOwner })).join('')}</div>`}
    </div>

    <dialog id="join-tip-modal" class="modal modal-sm" aria-label="Send a tip">
      <div class="modal-head">
        <h3>Send a tip to @${esc(creator.username)}</h3>
        <button type="button" class="btn btn-ghost btn-sm" data-close-modal>Close</button>
      </div>
      <div class="modal-body">
        <form id="join-tip-form" data-username="${esc(creator.username)}">
          <div class="field">
            <label for="tip-amount">Amount (USD)</label>
            <input id="tip-amount" name="amount_usd" type="number" min="1" max="1000" step="0.01" value="10.00" required />
          </div>
          <div class="field">
            <label for="tip-msg">Optional Message</label>
            <textarea id="tip-msg" name="message" rows="2" maxlength="280" placeholder="Love your content!"></textarea>
          </div>
          <button type="submit" class="btn btn-primary btn-block">Continue to Secure Checkout</button>
        </form>
      </div>
    </dialog>
  `;
}

export function renderLegalPage({ cfg }) {
  return `
    <header class="col-header">
      <div class="col-header-row">
        <h1>Terms, Copyright &amp; Legal</h1>
        <a class="btn btn-primary btn-xs mobile-post-btn" href="/publish">+ New Post</a>
      </div>
    </header>
    <div class="col-body legal-prose">
      <div class="panel">
        <h2>Brand &amp; Trademark</h2>
        <p><strong>${esc(cfg.brandTm)}</strong>, the ${esc(cfg.brandName)} geometric mark, and all associated brand assets are trademarks and property of <strong>${esc(cfg.companyName)}</strong>.</p>
        <p><strong>${esc(cfg.copyrightLine)}. All rights reserved.</strong></p>
      </div>
      <div class="panel">
        <h2>Creator Monetization Terms</h2>
        <p>Creators on ${esc(cfg.brandTm)} earn <strong>${esc(cfg.creatorSharePercent)}%</strong> of verified gross revenue from monthly subscriptions, pay-per-view video unlocks, and fan tips. ${esc(cfg.companyName)} retains a <strong>${esc(cfg.platformFeePercent)}%</strong> platform fee to cover infrastructure, streaming delivery, and billing operations.</p>
        <p>All live charges are processed securely via Stripe Checkout and paid out via Stripe Connect Express. Creators must hold full rights to all uploaded videos and comply with applicable laws and content policies.</p>
      </div>
      <div class="panel" id="open-source">
        <h2>Open Source Notice</h2>
        <p>Underlying decentralized social protocol software is made available in source form in accordance with applicable open-source licensing terms (AGPLv3).</p>
        <p><a href="https://github.com/demuregramusa/JoIn" target="_blank" rel="noopener">View Platform Source Repository →</a></p>
      </div>
    </div>
  `;
}

export function renderDisplaySettingsCard({ cfg }) {
  return `
    <div class="panel display-panel">
      <div class="display-breadcrumb">Settings and privacy &rsaquo; Accessibility, display, and languages &rsaquo; Display</div>
      <h2>Display</h2>
      <p class="panel-sub">Manage your background appearance across ${esc(cfg.brandTm)}. Changes apply immediately on this device.</p>

      <div class="display-preview" aria-label="Theme preview">
        <img class="display-preview-avatar" src="/favicon.svg?v=4" alt="${esc(cfg.brandName)}" />
        <div class="display-preview-body">
          <div class="display-preview-head">
            <strong>${esc(cfg.brandTm)}</strong>
            <svg class="display-verified-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M8.5 12.5l2.3 2.3 4.7-5.1" fill="none" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
            <span class="display-preview-meta">@join &middot; 1m</span>
          </div>
          <p class="display-preview-text">At the heart of ${esc(cfg.brandTm)} are crisp conversations, creators, and real-time video — styled in solid high-contrast colors.</p>
          <div class="display-preview-links">
            <span class="display-link-sample">@join</span>
            <span class="display-link-sample">#Creators</span>
          </div>
        </div>
      </div>

      <div class="display-switch-row">
        <div>
          <div class="display-switch-title">Light mode</div>
          <div class="display-switch-sub" data-theme-label>Light mode is on</div>
        </div>
        <button type="button" role="switch" aria-checked="true" aria-label="Toggle Light mode" class="x-switch is-on" id="join-theme-toggle" data-theme-toggle>
          <span class="x-switch-thumb" aria-hidden="true"></span>
        </button>
      </div>

      <div class="display-section-label">Background</div>
      <div class="display-bg-grid" role="radiogroup" aria-label="Background theme">
        <button type="button" role="radio" aria-checked="true" class="display-bg-option display-bg-light" data-theme-choice="light">
          <span class="display-bg-radio" aria-hidden="true"></span>
          <span>Default</span>
        </button>
        <button type="button" role="radio" aria-checked="false" class="display-bg-option display-bg-dark" data-theme-choice="dark">
          <span class="display-bg-radio" aria-hidden="true"></span>
          <span>Lights out</span>
        </button>
      </div>
    </div>
  `;
}

export function renderDisplaySettingsPage({ cfg, session }) {
  return `
    <header class="col-header">
      <div class="col-header-row">
        <div>
          <h1>Display</h1>
          <div class="col-subtitle">Settings and privacy &rsaquo; Accessibility, display, and languages</div>
        </div>
        <a class="btn btn-ghost btn-sm" href="${session ? '/creators?tab=settings' : '/explore'}">Back</a>
      </div>
    </header>
    <div class="col-body">
      ${renderDisplaySettingsCard({ cfg })}
      ${session
        ? `<div class="panel"><h2>More account preferences</h2><p class="panel-sub">Manage language, time zone, accessibility, and profile display on your main account settings page.</p><a class="btn btn-primary btn-sm" href="/settings/preferences/appearance">Open account appearance settings</a></div>`
        : `<div class="panel"><h2>Sync across devices</h2><p class="panel-sub">Sign in to manage your profile, creator monetization, and account preferences.</p><a class="btn btn-primary btn-sm" href="/api/creators/auth/login?next=%2Fcreators%3Ftab%3Dsettings">Sign in with ${esc(cfg.brandTm)}</a></div>`}
    </div>
  `;
}
