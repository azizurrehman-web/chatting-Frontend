import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pickAvatarColor } from './auth.ts';
import type {
  CallLogEntry,
  ChatMessage,
  MediaMetadata,
  MessageKind,
  RoomKind,
  RoomRecord,
  SavedContact,
  SessionUser,
  StoreData,
  UserAccount,
} from './types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');

const MAX_MESSAGES_PER_ROOM = 1000;
const MAX_CALL_LOGS = 500;

function createSeedStore(): StoreData {
  const now = new Date();
  const earlier = (minsAgo: number) =>
    new Date(now.getTime() - minsAgo * 60_000).toISOString();

  const rooms: RoomRecord[] = [
    {
      id: 'general',
      name: 'General',
      description: 'Community updates, quick questions, and everyday chat.',
      kind: 'text',
      isDm: false,
      participants: [],
      createdBy: 'system',
      createdAt: earlier(240),
    },
    {
      id: 'voice-lounge',
      name: 'Voice Lounge',
      description: 'Drop in for voice notes, podcasts, or live audio calls.',
      kind: 'voice',
      isDm: false,
      participants: [],
      createdBy: 'system',
      createdAt: earlier(200),
    },
    {
      id: 'video-studio',
      name: 'Video Studio',
      description: 'Share video clips, demos, and start group video rooms.',
      kind: 'video',
      isDm: false,
      participants: [],
      createdBy: 'system',
      createdAt: earlier(160),
    },
  ];

  const messages: Record<string, ChatMessage[]> = {
    general: [
      {
        id: 'msg_welcome_general',
        roomId: 'general',
        senderId: 'system',
        senderName: 'HM Chat',
        senderColor: '#008069',
        kind: 'system',
        text: 'Welcome to General. Save a contact by phone number to start private 1-on-1 chats and calls.',
        reactions: {},
        readBy: [],
        createdAt: earlier(240),
      },
    ],
    'voice-lounge': [
      {
        id: 'msg_welcome_voice',
        roomId: 'voice-lounge',
        senderId: 'system',
        senderName: 'HM Chat',
        senderColor: '#0F766E',
        kind: 'system',
        text: 'Use the microphone button to record a voice note with waveform metadata, or join the group voice call from the top bar.',
        reactions: {},
        readBy: [],
        createdAt: earlier(200),
      },
    ],
    'video-studio': [
      {
        id: 'msg_welcome_video',
        roomId: 'video-studio',
        senderId: 'system',
        senderName: 'HM Chat',
        senderColor: '#027EB5',
        kind: 'system',
        text: 'Record a video message, upload an MP4/WebM clip, or start a live group video call with screen sharing.',
        reactions: {},
        readBy: [],
        createdAt: earlier(160),
      },
    ],
  };

  return {
    rooms,
    messages,
    calls: [],
    accounts: [],
    contacts: {},
  };
}

class JsonStore {
  private data: StoreData;

  constructor() {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    this.data = this.load();
  }

  private load(): StoreData {
    if (!fs.existsSync(STORE_PATH)) {
      const seed = createSeedStore();
      this.persist(seed);
      return seed;
    }

    try {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<StoreData>;
      if (!Array.isArray(parsed.rooms) || !parsed.messages || !Array.isArray(parsed.calls)) {
        const seed = createSeedStore();
        this.persist(seed);
        return seed;
      }
      const migrated: StoreData = {
        rooms: parsed.rooms,
        messages: parsed.messages,
        calls: parsed.calls,
        accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
        contacts:
          parsed.contacts && typeof parsed.contacts === 'object' ? parsed.contacts : {},
      };
      return migrated;
    } catch {
      const seed = createSeedStore();
      this.persist(seed);
      return seed;
    }
  }

