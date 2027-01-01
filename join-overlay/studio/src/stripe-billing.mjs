import crypto from 'node:crypto';
import Stripe from 'stripe';
import { CapabilityUnavailableError, computeSplit, getReadiness } from './config.mjs';

export function getStripeClient(cfg) {
  const r = getReadiness(cfg);
  if (!r.stripeConfigured) {
    throw new CapabilityUnavailableError('Stripe Live Billing', r.missingStripe);
  }
  return new Stripe(cfg.stripeSecretKey);
}

export function getStripeConnectClient(cfg) {
  if (!cfg.stripeSecretKey) {
    throw new CapabilityUnavailableError('Stripe Connect Payouts', ['STRIPE_SECRET_KEY']);
  }
  return new Stripe(cfg.stripeSecretKey);
}

export async function ensureConnectExpressAccount({ cfg, pool, profile }) {
  const stripe = getStripeConnectClient(cfg);
  let accountId = profile.stripe_connect_account_id;
  if (!accountId) {
    const acct = await stripe.accounts.create({
      type: 'express',
      metadata: {
        join_account_id: profile.account_id,
        join_username: profile.username,
      },
      capabilities: {
        transfers: { requested: true },
        card_payments: { requested: true },
      },
    });
    accountId = acct.id;
    await pool.query(
      `UPDATE join_monetization.creator_profiles SET stripe_connect_account_id = $1, updated_at = NOW() WHERE account_id = $2`,
      [accountId, profile.account_id],
    );
  }
  const link = await stripe.accountLinks.create({
    account: accountId,
    refresh_url: `${cfg.baseUrl}/creators?tab=payouts&connect=refresh`,
    return_url: `${cfg.baseUrl}/creators?tab=payouts&connect=return`,
    type: 'account_onboarding',
  });
  return { accountId, url: link.url };
}

export async function createSubscriptionCheckout({ cfg, creator, subscriber }) {
  const stripe = getStripeClient(cfg);
  const split = computeSplit(creator.subscription_price_cents, cfg.platformFeeBps);
  const params = {
    mode: 'subscription',
    line_items: [
      {
        price_data: {
          currency: 'usd',
          unit_amount: split.grossCents,
          recurring: { interval: 'month' },
          product_data: {
            name: `${creator.display_name || creator.username} — ${creator.subscription_title || 'Creator Supporter'}`,
            description: `Monthly membership on JoIn™ by Demure Platforms Inc. (${cfg.creatorSharePercent}% goes to creator)`,
          },
        },
        quantity: 1,
      },
    ],
    success_url: `${cfg.baseUrl}/creators/u/${encodeURIComponent(creator.username)}?checkout=subscribed`,
    cancel_url: `${cfg.baseUrl}/creators/u/${encodeURIComponent(creator.username)}?checkout=canceled`,
    metadata: {
      kind: 'join_subscription',
      creator_account_id: creator.account_id,
      creator_username: creator.username,
      subscriber_account_id: subscriber.account_id,
      subscriber_username: subscriber.username,
      gross_cents: String(split.grossCents),
      platform_fee_cents: String(split.platformFeeCents),
      creator_net_cents: String(split.creatorNetCents),
    },
    subscription_data: {
      metadata: {
        kind: 'join_subscription',
        creator_account_id: creator.account_id,
        subscriber_account_id: subscriber.account_id,
        gross_cents: String(split.grossCents),
        platform_fee_cents: String(split.platformFeeCents),
        creator_net_cents: String(split.creatorNetCents),
      },
    },
  };
  if (creator.stripe_connect_account_id && creator.stripe_connect_onboarded) {
    params.subscription_data.application_fee_percent = cfg.platformFeePercent;
    params.subscription_data.transfer_data = { destination: creator.stripe_connect_account_id };
  }
  return stripe.checkout.sessions.create(params);
}

