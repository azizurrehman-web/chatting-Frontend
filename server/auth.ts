import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import type {
  AuthChannel,
  OnboardingTokenPayload,
  SessionTokenPayload,
  SessionUser,
} from './types.ts';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const ONBOARDING_TTL_MS = 1000 * 60 * 15; // 15 minutes

function getSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  return configured && configured.length >= 8 ? configured : EPHEMERAL_SECRET;
}

const AVATAR_PALETTE = [
  '#008069',
  '#027EB5',
  '#6D5BD0',
  '#C2410C',
  '#BE185D',
  '#0F766E',
  '#1D4ED8',
  '#9333EA',
  '#B45309',
  '#047857',
];

export function pickAvatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

export function normalizePhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  return `+${digits}`;
}

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return null;
  if (trimmed.length > 120) return null;
  return trimmed;
}

export function formatPhoneDisplay(phone: string): string {
  return phone;
}

export function sanitizeDisplayName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, 40);
}

export function sanitizeDescription(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, 160);
}

export function sanitizeAvatarUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^\/api\/media\/avatar\/avatar_\d{10,16}_[a-f0-9]{12}\.(jpg|jpeg|png|webp|gif)$/.test(trimmed)) {
    return trimmed;
  }
  return undefined;
}

export function generateOtpCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashOtp(phone: string, code: string): string {
  return crypto
    .createHmac('sha256', getSecret())
    .update(`otp:${phone}:${code}`)
    .digest('hex');
}

export function verifyOtpHash(phone: string, code: string, expectedHash: string): boolean {
  const actual = Buffer.from(hashOtp(phone, code), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function base64UrlEncode(input: string): string {
  return Buffer.from(input, 'utf8').toString('base64url');
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

function sign(encodedPayload: string): string {
  return crypto
    .createHmac('sha256', getSecret())
    .update(encodedPayload)
    .digest('base64url');
}

function verifySignedPayload<T>(token: string | undefined | null): T | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  const expectedSig = sign(encoded);
  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (providedBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

  try {
    return JSON.parse(base64UrlDecode(encoded)) as T;
  } catch {
    return null;
  }
}

export function issueSessionToken(user: SessionUser): string {
  const now = Date.now();
  const payload: SessionTokenPayload = {
    userId: user.id,
    phone: user.phone,
    email: user.email,
    authProvider: user.authProvider,
    displayName: user.displayName,
    avatarColor: user.avatarColor,
    avatarUrl: user.avatarUrl,
    description: user.description,
    iat: now,
    exp: now + TOKEN_TTL_MS,
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  return `${encoded}.${sign(encoded)}`;
}

export function verifySessionToken(token: string | undefined | null): SessionUser | null {
  const parsed = verifySignedPayload<SessionTokenPayload>(token);
  if (
    !parsed ||
    !parsed.userId ||
    (!parsed.phone && !parsed.email) ||
    !parsed.displayName ||
    !parsed.avatarColor ||
    typeof parsed.exp !== 'number'
  ) {
    return null;
  }
  if (Date.now() > parsed.exp) return null;
  return {
    id: parsed.userId,
    phone: parsed.phone,
    email: parsed.email,
    authProvider: parsed.authProvider,
    displayName: parsed.displayName,
    avatarColor: parsed.avatarColor,
    avatarUrl: sanitizeAvatarUrl(parsed.avatarUrl),
    description:
      typeof parsed.description === 'string'
        ? sanitizeDescription(parsed.description)
        : undefined,
  };
}

export function issueOnboardingToken(channel: AuthChannel, target: string): string {
  const now = Date.now();
  const payload: OnboardingTokenPayload = {
    purpose: 'onboarding',
    channel,
    target,
    iat: now,
    exp: now + ONBOARDING_TTL_MS,
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  return `${encoded}.${sign(encoded)}`;
}

export function verifyOnboardingToken(
  token: string | undefined | null,
): { channel: AuthChannel; target: string } | null {
  const parsed = verifySignedPayload<OnboardingTokenPayload>(token);
  if (
    !parsed ||
    parsed.purpose !== 'onboarding' ||
    (parsed.channel !== 'phone' && parsed.channel !== 'email') ||
    !parsed.target ||
    typeof parsed.exp !== 'number'
  ) {
    return null;
  }
  if (Date.now() > parsed.exp) return null;
  return { channel: parsed.channel, target: parsed.target };
}

export function extractBearerToken(headerValue: string | undefined): string | null {
  if (!headerValue || typeof headerValue !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(headerValue.trim());
  return match ? match[1].trim() : null;
}

export interface AuthenticatedRequest extends Request {
  user?: SessionUser;
}

export function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): void {
  const token = extractBearerToken(req.headers.authorization);
  const user = verifySessionToken(token);
  if (!user) {
    res.status(401).json({ error: 'Valid Bearer session token required' });
    return;
  }
  req.user = user;
  next();
}
