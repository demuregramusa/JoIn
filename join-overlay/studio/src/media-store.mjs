import fs from 'node:fs';
import path from 'node:path';

const ALLOWED_VIDEO_MIMES = new Map([
  ['video/mp4', '.mp4'],
  ['video/webm', '.webm'],
  ['video/quicktime', '.mov'],
]);

const ALLOWED_IMAGE_MIMES = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
]);

export function resolveSafeStoragePath(mediaDir, storageKey) {
  const base = path.resolve(mediaDir);
  const full = path.resolve(base, path.basename(String(storageKey || '')));
  if (!full.startsWith(base + path.sep)) {
    throw new Error('Invalid storage key');
  }
  return full;
}

export function extForVideoMime(mime) {
  return ALLOWED_VIDEO_MIMES.get(String(mime || '').toLowerCase()) || null;
}

export function extForImageMime(mime) {
  return ALLOWED_IMAGE_MIMES.get(String(mime || '').toLowerCase()) || null;
}

export function ensureMediaDir(mediaDir) {
  fs.mkdirSync(mediaDir, { recursive: true });
}

export function streamFileWithRange(req, res, filePath, mimeType) {
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Media file not found' });
  }
  const stat = fs.statSync(filePath);
  const total = stat.size;
  const range = req.headers.range;

  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', mimeType || 'video/mp4');
  res.setHeader('Cache-Control', 'private, max-age=300');

  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim());
    if (!match) {
      res.setHeader('Content-Range', `bytes */${total}`);
      return res.status(416).end();
    }
    const start = match[1] ? Number.parseInt(match[1], 10) : 0;
    const end = match[2] ? Math.min(Number.parseInt(match[2], 10), total - 1) : total - 1;
    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
      res.setHeader('Content-Range', `bytes */${total}`);
      return res.status(416).end();
    }
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
    res.setHeader('Content-Length', String(end - start + 1));
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return undefined;
  }

  res.status(200);
  res.setHeader('Content-Length', String(total));
  fs.createReadStream(filePath).pipe(res);
  return undefined;
}
