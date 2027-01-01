import pg from 'pg';

const { Pool } = pg;

export function createPool(cfg) {
  return new Pool({
    host: cfg.db.host,
    port: cfg.db.port,
    database: cfg.db.database,
    user: cfg.db.user,
    password: cfg.db.password,
    max: 8,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 8_000,
  });
}

export const VAULT_FOLDERS = [
  'General',
  'Behind the Scenes',
  'Tutorials',
  'Exclusives',
  'Live Replays',
];

/**
 * Isolated Postgres schema `join_monetization` inside join-mastodon-db.
 * Never alters any Mastodon `public` schema table.
 * All follow-up migrations are additive `ADD COLUMN IF NOT EXISTS`.
 */
export async function initSchema(pool) {
  await pool.query(`CREATE SCHEMA IF NOT EXISTS join_monetization;`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS join_monetization.creator_profiles (
      account_id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL DEFAULT '',
      avatar_url TEXT NOT NULL DEFAULT '',
      header_url TEXT NOT NULL DEFAULT '',
      bio TEXT NOT NULL DEFAULT '',
      monetization_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      subscription_price_cents INTEGER NOT NULL DEFAULT 999 CHECK (subscription_price_cents >= 100 AND subscription_price_cents <= 50000),
      subscription_title TEXT NOT NULL DEFAULT 'Creator Supporter',
      subscription_benefits TEXT NOT NULL DEFAULT 'Unlock all subscriber-only videos, early releases, and creator perks.',
      tips_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      stripe_connect_account_id TEXT,
      stripe_connect_onboarded BOOLEAN NOT NULL DEFAULT FALSE,
      payout_email TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS join_monetization.creator_videos (
      id UUID PRIMARY KEY,
      creator_account_id TEXT NOT NULL REFERENCES join_monetization.creator_profiles(account_id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      access_tier TEXT NOT NULL CHECK (access_tier IN ('free', 'subscribers', 'ppv')),
      price_cents INTEGER NOT NULL DEFAULT 0 CHECK (price_cents >= 0 AND price_cents <= 100000),
      duration_sec INTEGER NOT NULL DEFAULT 0,
      mime_type TEXT NOT NULL,
      file_size_bytes BIGINT NOT NULL,
      storage_key TEXT NOT NULL,
      thumbnail_key TEXT,
      views_count INTEGER NOT NULL DEFAULT 0,
      published BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_join_videos_creator ON join_monetization.creator_videos (creator_account_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_join_videos_published ON join_monetization.creator_videos (published, access_tier, created_at DESC);

    CREATE TABLE IF NOT EXISTS join_monetization.creator_subscriptions (
      id UUID PRIMARY KEY,
      subscriber_account_id TEXT NOT NULL,
      creator_account_id TEXT NOT NULL REFERENCES join_monetization.creator_profiles(account_id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK (status IN ('active', 'canceled', 'past_due')),
      price_cents INTEGER NOT NULL,
      platform_fee_cents INTEGER NOT NULL DEFAULT 0,
      creator_net_cents INTEGER NOT NULL DEFAULT 0,
      stripe_subscription_id TEXT UNIQUE,
      stripe_customer_id TEXT,
      current_period_end TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_join_subs_pair ON join_monetization.creator_subscriptions (subscriber_account_id, creator_account_id, status);
    CREATE INDEX IF NOT EXISTS idx_join_subs_creator ON join_monetization.creator_subscriptions (creator_account_id, status);

    CREATE TABLE IF NOT EXISTS join_monetization.creator_purchases (
      id UUID PRIMARY KEY,
      buyer_account_id TEXT NOT NULL,
      video_id UUID NOT NULL REFERENCES join_monetization.creator_videos(id) ON DELETE CASCADE,
      creator_account_id TEXT NOT NULL REFERENCES join_monetization.creator_profiles(account_id) ON DELETE CASCADE,
      gross_cents INTEGER NOT NULL,
      platform_fee_cents INTEGER NOT NULL,
      creator_net_cents INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'usd',
      stripe_session_id TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'refunded')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_join_purchases_buyer ON join_monetization.creator_purchases (buyer_account_id, video_id, status);
    CREATE INDEX IF NOT EXISTS idx_join_purchases_creator ON join_monetization.creator_purchases (creator_account_id, status);

    CREATE TABLE IF NOT EXISTS join_monetization.creator_tips (
      id UUID PRIMARY KEY,
      sender_account_id TEXT NOT NULL,
      sender_username TEXT NOT NULL DEFAULT '',
      creator_account_id TEXT NOT NULL REFERENCES join_monetization.creator_profiles(account_id) ON DELETE CASCADE,
      amount_cents INTEGER NOT NULL CHECK (amount_cents >= 100 AND amount_cents <= 100000),
      platform_fee_cents INTEGER NOT NULL,
      creator_net_cents INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'usd',
      message TEXT NOT NULL DEFAULT '',
      stripe_session_id TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'refunded')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_join_tips_creator ON join_monetization.creator_tips (creator_account_id, status);

    CREATE TABLE IF NOT EXISTS join_monetization.creator_payouts (
      id UUID PRIMARY KEY,
      creator_account_id TEXT NOT NULL REFERENCES join_monetization.creator_profiles(account_id) ON DELETE CASCADE,
      amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
      currency TEXT NOT NULL DEFAULT 'usd',
      status TEXT NOT NULL CHECK (status IN ('requested', 'paid', 'failed')),
      stripe_transfer_id TEXT,
      note TEXT NOT NULL DEFAULT '',
      requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      processed_at TIMESTAMPTZ
    );

    CREATE TABLE IF NOT EXISTS join_monetization.stripe_webhook_events (
      event_id TEXT PRIMARY KEY,
      event_type TEXT NOT NULL,
      processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS join_monetization.creator_sessions (
      token_hash TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      username TEXT NOT NULL,
      display_name TEXT NOT NULL DEFAULT '',
      avatar_url TEXT NOT NULL DEFAULT '',
      header_url TEXT NOT NULL DEFAULT '',
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS join_monetization.subscription_ledger (
      id UUID PRIMARY KEY,
      stripe_invoice_id TEXT NOT NULL UNIQUE,
      creator_account_id TEXT NOT NULL,
      subscriber_account_id TEXT NOT NULL,
      gross_cents INTEGER NOT NULL,
      platform_fee_cents INTEGER NOT NULL,
      creator_net_cents INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'usd',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  // Additive X/OnlyFans creator studio columns (idempotent on existing deployments)
  await pool.query(`
    ALTER TABLE join_monetization.creator_profiles
      ADD COLUMN IF NOT EXISTS welcome_message TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS promo_discount_percent INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS promo_label TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS tip_menu_json TEXT NOT NULL DEFAULT '[]',
      ADD COLUMN IF NOT EXISTS monetization_terms_accepted_at TIMESTAMPTZ;

    ALTER TABLE join_monetization.creator_videos
      ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'published',
      ADD COLUMN IF NOT EXISTS publish_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS vault_folder TEXT NOT NULL DEFAULT 'General';

    ALTER TABLE join_monetization.creator_subscriptions
      ADD COLUMN IF NOT EXISTS fan_note TEXT NOT NULL DEFAULT '';
  `);
}

export function sanitizeFolder(input) {
  const clean = String(input || 'General').replace(/[<>]/g, '').trim().slice(0, 40);
  return clean || 'General';
}

export function sanitizeTipMenu(input) {
  let raw = input;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    try {
      raw = JSON.parse(trimmed);
    } catch {
      // Allow simple newline syntax: "Coffee: 5"
      raw = trimmed.split('\n').map((line) => {
        const parts = line.split(/[:|–-]/);
        if (parts.length < 2) return null;
        return { label: parts.slice(0, -1).join(' ').trim(), amount_usd: parts[parts.length - 1].replace(/[^0-9.]/g, '') };
      }).filter(Boolean);
    }
  }
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    if (!item || out.length >= 6) break;
    const label = String(item.label || '').replace(/[<>]/g, '').trim().slice(0, 40);
    const usd = Number.parseFloat(String(item.amount_usd ?? ''));
    if (!label || !Number.isFinite(usd) || usd < 1 || usd > 1000) continue;
    out.push({ label, amount_cents: Math.round(usd * 100) });
  }
  return out;
}

export function parseTipMenu(jsonStr) {
  try {
    const arr = JSON.parse(jsonStr || '[]');
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((x) => x && typeof x.label === 'string' && Number.isFinite(Number(x.amount_cents)) && Number(x.amount_cents) >= 100)
      .slice(0, 6)
      .map((x) => ({ label: x.label.slice(0, 40), amount_cents: Math.round(Number(x.amount_cents)) }));
  } catch {
    return [];
  }
}

export function isVideoPubliclyVisible(video, now = new Date()) {
  if (!video || !video.published) return false;
  const status = video.status || 'published';
  if (status === 'draft') return false;
  if (status === 'scheduled' && video.publish_at) {
    const dt = new Date(video.publish_at);
    if (Number.isFinite(dt.getTime()) && dt.getTime() > now.getTime()) return false;
  }
  return true;
}

export function computeEligibilityChecklist({ profile, earnings, videos = [], readiness }) {
  const publishedCount = videos.filter((v) => isVideoPubliclyVisible(v)).length;
  const bioComplete = Boolean(profile?.bio && profile.bio.trim().length >= 10);
  const termsAccepted = Boolean(profile?.monetization_terms_accepted_at);
  const stripeReady = Boolean(readiness?.stripeConfigured);
  const payoutConnected = Boolean(profile?.stripe_connect_onboarded);
  return [
    {
      key: 'account',
      label: 'Active JoIn creator account',
      detail: `@${profile?.username || 'creator'} verified via JoIn OAuth`,
      met: Boolean(profile?.account_id),
    },
    {
      key: 'profile',
      label: 'Complete storefront bio (10+ characters)',
      detail: bioComplete ? 'Bio configured on your public storefront' : 'Add a bio in Settings so fans know what you offer',
      met: bioComplete,
    },
    {
      key: 'terms',
      label: 'Accept Creator Monetization Terms',
      detail: termsAccepted ? `Accepted on ${new Date(profile.monetization_terms_accepted_at).toLocaleDateString('en-US')}` : 'Review & accept in Settings (90% creator share / 10% fee)',
      met: termsAccepted,
    },
    {
      key: 'content',
      label: 'Publish at least 1 original video',
      detail: `${publishedCount} published video${publishedCount === 1 ? '' : 's'} · ${earnings?.totalViews || 0} total views`,
      met: publishedCount >= 1,
    },
    {
      key: 'payouts',
      label: 'Connect payout account (Stripe Express)',
      detail: !stripeReady
        ? 'Awaiting server Stripe keys to enable live onboarding'
        : payoutConnected
          ? 'Stripe Express connected & ready for payouts'
          : 'Connect your bank account in Statements',
      met: stripeReady && payoutConnected,
    },
  ];
}

export function computeAnalyticsBreakdown(earnings, videos = [], ppvByVideo = {}) {
  const subGross = Number(earnings?.subGrossCents || 0);
  const ppvGross = Number(earnings?.ppvGrossCents || 0);
  const tipGross = Number(earnings?.tipGrossCents || 0);
  const totalGross = subGross + ppvGross + tipGross;
  const pct = (v) => (totalGross > 0 ? Math.round((v / totalGross) * 100) : 0);

  const publishedCount = videos.filter((v) => isVideoPubliclyVisible(v)).length;
  const draftCount = videos.filter((v) => (v.status || 'published') === 'draft' || !v.published).length;
  const scheduledCount = videos.filter((v) => (v.status || 'published') === 'scheduled' && v.publish_at && new Date(v.publish_at) > new Date()).length;

  const topVideos = videos
    .map((v) => {
      const stats = ppvByVideo[v.id] || { sales: 0, grossCents: 0 };
      return {
        ...v,
        ppv_sales: Number(stats.sales || 0),
        ppv_gross_cents: Number(stats.grossCents || 0),
      };
    })
    .sort((a, b) => (b.ppv_gross_cents - a.ppv_gross_cents) || (Number(b.views_count || 0) - Number(a.views_count || 0)))
    .slice(0, 10);

  return {
    totalGrossCents: totalGross,
    streams: [
      { key: 'subscriptions', label: 'Subscriptions', count: `${earnings?.activeSubscribers || 0} active`, grossCents: subGross, percent: pct(subGross) },
      { key: 'ppv', label: 'Pay-Per-View Videos', count: `${earnings?.ppvCount || 0} unlocks`, grossCents: ppvGross, percent: pct(ppvGross) },
      { key: 'tips', label: 'Fan Tips', count: `${earnings?.tipCount || 0} tips`, grossCents: tipGross, percent: pct(tipGross) },
    ],
    publishedCount,
    draftCount,
    scheduledCount,
    topVideos,
  };
}

export async function canViewVideo({ pool, video, viewerAccountId }) {
  if (!video) return { allowed: false, reason: 'not_found' };
  const isOwner = Boolean(viewerAccountId && viewerAccountId === video.creator_account_id);
  if (isOwner) return { allowed: true, reason: 'owner' };
  if (!isVideoPubliclyVisible(video)) return { allowed: false, reason: 'not_published' };
  if (video.access_tier === 'free') return { allowed: true, reason: 'free' };
  if (!viewerAccountId) return { allowed: false, reason: 'auth_required' };

  if (video.access_tier === 'subscribers') {
    const res = await pool.query(
      `SELECT 1 FROM join_monetization.creator_subscriptions
       WHERE subscriber_account_id = $1 AND creator_account_id = $2
         AND status = 'active'
         AND (current_period_end IS NULL OR current_period_end > NOW())
       LIMIT 1`,
      [viewerAccountId, video.creator_account_id],
    );
    return res.rowCount > 0 ? { allowed: true, reason: 'subscriber' } : { allowed: false, reason: 'subscription_required' };
  }

  if (video.access_tier === 'ppv') {
    const res = await pool.query(
      `SELECT 1 FROM join_monetization.creator_purchases
       WHERE buyer_account_id = $1 AND video_id = $2 AND status = 'paid'
       LIMIT 1`,
      [viewerAccountId, video.id],
    );
    if (res.rowCount > 0) return { allowed: true, reason: 'purchased' };
    return { allowed: false, reason: 'purchase_required' };
  }

  return { allowed: false, reason: 'restricted' };
}

export async function getCreatorEarningsSummary(pool, creatorAccountId) {
  const [subLedger, ppvRes, tipsRes, payoutRes, subCountRes, viewsRes, ppvVideoRes] = await Promise.all([
    pool.query(
      `SELECT COALESCE(SUM(gross_cents),0)::bigint AS gross, COALESCE(SUM(platform_fee_cents),0)::bigint AS fees, COALESCE(SUM(creator_net_cents),0)::bigint AS net
       FROM join_monetization.subscription_ledger WHERE creator_account_id = $1`,
      [creatorAccountId],
    ),
    pool.query(
      `SELECT COALESCE(SUM(gross_cents),0)::bigint AS gross, COALESCE(SUM(platform_fee_cents),0)::bigint AS fees, COALESCE(SUM(creator_net_cents),0)::bigint AS net, COUNT(*)::int AS count
       FROM join_monetization.creator_purchases WHERE creator_account_id = $1 AND status = 'paid'`,
      [creatorAccountId],
    ),
    pool.query(
      `SELECT COALESCE(SUM(amount_cents),0)::bigint AS gross, COALESCE(SUM(platform_fee_cents),0)::bigint AS fees, COALESCE(SUM(creator_net_cents),0)::bigint AS net, COUNT(*)::int AS count
       FROM join_monetization.creator_tips WHERE creator_account_id = $1 AND status = 'paid'`,
      [creatorAccountId],
    ),
    pool.query(
      `SELECT COALESCE(SUM(amount_cents),0)::bigint AS withdrawn
       FROM join_monetization.creator_payouts WHERE creator_account_id = $1 AND status IN ('requested', 'paid')`,
      [creatorAccountId],
    ),
    pool.query(
      `SELECT COUNT(*)::int AS active_subs, COALESCE(SUM(creator_net_cents),0)::bigint AS active_mrr_net
       FROM join_monetization.creator_subscriptions
       WHERE creator_account_id = $1 AND status = 'active' AND (current_period_end IS NULL OR current_period_end > NOW())`,
      [creatorAccountId],
    ),
    pool.query(
      `SELECT COALESCE(SUM(views_count),0)::bigint AS views, COUNT(*)::int AS videos
       FROM join_monetization.creator_videos WHERE creator_account_id = $1`,
      [creatorAccountId],
    ),
    pool.query(
      `SELECT video_id, COUNT(*)::int AS sales, COALESCE(SUM(gross_cents),0)::bigint AS gross_cents
       FROM join_monetization.creator_purchases
       WHERE creator_account_id = $1 AND status = 'paid'
       GROUP BY video_id`,
      [creatorAccountId],
    ),
  ]);

  const grossCents = Number(subLedger.rows[0].gross) + Number(ppvRes.rows[0].gross) + Number(tipsRes.rows[0].gross);
  const feeCents = Number(subLedger.rows[0].fees) + Number(ppvRes.rows[0].fees) + Number(tipsRes.rows[0].fees);
  const netCents = Number(subLedger.rows[0].net) + Number(ppvRes.rows[0].net) + Number(tipsRes.rows[0].net);
  const withdrawnCents = Number(payoutRes.rows[0].withdrawn);
  const availableCents = Math.max(0, netCents - withdrawnCents);

  const ppvByVideo = {};
  for (const r of ppvVideoRes.rows) {
    ppvByVideo[r.video_id] = { sales: Number(r.sales), grossCents: Number(r.gross_cents) };
  }

  return {
    grossCents,
    feeCents,
    netCents,
    withdrawnCents,
    availableCents,
    subGrossCents: Number(subLedger.rows[0].gross),
    ppvGrossCents: Number(ppvRes.rows[0].gross),
    ppvCount: Number(ppvRes.rows[0].count),
    tipGrossCents: Number(tipsRes.rows[0].gross),
    tipCount: Number(tipsRes.rows[0].count),
    activeSubscribers: Number(subCountRes.rows[0].active_subs),
    activeMrrNetCents: Number(subCountRes.rows[0].active_mrr_net),
    totalViews: Number(viewsRes.rows[0].views),
    videoCount: Number(viewsRes.rows[0].videos),
    ppvByVideo,
  };
}
