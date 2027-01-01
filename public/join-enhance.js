/* JoIn™ — White-label polish & native Creator Studio / Videos navigation
 * © 2027 Demure Platforms Inc. All rights reserved.
 * Loaded externally (same-origin) to strictly preserve CSP.
 */
(() => {
  'use strict';

  const COPYRIGHT_LINE = '© 2027 Demure Platforms Inc.';
  const SITE_NAME = 'JoIn';
  const SITE_TM = 'JoIn™';

  function ensureFavicon() {
    const head = document.head;
    if (!head) return;
    if (!head.querySelector('link[rel="icon"][href="/favicon.svg"]')) {
      const svg = document.createElement('link');
      svg.rel = 'icon';
      svg.type = 'image/svg+xml';
      svg.href = '/favicon.svg?v=3';
      head.appendChild(svg);
    }
    // Replace any Mastodon document title references
    if (/mastodon/i.test(document.title)) {
      document.title = document.title.replace(/mastodon/gi, SITE_NAME);
    }
  }

  function scrubTextNodes() {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const updates = [];
    let node;
    while ((node = walker.nextNode())) {
      const val = node.nodeValue;
      if (!val) continue;
      if (node.parentElement && node.parentElement.closest('script, style, textarea, input, code, pre')) continue;
      if (/mastodon/i.test(val)) {
        const next = val
          .replace(/powered\s+by\s+Mastodon/gi, 'by Demure Platforms Inc.')
          .replace(/Mastodon\s+v?\d+\.\d+\.\d+/gi, `${SITE_TM} · ${COPYRIGHT_LINE}`)
          .replace(/\bMastodon\b:/g, `${SITE_TM}:`)
          .replace(/\bMastodon\b/g, SITE_NAME);
        if (next !== val) updates.push([node, next]);
      }
    }
    for (const [n, next] of updates) n.nodeValue = next;

    // Update powered-by links pointing to joinmastodon.org
    document.querySelectorAll('a[href*="joinmastodon.org"]').forEach((a) => {
      const href = a.getAttribute('href') || '';
      if (href.includes('/apps')) {
        a.setAttribute('href', '/creators');
        if (/apps/i.test(a.textContent || '')) a.textContent = 'Creators';
      } else if (href.includes('help.')) {
        a.setAttribute('href', '/about');
      } else if (href.includes('community.')) {
        a.setAttribute('href', '/legal');
        if (/feedback/i.test(a.textContent || '')) a.textContent = 'Legal';
      } else {
        a.setAttribute('href', '/legal');
      }
      a.removeAttribute('target');
    });

    // Replace inline elephant wordmark SVGs on auth screens (/auth/sign_in, /auth/sign_up)
    document.querySelectorAll('svg.logo--wordmark').forEach((svg) => {
      if (svg.dataset.joinReplaced) return;
      svg.dataset.joinReplaced = '1';
      const img = document.createElement('img');
      img.src = '/logo-symbol-wordmark.svg?v=3';
      img.alt = SITE_TM;
      img.style.height = '44px';
      img.style.width = 'auto';
      img.style.display = 'block';
      img.style.margin = '0 auto';
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
        img.src = '/logo-symbol-wordmark-dark.svg?v=3';
      }
      svg.replaceWith(img);
    });

    // Remove Mastodon elephant SVG next to "powered by" in sidebar brand lockup
    document.querySelectorAll('a[href="/legal"] svg, .navigation-panel svg').forEach((svg) => {
      const txt = svg.parentElement?.textContent || '';
      if (svg.getAttribute('aria-label') === 'Mastodon' || /by Demure Platforms Inc\./i.test(txt)) {
        if (svg.closest('.join-nav-link')) return;
        const vb = svg.getAttribute('viewBox') || '';
        if (vb.includes('61 65') || vb.includes('79 75') || svg.classList.contains('logo--icon')) {
          svg.style.display = 'none';
        }
      }
    });

    // Ensure img[alt="Mastodon"] updated to JoIn
    document.querySelectorAll('img[alt="Mastodon"], img[alt*="mastodon" i]').forEach((img) => {
      img.setAttribute('alt', SITE_NAME);
      if ((img.getAttribute('src') || '').includes('logo')) {
        img.setAttribute('src', '/favicon.svg?v=3');
      }
    });

    // Replace footer heading "Mastodon v5.0.4" cleanly
    document.querySelectorAll('footer h2, section h2').forEach((h2) => {
      const txt = (h2.textContent || '').trim();
      if (/^Mastodon\b/i.test(txt) || /^JoIn™\s*·\s*©/.test(txt)) {
        h2.textContent = `${SITE_TM}`;
        const sec = h2.closest('section');
        if (sec && !sec.dataset.joinFooterClean) {
          sec.dataset.joinFooterClean = '1';
          const ul = sec.querySelector('ul');
          if (ul) {
            ul.innerHTML = [
              '<li><a href="/videos">Videos</a></li>',
              '<li><a href="/creators">Creator Studio</a></li>',
              '<li><a href="/legal">Terms &amp; Legal</a></li>',
              '<li><a href="https://github.com/demuregramusa/JoIn" target="_blank" rel="noopener">Source</a></li>',
            ].join('');
          }
          const cp = document.createElement('div');
          cp.className = 'join-footer-legal';
          cp.textContent = `${COPYRIGHT_LINE}. All rights reserved.`;
          sec.appendChild(cp);
        }
      }
    });
  }

  function injectCreatorNav() {
    if (document.getElementById('join-creator-nav')) return;
    // Locate Public Feeds link in the left sidebar (desktop)
    const feedsLink = Array.from(document.querySelectorAll('a[href="/public"], a[href="/explore"], a[href="/about"]'))
      .find((a) => a.closest('nav, aside, [class*="navigation"]'));
    if (!feedsLink) return;
    const container = feedsLink.closest('div, nav, ul') || feedsLink.parentElement;
    if (!container || !container.parentElement) return;

    const section = document.createElement('div');
    section.id = 'join-creator-nav';
    section.className = 'join-nav-section';
    section.innerHTML = `
      <a class="join-nav-link" href="/videos">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="2.5" y="4.5" width="19" height="15" rx="3.5"></rect>
          <path d="M10 9.2l5.2 2.8L10 14.8z" fill="currentColor" stroke="none"></path>
        </svg>
        <span>Videos</span>
      </a>
      <a class="join-nav-link" href="/creators">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 2.5l2.6 5.3 5.9.9-4.3 4.1 1 5.9L12 16l-5.2 2.7 1-5.9-4.3-4.1 5.9-.9z"></path>
        </svg>
        <span>Creator Studio</span>
        <span class="join-nav-badge">Earn</span>
      </a>
    `;
    // Insert right after the nav item's block
    const targetParent = container.tagName === 'UL' ? container.parentElement : container;
    if (targetParent) {
      targetParent.insertAdjacentElement('afterend', section);
    }
  }

  function injectMobileBar() {
    if (document.getElementById('join-mobile-bar')) return;
    const bar = document.createElement('div');
    bar.id = 'join-mobile-bar';
    bar.className = 'join-mobile-bar';
    bar.innerHTML = `
      <a class="join-mobile-chip" href="/videos">Videos</a>
      <a class="join-mobile-chip" href="/creators" style="background:#6364ff;">Creators</a>
    `;
    document.body.appendChild(bar);
  }

  function injectProfileSubscribeBtn() {
    const m = window.location.pathname.match(/^\/@([A-Za-z0-9_.-]+)\/?$/);
    if (!m) return;
    const username = m[1];
    if (document.getElementById('join-profile-monetize-btn')) return;
    const actionBar = document.querySelector('.account__header__tabs__buttons, [class*="account_header"] [class*="buttons"], [class*="actions"]');
    if (!actionBar) return;
    const link = document.createElement('a');
    link.id = 'join-profile-monetize-btn';
    link.className = 'join-profile-monetize-btn';
    link.href = `/creators/u/${encodeURIComponent(username)}`;
    link.textContent = 'Subscribe & Videos';
    actionBar.appendChild(link);
  }

  let timer = null;
  function run() {
    ensureFavicon();
    scrubTextNodes();
    injectCreatorNav();
    injectMobileBar();
    injectProfileSubscribeBtn();
  }

  function schedule() {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      run();
    }, 120);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', run);
  } else {
    run();
  }
  const obs = new MutationObserver(schedule);
  obs.observe(document.documentElement, { childList: true, subtree: true });
})();
