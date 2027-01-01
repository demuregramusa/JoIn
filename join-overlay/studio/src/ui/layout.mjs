export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const ICONS = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5.5v-6.5h-5V21H4a1 1 0 0 1-1-1z"/></svg>',
  explore: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  notifications: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 8.5-3 8.5h18S18 15 18 8"/><path d="M10.3 20a2 2 0 0 0 3.4 0"/></svg>',
  feeds: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11a9 9 0 0 1 9 9M4 4a16 16 0 0 1 16 16"/><circle cx="5" cy="19" r="1.4" fill="currentColor" stroke="none"/></svg>',
  videos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="4.5" width="19" height="15" rx="3.5"/><path d="M10 9.2l5.2 2.8L10 14.8z" fill="currentColor" stroke="none"/></svg>',
  creators: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.5l2.6 5.3 5.9.9-4.3 4.1 1 5.9L12 16l-5.2 2.7 1-5.9-4.3-4.1 5.9-.9z"/></svg>',
  profile: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/></svg>',
  settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
  legal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></svg>',
  post: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
};

export function renderLayout({
  title,
  activeNav,
  session,
  cfg,
  readiness = null,
  bodyHtml,
  description = 'JoIn™ — Connect, share, create, and earn. Operated by Demure Platforms Inc.',
}) {
  const stripeLive = Boolean(readiness?.stripeConfigured);
  const loginNext = activeNav === 'videos' ? '/videos' : activeNav === 'settings' ? '/settings/display' : '/creators';

  const accountFooter = session
    ? `
      <div class="account-block">
        <div class="user-chip">
          <img src="${esc(session.avatar_url || '/default-avatar.png')}" alt="${esc(session.username)}" />
          <div class="user-chip-meta">
            <div class="user-chip-name">${esc(session.display_name || session.username)}</div>
            <div class="user-chip-handle">@${esc(session.username)}</div>
          </div>
        </div>
        <div class="account-actions">
          <a class="btn btn-ghost btn-xs" href="/creators/u/${encodeURIComponent(session.username)}">Storefront</a>
          <button id="join-logout-btn" class="btn btn-ghost btn-xs" type="button">Log out</button>
        </div>
      </div>
    `
    : `
      <div class="side-actions">
        <a class="btn btn-primary btn-block" href="/auth/sign_up">Create account</a>
        <a class="btn btn-ghost btn-block" href="/api/creators/auth/login?next=${encodeURIComponent(loginNext)}">Sign in</a>
      </div>
    `;

  const rightRailQuick = session
    ? `
      <div class="rail-links">
        <a href="/creators?tab=vault">Upload video to Vault</a>
        <a href="/creators?tab=queue">View scheduled Queue</a>
        <a href="/creators?tab=analytics">Open Analytics</a>
        <a href="/creators?tab=wallet">Payout Wallet &amp; Statements</a>
        <a href="/settings/display">Display &amp; Light mode</a>
        <a href="/creators/u/${encodeURIComponent(session.username)}">My Storefront</a>
        <a href="/api/creators/earnings/export.csv">Export Statements CSV</a>
      </div>
    `
    : `
      <div class="rail-links">
        <a href="/videos">Browse creator videos</a>
        <a href="/api/creators/auth/login?next=/creators">Open Creators Hub</a>
        <a href="/settings/display">Display &amp; Light mode</a>
        <a href="/auth/sign_up">Join ${esc(cfg.brandTm)}</a>
        <a href="/legal">Monetization terms</a>
      </div>
    `;

  const composeAvatar = session?.avatar_url || '/favicon.svg?v=4';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="color-scheme" content="light dark" />
  <meta name="theme-color" content="#FFFFFF" media="(prefers-color-scheme: light)" />
  <meta name="theme-color" content="#000000" media="(prefers-color-scheme: dark)" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>${esc(title)} - ${esc(cfg.brandName)}</title>
  <meta name="description" content="${esc(description)}" />
  <meta name="author" content="${esc(cfg.companyName)}" />
  <meta name="copyright" content="${esc(cfg.copyrightLine)}" />
  <meta property="og:site_name" content="${esc(cfg.brandTm)}" />
  <meta property="og:title" content="${esc(title)} - ${esc(cfg.brandTm)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:image" content="${esc(cfg.baseUrl)}/og-image.png?v=4" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg?v=4" />
  <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png?v=4" />
  <link rel="shortcut icon" href="/favicon.ico?v=4" />
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png?v=4" />
  <link rel="manifest" href="/manifest.json" />
  <link rel="stylesheet" href="/studio-assets/styles.css?v=6" />
  <script src="/studio-assets/client.js?v=5" defer></script>
</head>
<body>
  <div class="x-shell">
    <aside class="x-left-rail" aria-label="Primary navigation">
      <div class="x-left-inner">
        <a class="brand-lockup" href="/">
          <img src="/favicon.svg?v=4" alt="${esc(cfg.brandName)}" />
          <div class="brand-text">
            <div class="brand-title">${esc(cfg.brandTm)}</div>
            <div class="brand-sub">${esc(cfg.companyName)}</div>
          </div>
        </a>

        <nav class="side-nav" aria-label="Main">
          <a href="/home">${ICONS.home}<span>Home</span></a>
          <a href="/explore">${ICONS.explore}<span>Explore</span></a>
          <a href="/notifications">${ICONS.notifications}<span>Notifications</span></a>
          <a href="/public">${ICONS.feeds}<span>Feeds</span></a>
          <a href="/videos" class="${activeNav === 'videos' ? 'active' : ''}">${ICONS.videos}<span>Videos</span></a>
          <a href="/creators" class="${activeNav === 'creators' ? 'active' : ''}">${ICONS.creators}<span>Creators</span></a>
          ${session ? `<a href="/@${encodeURIComponent(session.username)}">${ICONS.profile}<span>Profile</span></a>` : ''}
          <a href="/settings/display" class="${activeNav === 'settings' ? 'active' : ''}">${ICONS.settings}<span>Settings</span></a>
          <a href="/legal" class="${activeNav === 'legal' ? 'active' : ''}">${ICONS.legal}<span>Legal</span></a>
        </nav>

        <button type="button" class="btn btn-brand btn-post-cta" data-open-compose>Post</button>

        <div class="x-left-bottom">
          ${accountFooter}
        </div>
      </div>
    </aside>

    <main class="x-center-col">
      ${bodyHtml}
    </main>

    <aside class="x-right-rail" aria-label="Wallet summary and links">
      <form class="rail-search" action="/videos" method="GET">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
        <input type="search" name="q" placeholder="Search" aria-label="Search videos and creators" />
      </form>

      <section class="rail-card">
        <h2>Creator Wallet</h2>
        <div class="rail-stat-row">
          <div>
            <div class="rail-stat-val">${esc(cfg.creatorSharePercent)}%</div>
            <div class="rail-stat-lbl">Creator share</div>
          </div>
          <div>
            <div class="rail-stat-val">${esc(cfg.platformFeePercent)}%</div>
            <div class="rail-stat-lbl">Platform fee</div>
          </div>
        </div>
        <div class="rail-status ${stripeLive ? 'rail-status-live' : 'rail-status-pending'}">
          <span class="rail-status-dot" aria-hidden="true"></span>
          <span>${stripeLive ? 'Payouts &amp; billing active' : 'Billing activation pending'}</span>
        </div>
        <p class="rail-note">
          ${stripeLive
            ? 'Direct payouts, subscriptions, PPV unlocks, and tips are active ($30 min payout).'
            : 'Upload videos, schedule your queue, and set pricing now. Payouts turn on once billing is connected.'}
        </p>
        ${session
          ? '<a class="btn btn-contrast btn-sm btn-block" href="/creators?tab=wallet">Open wallet</a>'
          : '<a class="btn btn-contrast btn-sm btn-block" href="/api/creators/auth/login?next=%2Fcreators%3Ftab%3Dsettings">Sign in to configure</a>'}
      </section>

      <section class="rail-card">
        <h2>Shortcuts</h2>
        ${rightRailQuick}
      </section>

      <footer class="rail-footer">
        <div class="rail-footer-links">
          <a href="/about">About</a>
          <a href="/settings/display">Display</a>
          <a href="/privacy-policy">Privacy</a>
          <a href="/legal">Terms</a>
          <a href="/legal#open-source">License</a>
          <a href="https://github.com/demuregramusa/JoIn" target="_blank" rel="noopener">Source</a>
        </div>
        <div><strong>${esc(cfg.copyrightLine)}</strong> All rights reserved.</div>
      </footer>
    </aside>
  </div>

  <nav class="mobile-nav" aria-label="Mobile navigation">
    <a href="/home">${ICONS.home}<span>Home</span></a>
    <a href="/explore">${ICONS.explore}<span>Explore</span></a>
    <a href="/videos" class="${activeNav === 'videos' ? 'active' : ''}">${ICONS.videos}<span>Videos</span></a>
    <a href="/creators" class="${activeNav === 'creators' ? 'active' : ''}">${ICONS.creators}<span>Creators</span></a>
  </nav>

  <dialog id="join-compose-modal" class="modal modal-compose" aria-label="Create post">
    <div class="compose-modal-head">
      <button type="button" class="compose-icon-btn" data-close-modal aria-label="Close">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>
      </button>
      <a class="compose-drafts-link" href="/creators?tab=queue">Drafts</a>
    </div>
    <form id="join-compose-form" class="compose-modal-body" action="/publish" method="GET">
      <div class="compose-row">
        <img class="compose-avatar" src="${esc(composeAvatar)}" alt="${esc(session?.username || cfg.brandName)}" />
        <div class="compose-editor">
          <textarea id="join-compose-text" name="text" rows="4" maxlength="500" placeholder="What is happening?!"></textarea>
          <div class="compose-reply-pill">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>
            <span>Everyone can reply</span>
          </div>
        </div>
      </div>
      <div class="compose-toolbar">
        <div class="compose-tools">
          <a href="/creators?tab=vault" class="compose-tool-btn" title="Upload video" aria-label="Upload video">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="9.5" r="1.5"/><path d="M21 15l-5-5L5 20"/></svg>
          </a>
          <a href="/creators?tab=queue" class="compose-tool-btn" title="Schedule" aria-label="Schedule">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 2v4M16 2v4M3 10h18"/></svg>
          </a>
          <a href="/publish" class="compose-tool-btn" title="Full editor" aria-label="Full editor">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
          </a>
        </div>
        <div class="compose-submit-wrap">
          <span class="compose-count" id="join-compose-count">0/500</span>
          <button type="submit" class="btn btn-brand btn-sm" id="join-compose-submit">Post</button>
        </div>
      </div>
    </form>
  </dialog>

  <dialog id="join-video-modal" class="modal" aria-label="Video player">
    <div class="modal-head">
      <h3 id="join-modal-title">Video</h3>
      <button type="button" class="btn btn-ghost btn-sm" data-close-modal>Close</button>
    </div>
    <div class="modal-body">
      <video id="join-modal-player" controls playsinline preload="metadata"></video>
    </div>
  </dialog>
</body>
</html>`;
}
