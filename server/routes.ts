import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';
import {
  extractBearerToken,
  generateOtpCode,
  hashOtp,
  issueOnboardingToken,
  issueSessionToken,
  normalizeEmail,
  normalizePhone,
  requireAuth,
  sanitizeAvatarUrl,
  sanitizeDescription,
  sanitizeDisplayName,
  verifyOnboardingToken,
  verifyOtpHash,
  verifySessionToken,
  type AuthenticatedRequest,
} from './auth.ts';
import { isEmailConfigured, sendOtpEmail } from './email.ts';
import { isSmsConfigured, sendOtpSms } from './sms.ts';
import type { RealtimeHub } from './socket.ts';
import { store } from './store.ts';
import type { AuthChannel, RoomKind, SessionUser } from './types.ts';
import {
  avatarUpload,
  getAvatarContentType,
  getContentTypeForFilename,
  inferMediaKind,
  mediaUpload,
  resolveSafeAvatarPath,
  resolveSafeMediaPath,
  sanitizeWaveform,
} from './upload.ts';

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

interface OtpChallenge {
  hash: string;
  expiresAt: number;
  attempts: number;
  sentAt: number;
}

const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const otpChallenges = new Map<string, OtpChallenge>();

function getIceServers(): RTCIceServer[] {
  const raw = process.env.ICE_SERVERS_JSON?.trim();
  if (!raw) return DEFAULT_ICE_SERVERS;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
    return DEFAULT_ICE_SERVERS;
  } catch {
    return DEFAULT_ICE_SERVERS;
  }
}

function resolveAuthTarget(body: Record<string, unknown> | undefined): {
  channel: AuthChannel;
  target: string;
} | null {
  const rawChannel = body?.channel;
  const wantEmail =
    rawChannel === 'email' ||
    (rawChannel !== 'phone' && typeof body?.email === 'string' && body.email.trim().length > 0);

  if (wantEmail) {
    const email = normalizeEmail(body?.email);
    return email ? { channel: 'email', target: email } : null;
  }
  const phone = normalizePhone(body?.phone);
  return phone ? { channel: 'phone', target: phone } : null;
}

