#!/usr/bin/env python3
"""Deterministic, idempotent white-label patcher for Mastodon v5.0.4 -> JoIn™.

Replaces user-facing Mastodon brand names, logos, favicons, email templates,
OG preview cards, default avatars/headers, empty-state mascot SVGs, and web
manifest links with JoIn™ / Demure Platforms Inc. (© 2027).

Pass 1: Replace static assets, locales (en.yml), HAML/ERB views, and compiled
        JS packs (both double-quoted AND backtick-quoted Rolldown/Vite strings).
Pass 2: Cache-bust EVERY modified pack file with a fresh content-hash suffix
        so returning browsers never hit stale 28-day cached bytes against new
        SHA-384 SRI hashes.
Pass 3: Rewrite references across public/packs/ and recompute + self-verify
        every SHA-384 SRI hash in Vite manifests.
"""

from __future__ import annotations

import base64
import gzip
import hashlib
import json
import re
import shutil
import sys
from pathlib import Path

BRAND_DIR = Path(sys.argv[1] if len(sys.argv) > 1 else "/opt/join-branding")
ROOT = Path(sys.argv[2] if len(sys.argv) > 2 else "/opt/mastodon")

COMPANY = "Demure Platforms Inc."
COPYRIGHT = "© 2027 Demure Platforms Inc."
SITE_NAME = "JoIn"
SITE_TM = "JoIn™"
DOMAIN = "join.demuregram.org"
SOURCE_REPO_URL = "https://github.com/demuregramusa/JoIn"

modified_pack_files: set[Path] = set()
stats: dict[str, int] = {"copied": 0, "patched_text": 0, "renamed": 0, "sidecars": 0, "sri_updated": 0}


def log(msg: str) -> None:
    print(f"[join-whitelabel] {msg}", flush=True)


def copy_asset(src_name: str, dst: Path, track_pack: bool = False) -> None:
    src = BRAND_DIR / src_name
    if not src.exists():
        return
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.exists() and dst.read_bytes() == src.read_bytes():
        return
    shutil.copyfile(src, dst)
    stats["copied"] += 1
    if track_pack:
        modified_pack_files.add(dst.resolve())


def refresh_sidecars(path: Path) -> None:
    br = path.with_name(path.name + ".br")
    gz = path.with_name(path.name + ".gz")
    if br.exists():
        br.unlink()
        stats["sidecars"] += 1
    if gz.exists():
        with gzip.open(gz, "wb", compresslevel=6) as fh:
            fh.write(path.read_bytes())
        stats["sidecars"] += 1


def write_text_if_changed(path: Path, new_text: str, track_pack: bool = False) -> bool:
    old_text = path.read_text(encoding="utf-8", errors="ignore")
    if new_text == old_text:
        return False
    path.write_text(new_text, encoding="utf-8")
    stats["patched_text"] += 1
    if track_pack:
        modified_pack_files.add(path.resolve())
    return True


