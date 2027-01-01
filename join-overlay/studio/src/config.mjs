/**
 * Single source of truth for JoIn™ Creator Studio configuration & capability readiness.
 * Never fabricates live payments: missing Stripe secrets report honest unavailable state.
 */

export function getConfig(env = process.env) {
  const domain = (env.LOCAL_DOMAIN || 'join.demuregram.org').trim();
  const baseUrl = (env.STUDIO_BASE_URL || `https://${domain}`).replace(/\/+$/, '');
  const internalApiUrl = (env.MASTODON_INTERNAL_URL || 'http://web:3000').replace(/\/+$/, '');
  const feeBpsRaw = Number.parseInt(env.JOIN_PLATFORM_FEE_BPS || '1000', 10);
  const platformFeeBps = Number.isFinite(feeBpsRaw) && feeBpsRaw >= 0 && feeBpsRaw <= 5000 ? feeBpsRaw : 1000;
  const maxUploadMb = Number.parseInt(env.MAX_VIDEO_UPLOAD_MB || '250', 10);

  return {
    port: Number.parseInt(env.PORT || '3032', 10),
    domain,
    baseUrl,
    internalApiUrl,
    mediaDir: env.MEDIA_DIR || '/data/creator-media',
    maxUploadBytes: (Number.isFinite(maxUploadMb) && maxUploadMb > 0 ? maxUploadMb : 250) * 1024 * 1024,
    platformFeeBps,
    creatorSharePercent: Number(((10000 - platformFeeBps) / 100).toFixed(2)),
    platformFeePercent: Number((platformFeeBps / 100).toFixed(2)),
    oauthClientId: (env.JOIN_OAUTH_CLIENT_ID || '').trim(),
    oauthClientSecret: (env.JOIN_OAUTH_CLIENT_SECRET || '').trim(),
    sessionSecret: (env.STUDIO_SESSION_SECRET || '').trim(),
    db: {
      host: env.DB_HOST || 'db',
      port: Number.parseInt(env.DB_PORT || '5432', 10),
      database: env.DB_NAME || 'mastodon_production',
      user: env.DB_USER || 'mastodon',
      password: env.DB_PASS || '',
    },
    stripeSecretKey: (env.STRIPE_SECRET_KEY || '').trim(),
    stripeWebhookSecret: (env.STRIPE_WEBHOOK_SECRET || '').trim(),
    stripePublishableKey: (env.STRIPE_PUBLISHABLE_KEY || '').trim(),
    copyrightLine: '© 2027 Demure Platforms Inc.',
    companyName: 'Demure Platforms Inc.',
    brandName: 'JoIn',
    brandTm: 'JoIn™',
  };
}

export function getReadiness(cfg) {
  const missingStripe = [];
  if (!cfg.stripeSecretKey) missingStripe.push('STRIPE_SECRET_KEY');
  if (!cfg.stripeWebhookSecret) missingStripe.push('STRIPE_WEBHOOK_SECRET');

  const missingOAuth = [];
  if (!cfg.oauthClientId) missingOAuth.push('JOIN_OAUTH_CLIENT_ID');
  if (!cfg.oauthClientSecret) missingOAuth.push('JOIN_OAUTH_CLIENT_SECRET');

  return {
    oauthConfigured: missingOAuth.length === 0,
    missingOAuth,
    stripeConfigured: missingStripe.length === 0,
    missingStripe,
    stripeConnectReady: Boolean(cfg.stripeSecretKey),
    paymentsMode: missingStripe.length === 0 ? 'live' : 'unconfigured',
  };
}

export function computeSplit(grossCents, platformFeeBps = 1000) {
  const gross = Math.max(0, Math.round(Number(grossCents) || 0));
  const feeBps = Math.min(5000, Math.max(0, Math.round(Number(platformFeeBps) || 0)));
  const platformFeeCents = Math.floor((gross * feeBps) / 10000);
  const creatorNetCents = gross - platformFeeCents;
  return { grossCents: gross, platformFeeCents, creatorNetCents };
}

export function formatUsd(cents) {
  const n = (Number(cents) || 0) / 100;
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n);
}

export class CapabilityUnavailableError extends Error {
  constructor(capability, missingVars) {
    super(`${capability} is not configured on this server. Missing: ${missingVars.join(', ')}`);
    this.name = 'CapabilityUnavailableError';
    this.status = 503;
    this.missingVars = missingVars;
  }
}
