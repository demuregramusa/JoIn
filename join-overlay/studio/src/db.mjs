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

/**
 * Isolated Postgres schema `join_monetization` inside join-mastodon-db.
 * Never alters any Mastodon `public` schema table.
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
}

export async function canViewVideo({ pool, video, viewerAccountId }) {
  if (!video) return { allowed: false, reason: 'not_found' };
  if (video.access_tier === 'free') return { allowed: true, reason: 'free' };
  if (!viewerAccountId) return { allowed: false, reason: 'auth_required' };
  if (viewerAccountId === video.creator_account_id) return { allowed: true, reason: 'owner' };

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
  const [subLedger, ppvRes, tipsRes, payoutRes, subCountRes, viewsRes] = await Promise.all([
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
      `SELECT COUNT(*)::int AS active_subs
       FROM join_monetization.creator_subscriptions
       WHERE creator_account_id = $1 AND status = 'active' AND (current_period_end IS NULL OR current_period_end > NOW())`,
      [creatorAccountId],
    ),
    pool.query(
      `SELECT COALESCE(SUM(views_count),0)::bigint AS views, COUNT(*)::int AS videos
       FROM join_monetization.creator_videos WHERE creator_account_id = $1`,
      [creatorAccountId],
    ),
  ]);

  const grossCents = Number(subLedger.rows[0].gross) + Number(ppvRes.rows[0].gross) + Number(tipsRes.rows[0].gross);
  const feeCents = Number(subLedger.rows[0].fees) + Number(ppvRes.rows[0].fees) + Number(tipsRes.rows[0].fees);
  const netCents = Number(subLedger.rows[0].net) + Number(ppvRes.rows[0].net) + Number(tipsRes.rows[0].net);
  const withdrawnCents = Number(payoutRes.rows[0].withdrawn);
  const availableCents = Math.max(0, netCents - withdrawnCents);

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
    totalViews: Number(viewsRes.rows[0].views),
    videoCount: Number(viewsRes.rows[0].videos),
  };
}