def replace_mastodon_copy(text: str) -> str:
    pairs = [
        ("https://joinmastodon.org/servers", f"https://{DOMAIN}/explore"),
        ("https://joinmastodon.org/apps", f"https://{DOMAIN}/creators"),
        ("https://joinmastodon.org/sponsors#donate", f"https://{DOMAIN}/creators"),
        ("https://joinmastodon.org/sponsors", f"https://{DOMAIN}/creators"),
        ("https://help.joinmastodon.org/", f"https://{DOMAIN}/about"),
        ("https://help.joinmastodon.org", f"https://{DOMAIN}/about"),
        ("https://community.joinmastodon.org/", f"https://{DOMAIN}/legal"),
        ("https://community.joinmastodon.org", f"https://{DOMAIN}/legal"),
        ("https://docs.joinmastodon.org/", f"https://{DOMAIN}/legal"),
        ("https://joinmastodon.org", f"https://{DOMAIN}"),
        ("Mastodon is free, open-source software, and a trademark of Mastodon GmbH.", f"{SITE_TM} is operated by {COMPANY}. {COPYRIGHT}. All rights reserved."),
        ("powered by {logo}Mastodon", f"by {COMPANY}"),
        ("powered by Mastodon", f"operated by {COMPANY}"),
        ("Powered by Mastodon", f"Operated by {COMPANY}"),
        ("About Mastodon", f"About {SITE_TM}"),
        ("Open link in Mastodon", f"Open link in {SITE_NAME}"),
        ("Open URL in Mastodon", f"Open URL in {SITE_NAME}"),
        ("Created with {heart} by the Mastodon team", f"Built with {{heart}} by {COMPANY}"),
        ("Mastodon hosted on %{domain}", f"{COPYRIGHT} · {SITE_TM} hosted on %{{domain}}"),
        ("Mastodon hosted on {domain}", f"{COPYRIGHT} · {SITE_TM} hosted on {{domain}}"),
        ("Emails are sent from %{domain}, a server powered by Mastodon.", f"Emails are sent from %{{domain}} ({SITE_TM}), operated by {COMPANY}."),
        ("The social network of the future: No ads, no corporate surveillance, ethical design, and decentralization! Own your data with Mastodon!", f"{SITE_TM} is the social and creator video platform by {COMPANY}. Share posts, publish premium videos, and earn directly from your audience. {COPYRIGHT}."),
        ("Two smiling cartoon mastodons (who look like elephants) toss a paper plane between them. They're surrounded by a bright blue sky and floating planets with trees and more mastodons on them.", f"{SITE_TM} — Connect. Share. Create. Earn. Operated by {COMPANY}."),
        ("With an account on this Mastodon server, you'll be able to follow any other person on the fediverse, regardless of where their account is hosted.", f"With a {SITE_TM} account, you can follow creators, share posts and videos, unlock exclusive memberships, and earn revenue directly from your audience."),
        ("With an account on this Mastodon server, you&#39;ll be able to follow any other person on the fediverse, regardless of where their account is hosted.", f"With a {SITE_TM} account, you can follow creators, share posts and videos, unlock exclusive memberships, and earn revenue directly from your audience."),
        ("With an account, you will be able to follow people, post updates and exchange messages with users from any Mastodon server and more!", f"With a {SITE_TM} account, you can follow creators, share posts and videos, subscribe to exclusive content, and earn directly from your audience."),
        ("invites you to join this server of Mastodon!", f"invites you to join {SITE_TM}!"),
        ("Sign up on Mastodon today!", f"Sign up on {SITE_TM} today!"),
        ("Create a Mastodon account", f"Create a {SITE_NAME} account"),
        ("Sign in to the Mastodon web app", f"Sign in to {SITE_NAME}"),
        ('To use the Mastodon web application, please enable JavaScript. Alternatively, try one of the <a href="%{apps_path}">native apps</a> for Mastodon for your platform.', f"To use {SITE_TM}, please enable JavaScript in your browser."),
        ("begin using Mastodon.", f"begin using {SITE_NAME}."),
        ("without a Mastodon account", f"without a {SITE_NAME} account"),
        ("creating a Mastodon account", f"creating a {SITE_NAME} account"),
        ("Your draft will be lost if you leave Mastodon.", f"Your draft will be lost if you leave {SITE_NAME}."),
        ("Mastodon cannot inform users", f"{SITE_NAME} cannot inform users"),
        ("other Mastodon servers", "other connected networks"),
        ("use Mastodon through", f"use {SITE_NAME} through"),
        ("shared on Mastodon", f"shared on {SITE_NAME}"),
        ("outside of Mastodon", f"outside of {SITE_NAME}"),
        ("stored in Mastodon", f"stored in {SITE_NAME}"),
        ("Mastodon profile", f"{SITE_NAME} profile"),
        ("Mastodon server", f"{SITE_NAME} platform"),
        ("Mastodon instance", f"{SITE_NAME} platform"),
        ("Mastodon web app", f"{SITE_NAME} web app"),
        ("Mastodon's web interface", f"{SITE_NAME}'s web interface"),
        ("official Mastodon clients", f"official {SITE_NAME} apps"),
        ("latest version of Mastodon", f"latest version of {SITE_NAME}"),
        ("Mastodon will send email updates", f"{SITE_NAME} will send email updates"),
        ("recognized by Mastodon", f"recognized by {SITE_NAME}"),
        ("version of Mastodon", f"version of {SITE_NAME}"),
        ("Mastodon account", f"{SITE_NAME} account"),
        ("Mastodon has been updated", f"{SITE_NAME} has been updated"),
        ("Mastodon is decentralized", f"{SITE_NAME} is powered by open social protocols"),
        ("Mastodon generally allows", f"{SITE_NAME} generally allows"),
        ("Mastodon isn't open", f"{SITE_NAME} isn't open"),
        ("On Mastodon,", f"On {SITE_NAME},"),
        ("on Mastodon", f"on {SITE_NAME}"),
        ("to Mastodon", f"to {SITE_NAME}"),
        ("with Mastodon", f"with {SITE_NAME}"),
        ("from Mastodon", f"from {SITE_NAME}"),
        ("enjoying Mastodon", f"enjoying {SITE_NAME}"),
        ("part of Mastodon", f"part of {SITE_NAME}"),
        ("keeping Mastodon", f"keeping {SITE_NAME}"),
        ("pollinating Mastodon", f"pollinating {SITE_NAME}"),
        ("use Mastodon.", f"use {SITE_NAME}."),
        ("A handle is like an email address", "About this handle"),
        ("Just like you can send emails to people using different email providers, you can interact with people on other connected networks, and with anyone on other Fediverse apps.", f"On {SITE_TM}, local accounts use a clean @username handle. You can also connect with profiles on other supported networks."),
        ("Just like you can send emails to people using different email providers, you can interact with people on other Mastodon servers, and with anyone on other Fediverse apps.", f"On {SITE_TM}, local accounts use a clean @username handle. You can also connect with profiles on other supported networks."),
    ]
    for old, new in pairs:
        text = text.replace(old, new)
    return text