export async function createPpvCheckout({ cfg, video, creator, buyer }) {
  const stripe = getStripeClient(cfg);
  const split = computeSplit(video.price_cents, cfg.platformFeeBps);
  const params = {
    mode: 'payment',
    line_items: [
      {
        price_data: {
          currency: 'usd',
          unit_amount: split.grossCents,
          product_data: {
            name: `Unlock video: ${video.title}`,
            description: `Pay-per-view video by @${creator.username} on JoIn™`,
          },
        },
        quantity: 1,
      },
    ],
    success_url: `${cfg.baseUrl}/creators/u/${encodeURIComponent(creator.username)}?unlocked=${encodeURIComponent(video.id)}`,
    cancel_url: `${cfg.baseUrl}/creators/u/${encodeURIComponent(creator.username)}?checkout=canceled`,
    metadata: {
      kind: 'join_ppv',
      video_id: video.id,
      creator_account_id: creator.account_id,
      buyer_account_id: buyer.account_id,
      gross_cents: String(split.grossCents),
      platform_fee_cents: String(split.platformFeeCents),
      creator_net_cents: String(split.creatorNetCents),
    },
  };
  if (creator.stripe_connect_account_id && creator.stripe_connect_onboarded) {
    params.payment_intent_data = {
      application_fee_amount: split.platformFeeCents,
      transfer_data: { destination: creator.stripe_connect_account_id },
    };
  }
  return stripe.checkout.sessions.create(params);
}

export async function createTipCheckout({ cfg, creator, sender, amountCents, message }) {
  const stripe = getStripeClient(cfg);
  const split = computeSplit(amountCents, cfg.platformFeeBps);
  const cleanMsg = String(message || '').slice(0, 280);
  const params = {
    mode: 'payment',
    line_items: [
      {
        price_data: {
          currency: 'usd',
          unit_amount: split.grossCents,
          product_data: {
            name: `Tip @${creator.username}`,
            description: `Creator tip on JoIn™ (${cfg.creatorSharePercent}% creator share)`,
          },
        },
        quantity: 1,
      },
    ],
    success_url: `${cfg.baseUrl}/creators/u/${encodeURIComponent(creator.username)}?checkout=tipped`,
    cancel_url: `${cfg.baseUrl}/creators/u/${encodeURIComponent(creator.username)}?checkout=canceled`,
    metadata: {
      kind: 'join_tip',
      creator_account_id: creator.account_id,
      sender_account_id: sender.account_id,
      sender_username: sender.username,
      message: cleanMsg,
      gross_cents: String(split.grossCents),
      platform_fee_cents: String(split.platformFeeCents),
      creator_net_cents: String(split.creatorNetCents),
    },
  };
  if (creator.stripe_connect_account_id && creator.stripe_connect_onboarded) {
    params.payment_intent_data = {
      application_fee_amount: split.platformFeeCents,
      transfer_data: { destination: creator.stripe_connect_account_id },
    };
  }
  return stripe.checkout.sessions.create(params);
}

