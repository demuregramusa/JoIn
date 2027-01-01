import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { computeSplit, formatUsd, getConfig, getReadiness } from '../src/config.mjs';
import { internalRequest, safeReturnPath, signState, verifyState } from '../src/auth.mjs';
import {
  computeAnalyticsBreakdown,
  computeEligibilityChecklist,
  isVideoPubliclyVisible,
  parseTipMenu,
  sanitizeFolder,
  sanitizeTipMenu,
} from '../src/db.mjs';
import { extForImageMime, extForVideoMime, resolveSafeStoragePath, streamFileWithRange } from '../src/media-store.mjs';
import {
  renderCreatorDashboard,
  renderCreatorLoginPage,
  renderDisplaySettingsPage,
  renderLegalPage,
  renderStorefrontPage,
  renderVideosPage,
} from '../src/ui/pages.mjs';
import { renderLayout } from '../src/ui/layout.mjs';

test('90/10 revenue split math is exact and integer-safe', () => {
  const s1 = computeSplit(999, 1000);
  assert.deepEqual(s1, { grossCents: 999, platformFeeCents: 99, creatorNetCents: 900 });
  assert.equal(s1.platformFeeCents + s1.creatorNetCents, s1.grossCents);

  const s2 = computeSplit(2500, 1000);
  assert.deepEqual(s2, { grossCents: 2500, platformFeeCents: 250, creatorNetCents: 2250 });

  assert.equal(formatUsd(999), '$9.99');
});

test('readiness honestly reports missing Stripe & OAuth keys', () => {
  const cfg = getConfig({ LOCAL_DOMAIN: 'join.demuregram.org' });
  const r = getReadiness(cfg);
  assert.equal(r.stripeConfigured, false);
  assert.equal(r.paymentsMode, 'unconfigured');
  assert.deepEqual(r.missingStripe, ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET']);
  assert.equal(r.oauthConfigured, false);
  assert.equal(cfg.copyrightLine, '© 2027 Demure Platforms Inc.');
});

test('OAuth state HMAC signing blocks tampering & open redirects', () => {
  const secret = 'test-secret-123';
  const tok = signState({ nonce: 'abc', next: '/creators?tab=vault' }, secret);
  const ok = verifyState(tok, secret);
  assert.equal(ok.next, '/creators?tab=vault');
  assert.equal(verifyState(tok + 'x', secret), null);
  assert.equal(verifyState(tok, 'wrong-secret'), null);

  assert.equal(safeReturnPath('/creators'), '/creators');
  assert.equal(safeReturnPath('//evil.com'), '/creators');
  assert.equal(safeReturnPath('https://evil.com'), '/creators');
  assert.equal(safeReturnPath('/\\evil'), '/creators');
});

test('storage path traversal is blocked and MIME allowlists reject unsafe files', () => {
  const dir = '/data/creator-media';
  assert.equal(resolveSafeStoragePath(dir, '../../etc/passwd'), path.join(dir, 'passwd'));
  assert.equal(extForVideoMime('video/mp4'), '.mp4');
  assert.equal(extForVideoMime('application/x-sh'), null);
  assert.equal(extForImageMime('image/webp'), '.webp');
  assert.equal(extForImageMime('text/html'), null);
});

test('HTTP 206 byte-range streaming slices exact bytes', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'join-range-'));
  const fp = path.join(tmp, 'sample.mp4');
  fs.writeFileSync(fp, '0123456789ABCDEF');

  let statusCode = 0;
  const headers = {};
  const chunks = [];
  const res = {
    status(c) { statusCode = c; return this; },
    setHeader(k, v) { headers[k] = v; },
    json(o) { return o; },
    end() {},
    on() {},
    once() {},
    emit() {},
    write(buf) { chunks.push(buf); return true; },
  };
  streamFileWithRange({ headers: { range: 'bytes=2-5' } }, res, fp, 'video/mp4');
  return new Promise((resolve) => setTimeout(() => {
    assert.equal(statusCode, 206);
    assert.equal(headers['Content-Range'], 'bytes 2-5/16');
    assert.equal(headers['Content-Length'], '4');
    assert.equal(Buffer.concat(chunks).toString('utf8'), '2345');
    fs.rmSync(tmp, { recursive: true, force: true });
    resolve();
  }, 50));
});

test('tip menu & folder sanitization enforce limits and strip unsafe characters', () => {
  const parsed = sanitizeTipMenu('Coffee: $5\nShoutout: 25\nBad: 0.50\n<b>Custom</b>: 50\nItem4: 10\nItem5: 15\nItem6: 20\nItem7: 30');
  assert.equal(parsed.length, 6);
  assert.deepEqual(parsed[0], { label: 'Coffee', amount_cents: 500 });
  assert.equal(parsed[2].label, 'bCustom/b');
  assert.deepEqual(parseTipMenu(JSON.stringify(parsed)).length, 6);
  assert.equal(sanitizeFolder('  <b>BTS</b>  '), 'bBTS/b');
  assert.equal(sanitizeFolder('   '), 'General');
});