def patch_public_static() -> None:
    pub = ROOT / "public"
    direct_files = [
        "favicon.svg", "favicon.ico", "favicon-16x16.png", "favicon-32x32.png",
        "favicon-48x48.png", "apple-touch-icon.png", "icon-192.png", "icon-512.png",
        "og-image.png", "default-avatar.png", "default-header.png", "manifest.json",
        "loading.png", "oops.png", "join-enhance.js", "join-enhance.css",
        "logo.svg", "logo-symbol-icon.svg", "logo-symbol-wordmark.svg", "logo-symbol-wordmark-dark.svg",
    ]
    for name in direct_files:
        copy_asset(name, pub / name)
    for target, src in [
        (pub / "avatars" / "original" / "missing.png", "default-avatar.png"),
        (pub / "headers" / "original" / "missing.png", "default-header.png"),
        (pub / "badge.png", "icon-192.png"),
    ]:
        copy_asset(src, target)


def patch_source_images() -> None:
    img_root = ROOT / "app" / "javascript" / "images"
    mappings = [
        (img_root / "logo.svg", "logo.svg"),
        (img_root / "logo-symbol-icon.svg", "logo-symbol-icon.svg"),
        (img_root / "logo-symbol-wordmark.svg", "logo-symbol-wordmark.svg"),
        (img_root / "app-icon.svg", "app-icon.svg"),
        (img_root / "mailer" / "logo.png", "mailer-logo.png"),
        (img_root / "mailer" / "wordmark.png", "mailer-wordmark.png"),
        (img_root / "mailer-new" / "common" / "logo-header.png", "email-logo-header.png"),
        (img_root / "mailer-new" / "common" / "logo-footer.png", "email-logo-footer.png"),
    ]
    for dst, src in mappings:
        if dst.exists() or dst.parent.exists():
            copy_asset(src, dst)
    for p in img_root.glob("elephant_ui*.svg"):
        copy_asset("empty-state.svg", p)


def patch_pack_assets() -> None:
    assets_dir = ROOT / "public" / "packs" / "assets"
    if not assets_dir.exists():
        return
    patterns = [
        ("logo-*.svg", "logo.svg"),
        ("logo.svg", "logo.svg"),
        ("logo-symbol-icon-*.svg", "logo-symbol-icon.svg"),
        ("logo-symbol-wordmark-*.svg", "logo-symbol-wordmark.svg"),
        ("app-icon-*.svg", "app-icon.svg"),
        ("preview-*.png", "og-image.png"),
        ("logo-header-*.png", "email-logo-header.png"),
        ("logo-footer-*.png", "email-logo-footer.png"),
        ("wordmark-*.png", "mailer-wordmark.png"),
        ("logo-*.png", "mailer-logo.png"),
        ("elephant_ui*.svg", "empty-state.svg"),
        ("mascot*.svg", "empty-state.svg"),
        ("mascot*.png", "oops.png"),
    ]
    for pattern, src_name in patterns:
        for p in sorted(assets_dir.glob(pattern)):
            if p.name.endswith((".gz", ".br")):
                continue
            copy_asset(src_name, p, track_pack=True)
            log(f"replaced pack asset: {p.name} <- {src_name}")
    for p in sorted(assets_dir.rglob("*.png")):
        if p.name.endswith((".gz", ".br")) or p.parent == assets_dir:
            continue
        if "logo-header" in p.name:
            copy_asset("email-logo-header.png", p, track_pack=True)
        elif "logo-footer" in p.name:
            copy_asset("email-logo-footer.png", p, track_pack=True)
        elif "wordmark" in p.name:
            copy_asset("mailer-wordmark.png", p, track_pack=True)
        elif p.name.startswith("logo"):
            copy_asset("mailer-logo.png", p, track_pack=True)


