#!/usr/bin/env python3
"""Deterministic, idempotent white-label patcher for Mastodon v5.0.4 -> JoIn™.

Replaces user-facing Mastodon brand names, logos, favicons, email templates,
OG preview cards, default avatars/headers, empty-state mascot SVGs, and web
manifest links with JoIn™ / Demure Platforms Inc. (© 2027).

Leaves internal Ruby/JS class names, API routes, and ActivityPub protocol
compatibility intact. Removes stale .gz/.br sidecars and recomputes SHA-384
Subresource Integrity hashes in Vite/pack manifests for every modified file.
"""

from __future__ import annotations

import base64
import glob
import gzip
import hashlib
import json
import os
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
stats: dict[str, int] = {"copied": 0, "patched_text": 0, "sidecars_refreshed": 0, "sri_updated": 0}


def log(msg: str) -> None:
    print(f"[join-whitelabel] {msg}", flush=True)


def copy_asset(src_name: str, dst: Path, track_pack: bool = False) -> None:
    src = BRAND_DIR / src_name
    if not src.exists():
        log(f"WARN missing brand source: {src}")
        return
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(src, dst)
    stats["copied"] += 1
    if track_pack:
        modified_pack_files.add(dst.resolve())
        refresh_sidecars(dst)


def refresh_sidecars(path: Path) -> None:
    # Remove stale brotli sidecar and refresh gzip sidecar if either exists
    br = path.with_name(path.name + ".br")
    gz = path.with_name(path.name + ".gz")
    if br.exists():
        br.unlink()
        stats["sidecars_refreshed"] += 1
    if gz.exists():
        data = path.read_bytes()
        with gzip.open(gz, "wb", compresslevel=6) as fh:
            fh.write(data)
        stats["sidecars_refreshed"] += 1


def write_text_if_changed(path: Path, new_text: str, track_pack: bool = False) -> bool:
    old_text = path.read_text(encoding="utf-8", errors="ignore")
    if new_text == old_text:
        return False
    path.write_text(new_text, encoding="utf-8")
    stats["patched_text"] += 1
    if track_pack:
        modified_pack_files.add(path.resolve())
        refresh_sidecars(path)
    return True


def patch_public_static() -> None:
    pub = ROOT / "public"
    direct_files = [
        "favicon.svg",
        "favicon.ico",
        "favicon-16x16.png",
        "favicon-32x32.png",
        "favicon-48x48.png",
        "apple-touch-icon.png",
        "icon-192.png",
        "icon-512.png",
        "og-image.png",
        "default-avatar.png",
        "default-header.png",
        "manifest.json",
        "loading.png",
        "oops.png",
        "join-enhance.js",
        "join-enhance.css",
    ]
    for name in direct_files:
        if (BRAND_DIR / name).exists():
            copy_asset(name, pub / name)
    # Mastodon static defaults (replaces elephant avatars/headers/mascot)
    for target, src in [
        (pub / "avatars" / "original" / "missing.png", "default-avatar.png"),
        (pub / "headers" / "original" / "missing.png", "default-header.png"),
        (pub / "badge.png", "icon-192.png"),
        (pub / "loading.png", "loading.png"),
        (pub / "oops.png", "oops.png"),
    ]:
        if target.parent.exists() or target.name in ("missing.png", "badge.png", "loading.png", "oops.png"):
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
        log("WARN public/packs/assets not found")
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
    # Also handle nested mailer directories inside packs/assets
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


def replace_mastodon_copy(text: str) -> str:
    """Safely replace user-facing Mastodon prose with JoIn™ without touching code keys."""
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
        ("To use the Mastodon web application, please enable JavaScript. Alternatively, try one of the <a href=\"%{apps_path}\">native apps</a> for Mastodon for your platform.", f"To use {SITE_TM}, please enable JavaScript in your browser."),
        ("begin using Mastodon.", f"begin using {SITE_NAME}."),
        ("without a Mastodon account", f"without a {SITE_NAME} account"),
        ("creating a Mastodon account", f"creating a {SITE_NAME} account"),
        ("Your draft will be lost if you leave Mastodon.", f"Your draft will be lost if you leave {SITE_NAME}."),
        ("Open URL in Mastodon", f"Open URL in {SITE_NAME}"),
        ("Mastodon cannot inform users", f"{SITE_NAME} cannot inform users"),
        ("other Mastodon servers", f"other connected networks"),
        ("use Mastodon through", f"use {SITE_NAME} through"),
        ("shared on Mastodon", f"shared on {SITE_NAME}"),
        ("outside of Mastodon", f"outside of {SITE_NAME}"),
        ("stored in Mastodon", f"stored in {SITE_NAME}"),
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
        ("on Mastodon", f"on {SITE_NAME}"),
        ("to Mastodon", f"to {SITE_NAME}"),
        ("with Mastodon", f"with {SITE_NAME}"),
        ("from Mastodon", f"from {SITE_NAME}"),
        ("powered by Mastodon", f"operated by {COMPANY}"),
        ("Powered by Mastodon", f"Operated by {COMPANY}"),
    ]
    for old, new in pairs:
        text = text.replace(old, new)
    return text


