import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';

export const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
export const AVATARS_DIR = path.resolve(UPLOADS_DIR, 'avatars');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(AVATARS_DIR, { recursive: true });

const RAW_MAX_MB = Number(process.env.MAX_MEDIA_SIZE_MB || '50');
export const MAX_MEDIA_SIZE_MB = Number.isFinite(RAW_MAX_MB)
  ? Math.min(Math.max(RAW_MAX_MB, 5), 100)
  : 50;
export const MAX_MEDIA_SIZE_BYTES = MAX_MEDIA_SIZE_MB * 1024 * 1024;
export const MAX_AVATAR_SIZE_BYTES = 5 * 1024 * 1024;

const ALLOWED_MIME_TO_EXT: Record<string, string> = {
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/wave': '.wav',
  'audio/mp4': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/m4a': '.m4a',
  'audio/ogg': '.ogg',
  'audio/opus': '.ogg',
  'audio/webm': '.webm',
  'audio/aac': '.aac',
  'audio/flac': '.flac',
  'audio/x-flac': '.flac',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/ogg': '.ogv',
};

const ALLOWED_EXTS = new Set([
  '.mp3',
  '.wav',
  '.m4a',
  '.ogg',
  '.webm',
  '.aac',
  '.flac',
  '.mp4',
  '.mov',
  '.ogv',
]);

const EXT_TO_CONTENT_TYPE: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.webm': 'audio/webm',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.ogv': 'video/ogg',
};

const AVATAR_MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

const AVATAR_EXT_TO_CONTENT_TYPE: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

const SAFE_FILENAME_RE = /^(voice|audio|video)_\d{10,16}_[a-f0-9]{12}\.(mp3|wav|m4a|ogg|webm|aac|flac|mp4|mov|ogv)$/;
const SAFE_AVATAR_RE = /^avatar_\d{10,16}_[a-f0-9]{12}\.(jpg|jpeg|png|webp|gif)$/;

export function normalizeMimeType(mime: string | undefined): string {
  if (!mime) return '';
  return mime.split(';')[0].trim().toLowerCase();
}

export function inferMediaKind(
  requestedKind: unknown,
  mimeType: string,
): 'voice' | 'audio' | 'video' {
  const norm = normalizeMimeType(mimeType);
  if (norm.startsWith('video/')) return 'video';
  if (requestedKind === 'voice') return 'voice';
  if (requestedKind === 'video') return 'video';
  return 'audio';
}

export function getContentTypeForFilename(filename: string, mimeHint?: string): string {
  const ext = path.extname(filename).toLowerCase();
  if (filename.startsWith('video_') && ext === '.webm') return 'video/webm';
  if (mimeHint && ALLOWED_MIME_TO_EXT[normalizeMimeType(mimeHint)]) {
    return normalizeMimeType(mimeHint);
  }
  return EXT_TO_CONTENT_TYPE[ext] || 'application/octet-stream';
}

export function getAvatarContentType(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  return AVATAR_EXT_TO_CONTENT_TYPE[ext] || 'application/octet-stream';
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    cb(null, UPLOADS_DIR);
  },
  filename: (req, file, cb) => {
    const normMime = normalizeMimeType(file.mimetype);
    const originalExt = path.extname(file.originalname || '').toLowerCase();
    const ext =
      ALLOWED_MIME_TO_EXT[normMime] ||
      (ALLOWED_EXTS.has(originalExt) ? originalExt : '.webm');
    const requestedKind = req.body?.kind;
    const prefix = inferMediaKind(requestedKind, normMime);
    const id = crypto.randomBytes(6).toString('hex');
    cb(null, `${prefix}_${Date.now()}_${id}${ext}`);
  },
});

export const mediaUpload = multer({
  storage,
  limits: {
    fileSize: MAX_MEDIA_SIZE_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const normMime = normalizeMimeType(file.mimetype);
    const originalExt = path.extname(file.originalname || '').toLowerCase();
    if (ALLOWED_MIME_TO_EXT[normMime] || ALLOWED_EXTS.has(originalExt)) {
      cb(null, true);
      return;
    }
    cb(new Error('Unsupported media format. Upload an audio or video file.'));
  },
});

const avatarStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    fs.mkdirSync(AVATARS_DIR, { recursive: true });
    cb(null, AVATARS_DIR);
  },
  filename: (_req, file, cb) => {
    const normMime = normalizeMimeType(file.mimetype);
    const ext = AVATAR_MIME_TO_EXT[normMime] || '.jpg';
    const id = crypto.randomBytes(6).toString('hex');
    cb(null, `avatar_${Date.now()}_${id}${ext}`);
  },
});

export const avatarUpload = multer({
  storage: avatarStorage,
  limits: {
    fileSize: MAX_AVATAR_SIZE_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const normMime = normalizeMimeType(file.mimetype);
    if (AVATAR_MIME_TO_EXT[normMime]) {
      cb(null, true);
      return;
    }
    cb(new Error('Please select a JPG, PNG, WebP, or GIF image for your DP.'));
  },
});

export function resolveSafeMediaPath(filename: string): string | null {
  if (!filename || typeof filename !== 'string') return null;
  if (!SAFE_FILENAME_RE.test(filename)) return null;
  const resolved = path.resolve(UPLOADS_DIR, filename);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) return null;
  return resolved;
}

export function resolveSafeAvatarPath(filename: string): string | null {
  if (!filename || typeof filename !== 'string') return null;
  if (!SAFE_AVATAR_RE.test(filename)) return null;
  const resolved = path.resolve(AVATARS_DIR, filename);
  if (!resolved.startsWith(AVATARS_DIR + path.sep)) return null;
  return resolved;
}

export function sanitizeWaveform(raw: unknown): number[] | undefined {
  if (!raw) return undefined;
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!Array.isArray(parsed)) return undefined;
    const cleaned = parsed
      .slice(0, 64)
      .map((val) => Number(val))
      .filter((num) => Number.isFinite(num))
      .map((num) => Math.min(1, Math.max(0.05, Number(num.toFixed(3)))));
    return cleaned.length > 0 ? cleaned : undefined;
  } catch {
    return undefined;
  }
}