def patch_en_yml() -> None:
    yml_path = ROOT / "config" / "locales" / "en.yml"
    if not yml_path.exists():
        return
    lines = yml_path.read_text(encoding="utf-8").splitlines(keepends=True)
    out: list[str] = []
    for line in lines:
        if line.lstrip().startswith("#") or ":" not in line:
            out.append(line)
            continue
        key, sep, val = line.partition(":")
        new_val = replace_mastodon_copy(val)
        if "Mastodon" in new_val and "Mastodon::" not in new_val and "mastodon/" not in new_val:
            new_val = re.sub(r"\bMastodon\b", SITE_NAME, new_val)
        out.append(key + sep + new_val)
    write_text_if_changed(yml_path, "".join(out))


def patch_haml_and_erb_views() -> None:
    mailer = ROOT / "app" / "views" / "layouts" / "mailer.html.haml"
    if mailer.exists():
        t = mailer.read_text(encoding="utf-8")
        t = t.replace("%title Mastodon", f"%title {SITE_TM}")
        t = t.replace("alt: 'Mastodon'", f"alt: '{SITE_NAME}'")
        t = t.replace('alt: "Mastodon"', f'alt: "{SITE_NAME}"')
        t = t.replace(
            "= t 'about.hosted_on', domain: site_hostname",
            f"= \"{COPYRIGHT} · {SITE_TM} · \" + site_hostname",
        )
        write_text_if_changed(mailer, t)

    app_layout = ROOT / "app" / "views" / "layouts" / "application.html.haml"
    if app_layout.exists():
        t = app_layout.read_text(encoding="utf-8")
        if "join-enhance.js" not in t:
            inject = (
                "    %link{ rel: 'icon', href: '/favicon.svg?v=4', type: 'image/svg+xml' }\n"
                "    %link{ rel: 'shortcut icon', href: '/favicon.ico?v=4' }\n"
                f"    %meta{{ name: 'copyright', content: '{COPYRIGHT}' }}\n"
                f"    %meta{{ name: 'author', content: '{COMPANY}' }}\n"
                f"    %meta{{ property: 'og:site_name', content: '{SITE_TM}' }}\n"
                "    %link{ rel: 'stylesheet', href: '/join-enhance.css?v=9' }\n"
                "    %script{ src: '/join-enhance.js?v=9', defer: true }\n"
            )
            if "  %body" in t:
                t = t.replace("  %body", inject + "  %body", 1)
        t = re.sub(r"/join-enhance\.css\?v=\d+", "/join-enhance.css?v=9", t)
        t = re.sub(r"/join-enhance\.js\?v=\d+", "/join-enhance.js?v=9", t)
        t = re.sub(r"/favicon\.svg\?v=\d+", "/favicon.svg?v=4", t)
        t = re.sub(r"/favicon\.ico\?v=\d+", "/favicon.ico?v=4", t)
        t = t.replace("alt: 'Mastodon'", f"alt: '{SITE_NAME}'")
        t = replace_mastodon_copy(t)
        write_text_if_changed(app_layout, t)

    for p in list((ROOT / "app" / "views").rglob("*.haml")) + list((ROOT / "app" / "views").rglob("*.erb")):
        if p in (mailer, app_layout):
            continue
        t = p.read_text(encoding="utf-8", errors="ignore")
        orig = t
        t = t.replace("%title Mastodon", f"%title {SITE_TM}")
        t = t.replace("<title>Mastodon</title>", f"<title>{SITE_TM}</title>")
        t = t.replace("alt: 'Mastodon'", f"alt: '{SITE_NAME}'")
        t = t.replace('alt: "Mastodon"', f'alt: "{SITE_NAME}"')
        t = t.replace("aria-label='Mastodon'", f"aria-label='{SITE_NAME}'")
        t = t.replace('aria-label="Mastodon"', f'aria-label="{SITE_NAME}"')
        t = replace_mastodon_copy(t)
        if p.parent == ROOT / "app" / "views" / "layouts" and p.name in ("auth.html.haml", "modal.html.haml", "public.html.haml"):
            if "join-enhance.css" not in t and "  %body" in t:
                t = t.replace(
                    "  %body",
                    "    %link{ rel: 'icon', href: '/favicon.svg?v=4', type: 'image/svg+xml' }\n"
                    "    %link{ rel: 'stylesheet', href: '/join-enhance.css?v=9' }\n"
                    "    %script{ src: '/join-enhance.js?v=9', defer: true }\n"
                    "  %body",
                    1,
                )
        t = re.sub(r"/join-enhance\.css\?v=\d+", "/join-enhance.css?v=9", t)
        t = re.sub(r"/join-enhance\.js\?v=\d+", "/join-enhance.js?v=9", t)
        t = re.sub(r"/favicon\.svg\?v=\d+", "/favicon.svg?v=4", t)
        t = re.sub(r"/favicon\.ico\?v=\d+", "/favicon.ico?v=4", t)
        if t != orig:
            write_text_if_changed(p, t)

    for p in (ROOT / "app" / "helpers").rglob("*.rb"):
        t = p.read_text(encoding="utf-8", errors="ignore")
        orig = t
        if "<title>Mastodon</title>" in t:
            t = t.replace("<title>Mastodon</title>", f"<title>{SITE_TM}</title>")
        if "title: 'Mastodon'" in t:
            t = t.replace("title: 'Mastodon'", f"title: '{SITE_NAME}'")
        if 'title: "Mastodon"' in t:
            t = t.replace('title: "Mastodon"', f'title: "{SITE_NAME}"')
        if "Mastodon hosted on" in t:
            t = replace_mastodon_copy(t)
        if t != orig:
            write_text_if_changed(p, t)