  private persist(snapshot: StoreData = this.data): void {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpPath = `${STORE_PATH}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(snapshot, null, 2), 'utf8');
    fs.renameSync(tmpPath, STORE_PATH);
  }

  // --- Accounts ---
  public findAccountByPhone(phone: string): UserAccount | undefined {
    return this.data.accounts.find((acc) => acc.phone && acc.phone === phone);
  }

  public findAccountByEmail(email: string): UserAccount | undefined {
    const lower = email.toLowerCase();
    return this.data.accounts.find((acc) => acc.email && acc.email.toLowerCase() === lower);
  }

  public findAccountById(userId: string): UserAccount | undefined {
    return this.data.accounts.find((acc) => acc.id === userId);
  }

  public upsertAccount(params: {
    phone?: string;
    email?: string;
    authProvider: 'phone' | 'google';
    displayName: string;
    avatarUrl?: string;
    description?: string;
  }): UserAccount {
    const existing = params.phone
      ? this.findAccountByPhone(params.phone)
      : params.email
        ? this.findAccountByEmail(params.email)
        : undefined;
    const now = new Date().toISOString();
    if (existing) {
      existing.displayName = params.displayName;
      if (params.avatarUrl !== undefined) {
        existing.avatarUrl = params.avatarUrl;
      }
      if (params.description !== undefined) {
        existing.description = params.description;
      }
      existing.updatedAt = now;
      this.persist();
      return existing;
    }

    const id = `usr_${crypto.randomBytes(8).toString('hex')}`;
    const seed = params.phone || params.email || id;
    const account: UserAccount = {
      id,
      phone: params.phone,
      email: params.email?.toLowerCase(),
      authProvider: params.authProvider,
      displayName: params.displayName,
      avatarColor: pickAvatarColor(id + seed),
      avatarUrl: params.avatarUrl,
      description: params.description || 'Hey there! I am using HM Chat.',
      createdAt: now,
      updatedAt: now,
    };
    this.data.accounts.push(account);
    this.persist();
    return account;
  }

  public updateAccountProfile(
    userId: string,
    patch: { displayName?: string; avatarUrl?: string | null; description?: string },
  ): UserAccount | null {
    const acc = this.findAccountById(userId);
    if (!acc) return null;
    if (patch.displayName && patch.displayName.length >= 2) {
      acc.displayName = patch.displayName;
    }
    if (patch.avatarUrl === null) {
      acc.avatarUrl = undefined;
    } else if (typeof patch.avatarUrl === 'string') {
      acc.avatarUrl = patch.avatarUrl;
    }
    if (typeof patch.description === 'string') {
      acc.description = patch.description;
    }
    acc.updatedAt = new Date().toISOString();
    this.persist();
    return acc;
  }

  // --- Saved Contacts ---
  public getContactsForUser(ownerId: string): SavedContact[] {
    return this.data.contacts[ownerId] ?? [];
  }

  public addContactForUser(params: {
    ownerId: string;
    contactName: string;
    phone?: string;
    email?: string;
  }): { contact: SavedContact; created: boolean } {
    const list = this.data.contacts[params.ownerId] ?? [];
    const existing = list.find(
      (c) =>
        (params.phone && c.phone && c.phone === params.phone) ||
        (params.email && c.email && c.email.toLowerCase() === params.email.toLowerCase()),
    );
    if (existing) {
      existing.contactName = params.contactName.slice(0, 48);
      this.data.contacts[params.ownerId] = list;
      this.persist();
      return { contact: existing, created: false };
    }
    const contact: SavedContact = {
      id: `cnt_${crypto.randomBytes(6).toString('hex')}`,
      ownerId: params.ownerId,
      contactName: params.contactName.slice(0, 48),
      phone: params.phone || '',
      email: params.email?.toLowerCase(),
      createdAt: new Date().toISOString(),
    };
    list.push(contact);
    this.data.contacts[params.ownerId] = list;
    this.persist();
    return { contact, created: true };
  }

  public deleteContactForUser(ownerId: string, contactId: string): boolean {
    const list = this.data.contacts[ownerId];
    if (!list) return false;
    const next = list.filter((c) => c.id !== contactId);
    if (next.length === list.length) return false;
    this.data.contacts[ownerId] = next;
    this.persist();
    return true;
  }

  public getRoomCount(): number {
    return this.data.rooms.length;
  }

  public getRoom(roomId: string): RoomRecord | undefined {
    return this.data.rooms.find((r) => r.id === roomId);
  }

  public getAccessibleRooms(userId: string): RoomRecord[] {
    return this.data.rooms.filter((r) => !r.isDm || r.participants.includes(userId));
  }

  public canAccessRoom(roomId: string, userId: string): boolean {
    const room = this.getRoom(roomId);
    if (!room) return false;
    return !room.isDm || room.participants.includes(userId);
  }

  public createRoom(params: {
    name: string;
    description?: string;
    kind?: RoomKind;
    createdBy: string;
  }): RoomRecord {
    const cleanName = params.name.trim().slice(0, 48);
    const slugBase = cleanName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 28);
    const id = `${slugBase || 'room'}-${crypto.randomBytes(3).toString('hex')}`;
    const kind: RoomKind =
      params.kind === 'voice' || params.kind === 'video' ? params.kind : 'text';

    const room: RoomRecord = {
      id,
      name: cleanName,
      description: (params.description ?? '').trim().slice(0, 160),
      kind,
      isDm: false,
      participants: [],
      createdBy: params.createdBy,
      createdAt: new Date().toISOString(),
    };

    this.data.rooms.push(room);
    this.data.messages[room.id] = [
      {
        id: `msg_${crypto.randomBytes(6).toString('hex')}`,
        roomId: room.id,
        senderId: 'system',
        senderName: 'HM Chat',
        senderColor: '#008069',
        kind: 'system',
        text: `Room "${room.name}" created.`,
        reactions: {},
        readBy: [],
        createdAt: room.createdAt,
      },
    ];
    this.persist();
    return room;
  }

  public getOrCreateDmRoom(
    currentUser: SessionUser,
    targetUserId: string,
    targetDisplayName?: string,
  ): { room: RoomRecord; created: boolean } {
    const participants = [currentUser.id, targetUserId].sort();
    const dmId = `dm_${participants[0]}__${participants[1]}`;
    const existing = this.data.rooms.find((r) => r.id === dmId);
    if (existing) {
      return { room: existing, created: false };
    }

    const targetAccount = this.findAccountById(targetUserId);
    const room: RoomRecord = {
      id: dmId,
      name: (targetDisplayName ?? targetAccount?.displayName ?? 'Direct Message').trim().slice(0, 48),
      description: `Private conversation with ${targetDisplayName ?? targetAccount?.displayName ?? 'contact'}`,
      kind: 'text',
      isDm: true,
      participants,
      createdBy: currentUser.id,
      createdAt: new Date().toISOString(),
    };
    this.data.rooms.push(room);
    this.data.messages[room.id] = [];
    this.persist();
    return { room, created: true };
  }

  public getRoomMessageCount(roomId: string): number {
    const list = this.data.messages[roomId];
    return list ? list.filter((m) => !m.deletedAt).length : 0;
  }

  public getLastMessage(roomId: string): ChatMessage | null {
    const list = this.data.messages[roomId];
    if (!list || list.length === 0) return null;
    return list[list.length - 1];
  }

  public getMessages(
    roomId: string,
    options?: { limit?: number; before?: string },
  ): ChatMessage[] {
    const list = this.data.messages[roomId] ?? [];
    const limit = Math.min(Math.max(options?.limit ?? 80, 1), 200);
    let endIndex = list.length;

    if (options?.before) {
      const idx = list.findIndex((m) => m.id === options.before);
      if (idx !== -1) {
        endIndex = idx;
      }
    }

    const startIndex = Math.max(0, endIndex - limit);
    return list.slice(startIndex, endIndex);
  }

  public addMessage(params: {
    roomId: string;
    sender: SessionUser;
    kind: MessageKind;
    text: string;
    media?: MediaMetadata;
    replyToId?: string;
    clientNonce?: string;
  }): { message: ChatMessage; duplicate: boolean } {
    const list = this.data.messages[params.roomId] ?? [];
    if (params.clientNonce) {
      const existing = list.find(
        (m) => m.senderId === params.sender.id && m.clientNonce === params.clientNonce,
      );
      if (existing) {
        return { message: existing, duplicate: true };
      }
    }

    const message: ChatMessage = {
      id: `msg_${crypto.randomBytes(6).toString('hex')}`,
      roomId: params.roomId,
      senderId: params.sender.id,
      senderName: params.sender.displayName,
      senderColor: params.sender.avatarColor,
      kind: params.kind,
      text: params.text.slice(0, 4000),
      media: params.media,
      replyToId: params.replyToId,
      clientNonce: params.clientNonce,
      reactions: {},
      readBy: [params.sender.id],
      createdAt: new Date().toISOString(),
    };

    list.push(message);
    if (list.length > MAX_MESSAGES_PER_ROOM) {
      list.splice(0, list.length - MAX_MESSAGES_PER_ROOM);
    }
    this.data.messages[params.roomId] = list;
    this.persist();
    return { message, duplicate: false };
  }

  public editMessage(
    roomId: string,
    messageId: string,
    userId: string,
    newText: string,
  ): ChatMessage | null {
    const list = this.data.messages[roomId];
    if (!list) return null;
    const msg = list.find((m) => m.id === messageId);
    if (!msg || msg.deletedAt) return null;
    if (msg.senderId !== userId) return null;
    if (msg.kind !== 'text') return null;

    msg.text = newText.trim().slice(0, 4000);
    msg.editedAt = new Date().toISOString();
    this.persist();
    return msg;
  }

  public softDeleteMessage(
    roomId: string,
    messageId: string,
    userId: string,
  ): { deletedAt: string } | null {
    const list = this.data.messages[roomId];
    if (!list) return null;
    const msg = list.find((m) => m.id === messageId);
    if (!msg || msg.senderId !== userId) return null;
    if (msg.deletedAt) return { deletedAt: msg.deletedAt };

    const deletedAt = new Date().toISOString();
    msg.text = '';
    msg.media = undefined;
    msg.deletedAt = deletedAt;
    this.persist();
    return { deletedAt };
  }

  public toggleReaction(
    roomId: string,
    messageId: string,
    userId: string,
    emoji: string,
  ): ChatMessage | null {
    const list = this.data.messages[roomId];
    if (!list) return null;
    const msg = list.find((m) => m.id === messageId);
    if (!msg || msg.deletedAt) return null;

    const cleanEmoji = emoji.trim().slice(0, 8);
    if (!cleanEmoji) return null;

    const current = msg.reactions[cleanEmoji] ?? [];
    if (current.includes(userId)) {
      const next = current.filter((id) => id !== userId);
      if (next.length === 0) {
        delete msg.reactions[cleanEmoji];
      } else {
        msg.reactions[cleanEmoji] = next;
      }
    } else {
      msg.reactions[cleanEmoji] = [...current, userId];
    }

    this.persist();
    return msg;
  }

  public markMessagesRead(
    roomId: string,
    userId: string,
    messageIds: string[],
  ): string[] {
    const list = this.data.messages[roomId];
    if (!list || messageIds.length === 0) return [];
    const targetSet = new Set(messageIds);
    const updated: string[] = [];

    for (const msg of list) {
      if (targetSet.has(msg.id) && !msg.readBy.includes(userId)) {
        msg.readBy.push(userId);
        updated.push(msg.id);
      }
    }

    if (updated.length > 0) {
      this.persist();
    }
    return updated;
  }

  public addCallLog(entry: CallLogEntry): CallLogEntry {
    this.data.calls.unshift(entry);
    if (this.data.calls.length > MAX_CALL_LOGS) {
      this.data.calls.length = MAX_CALL_LOGS;
    }
    this.persist();
    return entry;
  }

  public getCallLogs(limit = 100): CallLogEntry[] {
    const safeLimit = Math.min(Math.max(limit, 1), MAX_CALL_LOGS);
    return this.data.calls.slice(0, safeLimit);
  }
}

export const store = new JsonStore();
