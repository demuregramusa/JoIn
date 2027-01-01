import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Busboy from 'busboy';
import express from 'express';
import {
  buildAuthorizeUrl,
  clearSessionCookie,
  clearStateCookie,
  createSession,
  destroySession,
  getSession,
  internalRequest,
  readStateCookie,
  safeReturnPath,
  setSessionCookie,
  setStateCookie,
  stripHtml,
  verifyState,
} from './auth.mjs';
import { CapabilityUnavailableError, getConfig, getReadiness } from './config.mjs';
import {
  canViewVideo,
  computeAnalyticsBreakdown,
  computeEligibilityChecklist,
  createPool,
  getCreatorEarningsSummary,
  initSchema,
  isVideoPubliclyVisible,
  sanitizeFolder,
  sanitizeTipMenu,
} from './db.mjs';
import {
  ensureMediaDir,
  extForImageMime,
  extForVideoMime,
  resolveSafeStoragePath,
  streamFileWithRange,
} from './media-store.mjs';
import {
  createPpvCheckout,
  createSubscriptionCheckout,
  createTipCheckout,
  ensureConnectExpressAccount,
  getStripeClient,
  getStripeConnectClient,
  processStripeWebhookEvent,
} from './stripe-billing.mjs';
import { renderLayout } from './ui/layout.mjs';
import {
  renderCreatorDashboard,
  renderCreatorLoginPage,
  renderDisplaySettingsPage,
  renderLegalPage,
  renderStorefrontPage,
  renderVideosPage,
} from './ui/pages.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cfg = getConfig();
const pool = createPool(cfg);
ensureMediaDir(cfg.mediaDir);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);

// Security headers matching JoIn platform
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  next();
});

// Stripe webhook MUST receive raw body BEFORE express.json()
app.post('/api/creators/webhooks/stripe', express.raw({ type: 'application/json', limit: '2mb' }), async (req, res) => {
  try {
    const stripe = getStripeClient(cfg);
    const sig = req.headers['stripe-signature'];
    if (!sig) return res.status(400).json({ error: 'Missing stripe-signature header' });
    const event = stripe.webhooks.constructEvent(req.body, sig, cfg.stripeWebhookSecret);
    const result = await processStripeWebhookEvent({ cfg, pool, event });
    return res.json({ received: true, ...result });
  } catch (err) {
    const status = err.status || 400;
    return res.status(status).json({ error: err.message });
  }
});

app.use(express.json({ limit: '1mb' }));