def patch_compiled_js_packs() -> None:
    packs = ROOT / "public" / "packs"
    if not packs.exists():
        return

    # 1. Patch intl/en-*.js handling BOTH double-quoted and backtick-quoted values!
    bt_val_re = re.compile(r'(:`)((?:\\.|[^`\\])*)(`)')
    dq_val_re = re.compile(r'(:")((?:\\.|[^"\\])*)(")')

    def patch_val(m: re.Match[str]) -> str:
        val = replace_mastodon_copy(m.group(2))
        val = re.sub(r"\bMastodon\b", SITE_NAME, val)
        return m.group(1) + val + m.group(3)

    for js in sorted((packs / "intl").glob("en*.js")):
        if js.name.endswith((".gz", ".br")):
            continue
        t = js.read_text(encoding="utf-8", errors="ignore")
        orig = t
        t = bt_val_re.sub(patch_val, t)
        t = dq_val_re.sub(patch_val, t)
        if t != orig:
            write_text_if_changed(js, t, track_pack=True)
            log(f"patched intl pack: {js.relative_to(packs)}")

    # 2. Patch UI bundles for hard-coded strings (double-quoted & backtick-quoted!)
    exact_js_replacements = [
        ("powered by {logo}Mastodon", f"by {COMPANY}"),
        ("Mastodon v${", f"{SITE_TM} · © 2027 · ${{"),
        ("Mastodon v", f"{SITE_TM} "),
        ('children:"Mastodon:"', f'children:"{SITE_TM}:"'),
        ("children:`Mastodon:`", f"children:`{SITE_TM}:`"),
        ('children:"Mastodon"', f'children:"{SITE_NAME}"'),
        ("children:`Mastodon`", f"children:`{SITE_NAME}`"),
        ('alt:"Mastodon"', f'alt:"{SITE_NAME}"'),
        ("alt:`Mastodon`", f"alt:`{SITE_NAME}`"),
        ('"aria-label":"Mastodon"', f'"aria-label":"{SITE_NAME}"'),
        ('aria-label:"Mastodon"', f'aria-label:"{SITE_NAME}"'),
        ('"aria-label":`Mastodon`', f'"aria-label":`{SITE_NAME}`'),
        ("aria-label:`Mastodon`", f"aria-label:`{SITE_NAME}`"),
        ("https://joinmastodon.org/apps", f"https://{DOMAIN}/creators"),
        ("https://help.joinmastodon.org/", f"https://{DOMAIN}/about"),
        ("https://help.joinmastodon.org", f"https://{DOMAIN}/about"),
        ("https://community.joinmastodon.org/", f"https://{DOMAIN}/legal"),
        ("https://community.joinmastodon.org", f"https://{DOMAIN}/legal"),
        ("https://joinmastodon.org/sponsors#donate", f"https://{DOMAIN}/creators"),
        ("https://joinmastodon.org", f"https://{DOMAIN}/legal"),
    ]
    for js in sorted(packs.rglob("*.js")):
        if js.name.endswith((".gz", ".br")) or "sw.js" in js.name or js.parent.name == "intl":
            continue
        t = js.read_text(encoding="utf-8", errors="ignore")
        if not any(k in t for k in ("Mastodon", "joinmastodon.org", "powered by")):
            continue
        orig = t
        for old, new in exact_js_replacements:
            t = t.replace(old, new)
        t = replace_mastodon_copy(t)
        if t != orig:
            write_text_if_changed(js, t, track_pack=True)
            log(f"patched JS chunk: {js.relative_to(packs)}")


