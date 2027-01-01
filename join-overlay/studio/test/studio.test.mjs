import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { computeSplit, formatUsd, getConfig, getReadiness } from '../src/config.mjs';
import { safeReturnPath, signState, verifyState } from '../src/auth.mjs';
import { extForImageMime, extForVideoMime, resolveSafeStoragePath, streamFileWithRange } from '../src/media-store.mjs';
import { renderLegalPage } from '../src/ui/pages.mjs';
import { renderLayout } from '../src/ui/layout.mjs';

test('90/10 revenue split math is exact and integer-safe', () => {
  const s1 = computeSplit(999, 1000);
  assert.deepEqual(s1, { grossCents: 999, platformFeeCents: 99, creatorNetCents: 900 });
  assert.equal(s1.platformFeeCents + s1.creatorNetCents, s1.grossCents);

  const s2 = computeSplit(2500, 1000);
  assert.deepEqual(s2, { grossCents: 2500, platformFeeCents: 250, creatorNetCents: 2250 });

  assert.equal(formatUsd(999), '$9.99');
});

test('readiness honestly reports missing Stripe & OAuth keys', () => {
  const cfg = getConfig({ LOCAL_DOMAIN: 'join.demuregram.org' });
  const r = getReadiness(cfg);
  assert.equal(r.stripeConfigured, false);
  assert.equal(r.paymentsMode, 'unconfigured');
  assert.deepEqual(r.missingStripe, ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET']);
  assert.equal(r.oauthConfigured, false);
  assert.equal(cfg.copyrightLine, '© 2027 Demure Platforms Inc.');
});

test('OAuth state HMAC signing blocks tampering & open redirects', () => {
  const secret = 'test-secret-123';
  const tok = signState({ nonce: 'abc', next: '/creators?tab=videos' }, secret);
  const ok = verifyState(tok, secret);
  assert.equal(ok.next, '/creators?tab=videos');
  assert.equal(verifyState(tok + 'x', secret), null);
  assert.equal(verifyState(tok, 'wrong-secret'), null);

  assert.equal(safeReturnPath('/creators'), '/creators');
  assert.equal(safeReturnPath('//evil.com'), '/creators');
  assert.equal(safeReturnPath('https://evil.com'), '/creators');
  assert.equal(safeReturnPath('/\\evil'), '/creators');
});

test('storage path traversal is blocked and MIME allowlists reject unsafe files', () => {
  const dir = '/data/creator-media';
  assert.equal(resolveSafeStoragePath(dir, '../../etc/passwd'), path.join(dir, 'passwd'));
  assert.equal(extForVideoMime('video/mp4'), '.mp4');
  assert.equal(extForVideoMime('application/x-sh'), null);
  assert.equal(extForImageMime('image/webp'), '.webp');
  assert.equal(extForImageMime('text/html'), null);
});

test('HTTP 206 byte-range streaming slices exact bytes', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'join-range-'));
  const fp = path.join(tmp, 'sample.mp4');
  fs.writeFileSync(fp, '0123456789ABCDEF');

  let statusCode = 0;
  const headers = {};
  const chunks = [];
  const res = {
    status(c) { statusCode = c; return this; },
    setHeader(k, v) { headers[k] = v; },
    json(o) { return o; },
    end() {},
    on() {},
    once() {},
    emit() {},
    write(buf) { chunks.push(buf); return true; },
  };
  streamFileWithRange({ headers: { range: 'bytes=2-5' } }, res, fp, 'video/mp4');
  return new Promise((resolve) => setTimeout(() => {
    assert.equal(statusCode, 206);
    assert.equal(headers['Content-Range'], 'bytes 2-5/16');
    assert.equal(headers['Content-Length'], '4');
    assert.equal(Buffer.concat(chunks).toString('utf8'), '2345');
    fs.rmSync(tmp, { recursive: true, force: true });
    resolve();
  }, 50));
});

test('SSR layout and legal page show JoIn™ and © 2027 Demure Platforms Inc. with zero Mastodon copy', () => {
  const cfg = getConfig({ LOCAL_DOMAIN: 'join.demuregram.org' });
  const html = renderLayout({
    title: 'Creator Studio',
    activeNav: 'creators',
    session: null,
    cfg,
    bodyHtml: renderLegalPage({ cfg }),
  });
  assert.match(html, /JoIn™/);
  assert.match(html, /© 2027 Demure Platforms Inc\./);
  assert.equal(/mastodon/i.test(html), false, 'User-facing HTML must not contain Mastodon');
  assert.match(html, /https:\/\/github\.com\/demuregramusa\/JoIn/);
});