// Static studio assets
app.get('/studio-assets/styles.css', (_req, res) => {
  res.setHeader('Content-Type', 'text/css; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.sendFile(path.join(__dirname, 'ui', 'styles.css'));
});
app.get('/studio-assets/client.js', (_req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.sendFile(path.join(__dirname, 'ui', 'client.js'));
});

// Health & readiness probe
app.get('/api/creators/health', async (_req, res) => {
  let dbOk = false;
  try {
    await pool.query('SELECT 1');
    dbOk = true;
  } catch {
    dbOk = false;
  }
  const readiness = getReadiness(cfg);
  res.status(dbOk ? 200 : 503).json({
    ok: dbOk,
    service: 'join-creator-studio',
    brand: cfg.brandTm,
    copyright: cfg.copyrightLine,
    creatorSharePercent: cfg.creatorSharePercent,
    platformFeePercent: cfg.platformFeePercent,
    dbOk,
    ...readiness,
  });
});

// --- OAuth2 with JoIn ---
app.get('/api/creators/auth/login', (req, res) => {
  const readiness = getReadiness(cfg);
  if (!readiness.oauthConfigured) {
    return res.status(503).json({ error: `OAuth not configured. Missing: ${readiness.missingOAuth.join(', ')}` });
  }
  const nextPath = safeReturnPath(req.query.next || '/creators');
  const { url, state } = buildAuthorizeUrl(cfg, nextPath);
  setStateCookie(res, state);
  return res.redirect(url);
});

app.get('/api/creators/auth/callback', async (req, res) => {
  const renderRetryPage = (status, heading, message) => {
    const readiness = getReadiness(cfg);
    return res.status(status).send(
      renderLayout({
        title: heading,
        activeNav: 'creators',
        session: null,
        cfg,
        readiness,
        bodyHtml: `
          <header class="col-header"><div class="col-header-row"><h1>Creators</h1></div></header>
          <div class="col-body">
            <div class="empty-state">
              <img src="/favicon.svg?v=4" alt="${escHtml(cfg.brandTm)}" class="empty-brand-mark" />
              <h3>${escHtml(heading)}</h3>
              <p>${escHtml(message)}</p>
              <a class="btn btn-primary" href="/api/creators/auth/login?next=/creators">Try Signing In Again</a>
            </div>
          </div>`,
      }),
    );
  };
  const escHtml = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  try {
    const oauthError = String(req.query.error || '');
    const code = String(req.query.code || '');
    const state = String(req.query.state || '');
    const cookieState = readStateCookie(req);
    clearStateCookie(res);

    // Handle user clicking "Deny" (OAuth2 error=access_denied) gracefully — no code is sent
    if (oauthError) {
      let targetPath = '/creators';
      if (state && state === cookieState) {
        const verified = verifyState(state, cfg.sessionSecret || cfg.oauthClientSecret);
        if (verified?.next) targetPath = safeReturnPath(verified.next);
      }
      const sep = targetPath.includes('?') ? '&' : '?';
      const flag = oauthError === 'access_denied' ? 'canceled' : 'error';
      return res.redirect(`${targetPath}${sep}auth=${flag}`);
    }

    if (!code || !state || state !== cookieState) {
      return renderRetryPage(
        400,
        'Sign-in session expired',
        'That sign-in link is no longer valid (for example, it was already used, opened in another tab, or expired). Start a fresh sign-in below.',
      );
    }
    const parsedState = verifyState(state, cfg.sessionSecret || cfg.oauthClientSecret);
    if (!parsedState) {
      return renderRetryPage(
        400,
        'Sign-in session expired',
        'That sign-in session could not be verified. Please start a fresh sign-in below.',
      );
    }

    const tokenRes = await internalRequest(cfg, '/oauth/token', {
      method: 'POST',
      contentType: 'application/x-www-form-urlencoded',
      body: {
        grant_type: 'authorization_code',
        code,
        client_id: cfg.oauthClientId,
        client_secret: cfg.oauthClientSecret,
        redirect_uri: `${cfg.baseUrl}/api/creators/auth/callback`,
      },
    });
    if (!tokenRes.ok || !tokenRes.json?.access_token) {
      const errCode = tokenRes.json?.error || `http_${tokenRes.status}`;
      console.error(`oauth token exchange failed status=${tokenRes.status} error=${errCode}`);
      return renderRetryPage(401, 'Could not complete sign-in', 'Please try signing in with your JoIn account again.');
    }
    const accRes = await internalRequest(cfg, '/api/v1/accounts/verify_credentials', {
      headers: { Authorization: `Bearer ${tokenRes.json.access_token}` },
    });
    if (!accRes.ok || !accRes.json?.id) {
      console.error(`oauth verify_credentials failed status=${accRes.status}`);
      return renderRetryPage(401, 'Could not verify your account', 'Please try signing in with your JoIn account again.');
    }
    const account = accRes.json;
    const { raw } = await createSession(pool, account);
    setSessionCookie(res, raw);
    return res.redirect(safeReturnPath(parsedState.next || '/creators'));
  } catch (err) {
    console.error('oauth callback error:', err.message);
    return renderRetryPage(500, 'Sign-in failed', 'Something went wrong while signing in. Please try again.');
  }
});

app.post('/api/creators/auth/logout', async (req, res) => {
  await destroySession(pool, req);
  clearSessionCookie(res);
  res.json({ ok: true });
});

// Helper: fetch or hydrate creator profile by username from Mastodon API if not in DB yet
async function resolveCreatorProfile(username) {
  const clean = String(username || '').replace(/^@+/, '').trim();
  if (!clean) return null;
  const dbRes = await pool.query(
    `SELECT * FROM join_monetization.creator_profiles WHERE LOWER(username) = LOWER($1) LIMIT 1`,
    [clean],
  );
  if (dbRes.rowCount > 0) return dbRes.rows[0];
  try {
    const r = await internalRequest(cfg, `/api/v1/accounts/lookup?acct=${encodeURIComponent(clean)}`);
    if (!r.ok || !r.json?.id) return null;
    const acct = r.json;
    const up = await pool.query(
      `INSERT INTO join_monetization.creator_profiles (account_id, username, display_name, avatar_url, header_url, bio)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (account_id) DO UPDATE SET username = EXCLUDED.username, display_name = EXCLUDED.display_name, avatar_url = EXCLUDED.avatar_url, header_url = EXCLUDED.header_url
       RETURNING *`,
      [String(acct.id), acct.username, acct.display_name || acct.username, acct.avatar || '/default-avatar.png', acct.header || '/default-header.png', stripHtml(acct.note || '').slice(0, 600)],
    );
    return up.rows[0];
  } catch {
    return null;
  }
}

async function requireSession(req, res) {
  const session = await getSession(pool, req);
  if (!session) {
    res.status(401).json({ error: 'Please sign in with your JoIn account first.' });
    return null;
  }
  return session;
}

// --- Creator Profile & Monetization Settings (X + OnlyFans) ---
app.patch('/api/creators/settings', async (req, res) => {
  const session = await requireSession(req, res);
  if (!session) return;
  const body = req.body || {};
  const priceUsd = Number.parseFloat(String(body.subscription_price_usd ?? '9.99'));
  if (!Number.isFinite(priceUsd) || priceUsd < 1 || priceUsd > 500) {
    return res.status(400).json({ error: 'Monthly price must be between $1.00 and $500.00' });
  }
  const priceCents = Math.round(priceUsd * 100);
  const title = String(body.subscription_title || 'Creator Supporter').trim().slice(0, 80);
  const benefits = String(body.subscription_benefits || '').trim().slice(0, 500);
  const bio = String(body.bio || '').trim().slice(0, 600);
  const welcomeMessage = String(body.welcome_message || '').trim().slice(0, 500);
  const promoRaw = Number.parseInt(String(body.promo_discount_percent ?? '0'), 10);
  const promoDiscountPercent = Number.isFinite(promoRaw) ? Math.min(80, Math.max(0, promoRaw)) : 0;
  const promoLabel = String(body.promo_label || '').trim().slice(0, 80);
  const tipMenu = sanitizeTipMenu(body.tip_menu ?? body.tip_menu_text ?? []);
  const acceptTerms = Boolean(body.accept_monetization_terms);
  const enabled = Boolean(body.monetization_enabled);
  const tipsEnabled = Boolean(body.tips_enabled);

  const up = await pool.query(
    `UPDATE join_monetization.creator_profiles
     SET monetization_enabled = $1,
         tips_enabled = $2,
         subscription_price_cents = $3,
         subscription_title = $4,
         subscription_benefits = $5,
         bio = $6,
         welcome_message = $7,
         promo_discount_percent = $8,
         promo_label = $9,
         tip_menu_json = $10,
         monetization_terms_accepted_at = CASE
           WHEN $11::boolean THEN COALESCE(monetization_terms_accepted_at, NOW())
           ELSE monetization_terms_accepted_at
         END,
         updated_at = NOW()
     WHERE account_id = $12
     RETURNING account_id, username, monetization_enabled, tips_enabled, subscription_price_cents,
               subscription_title, subscription_benefits, bio, welcome_message,
               promo_discount_percent, promo_label, tip_menu_json, monetization_terms_accepted_at`,
    [
      enabled,
      tipsEnabled,
      priceCents,
      title,
      benefits,
      bio,
      welcomeMessage,
      promoDiscountPercent,
      promoLabel,
      JSON.stringify(tipMenu),
      acceptTerms,
      session.account_id,
    ],
  );
  res.json({ ok: true, profile: up.rows[0] });
});

// --- Creator Analytics JSON ---
app.get('/api/creators/analytics', async (req, res) => {
  const session = await requireSession(req, res);
  if (!session) return;
  const [earnings, vids] = await Promise.all([
    getCreatorEarningsSummary(pool, session.account_id),
    pool.query(`SELECT * FROM join_monetization.creator_videos WHERE creator_account_id = $1 ORDER BY created_at DESC`, [session.account_id]),
  ]);
  const analytics = computeAnalyticsBreakdown(earnings, vids.rows, earnings.ppvByVideo);
  res.json({ ok: true, earnings, analytics });
});

// --- Fan Note on Subscriber (OnlyFans Collections) ---
app.patch('/api/creators/subscribers/:id/note', async (req, res) => {
  const session = await requireSession(req, res);
  if (!session) return;
  const note = String(req.body?.fan_note || '').trim().slice(0, 300);
  const up = await pool.query(
    `UPDATE join_monetization.creator_subscriptions
     SET fan_note = $1, updated_at = NOW()
     WHERE id = $2 AND creator_account_id = $3
     RETURNING id, fan_note`,
    [note, req.params.id, session.account_id],
  );
  if (up.rowCount === 0) return res.status(404).json({ error: 'Subscriber record not found.' });
  res.json({ ok: true, subscriber: up.rows[0] });
});

// --- Video Upload (streaming multipart directly to private disk) ---
app.post('/api/creators/videos', async (req, res) => {
  const session = await requireSession(req, res);
  if (!session) return;

  const fields = {};
  let videoInfo = null;
  let thumbInfo = null;
  let uploadError = null;
  const writtenFiles = [];

  const bb = Busboy({
    headers: req.headers,
    limits: { files: 2, fileSize: cfg.maxUploadBytes, fields: 16 },
  });

  bb.on('field', (name, val) => {
    fields[name] = String(val || '').trim();
  });

  const pendingWrites = [];
  bb.on('file', (name, stream, info) => {
    const { mimeType } = info;
    if (name === 'video') {
      const ext = extForVideoMime(mimeType);
      if (!ext) {
        uploadError = 'Only MP4, WebM, and MOV videos are supported.';
        stream.resume();
        return;
      }
      const key = `vid_${crypto.randomUUID()}${ext}`;
      const dst = resolveSafeStoragePath(cfg.mediaDir, key);
      writtenFiles.push(dst);
      let size = 0;
      const ws = fs.createWriteStream(dst);
      const p = new Promise((resolve, reject) => {
        stream.on('data', (chunk) => { size += chunk.length; });
        stream.on('limit', () => { uploadError = `Video exceeds maximum upload size (${Math.round(cfg.maxUploadBytes / (1024 * 1024))} MB).`; ws.destroy(); });
        stream.on('error', reject);
        ws.on('finish', () => {
          videoInfo = { key, mimeType, size };
          resolve();
        });
        ws.on('error', reject);
      });
      pendingWrites.push(p);
      stream.pipe(ws);
    } else if (name === 'thumbnail') {
      const ext = extForImageMime(mimeType);
      if (!ext) {
        stream.resume();
        return;
      }
      const key = `thm_${crypto.randomUUID()}${ext}`;
      const dst = resolveSafeStoragePath(cfg.mediaDir, key);
      writtenFiles.push(dst);
      const ws = fs.createWriteStream(dst);
      const p = new Promise((resolve, reject) => {
        stream.on('error', reject);
        ws.on('finish', () => { thumbInfo = { key, mimeType }; resolve(); });
        ws.on('error', reject);
      });
      pendingWrites.push(p);
      stream.pipe(ws);
    } else {
      stream.resume();
    }
  });

  bb.on('finish', async () => {
    try {
      await Promise.allSettled(pendingWrites);
      if (uploadError) throw new Error(uploadError);
      if (!videoInfo || videoInfo.size === 0) throw new Error('Video file is required.');
      const title = String(fields.title || '').slice(0, 140);
      if (!title) throw new Error('Video title is required.');
      const description = String(fields.description || '').slice(0, 1000);
      const accessTier = ['free', 'subscribers', 'ppv'].includes(fields.access_tier) ? fields.access_tier : 'free';
      const folder = sanitizeFolder(fields.vault_folder);
      const status = ['published', 'draft', 'scheduled'].includes(fields.status) ? fields.status : 'published';
      let publishAt = null;
      if (status === 'scheduled') {
        const dt = new Date(String(fields.publish_at || ''));
        if (!Number.isFinite(dt.getTime())) {
          throw new Error('Choose a valid publish date and time for scheduled videos.');
        }
        publishAt = dt.toISOString();
      }
      const published = status !== 'draft';

      let priceCents = 0;
      if (accessTier === 'ppv') {
        const usd = Number.parseFloat(fields.price_usd || '0');
        if (!Number.isFinite(usd) || usd < 1 || usd > 1000) {
          throw new Error('PPV price must be between $1.00 and $1,000.00.');
        }
        priceCents = Math.round(usd * 100);
      }

      const id = crypto.randomUUID();
      await pool.query(
        `INSERT INTO join_monetization.creator_videos
         (id, creator_account_id, title, description, access_tier, price_cents, mime_type, file_size_bytes, storage_key, thumbnail_key, published, status, publish_at, vault_folder)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        [id, session.account_id, title, description, accessTier, priceCents, videoInfo.mimeType, videoInfo.size, videoInfo.key, thumbInfo?.key || null, published, status, publishAt, folder],
      );
      return res.status(201).json({ ok: true, id, status });
    } catch (err) {
      for (const f of writtenFiles) {
        try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch {}
      }
      return res.status(400).json({ error: err.message });
    }
  });

  req.pipe(bb);
});

// --- Update Video in Vault / Queue ---
app.patch('/api/creators/videos/:id', async (req, res) => {
  const session = await requireSession(req, res);
  if (!session) return;
  const body = req.body || {};
  const existing = await pool.query(
    `SELECT * FROM join_monetization.creator_videos WHERE id = $1 AND creator_account_id = $2 LIMIT 1`,
    [req.params.id, session.account_id],
  );
  if (existing.rowCount === 0) return res.status(404).json({ error: 'Video not found.' });
  const cur = existing.rows[0];

  const title = body.title !== undefined ? String(body.title).trim().slice(0, 140) : cur.title;
  if (!title) return res.status(400).json({ error: 'Video title is required.' });
  const description = body.description !== undefined ? String(body.description).trim().slice(0, 1000) : cur.description;
  const accessTier = body.access_tier && ['free', 'subscribers', 'ppv'].includes(body.access_tier) ? body.access_tier : cur.access_tier;
  const folder = body.vault_folder !== undefined ? sanitizeFolder(body.vault_folder) : (cur.vault_folder || 'General');
  const status = body.status && ['published', 'draft', 'scheduled'].includes(body.status) ? body.status : (cur.status || 'published');

  let publishAt = cur.publish_at;
  if (status === 'published') {
    publishAt = null;
  } else if (status === 'scheduled') {
    const dt = new Date(String(body.publish_at ?? cur.publish_at ?? ''));
    if (!Number.isFinite(dt.getTime())) {
      return res.status(400).json({ error: 'Choose a valid publish date and time for scheduled videos.' });
    }
    publishAt = dt.toISOString();
  } else if (status === 'draft') {
    publishAt = null;
  }

  let priceCents = Number(cur.price_cents || 0);
  if (accessTier === 'ppv') {
    const rawUsd = body.price_usd !== undefined ? Number.parseFloat(String(body.price_usd)) : priceCents / 100;
    if (!Number.isFinite(rawUsd) || rawUsd < 1 || rawUsd > 1000) {
      return res.status(400).json({ error: 'PPV price must be between $1.00 and $1,000.00.' });
    }
    priceCents = Math.round(rawUsd * 100);
  } else {
    priceCents = 0;
  }

  const published = status !== 'draft';
  const up = await pool.query(
    `UPDATE join_monetization.creator_videos
     SET title = $1, description = $2, access_tier = $3, price_cents = $4,
         vault_folder = $5, status = $6, publish_at = $7, published = $8
     WHERE id = $9 AND creator_account_id = $10
     RETURNING id, title, access_tier, price_cents, vault_folder, status, publish_at, published`,
    [title, description, accessTier, priceCents, folder, status, publishAt, published, req.params.id, session.account_id],
  );
  res.json({ ok: true, video: up.rows[0] });
});

app.delete('/api/creators/videos/:id', async (req, res) => {
  const session = await requireSession(req, res);
  if (!session) return;
  const del = await pool.query(
    `DELETE FROM join_monetization.creator_videos WHERE id = $1 AND creator_account_id = $2 RETURNING storage_key, thumbnail_key`,
    [req.params.id, session.account_id],
  );
  if (del.rowCount === 0) return res.status(404).json({ error: 'Video not found.' });
  for (const key of [del.rows[0].storage_key, del.rows[0].thumbnail_key]) {
    if (!key) continue;
    try {
      const fp = resolveSafeStoragePath(cfg.mediaDir, key);
      if (fs.existsSync(fp)) fs.unlinkSync(fp);
    } catch {}
  }
  res.json({ ok: true });
});

// --- Server-Gated HTTP 206 Range Streaming & Thumbnails ---
app.get('/api/creators/media/:id/stream', async (req, res) => {
  try {
    const vRes = await pool.query(`SELECT * FROM join_monetization.creator_videos WHERE id = $1 LIMIT 1`, [req.params.id]);
    if (vRes.rowCount === 0) return res.status(404).json({ error: 'Video not found' });
    const video = vRes.rows[0];
    const session = await getSession(pool, req);
    const gate = await canViewVideo({ pool, video, viewerAccountId: session?.account_id || null });
    if (!gate.allowed) {
      const status = gate.reason === 'not_published' ? 404 : gate.reason === 'auth_required' ? 401 : 402;
      return res.status(status).json({
        error: gate.reason === 'auth_required'
          ? 'Sign in required to watch this paid video.'
          : gate.reason === 'not_published'
            ? 'Video is not publicly published yet.'
            : 'Subscription or pay-per-view unlock required.',
        reason: gate.reason,
      });
    }
    if (!req.headers.range || /^bytes=0-/.test(req.headers.range)) {
      pool.query(`UPDATE join_monetization.creator_videos SET views_count = views_count + 1 WHERE id = $1`, [video.id]).catch(() => {});
    }
    const fp = resolveSafeStoragePath(cfg.mediaDir, video.storage_key);
    return streamFileWithRange(req, res, fp, video.mime_type);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.get('/api/creators/media/:id/thumbnail', async (req, res) => {
  const vRes = await pool.query(`SELECT thumbnail_key FROM join_monetization.creator_videos WHERE id = $1 LIMIT 1`, [req.params.id]);
  const key = vRes.rows[0]?.thumbnail_key;
  if (!key) return res.redirect('/default-header.png');
  const fp = resolveSafeStoragePath(cfg.mediaDir, key);
  if (!fs.existsSync(fp)) return res.redirect('/default-header.png');
  const ext = path.extname(fp).toLowerCase();
  res.setHeader('Content-Type', ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  fs.createReadStream(fp).pipe(res);
});

// --- Stripe Checkout & Connect Routes ---
app.post('/api/creators/stripe/connect', async (req, res) => {
  const session = await requireSession(req, res);
  if (!session) return;
  try {
    const pRes = await pool.query(`SELECT * FROM join_monetization.creator_profiles WHERE account_id = $1`, [session.account_id]);
    const out = await ensureConnectExpressAccount({ cfg, pool, profile: pRes.rows[0] });
    return res.json({ ok: true, ...out });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message, missingVars: err.missingVars });
  }
});

app.post('/api/creators/subscribe/:username', async (req, res) => {
  const session = await requireSession(req, res);
  if (!session) return;
  try {
    const creator = await resolveCreatorProfile(req.params.username);
    if (!creator || !creator.monetization_enabled) {
      return res.status(404).json({ error: 'This creator has not enabled paid subscriptions yet.' });
    }
    const checkout = await createSubscriptionCheckout({ cfg, creator, subscriber: session });
    return res.json({ ok: true, url: checkout.url });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message, missingVars: err.missingVars });
  }
});

app.post('/api/creators/videos/:id/unlock', async (req, res) => {
  const session = await requireSession(req, res);
  if (!session) return;
  try {
    const vRes = await pool.query(
      `SELECT v.*, p.username, p.display_name, p.stripe_connect_account_id, p.stripe_connect_onboarded
       FROM join_monetization.creator_videos v
       JOIN join_monetization.creator_profiles p ON p.account_id = v.creator_account_id
       WHERE v.id = $1 LIMIT 1`,
      [req.params.id],
    );
    if (vRes.rowCount === 0 || vRes.rows[0].access_tier !== 'ppv' || !isVideoPubliclyVisible(vRes.rows[0])) {
      return res.status(404).json({ error: 'Pay-per-view video not found.' });
    }
    const row = vRes.rows[0];
    const checkout = await createPpvCheckout({
      cfg,
      video: row,
      creator: {
        account_id: row.creator_account_id,
        username: row.username,
        stripe_connect_account_id: row.stripe_connect_account_id,
        stripe_connect_onboarded: row.stripe_connect_onboarded,
      },
      buyer: session,
    });
    return res.json({ ok: true, url: checkout.url });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message, missingVars: err.missingVars });
  }
});

app.post('/api/creators/tips/:username', async (req, res) => {
  const session = await requireSession(req, res);
  if (!session) return;
  try {
    const creator = await resolveCreatorProfile(req.params.username);
    if (!creator || !creator.tips_enabled) {
      return res.status(404).json({ error: 'Tips are disabled for this creator.' });
    }
    const usd = Number.parseFloat(String(req.body?.amount_usd || '0'));
    if (!Number.isFinite(usd) || usd < 1 || usd > 1000) {
      return res.status(400).json({ error: 'Tip amount must be between $1.00 and $1,000.00.' });
    }
    const checkout = await createTipCheckout({
      cfg,
      creator,
      sender: session,
      amountCents: Math.round(usd * 100),
      message: req.body?.message || '',
    });
    return res.json({ ok: true, url: checkout.url });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message, missingVars: err.missingVars });
  }
});

app.post('/api/creators/payouts/request', async (req, res) => {
  const session = await requireSession(req, res);
  if (!session) return;
  try {
    const pRes = await pool.query(`SELECT * FROM join_monetization.creator_profiles WHERE account_id = $1`, [session.account_id]);
    const profile = pRes.rows[0];
    const summary = await getCreatorEarningsSummary(pool, session.account_id);
    if (summary.availableCents < 100) {
      return res.status(400).json({ error: 'Minimum payout balance is $1.00.' });
    }
    const stripe = getStripeConnectClient(cfg);
    if (!profile.stripe_connect_account_id || !profile.stripe_connect_onboarded) {
      return res.status(400).json({ error: 'Complete Stripe Express onboarding before requesting a payout.' });
    }
    const transfer = await stripe.transfers.create({
      amount: summary.availableCents,
      currency: 'usd',
      destination: profile.stripe_connect_account_id,
      metadata: { join_account_id: profile.account_id },
    });
    await pool.query(
      `INSERT INTO join_monetization.creator_payouts (id, creator_account_id, amount_cents, status, stripe_transfer_id, processed_at)
       VALUES ($1,$2,$3,'paid',$4,NOW())`,
      [crypto.randomUUID(), profile.account_id, summary.availableCents, transfer.id],
    );
    return res.json({ ok: true, transferId: transfer.id, amountCents: summary.availableCents });
  } catch (err) {
    if (err instanceof CapabilityUnavailableError) {
      return res.status(503).json({ error: err.message, missingVars: err.missingVars });
    }
    return res.status(500).json({ error: err.message });
  }
});

app.get('/api/creators/earnings/export.csv', async (req, res) => {
  const session = await requireSession(req, res);
  if (!session) return;
  const rows = await pool.query(
    `SELECT created_at, 'subscription' AS kind, subscriber_account_id AS detail, gross_cents, platform_fee_cents, creator_net_cents
     FROM join_monetization.subscription_ledger WHERE creator_account_id = $1
     UNION ALL
     SELECT created_at, 'ppv_video' AS kind, video_id::text AS detail, gross_cents, platform_fee_cents, creator_net_cents
     FROM join_monetization.creator_purchases WHERE creator_account_id = $1 AND status = 'paid'
     UNION ALL
     SELECT created_at, 'tip' AS kind, COALESCE(NULLIF(sender_username,''), sender_account_id) AS detail, amount_cents AS gross_cents, platform_fee_cents, creator_net_cents
     FROM join_monetization.creator_tips WHERE creator_account_id = $1 AND status = 'paid'
     ORDER BY created_at DESC`,
    [session.account_id],
  );
  const csvEsc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = ['date,type,detail,gross_usd,fee_usd,net_usd'];
  for (const r of rows.rows) {
    lines.push([
      new Date(r.created_at).toISOString(),
      r.kind,
      r.detail,
      (Number(r.gross_cents) / 100).toFixed(2),
      (Number(r.platform_fee_cents) / 100).toFixed(2),
      (Number(r.creator_net_cents) / 100).toFixed(2),
    ].map(csvEsc).join(','));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="join-earnings-${session.username}.csv"`);
  res.send(lines.join('\n') + '\n');
});

// --- SSR HTML Pages ---
app.get('/videos', async (req, res) => {
  const session = await getSession(pool, req);
  const readiness = getReadiness(cfg);
  const filter = ['all', 'free', 'subscribers', 'ppv'].includes(String(req.query.tier)) ? String(req.query.tier) : 'all';
  const query = String(req.query.q || '').trim().slice(0, 80);

  const params = [];
  const wheres = [
    'v.published = TRUE',
    "COALESCE(v.status, 'published') <> 'draft'",
    "(COALESCE(v.status, 'published') <> 'scheduled' OR v.publish_at IS NULL OR v.publish_at <= NOW())",
  ];
  if (filter !== 'all') {
    params.push(filter);
    wheres.push(`v.access_tier = $${params.length}`);
  }
  if (query) {
    params.push(`%${query}%`);
    wheres.push(`(v.title ILIKE $${params.length} OR v.description ILIKE $${params.length} OR p.username ILIKE $${params.length})`);
  }
  const vRes = await pool.query(
    `SELECT v.*, p.username, p.display_name, p.avatar_url
     FROM join_monetization.creator_videos v
     JOIN join_monetization.creator_profiles p ON p.account_id = v.creator_account_id
     WHERE ${wheres.join(' AND ')}
     ORDER BY v.created_at DESC
     LIMIT 60`,
    params,
  );
  const videos = await Promise.all(
    vRes.rows.map(async (v) => {
      const gate = await canViewVideo({ pool, video: v, viewerAccountId: session?.account_id || null });
      return { ...v, _canPlay: gate.allowed };
    }),
  );

  const bodyHtml = renderVideosPage({ videos, filter, query, session });
  res.send(renderLayout({ title: 'Videos', activeNav: 'videos', session, cfg, readiness, bodyHtml }));
});

const STUDIO_TABS = new Set(['overview', 'analytics', 'vault', 'queue', 'subscribers', 'wallet', 'settings']);
const TAB_ALIASES = { videos: 'vault', subscriptions: 'subscribers', earnings: 'wallet', payouts: 'wallet', statements: 'wallet' };

app.get('/creators', async (req, res) => {
  const session = await getSession(pool, req);
  const readiness = getReadiness(cfg);
  if (!session) {
    const authNotice = ['canceled', 'error'].includes(String(req.query.auth || '')) ? String(req.query.auth) : '';
    const bodyHtml = renderCreatorLoginPage({ cfg, readiness, authNotice });
    return res.send(renderLayout({ title: 'Creators', activeNav: 'creators', session: null, cfg, readiness, bodyHtml }));
  }
  const [pRes, earnings, vids, subs, ledger, payouts] = await Promise.all([
    pool.query(`SELECT * FROM join_monetization.creator_profiles WHERE account_id = $1 LIMIT 1`, [session.account_id]),
    getCreatorEarningsSummary(pool, session.account_id),
    pool.query(`SELECT * FROM join_monetization.creator_videos WHERE creator_account_id = $1 ORDER BY created_at DESC`, [session.account_id]),
    pool.query(`SELECT * FROM join_monetization.creator_subscriptions WHERE creator_account_id = $1 ORDER BY created_at DESC`, [session.account_id]),
    pool.query(
      `SELECT created_at, 'Subscription' AS kind, subscriber_account_id AS detail, gross_cents, platform_fee_cents, creator_net_cents
       FROM join_monetization.subscription_ledger WHERE creator_account_id = $1
       UNION ALL
       SELECT created_at, 'PPV Video' AS kind, video_id::text AS detail, gross_cents, platform_fee_cents, creator_net_cents
       FROM join_monetization.creator_purchases WHERE creator_account_id = $1 AND status = 'paid'
       UNION ALL
       SELECT created_at, 'Tip' AS kind, COALESCE(NULLIF(message,''), sender_username) AS detail, amount_cents AS gross_cents, platform_fee_cents, creator_net_cents
       FROM join_monetization.creator_tips WHERE creator_account_id = $1 AND status = 'paid'
       ORDER BY created_at DESC LIMIT 100`,
      [session.account_id],
    ),
    pool.query(`SELECT * FROM join_monetization.creator_payouts WHERE creator_account_id = $1 ORDER BY requested_at DESC LIMIT 50`, [session.account_id]),
  ]);

  const rawTab = String(req.query.tab || 'overview');
  const mappedTab = TAB_ALIASES[rawTab] || rawTab;
  const activeTab = STUDIO_TABS.has(mappedTab) ? mappedTab : 'overview';
  const profile = pRes.rows[0];
  const analytics = computeAnalyticsBreakdown(earnings, vids.rows, earnings.ppvByVideo);
  const eligibility = computeEligibilityChecklist({ profile, earnings, videos: vids.rows, readiness });

  const bodyHtml = renderCreatorDashboard({
    cfg,
    readiness,
    profile,
    earnings,
    analytics,
    eligibility,
    videos: vids.rows,
    subscribers: subs.rows,
    ledger: ledger.rows,
    payouts: payouts.rows,
    activeTab,
  });
  return res.send(renderLayout({ title: 'Creators', activeNav: 'creators', session, cfg, readiness, bodyHtml }));
});

app.get('/creators/u/:username', async (req, res) => {
  const session = await getSession(pool, req);
  const readiness = getReadiness(cfg);
  const creator = await resolveCreatorProfile(req.params.username);
  if (!creator) {
    return res.status(404).send(
      renderLayout({
        title: 'Creator not found',
        activeNav: 'creators',
        session,
        cfg,
        readiness,
        bodyHtml: `<div class="col-body"><div class="empty-state"><h3>Creator not found</h3><p>No JoIn account matches @${String(req.params.username).replace(/[<>&]/g, '')}.</p><a class="btn btn-primary" href="/videos">Browse Videos</a></div></div>`,
      }),
    );
  }
  const tierFilter = ['all', 'free', 'subscribers', 'ppv'].includes(String(req.query.tier)) ? String(req.query.tier) : 'all';
  const [vRes, subCountRes, isSubRes] = await Promise.all([
    pool.query(
      `SELECT * FROM join_monetization.creator_videos
       WHERE creator_account_id = $1
         AND published = TRUE
         AND COALESCE(status, 'published') <> 'draft'
         AND (COALESCE(status, 'published') <> 'scheduled' OR publish_at IS NULL OR publish_at <= NOW())
       ORDER BY created_at DESC`,
      [creator.account_id],
    ),
    pool.query(`SELECT COUNT(*)::int AS c FROM join_monetization.creator_subscriptions WHERE creator_account_id = $1 AND status = 'active'`, [creator.account_id]),
    session
      ? pool.query(`SELECT 1 FROM join_monetization.creator_subscriptions WHERE subscriber_account_id = $1 AND creator_account_id = $2 AND status = 'active' AND (current_period_end IS NULL OR current_period_end > NOW()) LIMIT 1`, [session.account_id, creator.account_id])
      : Promise.resolve({ rowCount: 0 }),
  ]);
  const videos = await Promise.all(
    vRes.rows.map(async (v) => {
      const gate = await canViewVideo({ pool, video: v, viewerAccountId: session?.account_id || null });
      return { ...v, _canPlay: gate.allowed };
    }),
  );
  const bodyHtml = renderStorefrontPage({
    creator,
    videos,
    tierFilter,
    session,
    isSubscribed: isSubRes.rowCount > 0,
    subscriberCount: Number(subCountRes.rows[0].c),
    readiness,
    notice: String(req.query.checkout || (req.query.unlocked ? 'unlocked' : '')),
  });
  return res.send(renderLayout({ title: `${creator.display_name || creator.username} (@${creator.username})`, activeNav: 'creators', session, cfg, readiness, bodyHtml }));
});

app.get('/settings/display', async (req, res) => {
  const session = await getSession(pool, req);
  const readiness = getReadiness(cfg);
  res.send(renderLayout({ title: 'Display Settings', activeNav: 'settings', session, cfg, readiness, bodyHtml: renderDisplaySettingsPage({ cfg, session }) }));
});

app.get(['/legal', '/join-terms'], async (req, res) => {
  const session = await getSession(pool, req);
  const readiness = getReadiness(cfg);
  res.send(renderLayout({ title: 'Terms, Copyright & Legal', activeNav: 'legal', session, cfg, readiness, bodyHtml: renderLegalPage({ cfg }) }));
});

async function start() {
  for (let i = 1; i <= 20; i++) {
    try {
      await initSchema(pool);
      console.log('JOIN_STUDIO_DB_READY');
      break;
    } catch (err) {
      console.error(`DB init attempt ${i} failed:`, err.message);
      if (i === 20) process.exit(1);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  app.listen(cfg.port, '0.0.0.0', () => {
    const r = getReadiness(cfg);
    console.log(`JOIN_STUDIO_LISTENING port=${cfg.port} oauth=${r.oauthConfigured} stripe=${r.paymentsMode} share=${cfg.creatorSharePercent}%`);
  });
}

start();