def patch_local_handle_display() -> None:
    """Display clean X-style @username handles for local accounts site-wide
    without altering WebFinger, ActivityPub, or OAuth identifiers."""
    ruby_replacements: list[tuple[Path, list[tuple[str, str]]]] = [
        (
            ROOT / "app" / "helpers" / "accounts_helper.rb",
            [('"@#{account.acct}@#{site_hostname}"', '"@#{account.acct}"')],
        ),
        (
            ROOT / "app" / "views" / "layouts" / "modal.html.haml",
            [("@#{current_account.local_username_and_domain}", "@#{current_account.username}")],
        ),
        (
            ROOT / "app" / "views" / "auth" / "registrations" / "new.html.haml",
            [('                 append: "@#{site_hostname}",\n', "")],
        ),
        (
            ROOT / "app" / "views" / "oauth" / "authorizations" / "require_reauth.html.haml",
            [("handle: current_account.local_username_and_domain", 'handle: "@#{current_account.username}"')],
        ),
        (
            ROOT / "app" / "views" / "settings" / "deletes" / "show.html.haml",
            [("acct: current_account.local_username_and_domain", 'acct: "@#{current_account.username}"')],
        ),
        (
            ROOT / "app" / "views" / "accounts" / "show.rss.ruby",
            [
                ("acct: @account.local_username_and_domain", "acct: @account.username"),
                ('doc.generator("Mastodon v#{Mastodon::Version}")', f'doc.generator("{SITE_TM}")'),
            ],
        ),
        (
            ROOT / "app" / "views" / "email_subscription_mailer" / "confirmation.html.haml",
            [('acct: "#{@subscription.account.username}@#{@instance}"', "acct: @subscription.account.username")],
        ),
        (
            ROOT / "app" / "views" / "email_subscription_mailer" / "confirmation.text.erb",
            [('acct: "#{@subscription.account.username}@#{@instance}"', "acct: @subscription.account.username")],
        ),
        (
            ROOT / "app" / "mailers" / "user_mailer.rb",
            [('acct: "@#{user.account.local_username_and_domain}"', 'acct: "@#{user.account.username}"')],
        ),
    ]
    for path, reps in ruby_replacements:
        if not path.exists():
            continue
        t = path.read_text(encoding="utf-8", errors="ignore")
        orig = t
        for old, new in reps:
            t = t.replace(old, new)
        if t != orig:
            write_text_if_changed(path, t)
            log(f"cleaned local handle display in {path.relative_to(ROOT)}")

    packs = ROOT / "public" / "packs"
    if not packs.exists():
        return

    use_acct_re = re.compile(
        r'return!([A-Za-z0-9_$]+)\.includes\([`"\']@[`"\']\)&&[A-Za-z0-9_$]+&&\(\1=`\$\{\1\}@\$\{[A-Za-z0-9_$]+\}`\),`@\$\{\1\}`'
    )
    title_from_acct_re = re.compile(
        r'([A-Za-z0-9_$]+)\.acct===\1\.username\?`\$\{\1\.username\}@\$\{[A-Za-z0-9_$]+\}`:\1\.acct'
    )
    logged_out_moved_re = re.compile(
        r'([A-Za-z0-9_$]+\.acct)\.includes\([`"\']@[`"\']\)\?\1:`\$\{\1\}@\$\{[A-Za-z0-9_$]+\}`'
    )
    name_help_handle_re = re.compile(
        r'([=,])`@\$\{([A-Za-z0-9_$]+)\}@\$\{([A-Za-z0-9_$]+)\}`'
    )

    for js in sorted(packs.rglob("*.js")):
        if js.name.endswith((".gz", ".br")) or "sw.js" in js.name or js.parent.name == "intl":
            continue
        t = js.read_text(encoding="utf-8", errors="ignore")
        orig = t
        t = use_acct_re.sub(r"return`@${\1}`", t)
        t = title_from_acct_re.sub(r"\1.acct", t)
        t = logged_out_moved_re.sub(r"\1", t)
        if "account.name.help.header" in t:
            t = name_help_handle_re.sub(
                r'\1(\3&&\3!==(typeof window<"u"?window.location.hostname:"")?`@${\2}@${\3}`:`@${\2}`)',
                t,
            )
            t = t.replace("A handle is like an email address", "About this handle")
        if t != orig:
            write_text_if_changed(js, t, track_pack=True)
            log(f"cleaned local handle display in JS pack: {js.relative_to(packs)}")