def patch_en_yml() -> None:
    yml_path = ROOT / "config" / "locales" / "en.yml"
    if not yml_path.exists():
        log("WARN config/locales/en.yml missing")
        return
    lines = yml_path.read_text(encoding="utf-8").splitlines(keepends=True)
    out: list[str] = []
    # Only touch YAML scalar values (never keys, never comments defining YAML anchors)
    for line in lines:
        if line.lstrip().startswith("#") or ":" not in line:
            out.append(line)
            continue
        key, sep, val = line.partition(":")
        # Keep keys with mastodon untouched
        new_val = replace_mastodon_copy(val)
        # Careful remaining standalone word replacement inside prose values only
        if "Mastodon" in new_val and "Mastodon::" not in new_val and "mastodon/" not in new_val:
            new_val = re.sub(r"\bMastodon\b", SITE_NAME, new_val)
        out.append(key + sep + new_val)
    write_text_if_changed(yml_path, "".join(out))
    log("patched config/locales/en.yml")


def patch_haml_and_erb_views() -> None:
    # Mailer layout: JoIn title, JoIn alt, © 2027 Demure Platforms Inc. footer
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
        log("patched mailer.html.haml")

    # Application layout: inject favicon.svg, og meta tags, join-enhance.css & join-enhance.js (external same-origin = CSP safe!)
    app_layout = ROOT / "app" / "views" / "layouts" / "application.html.haml"
    if app_layout.exists():
        t = app_layout.read_text(encoding="utf-8")
        marker = "join-enhance.js"
        if marker not in t:
            inject = (
                "    %link{ rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' }\n"
                "    %link{ rel: 'shortcut icon', href: '/favicon.ico' }\n"
                f"    %meta{{ name: 'copyright', content: '{COPYRIGHT}' }}\n"
                f"    %meta{{ name: 'author', content: '{COMPANY}' }}\n"
                f"    %meta{{ property: 'og:site_name', content: '{SITE_TM}' }}\n"
                "    %link{ rel: 'stylesheet', href: '/join-enhance.css' }\n"
                "    %script{ src: '/join-enhance.js', defer: true }\n"
            )
            if "%body" in t:
                t = t.replace("  %body", inject + "  %body", 1)
            elif "= yield :header_tags" in t:
                t = t.replace("= yield :header_tags", "= yield :header_tags\n" + inject, 1)
        t = t.replace("alt: 'Mastodon'", f"alt: '{SITE_NAME}'")
        t = replace_mastodon_copy(t)
        write_text_if_changed(app_layout, t)
        log("patched application.html.haml")

    # Other layouts & auth/shared views: replace Mastodon prose/titles/alts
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
        # Inject join-enhance assets into auth/modal/public layouts too
        if p.parent == ROOT / "app" / "views" / "layouts" and p.name in ("auth.html.haml", "modal.html.haml", "public.html.haml"):
            if "join-enhance.css" not in t and "  %body" in t:
                t = t.replace(
                    "  %body",
                    "    %link{ rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' }\n"
                    "    %link{ rel: 'stylesheet', href: '/join-enhance.css' }\n"
                    "    %script{ src: '/join-enhance.js', defer: true }\n"
                    "  %body",
                    1,
                )
        if t != orig:
            write_text_if_changed(p, t)

    # Web manifest jbuilder — remove Mastodon app store links
    for mj in list((ROOT / "app" / "views").rglob("*manifest*.jbuilder")):
        t = mj.read_text(encoding="utf-8", errors="ignore")
        new_t = t
        new_t = re.sub(r"json\.prefer_related_applications\s+true", "json.prefer_related_applications false", new_t)
        new_t = re.sub(r"json\.related_applications\s+.*?\]\s*\)", "json.related_applications []", new_t, flags=re.S)
        # Clean fallback if multiline block
        if "org.joinmastodon.android" in new_t:
            new_t = new_t.replace("https://play.google.com/store/apps/details?id=org.joinmastodon.android", f"https://{DOMAIN}")
            new_t = new_t.replace("https://apps.apple.com/us/app/mastodon-for-iphone/id1571998974", f"https://{DOMAIN}")
            new_t = new_t.replace("https://f-droid.org/en/packages/org.joinmastodon.android/", f"https://{DOMAIN}")
            new_t = new_t.replace("org.joinmastodon.android", "org.demuregram.join")
            new_t = new_t.replace("prefer_related_applications true", "prefer_related_applications false")
        if new_t != t:
            write_text_if_changed(mj, new_t)
            log(f"patched manifest template: {mj.relative_to(ROOT)}")

    # Inline SVG wordmark helper in Ruby helpers (for /auth/sign_in, /auth/sign_up!)
    for hp in (ROOT / "app" / "helpers").rglob("*.rb"):
        t = hp.read_text(encoding="utf-8", errors="ignore")
        orig = t
        if "def wordmark_logo" in t or "logo--wordmark" in t:
            t = t.replace("<title>Mastodon</title>", f"<title>{SITE_TM}</title>")
            t = t.replace("Mastodon", SITE_NAME) if "module " not in t and "class " not in t else t
        if "Mastodon hosted on" in t:
            t = replace_mastodon_copy(t)
        if t != orig:
            write_text_if_changed(hp, t)