test('draft and future-scheduled videos stay hidden until publish_at passes', () => {
  const now = new Date('2027-01-01T12:00:00Z');
  assert.equal(isVideoPubliclyVisible({ published: true, status: 'published' }, now), true);
  assert.equal(isVideoPubliclyVisible({ published: false, status: 'draft' }, now), false);
  assert.equal(isVideoPubliclyVisible({ published: true, status: 'draft' }, now), false);
  assert.equal(isVideoPubliclyVisible({ published: true, status: 'scheduled', publish_at: '2027-01-02T00:00:00Z' }, now), false);
  assert.equal(isVideoPubliclyVisible({ published: true, status: 'scheduled', publish_at: '2026-12-31T00:00:00Z' }, now), true);
});

test('eligibility checklist & analytics breakdown stay strictly data-driven', () => {
  const profile = { account_id: '1', username: 'alice', bio: 'Original filmmaker sharing weekly reels', monetization_terms_accepted_at: null, stripe_connect_onboarded: false };
  const videos = [
    { id: 'v1', title: 'Draft', published: false, status: 'draft', access_tier: 'free', views_count: 5 },
    { id: 'v2', title: 'Published Clip', published: true, status: 'published', access_tier: 'ppv', views_count: 100 },
  ];
  const earnings = { subGrossCents: 2000, ppvGrossCents: 3000, tipGrossCents: 0, activeSubscribers: 2, ppvCount: 2, tipCount: 0, totalViews: 105 };
  const list = computeEligibilityChecklist({ profile, earnings, videos, readiness: { stripeConfigured: false } });
  assert.equal(list.find((x) => x.key === 'account').met, true);
  assert.equal(list.find((x) => x.key === 'profile').met, true);
  assert.equal(list.find((x) => x.key === 'terms').met, false);
  assert.equal(list.find((x) => x.key === 'content').met, true);
  assert.equal(list.find((x) => x.key === 'payouts').met, false);

  const analytics = computeAnalyticsBreakdown(earnings, videos, { v2: { sales: 2, grossCents: 3000 } });
  assert.equal(analytics.totalGrossCents, 5000);
  assert.equal(analytics.streams.find((s) => s.key === 'ppv').percent, 60);
  assert.equal(analytics.draftCount, 1);
  assert.equal(analytics.publishedCount, 1);
  assert.equal(analytics.topVideos[0].id, 'v2');
});

