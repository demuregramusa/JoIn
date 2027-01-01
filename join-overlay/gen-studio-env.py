#!/usr/bin/env python3
"""Idempotently generate/update /opt/join-mastodon/.env.studio (mode 0600).

Reads DB_* and LOCAL_DOMAIN from .env.production and OAuth creds from an
ephemeral file created via rails runner, preserving any existing Stripe keys
and session secret. Never prints secret values.
"""

import os
import secrets
import sys


def read_env(path: str) -> dict[str, str]:
    data: dict[str, str] = {}
    if not path or not os.path.exists(path):
        return data
    with open(path, "r", encoding="utf-8") as fh:
        for raw in fh:
            line = raw.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            data[k.strip()] = v.strip().strip('"').strip("'")
    return data


def main() -> int:
    if len(sys.argv) < 3:
        raise SystemExit("Usage: gen-studio-env.py <studio_env_path> <mastodon_env_path> [oauth_env_path]")

    studio_path = sys.argv[1]
    mast_path = sys.argv[2]
    oauth_path = sys.argv[3] if len(sys.argv) > 3 else ""

    existing = read_env(studio_path)
    mast = read_env(mast_path)
    oauth = read_env(oauth_path)

    out = dict(existing)
    out["PORT"] = "3032"
    out["LOCAL_DOMAIN"] = mast.get("LOCAL_DOMAIN") or "join.demuregram.org"
    out["STUDIO_BASE_URL"] = f"https://{out['LOCAL_DOMAIN']}"
    out["MASTODON_INTERNAL_URL"] = "http://web:3000"
    out["DB_HOST"] = mast.get("DB_HOST") or "db"
    out["DB_PORT"] = mast.get("DB_PORT") or "5432"
    out["DB_NAME"] = mast.get("DB_NAME") or "mastodon_production"
    out["DB_USER"] = mast.get("DB_USER") or "mastodon"
    if mast.get("DB_PASS"):
        out["DB_PASS"] = mast["DB_PASS"]
    out.setdefault("JOIN_PLATFORM_FEE_BPS", "1000")
    out.setdefault("MAX_VIDEO_UPLOAD_MB", "250")
    if not out.get("STUDIO_SESSION_SECRET"):
        out["STUDIO_SESSION_SECRET"] = secrets.token_hex(32)
    if oauth.get("JOIN_OAUTH_CLIENT_ID"):
        out["JOIN_OAUTH_CLIENT_ID"] = oauth["JOIN_OAUTH_CLIENT_ID"]
    if oauth.get("JOIN_OAUTH_CLIENT_SECRET"):
        out["JOIN_OAUTH_CLIENT_SECRET"] = oauth["JOIN_OAUTH_CLIENT_SECRET"]

    # Preserve placeholders for Stripe (never fabricate fake keys!)
    out.setdefault("STRIPE_SECRET_KEY", "")
    out.setdefault("STRIPE_WEBHOOK_SECRET", "")
    out.setdefault("STRIPE_PUBLISHABLE_KEY", "")

    tmp = studio_path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        for k in sorted(out.keys()):
            val = out[k].replace("\n", "")
            fh.write(f"{k}={val}\n")
    os.chmod(tmp, 0o600)
    os.replace(tmp, studio_path)

    stripe_state = "configured" if (out.get("STRIPE_SECRET_KEY") and out.get("STRIPE_WEBHOOK_SECRET")) else "unconfigured"
    oauth_state = "configured" if (out.get("JOIN_OAUTH_CLIENT_ID") and out.get("JOIN_OAUTH_CLIENT_SECRET")) else "missing"
    print(f"STUDIO_ENV_READY keys={len(out)} oauth={oauth_state} stripe={stripe_state} fee_bps={out['JOIN_PLATFORM_FEE_BPS']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