def patch_meta_and_source_url() -> None:
    targets = (
        list((ROOT / "config").rglob("*.rb"))
        + list((ROOT / "config").rglob("*.yml"))
        + list((ROOT / "lib" / "mastodon").rglob("*.rb"))
        + list((ROOT / "app").rglob("initial_state*.rb"))
    )
    for p in targets:
        t = p.read_text(encoding="utf-8", errors="ignore")
        if "mastodon/mastodon" not in t and "github.com/mastodon/mastodon" not in t:
            continue
        orig = t
        t = t.replace("https://github.com/mastodon/mastodon", SOURCE_REPO_URL)
        t = t.replace("'mastodon/mastodon'", "'demuregramusa/JoIn'")
        t = t.replace('"mastodon/mastodon"', '"demuregramusa/JoIn"')
        if t != orig:
            write_text_if_changed(p, t)
            log(f"updated source url in {p.relative_to(ROOT)}")


def sha384_sri(path: Path) -> str:
    return "sha384-" + base64.b64encode(hashlib.sha384(path.read_bytes()).digest()).decode("ascii")


def short_hash(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()[:6]


def cachebust_and_update_sri() -> None:
    """Rename every modified pack file with a fresh content-hash suffix,
    rewrite all references across public/packs/, refresh .gz/.br sidecars,
    and recompute + self-verify all SHA-384 SRI hashes in Vite manifests."""
    packs = ROOT / "public" / "packs"
    if not packs.exists() or not modified_pack_files:
        return

    # Pass 2: Cycle-safe BFS transitive closure of all pack files referencing any modified file.
    # Every file in the closure (both directly patched chunks AND importers whose import URLs change,
    # including circular ES module imports) gets renamed ONCE with a deterministic generation hash
    # so returning browsers with 28-day caches can NEVER serve stale bytes against new SRI hashes.
    pack_candidates = [
        rf.resolve()
        for rf in sorted(packs.rglob("*"))
        if rf.is_file() and rf.suffix in (".js", ".mjs", ".css", ".json") and not rf.name.endswith((".gz", ".br"))
    ]
    text_cache: dict[Path, str] = {}
    for rf in pack_candidates:
        if rf.suffix in (".js", ".mjs", ".css", ".json"):
            text_cache[rf] = rf.read_text(encoding="utf-8", errors="ignore")

    dirty_set: set[Path] = set()
    queue: list[Path] = [p.resolve() for p in modified_pack_files if p.exists()]
    while queue:
        cur = queue.pop()
        if cur in dirty_set or not cur.exists():
            continue
        if cur.suffix == ".json" or "sw.js" in cur.name:
            continue
        dirty_set.add(cur)
        cur_name = cur.name
        pat = re.compile(rf"(?<![A-Za-z0-9_-]){re.escape(cur_name)}(?![A-Za-z0-9_-])")
        for rf in pack_candidates:
            if rf in dirty_set or rf.suffix == ".json" or "sw.js" in rf.name:
                continue
            txt = text_cache.get(rf, "")
            if cur_name in txt and pat.search(txt):
                queue.append(rf)

    h = hashlib.sha256()
    for p in sorted(dirty_set):
        h.update(p.name.encode("utf-8"))
        h.update(p.read_bytes())
    gen_tag = h.hexdigest()[:6]

    rename_map: dict[str, str] = {}
    all_touched: set[Path] = set()
    for p in sorted(dirty_set):
        base_stem = re.sub(r"-jw[0-9a-f]{6}$", "", p.stem)
        new_name = f"{base_stem}-jw{gen_tag}{p.suffix}"
        if new_name == p.name:
            all_touched.add(p)
            continue
        target = p.with_name(new_name)
        p.rename(target)
        for ext in (".gz", ".br"):
            old_sc = p.with_name(p.name + ext)
            if old_sc.exists():
                old_sc.unlink()
        rename_map[p.name] = new_name
        if p in text_cache:
            text_cache[target] = text_cache.pop(p)
        all_touched.add(target.resolve())
        stats["renamed"] += 1
        log(f"cache-busted (gen {gen_tag}): {p.name} -> {new_name}")

    if rename_map:
        combined_re = re.compile(
            r"(?<![A-Za-z0-9_-])(" + "|".join(re.escape(k) for k in sorted(rename_map, key=len, reverse=True)) + r")(?![A-Za-z0-9_-])"
        )
        # Re-scan renamed paths plus untouched manifests/sw.js
        rewrite_targets = sorted(
            (p for p in all_touched if p.exists() and p.suffix in (".js", ".mjs", ".css", ".json")),
        ) + [
            p for p in pack_candidates if p.exists() and p not in dirty_set and p not in all_touched
        ]
        for rf in rewrite_targets:
            txt = text_cache.get(rf)
            if txt is None:
                txt = rf.read_text(encoding="utf-8", errors="ignore")
            new_txt = combined_re.sub(lambda m: rename_map[m.group(1)], txt)
            if new_txt != txt:
                rf.write_text(new_txt, encoding="utf-8")
                all_touched.add(rf.resolve())

    # Refresh gzip sidecars for every touched file
    for rf in sorted(all_touched):
        if not rf.exists() or rf.name.endswith((".gz", ".br")):
            continue
        if rf.suffix in (".js", ".mjs", ".css", ".svg", ".json"):
            br = rf.with_name(rf.name + ".br")
            if br.exists():
                br.unlink()
            with gzip.open(rf.with_name(rf.name + ".gz"), "wb", compresslevel=6) as fh:
                fh.write(rf.read_bytes())
            stats["sidecars"] += 1

    # Pass 3: Recompute EVERY integrity hash in EVERY manifest JSON in public/packs/
    manifest_jsons = [
        f for f in sorted(packs.rglob("*.json"))
        if "manifest" in f.name and not f.name.endswith((".gz", ".br"))
    ]
    for mf in manifest_jsons:
        try:
            data = json.loads(mf.read_text(encoding="utf-8"))
        except Exception:
            continue
        changed = False

        def walk(node):
            nonlocal changed
            if isinstance(node, dict):
                fpath = node.get("file")
                if isinstance(fpath, str) and "integrity" in node:
                    disk = packs / fpath.lstrip("/")
                    if disk.is_file():
                        actual = sha384_sri(disk)
                        if node["integrity"] != actual:
                            node["integrity"] = actual
                            changed = True
                            stats["sri_updated"] += 1
                for v in node.values():
                    walk(v)
            elif isinstance(node, list):
                for item in node:
                    walk(item)

        walk(data)
        if changed:
            mf.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
            refresh_sidecars(mf)
            log(f"updated SRI hashes in {mf.relative_to(packs)}")

    # Self-verify zero SRI mismatches across manifests!
    for mf in manifest_jsons:
        try:
            data = json.loads(mf.read_text(encoding="utf-8"))
        except Exception:
            continue

        def verify(node):
            if isinstance(node, dict):
                fpath = node.get("file")
                if isinstance(fpath, str) and "integrity" in node:
                    disk = packs / fpath.lstrip("/")
                    if disk.is_file():
                        actual = sha384_sri(disk)
                        if node["integrity"] != actual:
                            raise RuntimeError(f"SRI mismatch in {mf}: {fpath} expected={node['integrity']} actual={actual}")
                for v in node.values():
                    verify(v)
            elif isinstance(node, list):
                for item in node:
                    verify(item)

        verify(data)
    log("SRI_SELF_VERIFY_OK")


def main() -> int:
    log(f"BRAND_DIR={BRAND_DIR} ROOT={ROOT}")
    patch_public_static()
    patch_source_images()
    patch_pack_assets()
    patch_en_yml()
    patch_haml_and_erb_views()
    patch_compiled_js_packs()
    patch_local_handle_display()
    patch_meta_and_source_url()
    cachebust_and_update_sri()
    log(f"DONE stats={json.dumps(stats)} modified_packs={len(modified_pack_files)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
