export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const ICONS = {
  about: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>',
  explore: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="9"/><polygon points="16.2 7.8 14 14 7.8 16.2 10 10 16.2 7.8"/></svg>',
  feeds: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 11a9 9 0 0 1 9 9M4 4a16 16 0 0 1 16 16"/><circle cx="5" cy="19" r="1.5"/></svg>',
  videos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="2.5" y="4.5" width="19" height="15" rx="3.5"/><path d="M10 9.2l5.2 2.8L10 14.8z" fill="currentColor" stroke="none"/></svg>',
  creators: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M12 2.5l2.6 5.3 5.9.9-4.3 4.1 1 5.9L12 16l-5.2 2.7 1-5.9-4.3-4.1 5.9-.9z"/></svg>',
};

export function renderLayout({ title, activeNav, session, cfg, bodyHtml, description = 'JoIn™ — Connect, share, create, and earn. Operated by Demure Platforms Inc.' }) {
  const userBlock = session
    ? `
      <div class="user-chip">
        <img src="${esc(session.avatar_url || '/default-avatar.png')}" alt="${esc(session.username)}" />
        <div class="user-chip-meta">
          <div class="user-chip-name">${esc(session.display_name || session.username)}</div>
          <div class="user-chip-handle">@${esc(session.username)}</div>
        </div>
      </div>
      <div class="side-actions">
        <a class="btn btn-secondary btn-sm btn-block" href="/creators/u/${encodeURIComponent(session.username)}">View Storefront</a>
        <button id="join-logout-btn" class="btn btn-ghost btn-sm btn-block" type="button">Log out</button>
      </div>
    `
    : `
      <div class="side-actions">
        <a class="btn btn-primary btn-block" href="/auth/sign_up">Create an account</a>
        <a class="btn btn-secondary btn-block" href="/api/creators/auth/login?next=${encodeURIComponent(activeNav === 'videos' ? '/videos' : '/creators')}">Log in</a>
      </div>
    `;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>${esc(title)} - ${esc(cfg.brandName)}</title>
  <meta name="description" content="${esc(description)}" />
  <meta name="author" content="${esc(cfg.companyName)}" />
  <meta name="copyright" content="${esc(cfg.copyrightLine)}" />
  <meta property="og:site_name" content="${esc(cfg.brandTm)}" />
  <meta property="og:title" content="${esc(title)} - ${esc(cfg.brandTm)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:image" content="${esc(cfg.baseUrl)}/og-image.png" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg?v=3" />
  <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png?v=3" />
  <link rel="shortcut icon" href="/favicon.ico?v=3" />
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png?v=3" />
  <link rel="manifest" href="/manifest.json" />
  <link rel="stylesheet" href="/studio-assets/styles.css?v=1" />
  <script src="/studio-assets/client.js?v=1" defer></script>
</head>
<body>
  <div class="app-shell">
    <aside class="sidebar" aria-label="Primary navigation">
      <a class="brand-lockup" href="/">
        <img src="/favicon.svg?v=3" alt="${esc(cfg.brandName)}" />
        <div>
          <div class="brand-title">${esc(cfg.brandTm)}</div>
          <div class="brand-sub">${esc(cfg.companyName)}</div>
        </div>
      </a>

      <nav class="side-nav">
        <a href="/about">${ICONS.about}<span>About</span></a>
        <a href="/explore">${ICONS.explore}<span>Explore</span></a>
        <a href="/public">${ICONS.feeds}<span>Public Feeds</span></a>
        <a href="/videos" class="${activeNav === 'videos' ? 'active' : ''}">${ICONS.videos}<span>Videos</span></a>
        <a href="/creators" class="${activeNav === 'creators' ? 'active' : ''}">${ICONS.creators}<span>Creator Studio</span><span class="badge-earn">Earn</span></a>
      </nav>

      <div class="side-desc">
        ${esc(cfg.brandTm)} — Connect, share, publish premium videos, and earn directly from your audience. Operated by ${esc(cfg.companyName)}.
      </div>

      ${userBlock}

      <footer class="side-footer">
        <strong>${esc(cfg.brandTm)}</strong>
        <div class="side-footer-links">
          <a href="/about">About</a>
          <a href="/privacy-policy">Privacy</a>
          <a href="/legal">Terms</a>
          <a href="/directory">Directory</a>
        </div>
        <strong>${esc(cfg.copyrightLine)}</strong>
        <div class="side-footer-links">
          <a href="/videos">Videos</a>
          <a href="/creators">Monetization</a>
          <a href="/legal#open-source">License</a>
        </div>
        <div>All rights reserved.</div>
      </footer>
    </aside>

    <main class="main-col">
      ${bodyHtml}
    </main>
  </div>

  <nav class="mobile-nav" aria-label="Mobile navigation">
    <a href="/explore">Explore</a>
    <a href="/videos" class="${activeNav === 'videos' ? 'active' : ''}">Videos</a>
    <a href="/creators" class="${activeNav === 'creators' ? 'active' : ''}">Creators</a>
    <a href="/legal">Legal</a>
  </nav>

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