test('X/OnlyFans Creator Studio dashboard & Storefront render cleanly with zero Mastodon copy and zero inline styles', () => {
  const cfg = getConfig({ LOCAL_DOMAIN: 'join.demuregram.org' });
  const readiness = getReadiness(cfg);
  const profile = {
    account_id: '1',
    username: 'creator1',
    display_name: 'Creator One',
    bio: 'Weekly exclusive clips and breakdowns.',
    monetization_enabled: true,
    tips_enabled: true,
    subscription_price_cents: 999,
    subscription_title: 'VIP Pass',
    subscription_benefits: 'All subscriber videos.',
    promo_discount_percent: 20,
    promo_label: 'Launch promo',
    welcome_message: 'Welcome to the club!',
    tip_menu_json: JSON.stringify([{ label: 'Coffee', amount_cents: 500 }]),
    monetization_terms_accepted_at: null,
    stripe_connect_account_id: null,
    stripe_connect_onboarded: false,
  };
  const videos = [{ id: '11111111-1111-1111-1111-111111111111', title: 'Episode 1', description: 'Preview', access_tier: 'ppv', price_cents: 499, views_count: 12, published: true, status: 'published', vault_folder: 'Exclusives' }];
  const earnings = { grossCents: 0, feeCents: 0, netCents: 0, withdrawnCents: 0, availableCents: 0, subGrossCents: 0, ppvGrossCents: 0, ppvCount: 0, tipGrossCents: 0, tipCount: 0, activeSubscribers: 0, activeMrrNetCents: 0, totalViews: 12, videoCount: 1, ppvByVideo: {} };
  const analytics = computeAnalyticsBreakdown(earnings, videos, {});
  const eligibility = computeEligibilityChecklist({ profile, earnings, videos, readiness });

  const dashboardHtml = renderLayout({
    title: 'Creators',
    activeNav: 'creators',
    session: { account_id: '1', username: 'creator1', display_name: 'Creator One' },
    cfg,
    readiness,
    bodyHtml: renderCreatorDashboard({ cfg, readiness, profile, earnings, analytics, eligibility, videos, subscribers: [], ledger: [], payouts: [], activeTab: 'overview' }),
  });

  // Verify X left rail places Videos & Creators BEFORE Post CTA modal trigger
  const idxVideos = dashboardHtml.indexOf('href="/videos"');
  const idxStudio = dashboardHtml.indexOf('href="/creators"');
  const idxPost = dashboardHtml.indexOf('data-open-compose');
  assert.ok(idxVideos > 0 && idxStudio > idxVideos && idxPost > idxStudio, 'Post CTA must sit below Videos and Creators in the left rail');
  assert.match(dashboardHtml, /id="join-compose-modal"/);
  assert.match(dashboardHtml, /What is happening\?!/);

  for (const label of ['Overview', 'Analytics', 'Vault', 'Queue', 'Subscribers', 'Wallet', 'Settings', 'Original Content Rewards', 'Payout Wallet']) {
    assert.match(dashboardHtml, new RegExp(label));
  }
  assert.equal(/Creator Studio/.test(dashboardHtml), false, 'Sidebar and headings must use single-word Creators instead of Creator Studio');
  assert.equal(/mastodon/i.test(dashboardHtml), false);
  assert.equal(/\sstyle="/i.test(dashboardHtml), false, 'Dashboard HTML must not contain inline style attributes');

  const storefrontHtml = renderLayout({
    title: 'Creator One',
    activeNav: 'creators',
    session: null,
    cfg,
    readiness,
    bodyHtml: renderStorefrontPage({ creator: profile, videos, tierFilter: 'all', session: null, isSubscribed: false, subscriberCount: 0, readiness, notice: '' }),
  });
  assert.match(storefrontHtml, /20% OFF/);
  assert.match(storefrontHtml, /Coffee · \$5\.00/);
  assert.equal(/mastodon/i.test(storefrontHtml), false);
  assert.equal(/\sstyle="/i.test(storefrontHtml), false);

  const videosHtml = renderVideosPage({ videos: [], filter: 'all', query: '', session: null });
  assert.equal(/\sstyle="/i.test(videosHtml), false);

  const legalHtml = renderLayout({ title: 'Legal', activeNav: 'legal', session: null, cfg, readiness, bodyHtml: renderLegalPage({ cfg }) });
  assert.match(legalHtml, /© 2027 Demure Platforms Inc\./);
  assert.match(legalHtml, /https:\/\/github\.com\/demuregramusa\/JoIn/);
  assert.equal(/mastodon/i.test(legalHtml), false);
});

test('join-enhance assets remove overlapping mobile bar and contain zero inline style mutations', async () => {
  const { fileURLToPath } = await import('node:url');
  const testDir = path.dirname(fileURLToPath(import.meta.url));
  const jsPath = path.resolve(testDir, '..', '..', 'join-mastodon', 'branding', 'join-enhance.js');
  const cssPath = path.resolve(testDir, '..', '..', 'join-mastodon', 'branding', 'join-enhance.css');
  const clientPath = path.resolve(testDir, '..', 'src', 'ui', 'client.js');
  const studioCssPath = path.resolve(testDir, '..', 'src', 'ui', 'styles.css');
  const pagesPath = path.resolve(testDir, '..', 'src', 'ui', 'pages.mjs');

  const enhanceJs = fs.readFileSync(jsPath, 'utf8');
  const enhanceCss = fs.readFileSync(cssPath, 'utf8');
  const clientJs = fs.readFileSync(clientPath, 'utf8');
  const studioCss = fs.readFileSync(studioCssPath, 'utf8');
  const pagesMjs = fs.readFileSync(pagesPath, 'utf8');

  assert.equal(/position:\s*fixed/i.test(enhanceCss), false, 'join-enhance.css must not use position: fixed overlays that can collide with New Post');
  assert.equal(/\.join-mobile-bar\s*\{/.test(enhanceCss), false, 'Legacy .join-mobile-bar CSS must be removed');
  assert.equal(/\.style\./.test(enhanceJs), false, 'join-enhance.js must not mutate element.style (CSP)');
  assert.equal(/style="/i.test(enhanceJs), false, 'join-enhance.js must not inject inline style attributes (CSP)');
  assert.equal(/\.style\./.test(clientJs), false, 'client.js must not mutate element.style (CSP)');
  assert.match(enhanceJs, /join-nav-stack/);
  assert.match(enhanceJs, /join-nav-mini-item/);
  assert.match(enhanceJs, /join-mobile-tab-item/);
  assert.match(enhanceJs, /join-menu-item/);
  assert.equal(/'Creator Studio'|`Creator Studio`|"Creator Studio"/.test(enhanceJs), false, 'join-enhance.js must render single-word Creators label');
  assert.ok(studioCss.indexOf('.mobile-post-btn { display: none; }') > studioCss.indexOf('.btn {'), '.mobile-post-btn hide rule must come after .btn');
  assert.equal(/OnlyFans-style|OnlyFans\/X-style|X- &amp; OnlyFans/i.test(pagesMjs), false, 'User-facing copy must stay JoIn™-branded');
});

test('internalRequest preserves Host, X-Forwarded-Host, X-Forwarded-Proto, and form-encoded OAuth body', async () => {
  const http = await import('node:http');
  let captured = null;
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      captured = {
        method: req.method,
        url: req.url,
        host: req.headers.host,
        xfh: req.headers['x-forwarded-host'],
        xfp: req.headers['x-forwarded-proto'],
        contentType: req.headers['content-type'],
        body: Buffer.concat(chunks).toString('utf8'),
      };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ access_token: 'tok_test_123' }));
    });
  });

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const { port } = server.address();
    const out = await internalRequest(
      { domain: 'join.demuregram.org', internalApiUrl: `http://127.0.0.1:${port}` },
      '/oauth/token',
      {
        method: 'POST',
        contentType: 'application/x-www-form-urlencoded',
        body: { grant_type: 'authorization_code', code: 'abc123', redirect_uri: 'https://join.demuregram.org/api/creators/auth/callback' },
      },
    );
    assert.equal(out.ok, true);
    assert.equal(out.json.access_token, 'tok_test_123');
    assert.equal(captured.host, 'join.demuregram.org');
    assert.equal(captured.xfh, 'join.demuregram.org');
    assert.equal(captured.xfp, 'https');
    assert.equal(captured.contentType, 'application/x-www-form-urlencoded');
    assert.equal(captured.url, '/oauth/token');
    assert.match(captured.body, /grant_type=authorization_code/);
    assert.match(captured.body, /code=abc123/);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('renderCreatorLoginPage displays clear notice when OAuth is canceled or errors', () => {
  const cfg = getConfig({ LOCAL_DOMAIN: 'join.demuregram.org' });
  const readiness = getReadiness(cfg);
  const canceled = renderCreatorLoginPage({ cfg, readiness, authNotice: 'canceled' });
  assert.match(canceled, /Sign-in was canceled/i);
  assert.equal(/Invalid OAuth state/i.test(canceled), false);

  const errored = renderCreatorLoginPage({ cfg, readiness, authNotice: 'error' });
  assert.match(errored, /Sign-in could not be completed/i);
  assert.equal(/\sstyle="/i.test(canceled + errored), false);
});

test('Light mode toggle lives in Display Settings (not sidebar) and entire app uses solid official X 2027 colors', async () => {
  const { fileURLToPath } = await import('node:url');
  const testDir = path.dirname(fileURLToPath(import.meta.url));
  const brandDir = path.resolve(testDir, '..', '..', 'join-mastodon', 'branding');
  const studioCss = fs.readFileSync(path.resolve(testDir, '..', 'src', 'ui', 'styles.css'), 'utf8');
  const clientJs = fs.readFileSync(path.resolve(testDir, '..', 'src', 'ui', 'client.js'), 'utf8');
  const enhanceCss = fs.readFileSync(path.resolve(brandDir, 'join-enhance.css'), 'utf8');
  const enhanceJs = fs.readFileSync(path.resolve(brandDir, 'join-enhance.js'), 'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.resolve(brandDir, 'manifest.json'), 'utf8'));

  const cfg = getConfig({ LOCAL_DOMAIN: 'join.demuregram.org' });
  const readiness = getReadiness(cfg);
  const loggedOutHtml = renderLayout({
    title: 'Creators',
    activeNav: 'creators',
    session: null,
    cfg,
    readiness,
    bodyHtml: renderCreatorLoginPage({ cfg, readiness }),
  });

  // Zero cluttered pill badges on left nav, landing cards, or right rail
  assert.equal(/badge-earn/i.test(loggedOutHtml), false, 'Left rail must not render EARN pill');
  assert.equal(/>Earn</i.test(loggedOutHtml), false, 'Left rail must not render Earn badge text');
  assert.equal(/>Checklist</i.test(loggedOutHtml), false);
  assert.equal(/>Server-Gated</i.test(loggedOutHtml), false);
  assert.equal(/>CSV \+ Stripe</i.test(loggedOutHtml), false);
  assert.equal(/>Setup</i.test(loggedOutHtml), false);
  assert.equal(/'Earn'/.test(enhanceJs), false, 'join-enhance.js must not inject Earn badge');

  // Light mode toggle MUST NOT sit in the left sidebar / layout shell anymore
  assert.equal(/data-theme-toggle/.test(loggedOutHtml), false, 'Theme toggle must be moved out of the sidebar');
  assert.equal(/id="join-theme-toggle"/.test(loggedOutHtml), false, 'Theme toggle ID must not be in layout sidebar');
  assert.match(loggedOutHtml, /href="\/settings\/display"/, 'Sidebar and links must route to /settings/display');

  // Honest status dot + text (never claims live when Stripe unconfigured)
  assert.match(loggedOutHtml, /Billing activation pending/);
  assert.equal(/href="\/api\/creators\/auth\/login\?next=%2Fcreators%3Ftab%3Dsettings"/.test(loggedOutHtml), true, 'Logged-out right-rail CTA must route through OAuth login');

  // When signed in, right-rail CTA routes straight to Payout Wallet
  const loggedInHtml = renderLayout({
    title: 'Creators',
    activeNav: 'creators',
    session: { account_id: '1', username: 'alice' },
    cfg,
    readiness: { ...readiness, stripeConfigured: true },
    bodyHtml: '<div />',
  });
  assert.match(loggedInHtml, /Payouts &amp; billing active/);
  assert.match(loggedInHtml, /href="\/creators\?tab=wallet">Open wallet/);

  // Dedicated X-style Display settings page (/settings/display)
  const displayHtml = renderLayout({
    title: 'Display',
    activeNav: 'settings',
    session: null,
    cfg,
    readiness,
    bodyHtml: renderDisplaySettingsPage({ cfg, session: null }),
  });
  for (const label of ['Settings and privacy', 'Accessibility, display, and languages', 'Display', 'role="switch"', 'data-theme-toggle', 'Default', 'Lights out']) {
    assert.ok(displayHtml.includes(label), `Display page must include ${label}`);
  }
  assert.equal(/\sstyle="/i.test(displayHtml), false, 'Display page must not contain inline style attributes');
  assert.equal(/mastodon/i.test(displayHtml), false);

  // Embedded Display settings section inside Creators Settings tab
  const settingsTabHtml = renderCreatorDashboard({
    cfg,
    readiness,
    profile: { account_id: '1', username: 'alice', bio: 'Creator', monetization_enabled: true },
    earnings: { grossCents: 0, feeCents: 0, netCents: 0, withdrawnCents: 0, availableCents: 0, subGrossCents: 0, ppvGrossCents: 0, ppvCount: 0, tipGrossCents: 0, tipCount: 0, activeSubscribers: 0, activeMrrNetCents: 0, totalViews: 0, videoCount: 0, ppvByVideo: {} },
    analytics: { totalGrossCents: 0, streams: [], draftCount: 0, scheduledCount: 0, publishedCount: 0, topVideos: [] },
    eligibility: [],
    videos: [],
    subscribers: [],
    ledger: [],
    payouts: [],
    activeTab: 'settings',
  });
  assert.match(settingsTabHtml, /id="display"/);
  assert.match(settingsTabHtml, /role="switch"/);
  assert.match(settingsTabHtml, /data-theme-toggle/);
  assert.match(settingsTabHtml, /Lights out/);

  // Cross-app theme sync & Mastodon /settings/preferences/appearance switch
  assert.match(clientJs, /data-theme-toggle/);
  assert.match(clientJs, /join_theme=/);
  assert.match(clientJs, /join-compose-modal/);
  assert.match(enhanceJs, /function applySavedTheme/);
  assert.match(enhanceJs, /function injectAppearanceDisplayToggle/);
  assert.match(enhanceJs, /\/settings\/display/);

  // Official solid X 2027 palette in Studio CSS
  assert.match(studioCss, /grid-template-columns:\s*275px minmax\(0, 600px\) 350px;/);
  assert.match(studioCss, /--bg-page:\s*#ffffff;/i);
  assert.match(studioCss, /--bg-page:\s*#000000;/i);
  assert.match(studioCss, /--bg-card-subtle:\s*#16181c;/i);
  assert.match(studioCss, /--brand:\s*#1d9bf0;/i);
  assert.match(studioCss, /--brand-hover:\s*#1a8cd8;/i);
  assert.match(studioCss, /--border:\s*#eff3f4;/i);
  assert.match(studioCss, /--border:\s*#2f3336;/i);
  assert.match(studioCss, /\.x-switch\s*\{/);
  assert.match(studioCss, /\.btn-brand\s*\{/);
  assert.match(studioCss, /dialog\.modal-compose\s*\{/);
  assert.equal(/#5250e6|#5b59f5|#9a99ff|#6364ff|#563acc|#4338ca|#2c2463|#0f1020|#f9f7fc|#181b2a/i.test(studioCss), false, 'styles.css must not contain legacy blurple/indigo/lavender colors');

  // Entire Mastodon shell overrides light, auto, dark, and [data-theme-color] to solid official X 2027 colors
  assert.match(enhanceCss, /html\[data-color-scheme="light"\]/);
  assert.match(enhanceCss, /html\[data-color-scheme="auto"\]/);
  assert.match(enhanceCss, /html\[data-color-scheme="dark"\]/);
  assert.match(enhanceCss, /html\[data-theme-color\]/);
  assert.match(enhanceCss, /--base-color-bg:\s*#ffffff;/i);
  assert.match(enhanceCss, /--base-color-bg:\s*#000000;/i);
  assert.match(enhanceCss, /--color-bg-secondary:\s*#16181c;/i);
  assert.match(enhanceCss, /--color-bg-brand-base:\s*#1d9bf0;/i);
  assert.match(enhanceCss, /--color-bg-brand-base-hover:\s*#1a8cd8;/i);
  assert.match(enhanceCss, /--color-border-brand:\s*#1d9bf0;/i);
  assert.match(enhanceCss, /--color-text-favourite-highlight:\s*#f91880;/i);
  assert.match(enhanceCss, /--color-bg-success-base:\s*#00ba7c;/i);
  assert.match(enhanceCss, /--color-bg-warning-base:\s*#ffd400;/i);
  assert.match(enhanceCss, /--color-bg-error-base:\s*#f4212e;/i);
  assert.match(enhanceCss, /\.join-x-switch\s*\{/);
  assert.equal(/#5250e6|#5b59f5|#9a99ff|#6364ff|#563acc|#4338ca|#0f1020|#ececfe|#181820|#606378/i.test(enhanceCss), false, 'join-enhance.css must not contain legacy purple/indigo/off-brand colors');

  // Manifest & brand SVGs contain zero purple/indigo gradients
  assert.equal(manifest.theme_color, '#000000');
  for (const name of fs.readdirSync(brandDir).filter((f) => f.endsWith('.svg'))) {
    const svg = fs.readFileSync(path.join(brandDir, name), 'utf8');
    assert.equal(/6364ff|a855f7|4338ca|0d0e1b|1f1a40|0f1020|ececfe|22194d|221d52|38bdf8|linearGradient|radialGradient/i.test(svg), false, `${name} must use crisp solid X 2027 colors with zero purple gradients`);
  }
});

test('local handles render cleanly as @username without @join.demuregram.org across Studio, DOM scrubber, and Mastodon patcher', async () => {
  const { execFileSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const testDir = path.dirname(fileURLToPath(import.meta.url));
  const enhanceJs = fs.readFileSync(path.resolve(testDir, '..', '..', 'join-mastodon', 'branding', 'join-enhance.js'), 'utf8');
  const patchPy = path.resolve(testDir, '..', '..', 'join-mastodon', 'patch-mastodon-whitelabel.py');

  // Verify join-enhance.js defines cleanLocalHandles regex that strips local domain only
  const match = enhanceJs.match(/const LOCAL_HANDLE_RE = (\/.*\/[gimsuy]*);/);
  assert.ok(match, 'join-enhance.js must define LOCAL_HANDLE_RE');
  const re = new RegExp(match[1].slice(1, match[1].lastIndexOf('/')), match[1].slice(match[1].lastIndexOf('/') + 1));
  assert.equal('@Ceo@join.demuregram.org'.replace(re, '@$1'), '@Ceo');
  assert.equal('CEO (@Ceo@join.demuregram.org) - JoIn'.replace(re, '@$1'), 'CEO (@Ceo) - JoIn');
  assert.equal('support@join.demuregram.org'.replace(re, '@$1'), 'support@join.demuregram.org');
  assert.equal('@alice@mastodon.social'.replace(re, '@$1'), '@alice@mastodon.social');

  // Run real patch-mastodon-whitelabel.py against temp fixture of actual Mastodon v5.0.4 minified JS & Ruby files
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'join-handle-patch-'));
  const tmpBrand = fs.mkdtempSync(path.join(os.tmpdir(), 'join-handle-brand-'));
  try {
    const helpersDir = path.join(tmpRoot, 'app', 'helpers');
    const packsDir = path.join(tmpRoot, 'public', 'packs');
    fs.mkdirSync(helpersDir, { recursive: true });
    fs.mkdirSync(packsDir, { recursive: true });

    fs.writeFileSync(
      path.join(helpersDir, 'accounts_helper.rb'),
      'def acct(account)\n  if account.local?\n    "@#{account.acct}@#{site_hostname}"\n  else\n    "@#{account.pretty_acct}"\n  end\nend\n',
    );
    fs.writeFileSync(
      path.join(packsDir, 'ImmutablePropTypes-demo.js'),
      'function Gu(e,t){let r=e.acct;return!r.includes(`@`)&&t&&(r=`${r}@${t}`),`@${r}`}\n',
    );
    fs.writeFileSync(
      path.join(packsDir, 'account_header-demo.js'),
      'function tf(e,s){let a=e.acct===e.username?`${e.username}@${s}`:e.acct;let h=`@${u}@${d}`;return `${h} account.name.help.header A handle is like an email address ${a}`}\n',
    );
    fs.writeFileSync(
      path.join(packsDir, 'application-demo.js'),
      'let x=t.acct.includes(`@`)?t.acct:`${t.acct}@${F}`;\n',
    );

    execFileSync('python3', [patchPy, tmpBrand, tmpRoot], { stdio: 'pipe' });

    const patchedRuby = fs.readFileSync(path.join(helpersDir, 'accounts_helper.rb'), 'utf8');
    assert.match(patchedRuby, /"@#\{account\.acct\}"/);
    assert.equal(patchedRuby.includes('@#{site_hostname}'), false);

    // Find cache-busted JS outputs and syntax-check every single one with node --check!
    const jsFiles = fs.readdirSync(packsDir).filter((f) => f.endsWith('.js'));
    assert.equal(jsFiles.length, 3);
    for (const jf of jsFiles) {
      execFileSync('node', ['--check', path.join(packsDir, jf)], { stdio: 'pipe' });
    }
    const imm = fs.readFileSync(path.join(packsDir, jsFiles.find((f) => f.startsWith('ImmutablePropTypes-'))), 'utf8');
    assert.match(imm, /return`@\$\{r\}`/);
    assert.equal(imm.includes('${r}@${t}'), false);

    const ah = fs.readFileSync(path.join(packsDir, jsFiles.find((f) => f.startsWith('account_header-'))), 'utf8');
    assert.match(ah, /window\.location\.hostname/);
    assert.match(ah, /About this handle/);
    assert.equal(ah.includes('${e.username}@${s}'), false);

    const appJs = fs.readFileSync(path.join(packsDir, jsFiles.find((f) => f.startsWith('application-'))), 'utf8');
    assert.equal(appJs.includes('${t.acct}@${F}'), false);
    assert.match(appJs, /let x=t\.acct;/);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    fs.rmSync(tmpBrand, { recursive: true, force: true });
  }
});

test('cache-busting assigns fresh generation hash to circular importers and recomputes SRI manifest', async () => {
  const { execFileSync } = await import('node:child_process');
  const { createHash } = await import('node:crypto');
  const { fileURLToPath } = await import('node:url');
  const testDir = path.dirname(fileURLToPath(import.meta.url));
  const patchPy = path.resolve(testDir, '..', '..', 'join-mastodon', 'patch-mastodon-whitelabel.py');

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'join-sri-closure-'));
  const tmpBrand = fs.mkdtempSync(path.join(os.tmpdir(), 'join-sri-brand-'));
  try {
    const packsDir = path.join(tmpRoot, 'public', 'packs');
    fs.mkdirSync(packsDir, { recursive: true });
    // Simulate circular imports + an already-hashed chunk like redesign-Bp5zTrU9-jweee6ca.js
    fs.writeFileSync(
      path.join(packsDir, 'redesign-Bp5zTrU9-jweee6ca.js'),
      'import "./leaf-demo.js";\nexport const r = "Mastodon server";\n',
    );
    fs.writeFileSync(
      path.join(packsDir, 'leaf-demo.js'),
      'import "./redesign-Bp5zTrU9-jweee6ca.js";\nexport const l = "Mastodon web app";\n',
    );
    const sri = (name) => 'sha384-' + createHash('sha384').update(fs.readFileSync(path.join(packsDir, name))).digest('base64');
    fs.writeFileSync(
      path.join(packsDir, 'manifest.json'),
      JSON.stringify({
        a: { file: 'redesign-Bp5zTrU9-jweee6ca.js', integrity: sri('redesign-Bp5zTrU9-jweee6ca.js') },
        b: { file: 'leaf-demo.js', integrity: sri('leaf-demo.js') },
      }),
    );

    execFileSync('python3', [patchPy, tmpBrand, tmpRoot], { stdio: 'pipe' });

    const manifest = JSON.parse(fs.readFileSync(path.join(packsDir, 'manifest.json'), 'utf8'));
    assert.equal(manifest.a.file.includes('jweee6ca'), false, 'Modified chunk must never retain old -jweee6ca suffix');
    assert.match(manifest.a.file, /^redesign-Bp5zTrU9-jw[0-9a-f]{6}\.js$/);
    assert.match(manifest.b.file, /^leaf-demo-jw[0-9a-f]{6}\.js$/);
    assert.equal(manifest.a.integrity, sri(manifest.a.file));
    assert.equal(manifest.b.integrity, sri(manifest.b.file));

    const rBody = fs.readFileSync(path.join(packsDir, manifest.a.file), 'utf8');
    const lBody = fs.readFileSync(path.join(packsDir, manifest.b.file), 'utf8');
    assert.ok(rBody.includes(manifest.b.file), 'redesign must import fresh leaf filename');
    assert.ok(lBody.includes(manifest.a.file), 'leaf must import fresh redesign filename');
    execFileSync('node', ['--check', path.join(packsDir, manifest.a.file)], { stdio: 'pipe' });
    execFileSync('node', ['--check', path.join(packsDir, manifest.b.file)], { stdio: 'pipe' });
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    fs.rmSync(tmpBrand, { recursive: true, force: true });
  }
});

test('Add cover photo modal, cropper, ImageAltModal, and Edit Profile Done button prevent overlap across desktop and mobile', async () => {
  const { execFileSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const testDir = path.dirname(fileURLToPath(import.meta.url));
  const enhanceCss = fs.readFileSync(path.resolve(testDir, '..', '..', 'join-mastodon', 'branding', 'join-enhance.css'), 'utf8');
  const patchPy = path.resolve(testDir, '..', '..', 'join-mastodon', 'patch-mastodon-whitelabel.py');

  // Keep join-enhance.css free of fixed overlays that could cover controls
  assert.equal(/position:\s*fixed/i.test(enhanceCss), false);

  // Video/image lightboxes must NOT be capped at 600px (scoped to .dialog-modal)
  assert.equal(/\.modal-root__modal,\s*dialog\[open\]/s.test(enhanceCss), false);
  assert.match(enhanceCss, /\.modal-root__modal\.dialog-modal,\s*dialog\[open\]/);

  // Modal stacking sits above notifications/popovers (9999) with 100dvh & safe-area bottom inset
  assert.match(enhanceCss, /\.modal-root\s*\{[^}]*z-index:\s*10000;/);
  assert.match(enhanceCss, /\.modal-root__container\s*\{[^}]*height:\s*100dvh;[^}]*z-index:\s*10001;/);
  assert.match(enhanceCss, /env\(safe-area-inset-bottom\)/);
  assert.match(enhanceCss, /\.modal-root__modal\.dialog-modal\s*\{[^}]*max-height:\s*min\(88dvh,\s*760px\);[^}]*overflow:\s*hidden;[^}]*backdrop-filter:\s*none\s*!important;/);
  assert.match(enhanceCss, /\.dialog-modal__content\s*\{[^}]*flex:\s*1\s+1\s+auto;[^}]*min-height:\s*0;[^}]*overflow-y:\s*auto;/);
  assert.match(enhanceCss, /\.dialog-modal__content__actions\s*\{[^}]*position:\s*sticky;[^}]*bottom:\s*0;[^}]*z-index:\s*12;[^}]*flex-wrap:\s*wrap;/);

  // ImageUploadModal / react-easy-crop isolation & responsive alt image
  assert.match(enhanceCss, /_account_edit_modals__uploadWrapper[\s\S]*?min-height:\s*0;[\s\S]*?justify-content:\s*flex-start;/);
  assert.match(enhanceCss, /_account_edit_modals__cropContainer[\s\S]*?isolation:\s*isolate;[\s\S]*?z-index:\s*0;[\s\S]*?overflow:\s*hidden;/);
  assert.match(enhanceCss, /_account_edit_modals__cropActions[\s\S]*?position:\s*sticky;[\s\S]*?bottom:\s*0;[\s\S]*?z-index:\s*12;[\s\S]*?flex-wrap:\s*wrap;/);
  assert.match(enhanceCss, /_account_edit_modals__altImage[\s\S]*?max-width:\s*100%;[\s\S]*?height:\s*auto;[\s\S]*?flex-shrink:\s*0;/);
  assert.match(enhanceCss, /@media\s*\(max-width:\s*630px\)[\s\S]*?_account_edit_modals__zoomControl[\s\S]*?flex:\s*1\s+1\s+100%;/);

  // Edit Profile X 3:1 cover banner, crisp avatar ring, sticky ColumnHeader Done button above banner/camera buttons
  assert.match(enhanceCss, /_comp_column_header__root[\s\S]*?z-index:\s*25;[\s\S]*?isolation:\s*isolate;/);
  assert.match(enhanceCss, /_feat_account_edit__profileImage[\s\S]*?aspect-ratio:\s*3\s*\/\s*1;[\s\S]*?isolation:\s*isolate;/);
  assert.match(enhanceCss, /_feat_account_edit__avatar[\s\S]*?z-index:\s*2;[\s\S]*?margin-top:\s*-42px;/);
  assert.match(enhanceCss, /_feat_account_edit__imageButton[\s\S]*?z-index:\s*3;/);

  // Real patcher run upgrades existing ?v=8 layout links to ?v=9 and favicon to ?v=4
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'join-v9-layout-'));
  const tmpBrand = fs.mkdtempSync(path.join(os.tmpdir(), 'join-v9-brand-'));
  try {
    const layoutsDir = path.join(tmpRoot, 'app', 'views', 'layouts');
    fs.mkdirSync(layoutsDir, { recursive: true });
    fs.writeFileSync(
      path.join(layoutsDir, 'application.html.haml'),
      "%html\n  %head\n    %link{ rel: 'icon', href: '/favicon.svg?v=3', type: 'image/svg+xml' }\n    %link{ rel: 'stylesheet', href: '/join-enhance.css?v=8' }\n    %script{ src: '/join-enhance.js?v=8', defer: true }\n  %body\n",
    );
    execFileSync('python3', [patchPy, tmpBrand, tmpRoot], { stdio: 'pipe' });
    const out = fs.readFileSync(path.join(layoutsDir, 'application.html.haml'), 'utf8');
    assert.match(out, /\/join-enhance\.css\?v=9/);
    assert.match(out, /\/join-enhance\.js\?v=9/);
    assert.match(out, /\/favicon\.svg\?v=4/);
    assert.equal(out.includes('?v=8'), false);
    assert.equal(out.includes('?v=3'), false);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    fs.rmSync(tmpBrand, { recursive: true, force: true });
  }
});