def patch_compiled_js_packs() -> None:
    packs = ROOT / "public" / "packs"
    if not packs.exists():
        return
    # 1. Patch English locale pack(s) safely (ONLY string literal values after ":", never keys/identifiers!)
    value_re = re.compile(r'(:")((?:\\.|[^"\\])*)(")')

    def patch_intl_val(m: re.Match[str]) -> str:
        val = replace_mastodon_copy(m.group(2))
        val = re.sub(r"\bMastodon\b", SITE_NAME, val)
        return m.group(1) + val + m.group(3)

    for js in sorted((packs / "intl").glob("en-*.js")) + sorted(packs.glob("intl/en*.js")):
        if js.name.endswith((".gz", ".br")):
            continue
        t = js.read_text(encoding="utf-8", errors="ignore")
        orig = t
        t = value_re.sub(patch_intl_val, t)
        if t != orig:
            write_text_if_changed(js, t, track_pack=True)
            log(f"patched intl pack: {js.relative_to(packs)}")

    # 2. Patch UI bundles for hard-coded Mastodon brand headings / links / alts / defaultMessages
    exact_js_replacements = [
        ("Mastodon v${", f"{SITE_TM} · © 2027 · ${{"),
        ("`Mastodon v${", f"`{SITE_TM} · v${{"),
        ('children:"Mastodon:"', f'children:"{SITE_TM}:"'),
        ('children:"Mastodon"', f'children:"{SITE_NAME}"'),
        ('alt:"Mastodon"', f'alt:"{SITE_NAME}"'),
        ('alt:`Mastodon`', f'alt:`{SITE_NAME}`'),
        ('"aria-label":"Mastodon"', f'"aria-label":"{SITE_NAME}"'),
        ('aria-label:"Mastodon"', f'aria-label:"{SITE_NAME}"'),
        ('"aria-label":`Mastodon`', f'"aria-label":`{SITE_NAME}`'),
        ("https://joinmastodon.org/apps", f"https://{DOMAIN}/creators"),
        ("https://help.joinmastodon.org/", f"https://{DOMAIN}/about"),
        ("https://help.joinmastodon.org", f"https://{DOMAIN}/about"),
        ("https://community.joinmastodon.org/", f"https://{DOMAIN}/legal"),
        ("https://community.joinmastodon.org", f"https://{DOMAIN}/legal"),
        ("https://joinmastodon.org/sponsors#donate", f"https://{DOMAIN}/creators"),
        ("https://joinmastodon.org", f"https://{DOMAIN}/legal"),
        ("powered by ", "by "),
    ]
    for js in sorted(packs.rglob("*.js")):
        if js.name.endswith((".gz", ".br")) or "sw.js" in js.name:
            continue
        t = js.read_text(encoding="utf-8", errors="ignore")
        if not any(k in t for k in ("Mastodon", "joinmastodon.org", "powered by ")):
            continue
        orig = t
        # Skip replacing "powered by " globally unless paired cleanly with brand lockup
        for old, new in exact_js_replacements:
            if old == "powered by ":
                continue
            t = t.replace(old, new)
        t = replace_mastodon_copy(t)
        # Targeted "Mastodon v" in template literals
        t = t.replace("Mastodon v", f"{SITE_TM} ")
        if t != orig:
            write_text_if_changed(js, t, track_pack=True)
            log(f"patched JS chunk: {js.relative_to(packs)}")


