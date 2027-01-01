/* JoIn™ — White-label polish & X-style Creator Studio / Videos navigation
 * © 2027 Demure Platforms Inc. All rights reserved.
 * Loaded externally (same-origin) to strictly preserve CSP (zero inline styles).
 *
 * Placement mirrors X (Twitter) Creator Studio & navigation IA:
 *  - Expanded desktop left rail: Videos & Creator Studio sit as crisp single rows
 *    strictly ABOVE the primary "New Post" button (never overlapping or crowding it).
 *  - Collapsed desktop rail (64px): compact centered icon-only buttons strictly ABOVE
 *    the "New Post" compose button (labels & Earn badge hidden so nothing overflows).
 *  - Mobile (<= 760px): NO floating pills over the compose FAB. Videos is placed
 *    inside the bottom tab bar (when signed in) and both Videos & Creator Studio live
 *    inside the Account menu popover and Slide-out navigation drawer.
 */
(() => {
  'use strict';

  const COPYRIGHT_LINE = '© 2027 Demure Platforms Inc.';
  const SITE_NAME = 'JoIn';
  const SITE_TM = 'JoIn™';
  const LOCAL_HANDLE_RE = /@([A-Za-z0-9_.-]+)@join\.demuregram\.org\b/gi;

  function getSavedTheme() {
    try {
      const ls = window.localStorage.getItem('join-theme');
      if (ls === 'light' || ls === 'dark') return ls;
    } catch {}
    try {
      const m = document.cookie.match(/(?:^|;\s*)join_theme=(light|dark)\b/);
      if (m) return m[1];
    } catch {}
    return '';
  }

  function applySavedTheme(explicit) {
    const theme = explicit || getSavedTheme();
    const html = document.documentElement;
    if (!html) return;
    if (theme === 'light' || theme === 'dark') {
      html.setAttribute('data-color-scheme', theme);
      html.setAttribute('data-theme', theme);
      if (explicit) {
        try { window.localStorage.setItem('join-theme', theme); } catch {}
        try { document.cookie = `join_theme=${theme}; Path=/; Max-Age=31536000; SameSite=Lax`; } catch {}
      }
    }
    html.setAttribute('data-theme-color', 'blue');
  }
  applySavedTheme();

  function cleanLocalHandles(str) {
    if (!str || !/@join\.demuregram\.org/i.test(str)) return str;
    return str.replace(LOCAL_HANDLE_RE, '@$1');
  }

  const VIDEO_SVG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<rect x="2.5" y="4.5" width="19" height="15" rx="3.5"></rect>' +
    '<path d="M10 9.2l5.2 2.8L10 14.8z" fill="currentColor" stroke="none"></path>' +
    '</svg>';

  const STUDIO_SVG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M12 2.5l2.6 5.3 5.9.9-4.3 4.1 1 5.9L12 16l-5.2 2.7 1-5.9-4.3-4.1 5.9-.9z"></path>' +
    '</svg>';

  const DISPLAY_SVG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="4"></circle>' +
    '<path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path>' +
    '</svg>';

  function ensureFavicon() {
    const head = document.head;
    if (!head) return;
    if (!head.querySelector('link[rel="icon"][href^="/favicon.svg?v=4"]')) {
      const svg = document.createElement('link');
      svg.rel = 'icon';
      svg.type = 'image/svg+xml';
      svg.href = '/favicon.svg?v=4';
      head.appendChild(svg);
    }
    let nextTitle = document.title;
    if (/mastodon/i.test(nextTitle)) {
      nextTitle = nextTitle.replace(/mastodon/gi, SITE_NAME);
    }
    nextTitle = cleanLocalHandles(nextTitle);
    if (nextTitle !== document.title) {
      document.title = nextTitle;
    }
  }

  function scrubTextNodes() {
    if (!document.body) return;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const updates = [];
    let node;
    while ((node = walker.nextNode())) {
      const val = node.nodeValue;
      if (!val) continue;
      if (node.parentElement && node.parentElement.closest('script, style, textarea, input, code, pre')) continue;
      let next = val;
      if (/mastodon/i.test(next)) {
        next = next
          .replace(/powered\s+by\s+Mastodon/gi, 'by Demure Platforms Inc.')
          .replace(/Mastodon\s+v?\d+\.\d+\.\d+/gi, `${SITE_TM} · ${COPYRIGHT_LINE}`)
          .replace(/\bMastodon\b:/g, `${SITE_TM}:`)
          .replace(/\bMastodon\b/g, SITE_NAME);
      }
      if (/@join\.demuregram\.org/i.test(next)) {
        next = cleanLocalHandles(next);
      }
      if (next !== val) updates.push([node, next]);
    }
    for (const [n, next] of updates) n.nodeValue = next;

    document.querySelectorAll('[title*="@join.demuregram.org"], [aria-label*="@join.demuregram.org"]').forEach((el) => {
      const t = el.getAttribute('title');
      if (t) {
        const nt = cleanLocalHandles(t);
        if (nt !== t) el.setAttribute('title', nt);
      }
      const a = el.getAttribute('aria-label');
      if (a) {
        const na = cleanLocalHandles(a);
        if (na !== a) el.setAttribute('aria-label', na);
      }
    });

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

    document.querySelectorAll('svg.logo--wordmark').forEach((svg) => {
      if (svg.dataset.joinReplaced) return;
      svg.dataset.joinReplaced = '1';
      const img = document.createElement('img');
      img.src = '/logo-symbol-wordmark.svg?v=4';
      img.alt = SITE_TM;
      img.className = 'join-auth-wordmark';
      const scheme = document.documentElement.getAttribute('data-color-scheme');
      if (scheme === 'dark' || (scheme !== 'light' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
        img.src = '/logo-symbol-wordmark-dark.svg?v=4';
      }
      svg.replaceWith(img);
    });

    document.querySelectorAll('a[href="/legal"] svg, nav[aria-label] svg').forEach((svg) => {
      if (svg.closest('.join-nav-link, .join-nav-mini-link, .join-mobile-tab-link, .join-menu-item')) return;
      const txt = svg.parentElement?.textContent || '';
      if (svg.getAttribute('aria-label') === 'Mastodon' || /by Demure Platforms Inc\./i.test(txt)) {
        const vb = svg.getAttribute('viewBox') || '';
        if (vb.includes('61 65') || vb.includes('79 75') || svg.classList.contains('logo--icon')) {
          svg.classList.add('join-hidden');
        }
      }
    });

    document.querySelectorAll('img[alt="Mastodon"], img[alt*="mastodon" i]').forEach((img) => {
      img.setAttribute('alt', SITE_NAME);
      if ((img.getAttribute('src') || '').includes('logo')) {
        img.setAttribute('src', '/favicon.svg?v=4');
      }
    });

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
              '<li><a href="/creators">Creators</a></li>',
              '<li><a href="/settings/display">Display</a></li>',
              '<li><a href="/legal">Terms &amp; Legal</a></li>',
              '<li><a href="https://github.com/demuregramusa/JoIn" target="_blank" rel="noopener">Source</a></li>',
            ].join('');
          }
          const cp = document.createElement('div');
          cp.className = 'join-footer-legal';
          cp.textContent = `${COPYRIGHT_LINE} All rights reserved.`;
          sec.appendChild(cp);
        }
      }
    });
  }

  function makeExpandedNavItem(href, svgHtml, label, badgeText) {
    const li = document.createElement('li');
    li.className = 'join-nav-item';
    li.dataset.joinNavItem = '1';
    const a = document.createElement('a');
    a.className = 'join-nav-link';
    a.href = href;
    if (window.location.pathname === href || window.location.pathname.startsWith(href + '/')) {
      a.setAttribute('aria-current', 'page');
    }
    a.innerHTML = `${svgHtml}<span class="join-nav-label">${label}</span>${badgeText ? `<span class="join-nav-badge">${badgeText}</span>` : ''}`;
    li.appendChild(a);
    return li;
  }

  function makeCollapsedNavItem(href, svgHtml, label) {
    const li = document.createElement('li');
    li.className = 'join-nav-mini-item';
    li.dataset.joinNavItem = '1';
    const a = document.createElement('a');
    a.className = 'join-nav-mini-link';
    a.href = href;
    a.title = label;
    a.setAttribute('aria-label', label);
    a.innerHTML = `${svgHtml}<span class="join-sr-only">${label}</span>`;
    li.appendChild(a);
    return li;
  }

  function findNewPostControl(container) {
    if (!container) return null;
    const candidates = Array.from(container.querySelectorAll('button, a'));
    return (
      candidates.find((el) => {
        if (el.closest('[data-join-nav-item]')) return false;
        const txt = (el.textContent || '').trim();
        const aria = (el.getAttribute('aria-label') || '').trim();
        const title = (el.getAttribute('title') || '').trim();
        const cls = String(el.className || '');
        if (/newPostButton/i.test(cls)) return true;
        return /^(new\s*post|publish|compose)$/i.test(txt) ||
          /\b(new\s*post|publish)\b/i.test(aria) ||
          /\b(new\s*post|publish)\b/i.test(title);
      }) || null
    );
  }

  function injectPanelNav(nav) {
    if (!nav || nav.dataset.joinNavMode) {
      // If panel resized/switched between collapsed & expanded, clear stale flag if items disappeared
      if (nav && nav.querySelector('[data-join-nav-item]')) return;
      if (nav) delete nav.dataset.joinNavMode;
    }

    const header = nav.querySelector(':scope > header');
    const mainList = nav.querySelector(':scope > ul');
    const rect = nav.getBoundingClientRect();
    const isCollapsed = !header || (rect.width > 0 && rect.width <= 96);

    // 1. Collapsed desktop icon-only rail (64px wide, NO <header>)
    if (isCollapsed && mainList) {
      const newPostBtn = findNewPostControl(mainList);
      const videoLi = makeCollapsedNavItem('/videos', VIDEO_SVG, 'Videos');
      const studioLi = makeCollapsedNavItem('/creators', STUDIO_SVG, 'Creators');
      const newPostLi = newPostBtn ? newPostBtn.closest('li') : null;
      if (newPostLi && newPostLi.parentElement === mainList) {
        mainList.insertBefore(videoLi, newPostLi);
        mainList.insertBefore(studioLi, newPostLi);
      } else {
        mainList.appendChild(videoLi);
        mainList.appendChild(studioLi);
      }
      nav.dataset.joinNavMode = 'collapsed';
      return;
    }

    // 2. Expanded desktop left rail (signed-in): place Videos & Creators
    //    strictly ABOVE the primary "New Post" pill button inside <header>, matching X!
    if (header && nav.dataset.mode !== 'slide-out') {
      const newPostBtn = findNewPostControl(header);
      if (newPostBtn && newPostBtn.parentElement === header) {
        const stack = document.createElement('ul');
        stack.className = 'join-nav-stack';
        stack.dataset.joinNavItem = '1';
        stack.setAttribute('aria-label', 'Creator tools');
        stack.appendChild(makeExpandedNavItem('/videos', VIDEO_SVG, 'Videos', ''));
        stack.appendChild(makeExpandedNavItem('/creators', STUDIO_SVG, 'Creators', ''));
        header.insertBefore(stack, newPostBtn);
        newPostBtn.classList.add('join-after-nav-btn');
        nav.dataset.joinNavMode = 'expanded-signed-in';
        return;
      }
    }

    // 3. Expanded logged-out rail OR mobile slide-out drawer:
    //    insert crisp single-row <li> siblings matching native Mastodon list items.
    if (mainList) {
      const navLinks = Array.from(mainList.querySelectorAll('a[href="/public/local"], a[href="/public"], a[href="/explore"], a[href="/about"]'));
      const anchor = navLinks.find((a) => /public\s*feeds/i.test(a.textContent || '')) || navLinks[navLinks.length - 1];
      const videoLi = makeExpandedNavItem('/videos', VIDEO_SVG, 'Videos', '');
      const studioLi = makeExpandedNavItem('/creators', STUDIO_SVG, 'Creators', '');
      if (anchor) {
        const anchorLi = anchor.closest('li');
        if (anchorLi && anchorLi.parentElement === mainList) {
          anchorLi.insertAdjacentElement('afterend', studioLi);
          anchorLi.insertAdjacentElement('afterend', videoLi);
          nav.dataset.joinNavMode = 'expanded-list';
          return;
        }
      }
      mainList.appendChild(videoLi);
      mainList.appendChild(studioLi);
      nav.dataset.joinNavMode = 'expanded-list';
    }
  }

  function injectCreatorNav() {
    // Clean up any legacy floating mobile bar if present in cached state
    const legacy = document.getElementById('join-mobile-bar');
    if (legacy) legacy.remove();

    // Handle every desktop nav rail AND mobile slide-out drawer
    document.querySelectorAll('nav[aria-label]').forEach((nav) => {
      if (nav.closest('[role="menu"]')) return;
      const aria = (nav.getAttribute('aria-label') || '').toLowerCase();
      if (aria === 'main' || nav.dataset.mode === 'slide-out' || nav.querySelector('a[href="/explore"], a[href="/public/local"], a[href="/about"]')) {
        injectPanelNav(nav);
      }
    });
  }

  function injectMobileBottomTab() {
    // Only on mobile signed-in fixed bottom navigation bar — NEVER floats over Compose FAB!
    if (window.innerWidth > 760) return;
    document.querySelectorAll('nav').forEach((nav) => {
      if (nav.getAttribute('aria-label')) return;
      if (nav.dataset.joinMobileTab) return;
      const cs = window.getComputedStyle(nav);
      if (cs.position !== 'fixed') return;
      const list = nav.querySelector(':scope > ul');
      if (!list) return;
      const items = Array.from(list.children);
      if (items.length < 4 || list.querySelector('[data-join-mobile-videos]')) return;

      const li = document.createElement('li');
      li.className = 'join-mobile-tab-item';
      li.dataset.joinMobileVideos = '1';
      li.innerHTML = `<a class="join-mobile-tab-link" href="/videos" aria-label="Videos" title="Videos">${VIDEO_SVG}<span class="join-sr-only">Videos</span></a>`;
      // Place Videos right after Search (index 1), matching X mobile tab bar
      if (items[1]) {
        items[1].insertAdjacentElement('afterend', li);
      } else {
        list.appendChild(li);
      }
      nav.dataset.joinMobileTab = '1';
    });
  }

  function injectAccountMenuItems() {
    // Inject Videos & Creator Studio into the Account dropdown/popover menu (matching X mobile/desktop!)
    document.querySelectorAll('[role="menu"]').forEach((menu) => {
      if (menu.dataset.joinMenuInjected) return;
      const text = menu.textContent || '';
      if (!/sign\s*out/i.test(text) || !/view\s*profile|settings/i.test(text)) return;

      const items = Array.from(menu.querySelectorAll('[role="menuitem"]'));
      const signOutItem = items.find((el) => /sign\s*out/i.test(el.textContent || ''));
      const target = signOutItem ? signOutItem.parentElement : null;

      const buildMenuItem = (href, svgHtml, label, badge) => {
        const a = document.createElement('a');
        a.className = 'join-menu-item';
        a.setAttribute('role', 'menuitem');
        a.href = href;
        a.innerHTML = `<span class="join-menu-icon">${svgHtml}</span><span class="join-menu-label">${label}</span>${badge ? `<span class="join-nav-badge">${badge}</span>` : ''}`;
        return a;
      };

      const divider = document.createElement('div');
      divider.className = 'join-menu-divider';
      divider.setAttribute('role', 'separator');

      const videosItem = buildMenuItem('/videos', VIDEO_SVG, 'Videos', '');
      const studioItem = buildMenuItem('/creators', STUDIO_SVG, 'Creators', '');
      const displayItem = buildMenuItem('/settings/display', DISPLAY_SVG, 'Display', '');

      if (signOutItem && target === menu) {
        menu.insertBefore(videosItem, signOutItem);
        menu.insertBefore(studioItem, signOutItem);
        menu.insertBefore(displayItem, signOutItem);
        menu.insertBefore(divider, signOutItem);
      } else if (signOutItem && target && target.parentElement === menu) {
        menu.insertBefore(videosItem, target);
        menu.insertBefore(studioItem, target);
        menu.insertBefore(displayItem, target);
        menu.insertBefore(divider, target);
      } else {
        menu.appendChild(divider);
        menu.appendChild(videosItem);
        menu.appendChild(studioItem);
        menu.appendChild(displayItem);
      }
      menu.dataset.joinMenuInjected = '1';
    });
  }

  function isLightModeActive() {
    const saved = getSavedTheme();
    if (saved === 'light') return true;
    if (saved === 'dark') return false;
    const attr = document.documentElement.getAttribute('data-color-scheme');
    if (attr === 'light') return true;
    if (attr === 'dark') return false;
    return !(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }

  function injectAppearanceDisplayToggle() {
    if (!window.location.pathname.startsWith('/settings/preferences/appearance')) return;
    if (document.getElementById('join-appearance-display-card')) return;
    const form = document.querySelector('#edit_user, form[action*="/settings/preferences/appearance"]');
    if (!form || !form.parentElement) return;

    const card = document.createElement('section');
    card.id = 'join-appearance-display-card';
    card.className = 'join-appearance-card';
    card.setAttribute('aria-label', 'Display settings');

    const title = document.createElement('h2');
    title.className = 'join-appearance-title';
    title.textContent = 'Display';

    const sub = document.createElement('p');
    sub.className = 'join-appearance-sub';

    const row = document.createElement('div');
    row.className = 'join-appearance-row';

    const label = document.createElement('span');
    label.className = 'join-appearance-label';
    label.textContent = 'Light mode';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'join-appearance-light-toggle';
    btn.className = 'join-x-switch';
    btn.setAttribute('role', 'switch');
    btn.setAttribute('aria-label', 'Toggle Light mode');
    const thumb = document.createElement('span');
    thumb.className = 'join-x-switch-thumb';
    thumb.setAttribute('aria-hidden', 'true');
    btn.appendChild(thumb);

    const sync = (isLight) => {
      btn.setAttribute('aria-checked', isLight ? 'true' : 'false');
      btn.classList.toggle('is-on', isLight);
      sub.textContent = isLight
        ? 'Light mode is on (Default #FFFFFF background). Turn off for Lights out (#000000).'
        : 'Lights out is on (#000000 background). Turn on for Light mode (Default #FFFFFF).';
    };

    sync(isLightModeActive());

    btn.addEventListener('click', () => {
      const nextTheme = isLightModeActive() ? 'dark' : 'light';
      applySavedTheme(nextTheme);
      sync(nextTheme === 'light');
    });

    row.appendChild(label);
    row.appendChild(btn);
    card.appendChild(title);
    card.appendChild(sub);
    card.appendChild(row);
    form.parentElement.insertBefore(card, form);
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
    injectMobileBottomTab();
    injectAccountMenuItems();
    injectAppearanceDisplayToggle();
    injectProfileSubscribeBtn();
  }

  function schedule() {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      run();
    }, 100);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', run);
  } else {
    run();
  }
  window.addEventListener('resize', schedule);
  const obs = new MutationObserver(schedule);
  obs.observe(document.documentElement, { childList: true, subtree: true });
})();