export function createApiRouter(hub: RealtimeHub): express.Router {
  const router = express.Router();
  const bootedAt = Date.now();

  // 1. Public Health, WebRTC Config, and Docs
  router.get('/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      uptimeSec: Math.round((Date.now() - bootedAt) / 1000),
      onlineUsers: hub.getOnlineCount(),
      roomCount: store.getRoomCount(),
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/webrtc/config', (_req: Request, res: Response) => {
    res.json({ iceServers: getIceServers() });
  });

  router.get('/docs/readme', (_req: Request, res: Response) => {
    const readmePath = path.resolve(process.cwd(), 'README.md');
    if (!fs.existsSync(readmePath)) {
      res.status(404).type('text/plain').send('README.md not found');
      return;
    }
    res.type('text/plain; charset=utf-8').send(fs.readFileSync(readmePath, 'utf8'));
  });

  // 2. Phone Number (SMS) OR Google Gmail (SMTP) OTP Authentication
  router.post('/auth/request-otp', async (req: Request, res: Response) => {
    const resolved = resolveAuthTarget(req.body);
    if (!resolved) {
      res.status(400).json({
        error:
          req.body?.channel === 'email'
            ? 'Enter a valid Gmail / email address.'
            : 'Enter a valid phone number (7 to 15 digits).',
      });
      return;
    }

    const { channel, target } = resolved;
    const challengeKey = `${channel}:${target}`;
    const code = generateOtpCode();

    if (channel === 'phone') {
      if (!isSmsConfigured()) {
        res.status(503).json({
          error:
            'SMS gateway is not configured yet. Add TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER in server secrets so OTP codes are sent only to your phone number.',
        });
        return;
      }
      try {
        await sendOtpSms(target, code);
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Unable to send SMS verification code.',
        });
        return;
      }
    } else {
      if (!isEmailConfigured()) {
        res.status(503).json({
          error:
            'Gmail/Email OTP is not configured yet. Add SMTP_USER and SMTP_PASS (Gmail App Password) in server secrets so OTP codes are sent only to your Gmail inbox.',
        });
        return;
      }
      try {
        await sendOtpEmail(target, code);
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Unable to send Gmail verification code.',
        });
        return;
      }
    }

    otpChallenges.set(challengeKey, {
      hash: hashOtp(challengeKey, code),
      expiresAt: Date.now() + OTP_TTL_MS,
      attempts: 0,
      sentAt: Date.now(),
    });

    const existing =
      channel === 'phone'
        ? store.findAccountByPhone(target)
        : store.findAccountByEmail(target);

    // Never return OTP codes in HTTP responses or logs — SMS / Gmail inbox only.
    res.json({
      ok: true,
      channel,
      target,
      expiresInSec: Math.round(OTP_TTL_MS / 1000),
      isExistingUser: Boolean(existing),
    });
  });

  router.post('/auth/verify-otp', (req: Request, res: Response) => {
    const resolved = resolveAuthTarget(req.body);
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (!resolved || !/^\d{6}$/.test(code)) {
      res.status(400).json({ error: 'Enter the 6-digit verification code.' });
      return;
    }

    const { channel, target } = resolved;
    const challengeKey = `${channel}:${target}`;
    const challenge = otpChallenges.get(challengeKey);
    if (!challenge) {
      res.status(400).json({ error: 'Request a new verification code first.' });
      return;
    }
    if (Date.now() > challenge.expiresAt) {
      otpChallenges.delete(challengeKey);
      res.status(400).json({ error: 'Verification code expired. Please request a new one.' });
      return;
    }
    if (challenge.attempts >= OTP_MAX_ATTEMPTS) {
      otpChallenges.delete(challengeKey);
      res.status(429).json({ error: 'Too many invalid attempts. Request a new code.' });
      return;
    }

    challenge.attempts += 1;
    if (!verifyOtpHash(challengeKey, code, challenge.hash)) {
      res.status(401).json({ error: 'Incorrect verification code. Please try again.' });
      return;
    }

    otpChallenges.delete(challengeKey);
    const existing =
      channel === 'phone'
        ? store.findAccountByPhone(target)
        : store.findAccountByEmail(target);

    if (existing && existing.displayName) {
      const user: SessionUser = {
        id: existing.id,
        phone: existing.phone,
        email: existing.email,
        authProvider: existing.authProvider,
        displayName: existing.displayName,
        avatarColor: existing.avatarColor,
        avatarUrl: existing.avatarUrl,
        description: existing.description,
      };
      const token = issueSessionToken(user);
      res.json({
        isNewUser: false,
        token,
        user,
        onboardingToken: issueOnboardingToken(channel, target),
      });
      return;
    }

    res.json({
      isNewUser: true,
      channel,
      target,
      onboardingToken: issueOnboardingToken(channel, target),
    });
  });

  router.post('/auth/complete-profile', (req: Request, res: Response) => {
    const onboardingToken =
      typeof req.body?.onboardingToken === 'string' ? req.body.onboardingToken : '';
    const verified = verifyOnboardingToken(onboardingToken);
    if (!verified) {
      res.status(401).json({ error: 'Verification session expired. Verify again.' });
      return;
    }

    const displayName = sanitizeDisplayName(req.body?.displayName);
    if (displayName.length < 2) {
      res.status(400).json({ error: 'Please enter a name of at least 2 characters.' });
      return;
    }

    const avatarUrl = sanitizeAvatarUrl(req.body?.avatarUrl);
    const description = sanitizeDescription(req.body?.description);
    const account = store.upsertAccount({
      phone: verified.channel === 'phone' ? verified.target : undefined,
      email: verified.channel === 'email' ? verified.target : undefined,
      authProvider: verified.channel === 'email' ? 'google' : 'phone',
      displayName,
      avatarUrl,
      description: description || 'Hey there! I am using HM Chat.',
    });

    const user: SessionUser = {
      id: account.id,
      phone: account.phone,
      email: account.email,
      authProvider: account.authProvider,
      displayName: account.displayName,
      avatarColor: account.avatarColor,
      avatarUrl: account.avatarUrl,
      description: account.description,
    };
    const token = issueSessionToken(user);
    hub.notifyNewAccount(user);
    res.status(201).json({ token, user });
  });

  // 3. Avatar DP Upload & Safe Serving (authenticated OR onboarding token)
  router.post(
    '/media/avatar',
    (req: Request, res: Response, next: NextFunction) => {
      const bearer = extractBearerToken(req.headers.authorization);
      const sessionUser = verifySessionToken(bearer);
      const onboardingHeader =
        typeof req.headers['x-onboarding-token'] === 'string'
          ? req.headers['x-onboarding-token']
          : '';
      const onboardingVerified = verifyOnboardingToken(onboardingHeader);

      if (!sessionUser && !onboardingVerified) {
        res.status(401).json({ error: 'Authentication or verification required.' });
        return;
      }

      avatarUpload.single('file')(req, res, (err: unknown) => {
        if (err) {
          const message = err instanceof Error ? err.message : 'Unable to upload DP image';
          res.status(400).json({ error: message });
          return;
        }
        next();
      });
    },
    (req: Request, res: Response) => {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Please choose an image file.' });
        return;
      }
      res.status(201).json({
        avatarUrl: `/api/media/avatar/${file.filename}`,
      });
    },
  );

  router.get('/media/avatar/:filename', (req: Request, res: Response) => {
    const filename = req.params.filename;
    const safePath = resolveSafeAvatarPath(filename);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({ error: 'Avatar not found' });
      return;
    }
    res.setHeader('Content-Type', getAvatarContentType(filename));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    fs.createReadStream(safePath).pipe(res);
  });

  // 4. HTTP Range Streaming for uploaded voice/audio/video files
  router.get('/media/:filename', (req: Request, res: Response) => {
    const filename = req.params.filename;
    const safePath = resolveSafeMediaPath(filename);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({ error: 'Media file not found' });
      return;
    }

    const stat = fs.statSync(safePath);
    const fileSize = stat.size;
    const contentType = getContentTypeForFilename(filename);
    const range = req.headers.range;

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');

    if (!range) {
      res.writeHead(200, {
        'Content-Length': fileSize,
        'Content-Type': contentType,
      });
      fs.createReadStream(safePath).pipe(res);
      return;
    }

    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!match) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }

    let start = match[1] ? Number.parseInt(match[1], 10) : 0;
    let end = match[2] ? Number.parseInt(match[2], 10) : fileSize - 1;
    if (!match[1] && match[2]) {
      const suffixLength = Number.parseInt(match[2], 10);
      start = Math.max(0, fileSize - suffixLength);
      end = fileSize - 1;
    }

    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      end >= fileSize ||
      start > end
    ) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }

    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Content-Length': chunkSize,
      'Content-Type': contentType,
    });
    fs.createReadStream(safePath, { start, end }).pipe(res);
  });

  // Protected API routes below
  router.patch('/profile', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const displayName =
      req.body?.displayName !== undefined
        ? sanitizeDisplayName(req.body.displayName)
        : undefined;
    if (displayName !== undefined && displayName.length < 2) {
      res.status(400).json({ error: 'Display name must be at least 2 characters.' });
      return;
    }
    const avatarPatch =
      req.body?.avatarUrl === null
        ? null
        : req.body?.avatarUrl !== undefined
          ? sanitizeAvatarUrl(req.body.avatarUrl)
          : undefined;
    const descriptionPatch =
      req.body?.description !== undefined
        ? sanitizeDescription(req.body.description)
        : undefined;

    const updated = store.updateAccountProfile(req.user!.id, {
      displayName,
      avatarUrl: avatarPatch,
      description: descriptionPatch,
    });
    if (!updated) {
      res.status(404).json({ error: 'Account not found' });
      return;
    }

    const user: SessionUser = {
      id: updated.id,
      phone: updated.phone,
      email: updated.email,
      authProvider: updated.authProvider,
      displayName: updated.displayName,
      avatarColor: updated.avatarColor,
      avatarUrl: updated.avatarUrl,
      description: updated.description,
    };
    const token = issueSessionToken(user);
    hub.broadcastProfileUpdate(user);
    res.json({ token, user });
  });

  router.get('/contacts', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ contacts: hub.enrichContacts(req.user!.id) });
  });

  router.post('/contacts', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const contactName = sanitizeDisplayName(req.body?.name);
    if (contactName.length < 1) {
      res.status(400).json({ error: 'Enter a contact name.' });
      return;
    }

    const rawIdentifier =
      typeof req.body?.email === 'string' && req.body.email.trim()
        ? req.body.email
        : typeof req.body?.phone === 'string'
          ? req.body.phone
          : '';

    const isEmail = rawIdentifier.includes('@');
    const phone = isEmail ? undefined : (normalizePhone(rawIdentifier) ?? undefined);
    const email = isEmail ? (normalizeEmail(rawIdentifier) ?? undefined) : undefined;

    if (!phone && !email) {
      res.status(400).json({ error: 'Enter a valid phone number or Gmail address.' });
      return;
    }
    if ((phone && phone === req.user!.phone) || (email && email === req.user!.email)) {
      res.status(400).json({ error: 'You cannot add your own account as a contact.' });
      return;
    }

    const { contact } = store.addContactForUser({
      ownerId: req.user!.id,
      contactName,
      phone,
      email,
    });
    const enriched = hub.enrichContacts(req.user!.id).find((c) => c.id === contact.id);
    res.status(201).json({ contact: enriched });
  });

  router.delete(
    '/contacts/:contactId',
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const removed = store.deleteContactForUser(req.user!.id, req.params.contactId);
      if (!removed) {
        res.status(404).json({ error: 'Contact not found' });
        return;
      }
      res.json({ ok: true });
    },
  );

  router.get('/users', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
    res.json({ users: hub.getOnlineUsers() });
  });

  router.get('/rooms', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const rooms = hub.getRoomSummariesForUser(req.user!.id);
    res.json({ rooms });
  });

  router.post('/rooms', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!name || name.length < 2) {
      res.status(400).json({ error: 'Room name must be at least 2 characters.' });
      return;
    }
    const kind: RoomKind =
      req.body?.kind === 'voice' || req.body?.kind === 'video' ? req.body.kind : 'text';
    const room = store.createRoom({
      name,
      description: typeof req.body?.description === 'string' ? req.body.description : '',
      kind,
      createdBy: req.user!.id,
    });
    hub.broadcastRoomCreated(room.id);
    res.status(201).json({ room: hub.buildRoomSummary(room.id, req.user!.id) });
  });

  router.get(
    '/rooms/:roomId/messages',
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const roomId = req.params.roomId;
      if (!store.canAccessRoom(roomId, req.user!.id)) {
        res.status(404).json({ error: 'Room not found or access denied' });
        return;
      }
      const limit = Number(req.query.limit) || 80;
      const before = typeof req.query.before === 'string' ? req.query.before : undefined;
      const messages = store.getMessages(roomId, { limit, before });
      res.json({ messages });
    },
  );

  router.delete(
    '/rooms/:roomId/messages/:messageId',
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const { roomId, messageId } = req.params;
      if (!store.canAccessRoom(roomId, req.user!.id)) {
        res.status(404).json({ error: 'Room not found or access denied' });
        return;
      }
      const result = store.softDeleteMessage(roomId, messageId, req.user!.id);
      if (!result) {
        res.status(403).json({ error: 'Message not found or not owned by you' });
        return;
      }
      hub.broadcastMessageDeleted(roomId, messageId, result.deletedAt);
      res.json({ ok: true, deletedAt: result.deletedAt });
    },
  );

  router.get('/calls', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const limit = Number(req.query.limit) || 100;
    res.json({ calls: store.getCallLogs(limit) });
  });

  // 5. Multipart Media Upload
  router.post(
    '/media/upload',
    requireAuth,
    (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      mediaUpload.single('file')(req, res, (err: unknown) => {
        if (err) {
          const message =
            err instanceof Error ? err.message : 'Unable to upload media file';
          res.status(400).json({ error: message });
          return;
        }
        next();
      });
    },
    (req: AuthenticatedRequest, res: Response) => {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Multipart field "file" is required.' });
        return;
      }

      const kind = inferMediaKind(req.body?.kind, file.mimetype);
      const rawDuration = Number(req.body?.durationSec);
      const durationSec =
        Number.isFinite(rawDuration) && rawDuration >= 0
          ? Number(rawDuration.toFixed(1))
          : undefined;
      const waveform = sanitizeWaveform(req.body?.waveform);

      const media = {
        id: `med_${crypto.randomBytes(6).toString('hex')}`,
        filename: file.filename,
        originalName: path.basename(file.originalname || file.filename).slice(0, 120),
        url: `/api/media/${file.filename}`,
        mimeType: getContentTypeForFilename(file.filename, file.mimetype),
        size: file.size,
        kind,
        durationSec,
        waveform,
      };

      res.status(201).json({ media });
    },
  );

  return router;
}
