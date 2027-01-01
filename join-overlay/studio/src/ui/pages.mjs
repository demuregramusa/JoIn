import { esc } from './layout.mjs';
import { formatUsd } from '../config.mjs';

function renderVideoCard(v, { isOwner = false, showManage = false, canPlay = false } = {}) {
  const tierLabel = v.access_tier === 'free'
    ? 'Free'
    : v.access_tier === 'subscribers'
      ? 'Subscribers'
      : `PPV ${formatUsd(v.price_cents)}`;
  const locked = !canPlay && v.access_tier !== 'free';
  const thumbSrc = v.thumbnail_key
    ? `/api/creators/media/${encodeURIComponent(v.id)}/thumbnail`
    : '/default-header.png';

  let actions = '';
  if (canPlay) {
    actions += `<button type="button" class="btn btn-primary btn-sm" data-play-video="${esc(v.id)}" data-video-title="${esc(v.title)}">Play Video</button>`;
  } else if (v.access_tier === 'ppv') {
    actions += `<button type="button" class="btn btn-primary btn-sm" data-unlock-video="${esc(v.id)}">Unlock ${esc(formatUsd(v.price_cents))}</button>`;
  } else if (v.access_tier === 'subscribers') {
    actions += `<button type="button" class="btn btn-primary btn-sm" data-subscribe-username="${esc(v.username)}">Subscribe to Watch</button>`;
  }
  if (showManage && isOwner) {
    actions += `<button type="button" class="btn btn-danger btn-sm" data-delete-video="${esc(v.id)}">Delete</button>`;
  }

  return `
    <article class="video-card">
      <div class="video-thumb ${locked ? 'locked' : ''}">
        <img src="${esc(thumbSrc)}" alt="${esc(v.title)}" loading="lazy" />
        <span class="tier-pill ${esc(v.access_tier)}">${esc(tierLabel)}</span>
        ${locked ? `<div class="video-lock-overlay"><span>Locked · ${esc(tierLabel)}</span><small>${v.access_tier === 'subscribers' ? 'Member-only video' : 'One-time unlock'}</small></div>` : ''}
      </div>
      <div class="video-body">
        <h3 class="video-title">${esc(v.title)}</h3>
        <div class="video-meta">
          <a href="/creators/u/${encodeURIComponent(v.username)}">@${esc(v.username)}</a>
          <span>· ${Number(v.views_count || 0)} views</span>
        </div>
        ${v.description ? `<div style="font-size:12.5px;color:var(--text-muted);line-height:1.4;">${esc(v.description.slice(0, 110))}</div>` : ''}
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
      <h1>Videos</h1>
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
            <img src="/favicon.svg?v=3" alt="JoIn" style="width:72px;height:72px;border-radius:18px;" />
            <h3>No videos published yet</h3>
            <p>Upload free clips, subscriber-only exclusives, or pay-per-view videos in Creator Studio and keep 90% of your revenue.</p>
            <a class="btn btn-primary" href="/creators">${session ? 'Upload Your First Video' : 'Open Creator Studio'}</a>
          </div>
        `
        : `<div class="video-grid">${videos.map((v) => renderVideoCard(v, { canPlay: Boolean(v._canPlay), isOwner: session && session.account_id === v.creator_account_id })).join('')}</div>`}
    </div>
  `;
}

export function renderCreatorLoginPage({ cfg, readiness }) {
  return `
    <header class="col-header">
      <h1>Creator Studio</h1>
    </header>
    <div class="col-body">
      <div class="empty-state" style="padding-top:34px;">
        <img src="/favicon.svg?v=3" alt="${esc(cfg.brandTm)}" style="width:76px;height:76px;border-radius:20px;" />
        <h3>Monetize your videos &amp; audience on ${esc(cfg.brandTm)}</h3>
        <p>Launch monthly memberships, publish pay-per-view videos, accept fan tips, track real earnings, and withdraw directly to your bank via Stripe Connect — creators keep <strong>${esc(cfg.creatorSharePercent)}%</strong>.</p>
        ${readiness.oauthConfigured
          ? `<a class="btn btn-primary" href="/api/creators/auth/login?next=/creators">Sign in with your JoIn account</a>`
          : `<div class="banner banner-warn" style="text-align:left;max-width:480px;margin:0 auto;">OAuth sign-in is awaiting provisioning (${esc(readiness.missingOAuth.join(', '))}). Run the JoIn deploy bootstrap to finish linking Creator Studio.</div>`}
      </div>
      <div class="kpi-grid" style="margin-top:16px;">
        <div class="kpi-card">
          <div class="kpi-label">Monthly Subscriptions</div>
          <div class="kpi-val">${esc(cfg.creatorSharePercent)}%</div>
          <div class="kpi-sub">Paid directly to creators</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Pay-Per-View Video</div>
          <div class="kpi-val">$1 – $1,000</div>
          <div class="kpi-sub">Server-gated streaming</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Direct Fan Tips</div>
          <div class="kpi-val">Instant</div>
          <div class="kpi-sub">With optional messages</div>
        </div>
      </div>
    </div>
  `;
}

export function renderCreatorDashboard({ cfg, readiness, profile, earnings, videos, subscribers, ledger, payouts, activeTab = 'overview' }) {
  const tabs = [
    ['overview', 'Overview'],
    ['videos', 'Videos'],
    ['subscriptions', 'Subscriptions'],
    ['earnings', 'Tips & Earnings'],
    ['payouts', 'Payouts'],
    ['settings', 'Settings'],
  ];

  const stripeBanner = readiness.stripeConfigured
    ? `<div class="banner banner-ok"><div><strong>Stripe Live Payments Active</strong> — Subscriptions, pay-per-view video unlocks, and tips process live. You keep <strong>${esc(cfg.creatorSharePercent)}%</strong> (${esc(cfg.platformFeePercent)}% platform fee).</div></div>`
    : `<div class="banner banner-warn"><div><strong>Live Stripe Checkout Not Yet Configured</strong> — You can upload videos, manage your storefront, and configure pricing right now. Live charges &amp; payouts unlock automatically once <code>${esc(readiness.missingStripe.join(', '))}</code> are configured on the server. No payments are ever simulated.</div></div>`;

  return `
    <header class="col-header">
      <div class="col-header-row">
        <h1>Creator Studio</h1>
        <a class="btn btn-secondary btn-sm" href="/creators/u/${encodeURIComponent(profile.username)}">View My Storefront</a>
      </div>
      <div class="tabs" role="tablist">
        ${tabs.map(([id, label]) => `<button type="button" class="tab ${activeTab === id ? 'active' : ''}" data-tab-target="${esc(id)}">${esc(label)}</button>`).join('')}
      </div>
    </header>
    <div class="col-body">
      ${stripeBanner}

      <section data-tab-panel="overview" class="${activeTab === 'overview' ? '' : 'hidden'}">
        <div class="kpi-grid">
          <div class="kpi-card">
            <div class="kpi-label">Net Creator Earnings</div>
            <div class="kpi-val">${esc(formatUsd(earnings.netCents))}</div>
            <div class="kpi-sub">Gross ${esc(formatUsd(earnings.grossCents))} · ${esc(cfg.creatorSharePercent)}% share</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Available to Withdraw</div>
            <div class="kpi-val">${esc(formatUsd(earnings.availableCents))}</div>
            <div class="kpi-sub">Withdrawn ${esc(formatUsd(earnings.withdrawnCents))}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Active Subscribers</div>
            <div class="kpi-val">${earnings.activeSubscribers}</div>
            <div class="kpi-sub">Tier ${esc(formatUsd(profile.subscription_price_cents))}/mo</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Videos &amp; Views</div>
            <div class="kpi-val">${earnings.videoCount}</div>
            <div class="kpi-sub">${earnings.totalViews} total views</div>
          </div>
        </div>

        <div class="panel">
          <h2>Revenue Breakdown</h2>
          <p class="panel-sub">All figures come strictly from verified Postgres payment records linked to Stripe webhooks.</p>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Stream</th><th>Count</th><th>Gross</th></tr></thead>
              <tbody>
                <tr><td>Monthly Subscriptions</td><td>${earnings.activeSubscribers} active</td><td>${esc(formatUsd(earnings.subGrossCents))}</td></tr>
                <tr><td>Pay-Per-View Video Unlocks</td><td>${earnings.ppvCount} sales</td><td>${esc(formatUsd(earnings.ppvGrossCents))}</td></tr>
                <tr><td>Fan Tips</td><td>${earnings.tipCount} tips</td><td>${esc(formatUsd(earnings.tipGrossCents))}</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="panel">
          <h2>Your Public Monetization Link</h2>
          <p class="panel-sub">Share this URL in your JoIn bio and posts so followers can subscribe, unlock videos, or tip you.</p>
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
            <code style="padding:10px 14px;border-radius:10px;background:var(--bg-soft);font-size:13.5px;">${esc(cfg.baseUrl)}/creators/u/${esc(profile.username)}</code>
            <a class="btn btn-primary btn-sm" href="/creators/u/${encodeURIComponent(profile.username)}">Open Storefront</a>
          </div>
        </div>
      </section>

      <section data-tab-panel="videos" class="${activeTab === 'videos' ? '' : 'hidden'}">
        <div class="panel">
          <h2>Upload a Monetized Video</h2>
          <p class="panel-sub">Supports MP4, WebM, and MOV (up to 250 MB). Paid videos are stored privately outside the public web root and streamed only after server-side entitlement checks.</p>
          <form id="join-upload-video-form" enctype="multipart/form-data">
            <div class="form-grid">
              <div class="field field-full">
                <label for="video-title">Title</label>
                <input id="video-title" name="title" type="text" required maxlength="140" placeholder="Behind the scenes — Episode 1" />
              </div>
              <div class="field">
                <label for="video-access-tier">Access Tier</label>
                <select id="video-access-tier" name="access_tier">
                  <option value="free">Free (public preview / growth)</option>
                  <option value="subscribers">Subscribers Only (monthly tier)</option>
                  <option value="ppv">Pay-Per-View (one-time unlock)</option>
                </select>
              </div>
              <div class="field" id="video-price-wrap">
                <label for="video-price-usd">Unlock Price (USD)</label>
                <input id="video-price-usd" name="price_usd" type="number" step="0.01" min="1" max="1000" value="4.99" />
              </div>
              <div class="field">
                <label for="video-file">Video File (MP4 / WebM / MOV)</label>
                <input id="video-file" name="video" type="file" accept="video/mp4,video/webm,video/quicktime" required />
              </div>
              <div class="field">
                <label for="video-thumb">Cover Thumbnail (optional JPG/PNG/WebP)</label>
                <input id="video-thumb" name="thumbnail" type="file" accept="image/jpeg,image/png,image/webp" />
              </div>
              <div class="field field-full">
                <label for="video-desc">Description</label>
                <textarea id="video-desc" name="description" rows="2" maxlength="1000" placeholder="Tell viewers what they get in this video…"></textarea>
              </div>
            </div>
            <button type="submit" class="btn btn-primary">Publish Video</button>
          </form>
        </div>

        <h2 style="font-size:16px;margin:18px 0 12px;">Your Published Videos (${videos.length})</h2>
        ${videos.length === 0
          ? `<div class="empty-state"><p>You haven't uploaded any videos yet.</p></div>`
          : `<div class="video-grid">${videos.map((v) => renderVideoCard({ ...v, username: profile.username }, { isOwner: true, showManage: true, canPlay: true })).join('')}</div>`}
      </section>

      <section data-tab-panel="subscriptions" class="${activeTab === 'subscriptions' ? '' : 'hidden'}">
        <div class="panel">
          <h2>Active Subscribers (${subscribers.length})</h2>
          <p class="panel-sub">Subscribers automatically unlock every video marked "Subscribers Only".</p>
          ${subscribers.length === 0
            ? `<div class="empty-state" style="padding:24px;"><p>No active subscribers yet. Share your storefront link to start earning recurring monthly revenue.</p></div>`
            : `<div class="table-wrap"><table class="data-table"><thead><tr><th>Subscriber ID</th><th>Status</th><th>Price/mo</th><th>Renews / Ends</th></tr></thead><tbody>${subscribers.map((s) => `<tr><td>${esc(s.subscriber_account_id)}</td><td>${esc(s.status)}</td><td>${esc(formatUsd(s.price_cents))}</td><td>${s.current_period_end ? esc(new Date(s.current_period_end).toLocaleDateString('en-US')) : '—'}</td></tr>`).join('')}</tbody></table></div>`}
        </div>
      </section>

      <section data-tab-panel="earnings" class="${activeTab === 'earnings' ? '' : 'hidden'}">
        <div class="panel">
          <div class="col-header-row" style="margin-bottom:8px;">
            <h2 style="margin:0;">Tips &amp; Transaction Ledger</h2>
            <a class="btn btn-secondary btn-sm" href="/api/creators/earnings/export.csv">Export CSV</a>
          </div>
          <p class="panel-sub">Verified subscriptions, PPV video unlocks, and fan tips.</p>
          ${ledger.length === 0
            ? `<div class="empty-state" style="padding:24px;"><p>No paid transactions recorded yet.</p></div>`
            : `<div class="table-wrap"><table class="data-table"><thead><tr><th>Date</th><th>Type</th><th>From / Note</th><th>Gross</th><th>Fee</th><th>Your Net</th></tr></thead><tbody>${ledger.map((r) => `<tr><td>${esc(new Date(r.created_at).toLocaleDateString('en-US'))}</td><td>${esc(r.kind)}</td><td>${esc(r.detail || '—')}</td><td>${esc(formatUsd(r.gross_cents))}</td><td>${esc(formatUsd(r.platform_fee_cents))}</td><td><strong>${esc(formatUsd(r.creator_net_cents))}</strong></td></tr>`).join('')}</tbody></table></div>`}
        </div>
      </section>

      <section data-tab-panel="payouts" class="${activeTab === 'payouts' ? '' : 'hidden'}">
        <div class="panel">
          <h2>Stripe Connect Payouts</h2>
          <p class="panel-sub">Connect your bank account via Stripe Express for automated direct deposits of your ${esc(cfg.creatorSharePercent)}% net earnings.</p>
          <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:14px;">
            <span class="banner ${profile.stripe_connect_onboarded ? 'banner-ok' : 'banner-info'}" style="margin:0;padding:8px 14px;">
              ${profile.stripe_connect_onboarded ? 'Connected & Payouts Enabled' : profile.stripe_connect_account_id ? 'Onboarding In Progress' : 'Not Connected'}
            </span>
            <button type="button" class="btn btn-primary btn-sm" data-stripe-connect>${profile.stripe_connect_account_id ? 'Continue / Manage Stripe Express' : 'Connect Bank Account (Stripe)'}</button>
            <button type="button" class="btn btn-secondary btn-sm" data-request-payout ${earnings.availableCents <= 0 ? 'disabled' : ''}>Request Payout (${esc(formatUsd(earnings.availableCents))})</button>
          </div>
          ${payouts.length === 0
            ? `<div class="empty-state" style="padding:18px;"><p>No payout requests yet.</p></div>`
            : `<div class="table-wrap"><table class="data-table"><thead><tr><th>Date</th><th>Amount</th><th>Status</th><th>Transfer ID</th></tr></thead><tbody>${payouts.map((p) => `<tr><td>${esc(new Date(p.requested_at).toLocaleDateString('en-US'))}</td><td>${esc(formatUsd(p.amount_cents))}</td><td>${esc(p.status)}</td><td>${esc(p.stripe_transfer_id || 'pending')}</td></tr>`).join('')}</tbody></table></div>`}
        </div>
      </section>

      <section data-tab-panel="settings" class="${activeTab === 'settings' ? '' : 'hidden'}">
        <div class="panel">
          <h2>Membership &amp; Monetization Settings</h2>
          <p class="panel-sub">Configure your OnlyFans/X-style monthly subscription tier and tip preferences.</p>
          <form id="join-settings-form">
            <div class="form-grid">
              <div class="field">
                <label><input type="checkbox" name="monetization_enabled" ${profile.monetization_enabled ? 'checked' : ''} /> Enable Paid Subscriptions</label>
              </div>
              <div class="field">
                <label><input type="checkbox" name="tips_enabled" ${profile.tips_enabled ? 'checked' : ''} /> Enable Fan Tips</label>
              </div>
              <div class="field">
                <label for="sub-price">Monthly Subscription Price (USD)</label>
                <input id="sub-price" name="subscription_price_usd" type="number" step="0.01" min="1" max="500" value="${esc((profile.subscription_price_cents / 100).toFixed(2))}" />
              </div>
              <div class="field">
                <label for="sub-title">Tier Name</label>
                <input id="sub-title" name="subscription_title" type="text" maxlength="80" value="${esc(profile.subscription_title)}" />
              </div>
              <div class="field field-full">
                <label for="sub-benefits">Subscriber Benefits</label>
                <textarea id="sub-benefits" name="subscription_benefits" rows="2" maxlength="500">${esc(profile.subscription_benefits)}</textarea>
              </div>
              <div class="field field-full">
                <label for="creator-bio">Creator Storefront Bio</label>
                <textarea id="creator-bio" name="bio" rows="3" maxlength="600">${esc(profile.bio)}</textarea>
              </div>
            </div>
            <button type="submit" class="btn btn-primary">Save Settings</button>
          </form>
        </div>
      </section>
    </div>
  `;
}

export function renderStorefrontPage({ creator, videos, session, isSubscribed, subscriberCount, readiness, notice }) {
  const banner = notice === 'subscribed'
    ? `<div class="banner banner-ok">Welcome! Your subscription is processing via Stripe and unlocks automatically as soon as payment confirms.</div>`
    : notice === 'tipped'
      ? `<div class="banner banner-ok">Thank you for supporting @${esc(creator.username)}!</div>`
      : notice === 'unlocked'
        ? `<div class="banner banner-ok">Purchase complete! Refresh in a moment if your video is finalizing unlock via Stripe webhook.</div>`
        : notice === 'canceled'
          ? `<div class="banner banner-info">Checkout was canceled. No charge was made.</div>`
          : '';

  const isOwner = session && session.account_id === creator.account_id;

  return `
    <div class="creator-hero">
      <img class="creator-banner" src="${esc(creator.header_url || '/default-header.png')}" alt="${esc(creator.username)} banner" />
      <div class="creator-head">
        <img class="creator-avatar" src="${esc(creator.avatar_url || '/default-avatar.png')}" alt="${esc(creator.username)}" />
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <a class="btn btn-ghost btn-sm" href="/@${encodeURIComponent(creator.username)}">Profile Feed</a>
          ${creator.tips_enabled ? `<button type="button" class="btn btn-secondary btn-sm" data-open-tip>Send Tip</button>` : ''}
          ${isOwner
            ? `<a class="btn btn-primary btn-sm" href="/creators">Manage Studio</a>`
            : isSubscribed
              ? `<span class="btn btn-secondary btn-sm" style="cursor:default;">Subscribed</span>`
              : creator.monetization_enabled
                ? `<button type="button" class="btn btn-primary btn-sm" data-subscribe-username="${esc(creator.username)}">Subscribe ${esc(formatUsd(creator.subscription_price_cents))}/mo</button>`
                : ''}
        </div>
      </div>
      <div class="creator-info">
        <h1>${esc(creator.display_name || creator.username)}</h1>
        <div class="creator-handle">@${esc(creator.username)}</div>
        ${creator.bio ? `<p style="margin:6px 0;font-size:14px;line-height:1.5;">${esc(creator.bio)}</p>` : ''}
        <div class="creator-stats">
          <span><strong>${videos.length}</strong> videos</span>
          <span><strong>${subscriberCount}</strong> subscribers</span>
          ${creator.monetization_enabled ? `<span><strong>${esc(creator.subscription_title)}</strong> · ${esc(formatUsd(creator.subscription_price_cents))}/mo</span>` : ''}
        </div>
      </div>
    </div>

    <div class="col-body">
      ${banner}
      ${!readiness.stripeConfigured && (creator.monetization_enabled || videos.some((v) => v.access_tier !== 'free'))
        ? `<div class="banner banner-warn">Live checkout is awaiting Stripe activation on this server. Free videos play immediately.</div>`
        : ''}
      ${creator.monetization_enabled
        ? `<div class="panel" style="display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;">
            <div>
              <h2>${esc(creator.subscription_title)} — ${esc(formatUsd(creator.subscription_price_cents))}/month</h2>
              <p class="panel-sub" style="margin:0;">${esc(creator.subscription_benefits)}</p>
            </div>
            ${!isSubscribed && !isOwner ? `<button type="button" class="btn btn-primary" data-subscribe-username="${esc(creator.username)}">Subscribe Now</button>` : ''}
          </div>`
        : ''}
      <h2 style="font-size:16px;margin:8px 0 14px;">Videos (${videos.length})</h2>
      ${videos.length === 0
        ? `<div class="empty-state"><p>@${esc(creator.username)} hasn't published videos yet.</p></div>`
        : `<div class="video-grid">${videos.map((v) => renderVideoCard({ ...v, username: creator.username }, { canPlay: Boolean(v._canPlay), isOwner })).join('')}</div>`}
    </div>

    <dialog id="join-tip-modal" class="modal" aria-label="Send a tip" style="max-width:440px;">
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
      <h1>Terms, Copyright &amp; Legal</h1>
    </header>
    <div class="col-body" style="line-height:1.65;font-size:14.5px;">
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