def patch_inline_wordmark_svg_files() -> None:
    # Ensure Mastodon's logo SVG helper (if stored as partial or svg in app/javascript) is replaced
    for p in list((ROOT / "app" / "views").rglob("*.svg*")):
        t = p.read_text(encoding="utf-8", errors="ignore")
        if "Mastodon" in t or "logo--wordmark" in t:
            t = t.replace("<title>Mastodon</title>", f"<title>{SITE_TM}</title>")
            write_text_if_changed(p, t)


def patch_meta_and_source_url() -> None:
    # Make InitialState source_url point cleanly to demuregramusa/JoIn (public AGPLv3 fork!)
    for p in list((ROOT / "config").rglob("*.rb")) + list((ROOT / "lib" / "mastodon").rglob("*.rb")):
        if p.name not in ("version.rb", "application.rb", "mastodon.rb"):
            continue
        t = p.read_text(encoding="utf-8", errors="ignore")
        orig = t
        t = t.replace("https://github.com/mastodon/mastodon", SOURCE_REPO_URL)
        t = t.replace("'mastodon/mastodon'", "'demuregramusa/JoIn'")
        t = t.replace('"mastodon/mastodon"', '"demuregramusa/JoIn"')
        if t != orig:
            write_text_if_changed(p, t)
            log(f"updated source url in {p.relative_to(ROOT)}")

    # InitialState presenter: replace Mastodon default strings & source_url cleanly
    for p in (ROOT / "app").rglob("initial_state*.rb"):
        t = p.read_text(encoding="utf-8", errors="ignore")
        orig = t
        t = t.replace("https://github.com/mastodon/mastodon", SOURCE_REPO_URL)
        t = t.replace("Mastodon::Version.source_url", f"'{SOURCE_REPO_URL}'")
        if t != orig:
            write_text_if_changed(p, t)
            log(f"patched presenter {p.relative_to(ROOT)}")


def sha384_sri(path: Path) -> str:
    digest = hashlib.sha384(path.read_bytes()).digest()
    return "sha384-" + base64.b64encode(digest).decode("ascii")


def update_sri_manifests() -> None:
    packs = ROOT / "public" / "packs"
    if not packs.exists():
        return
    # Map web paths like "assets/logo-XXX.svg" or "intl/en-XXX.js" -> new SRI
    sri_by_file: dict[str, str] = {}
    for p in modified_pack_files:
        try:
            rel = p.relative_to(packs).as_posix()
        except ValueError:
            continue
        if p.exists():
            sri_by_file[rel] = sha384_sri(p)
            sri_by_file["/" + "packs/" + rel] = sri_by_file[rel]
            sri_by_file["packs/" + rel] = sri_by_file[rel]

    if not sri_by_file:
        log("no pack files modified; SRI update skipped")
        return

    for mf in list(packs.rglob("*.json")):
        if mf.name.endswith((".gz", ".br")):
            continue
        try:
            data = json.loads(mf.read_text(encoding="utf-8"))
        except Exception:
            continue
        changed = False

        def walk(node):
            nonlocal changed
            if isinstance(node, dict):
                file_key = node.get("file") or node.get("src")
                if isinstance(file_key, str) and "integrity" in node and file_key in sri_by_file:
                    if node["integrity"] != sri_by_file[file_key]:
                        node["integrity"] = sri_by_file[file_key]
                        changed = True
                        stats["sri_updated"] += 1
                for k, v in list(node.items()):
                    if isinstance(k, str) and k in sri_by_file and isinstance(v, dict) and "integrity" in v:
                        if v["integrity"] != sri_by_file[k]:
                            v["integrity"] = sri_by_file[k]
                            changed = True
                            stats["sri_updated"] += 1
                    walk(v)
            elif isinstance(node, list):
                for item in node:
                    walk(item)

        walk(data)
        if changed:
            mf.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
            refresh_sidecars(mf)
            log(f"updated SRI hashes in {mf.relative_to(packs)}")


def main() -> int:
    log(f"BRAND_DIR={BRAND_DIR} ROOT={ROOT}")
    patch_public_static()
    patch_source_images()
    patch_pack_assets()
    patch_en_yml()
    patch_haml_and_erb_views()
    patch_inline_wordmark_svg_files()
    patch_compiled_js_packs()
    patch_meta_and_source_url()
    update_sri_manifests()
    log(f"DONE stats={json.dumps(stats)} modified_packs={len(modified_pack_files)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
