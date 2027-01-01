import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import { parse, serialize } from 'cookie';

export const SESSION_COOKIE = 'join_studio_sid';
const OAUTH_STATE_COOKIE = 'join_studio_oauth_state';
const SESSION_TTL_SEC = 60 * 60 * 24 * 14; // 14 days

export function hashToken(raw) {
  return crypto.createHash('sha256').update(String(raw)).digest('hex');
}

export function signState(payload, secret) {
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret || 'join-state-fallback').update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifyState(token, secret) {
  if (!token || !token.includes('.')) return null;
  const [data, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', secret || 'join-state-fallback').update(data).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

export function safeReturnPath(next) {
  const s = String(next || '/creators').trim();
  if (!s.startsWith('/') || s.startsWith('//') || s.includes('\\')) return '/creators';
  return s;
}

export function buildAuthorizeUrl(cfg, returnTo = '/creators') {
  const nonce = crypto.randomBytes(16).toString('hex');
  const state = signState({ nonce, next: safeReturnPath(returnTo), ts: Date.now() }, cfg.sessionSecret || cfg.oauthClientSecret);
  const redirectUri = `${cfg.baseUrl}/api/creators/auth/callback`;
  const url = new URL(`${cfg.baseUrl}/oauth/authorize`);
  url.searchParams.set('client_id', cfg.oauthClientId);
  url.searchParams.set('scope', 'read write:media write:statuses');
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('state', state);
  return { url: url.toString(), state };
}

export function setStateCookie(res, state) {
  res.append(
    'Set-Cookie',
    serialize(OAUTH_STATE_COOKIE, state, {
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 600,
    }),
  );
}

export function readStateCookie(req) {
  return parse(req.headers.cookie || '')[OAUTH_STATE_COOKIE] || '';
}

export function clearStateCookie(res) {
  res.append(
    'Set-Cookie',
    serialize(OAUTH_STATE_COOKIE, '', { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 0 }),
  );
}

export async function createSession(pool, account) {
  const raw = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(raw);
  const expiresAt = new Date(Date.now() + SESSION_TTL_SEC * 1000);
  await pool.query(
    `INSERT INTO join_monetization.creator_sessions (token_hash, account_id, username, display_name, avatar_url, header_url, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [tokenHash, String(account.id), account.username, account.display_name || account.username, account.avatar || '', account.header || '', expiresAt],
  );
  // Upsert creator profile automatically so every signed-in JoIn user has a storefront ready
  await pool.query(
    `INSERT INTO join_monetization.creator_profiles (account_id, username, display_name, avatar_url, header_url, bio)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (account_id) DO UPDATE SET
       username = EXCLUDED.username,
       display_name = EXCLUDED.display_name,
       avatar_url = EXCLUDED.avatar_url,
       header_url = EXCLUDED.header_url,
       updated_at = NOW()`,
    [
      String(account.id),
      account.username,
      account.display_name || account.username,
      account.avatar || '/default-avatar.png',
      account.header || '/default-header.png',
      stripHtml(account.note || '').slice(0, 600),
    ],
  );
  return { raw, expiresAt };
}

export function setSessionCookie(res, raw) {
  res.append(
    'Set-Cookie',
    serialize(SESSION_COOKIE, raw, {
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/',
      maxAge: SESSION_TTL_SEC,
    }),
  );
}

export function clearSessionCookie(res) {
  res.append(
    'Set-Cookie',
    serialize(SESSION_COOKIE, '', { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 0 }),
  );
}

export async function getSession(pool, req) {
  const cookies = parse(req.headers.cookie || '');
  const raw = cookies[SESSION_COOKIE];
  if (!raw) return null;
  const tokenHash = hashToken(raw);
  const res = await pool.query(
    `SELECT account_id, username, display_name, avatar_url, header_url, expires_at
     FROM join_monetization.creator_sessions
     WHERE token_hash = $1 AND expires_at > NOW()
     LIMIT 1`,
    [tokenHash],
  );
  return res.rows[0] || null;
}

export async function destroySession(pool, req) {
  const raw = parse(req.headers.cookie || '')[SESSION_COOKIE];
  if (!raw) return;
  await pool.query(`DELETE FROM join_monetization.creator_sessions WHERE token_hash = $1`, [hashToken(raw)]);
}

export function stripHtml(input) {
  return String(input || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Performs an HTTP request to JoIn's internal web container while explicitly
 * preserving `Host: <LOCAL_DOMAIN>` and `X-Forwarded-Proto: https`.
 * Node's built-in fetch() (undici) forbids setting the `Host` header, which
 * triggers Rails ActionDispatch::HostAuthorization ("Blocked hosts: web:3000").
 */
export function internalRequest(cfg, pathAndQuery, { method = 'GET', headers = {}, body = null, contentType = 'application/json', timeoutMs = 15_000 } = {}) {
  return new Promise((resolve, reject) => {
    const base = String(cfg.internalApiUrl || 'http://web:3000').replace(/\/+$/, '');
    const target = new URL(pathAndQuery.startsWith('/') ? pathAndQuery : `/${pathAndQuery}`, base);
    const transport = target.protocol === 'https:' ? https : http;

    let payload = null;
    const reqHeaders = {
      Accept: 'application/json',
      Host: cfg.domain,
      'X-Forwarded-Host': cfg.domain,
      'X-Forwarded-Proto': 'https',
      ...headers,
    };

    if (body !== null && body !== undefined) {
      if (contentType === 'application/x-www-form-urlencoded' && typeof body === 'object') {
        payload = Buffer.from(new URLSearchParams(body).toString(), 'utf8');
      } else if (typeof body === 'string') {
        payload = Buffer.from(body, 'utf8');
      } else {
        payload = Buffer.from(JSON.stringify(body), 'utf8');
      }
      reqHeaders['Content-Type'] = contentType;
      reqHeaders['Content-Length'] = String(payload.length);
    }

    const req = transport.request(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port || (target.protocol === 'https:' ? 443 : 80),
        path: `${target.pathname}${target.search}`,
        method,
        headers: reqHeaders,
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = text ? JSON.parse(text) : null;
          } catch {
            json = null;
          }
          const status = res.statusCode || 0;
          resolve({
            ok: status >= 200 && status < 300,
            status,
            text,
            json,
          });
        });
      },
    );

    req.on('timeout', () => {
      req.destroy(new Error(`Internal request timed out after ${timeoutMs}ms`));
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}