export async function processStripeWebhookEvent({ cfg, pool, event }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const seen = await client.query(
      `INSERT INTO join_monetization.stripe_webhook_events (event_id, event_type)
       VALUES ($1, $2) ON CONFLICT (event_id) DO NOTHING RETURNING event_id`,
      [event.id, event.type],
    );
    if (seen.rowCount === 0) {
      await client.query('COMMIT');
      return { duplicate: true };
    }

    const obj = event.data?.object || {};
    const meta = obj.metadata || {};

    if (event.type === 'checkout.session.completed' && obj.payment_status === 'paid') {
      const gross = Number.parseInt(meta.gross_cents || String(obj.amount_total || 0), 10);
      const split = computeSplit(gross, cfg.platformFeeBps);

      if (meta.kind === 'join_ppv' && meta.video_id && meta.buyer_account_id) {
        await client.query(
          `INSERT INTO join_monetization.creator_purchases (id, buyer_account_id, video_id, creator_account_id, gross_cents, platform_fee_cents, creator_net_cents, stripe_session_id, status)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'paid')
           ON CONFLICT (stripe_session_id) DO UPDATE SET status = 'paid'`,
          [crypto.randomUUID(), meta.buyer_account_id, meta.video_id, meta.creator_account_id, split.grossCents, split.platformFeeCents, split.creatorNetCents, obj.id],
        );
      } else if (meta.kind === 'join_tip' && meta.creator_account_id) {
        await client.query(
          `INSERT INTO join_monetization.creator_tips (id, sender_account_id, sender_username, creator_account_id, amount_cents, platform_fee_cents, creator_net_cents, message, stripe_session_id, status)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'paid')
           ON CONFLICT (stripe_session_id) DO UPDATE SET status = 'paid'`,
          [crypto.randomUUID(), meta.sender_account_id || 'anonymous', meta.sender_username || '', meta.creator_account_id, split.grossCents, split.platformFeeCents, split.creatorNetCents, meta.message || '', obj.id],
        );
      } else if (meta.kind === 'join_subscription' && obj.subscription) {
        const periodEnd = new Date(Date.now() + 32 * 24 * 60 * 60 * 1000);
        await client.query(
          `INSERT INTO join_monetization.creator_subscriptions (id, subscriber_account_id, creator_account_id, status, price_cents, platform_fee_cents, creator_net_cents, stripe_subscription_id, stripe_customer_id, current_period_end)
           VALUES ($1,$2,$3,'active',$4,$5,$6,$7,$8,$9)
           ON CONFLICT (stripe_subscription_id) DO UPDATE SET status = 'active', current_period_end = EXCLUDED.current_period_end, updated_at = NOW()`,
          [crypto.randomUUID(), meta.subscriber_account_id, meta.creator_account_id, split.grossCents, split.platformFeeCents, split.creatorNetCents, String(obj.subscription), String(obj.customer || ''), periodEnd],
        );
      }
    } else if (event.type === 'invoice.paid' && obj.subscription) {
      const subRes = await client.query(
        `SELECT creator_account_id, subscriber_account_id, price_cents FROM join_monetization.creator_subscriptions WHERE stripe_subscription_id = $1 LIMIT 1`,
        [String(obj.subscription)],
      );
      if (subRes.rowCount > 0) {
        const sub = subRes.rows[0];
        const gross = Number(obj.amount_paid || sub.price_cents || 0);
        const split = computeSplit(gross, cfg.platformFeeBps);
        await client.query(
          `INSERT INTO join_monetization.subscription_ledger (id, stripe_invoice_id, creator_account_id, subscriber_account_id, gross_cents, platform_fee_cents, creator_net_cents)
           VALUES ($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT (stripe_invoice_id) DO NOTHING`,
          [crypto.randomUUID(), obj.id, sub.creator_account_id, sub.subscriber_account_id, split.grossCents, split.platformFeeCents, split.creatorNetCents],
        );
        const periodEnd = obj.lines?.data?.[0]?.period?.end
          ? new Date(obj.lines.data[0].period.end * 1000)
          : new Date(Date.now() + 32 * 24 * 60 * 60 * 1000);
        await client.query(
          `UPDATE join_monetization.creator_subscriptions SET status = 'active', current_period_end = $1, updated_at = NOW() WHERE stripe_subscription_id = $2`,
          [periodEnd, String(obj.subscription)],
        );
      }
    } else if (event.type === 'customer.subscription.deleted' && obj.id) {
      await client.query(
        `UPDATE join_monetization.creator_subscriptions SET status = 'canceled', updated_at = NOW() WHERE stripe_subscription_id = $1`,
        [String(obj.id)],
      );
    } else if (event.type === 'account.updated' && obj.id) {
      const onboarded = Boolean(obj.charges_enabled && obj.payouts_enabled);
      await client.query(
        `UPDATE join_monetization.creator_profiles SET stripe_connect_onboarded = $1, updated_at = NOW() WHERE stripe_connect_account_id = $2`,
        [onboarded, String(obj.id)],
      );
    }

    await client.query('COMMIT');
    return { duplicate: false, processed: event.type };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
