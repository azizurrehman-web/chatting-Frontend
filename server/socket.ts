import crypto from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import { verifySessionToken } from './auth.ts';
import { store } from './store.ts';
import type {
  CallKind,
  CallLogEntry,
  CallPeerState,
  CallStatus,
  ContactSummary,
  MediaMetadata,
  MessageKind,
  PublicUser,
  RoomKind,
  RoomSummary,
  SessionUser,
  UserPresenceStatus,
} from './types.ts';

interface ConnectedUserRecord {
  user: SessionUser;
  socketIds: Set<string>;
  status: UserPresenceStatus;
  connectedAt: string;
  activeCallId: string | null;
  activeCallRoomId: string | null;
}

interface ActiveDirectCall {
  callId: string;
  kind: CallKind;
  caller: SessionUser;
  callee: SessionUser;
  roomId?: string;
  state: 'inviting' | 'ringing' | 'active';
  startedAt: string;
  answeredAt?: string;
  timeoutHandle?: NodeJS.Timeout;
}

interface SocketWithUser extends Socket {
  data: {
    user: SessionUser;
  };
}

export class RealtimeHub {
  private io: Server;
  private users = new Map<string, ConnectedUserRecord>();
  private activeCalls = new Map<string, ActiveDirectCall>();
  private roomCalls = new Map<string, Map<string, CallPeerState>>();
  private typingTimers = new Map<string, NodeJS.Timeout>();

  constructor(io: Server) {
    this.io = io;
    this.attachAuthMiddleware();
    this.attachHandlers();
  }

  public getOnlineCount(): number {
    return this.users.size;
  }

  public getOnlineUsers(): PublicUser[] {
    return Array.from(this.users.values()).map((rec) => ({
      id: rec.user.id,
      phone: rec.user.phone,
      email: rec.user.email,
      authProvider: rec.user.authProvider,
      displayName: rec.user.displayName,
      avatarColor: rec.user.avatarColor,
      avatarUrl: rec.user.avatarUrl,
      description: rec.user.description,
      status: rec.status,
      connectedAt: rec.connectedAt,
      activeCallId: rec.activeCallId,
      activeCallRoomId: rec.activeCallRoomId,
    }));
  }

  public enrichContacts(ownerId: string): ContactSummary[] {
    const saved = store.getContactsForUser(ownerId);
    return saved.map((c) => {
      const account = c.phone
        ? store.findAccountByPhone(c.phone)
        : c.email
          ? store.findAccountByEmail(c.email)
          : undefined;
      const liveRec = account ? this.users.get(account.id) : undefined;
      return {
        id: c.id,
        contactName: c.contactName,
        phone: c.phone,
        email: c.email || account?.email,
        isRegistered: Boolean(account),
        linkedUserId: account?.id,
        displayName: account?.displayName,
        avatarColor: account?.avatarColor || '#64748b',
        avatarUrl: account?.avatarUrl,
        description: account?.description,
        status: liveRec ? liveRec.status : 'offline',
        createdAt: c.createdAt,
      };
    });
  }

  public broadcastProfileUpdate(user: SessionUser): void {
    const rec = this.users.get(user.id);
    if (rec) {
      rec.user = user;
    }
    this.emitOnlineUsers();
    this.io.emit('profile:updated', {
      id: user.id,
      phone: user.phone,
      email: user.email,
      authProvider: user.authProvider,
      displayName: user.displayName,
      avatarColor: user.avatarColor,
      avatarUrl: user.avatarUrl,
      description: user.description,
    });
  }

  public notifyNewAccount(accountUser: SessionUser): void {
    this.io.emit('profile:updated', {
      id: accountUser.id,
      phone: accountUser.phone,
      email: accountUser.email,
      authProvider: accountUser.authProvider,
      displayName: accountUser.displayName,
      avatarColor: accountUser.avatarColor,
      avatarUrl: accountUser.avatarUrl,
      description: accountUser.description,
    });
  }

  public buildRoomSummary(roomId: string, viewerUserId?: string): RoomSummary | null {
    const room = store.getRoom(roomId);
    if (!room) return null;
    if (viewerUserId && room.isDm && !room.participants.includes(viewerUserId)) {
      return null;
    }
    const callMap = this.roomCalls.get(room.id);
    const socketRoom = this.io.sockets.adapter.rooms.get(`room:${room.id}`);
    return {
      ...room,
      onlineCount: socketRoom ? socketRoom.size : 0,
      messageCount: store.getRoomMessageCount(room.id),
      activeCallParticipants: callMap ? callMap.size : 0,
      lastMessage: store.getLastMessage(room.id),
    };
  }

  public getRoomSummariesForUser(userId: string): RoomSummary[] {
    return store
      .getAccessibleRooms(userId)
      .map((room) => this.buildRoomSummary(room.id, userId))
      .filter((summary): summary is RoomSummary => summary !== null);
  }

  public broadcastRoomCreated(roomId: string): void {
    const room = store.getRoom(roomId);
    if (!room) return;
    if (room.isDm) {
      for (const participantId of room.participants) {
        const summary = this.buildRoomSummary(room.id, participantId);
        if (summary) {
          this.io.to(`user:${participantId}`).emit('room:created', summary);
        }
      }
      return;
    }
    const summary = this.buildRoomSummary(room.id);
    if (summary) {
      this.io.emit('room:created', summary);
    }
  }

  public broadcastMessageDeleted(roomId: string, messageId: string, deletedAt: string): void {
    this.io.to(`room:${roomId}`).emit('message:deleted', {
      roomId,
      messageId,
      deletedAt,
    });
  }

  private emitOnlineUsers(): void {
    this.io.emit('users:online', this.getOnlineUsers());
  }

  private emitRoomPresence(roomId: string): void {
    const socketRoom = this.io.sockets.adapter.rooms.get(`room:${roomId}`);
    this.io.emit('room:presence', {
      roomId,
      onlineCount: socketRoom ? socketRoom.size : 0,
    });
  }

  private emitRoomCallCount(roomId: string): void {
    const callMap = this.roomCalls.get(roomId);
    this.io.emit('room:call-count', {
      roomId,
      count: callMap ? callMap.size : 0,
    });
  }

  private getRoomPeers(roomId: string): CallPeerState[] {
    const callMap = this.roomCalls.get(roomId);
    return callMap ? Array.from(callMap.values()) : [];
  }

  private setUserCallState(
    userId: string,
    callId: string | null,
    roomId: string | null,
  ): void {
    const rec = this.users.get(userId);
    if (!rec) return;
    rec.activeCallId = callId;
    rec.activeCallRoomId = roomId;
    rec.status = callId || roomId ? 'in-call' : 'online';
    this.emitOnlineUsers();
  }

  private attachAuthMiddleware(): void {
    this.io.use((socket, next) => {
      const token = socket.handshake.auth?.token;
      const verified = verifySessionToken(typeof token === 'string' ? token : null);
      if (!verified) {
        next(new Error('Unauthorized'));
        return;
      }
      // Pull freshest profile from store so DP/name updates apply immediately
      const account = store.findAccountById(verified.id);
      const user: SessionUser = account
        ? {
            id: account.id,
            phone: account.phone,
            email: account.email,
            authProvider: account.authProvider,
            displayName: account.displayName,
            avatarColor: account.avatarColor,
            avatarUrl: account.avatarUrl,
            description: account.description,
          }
        : verified;
      (socket as SocketWithUser).data.user = user;
      next();
    });
  }

  private attachHandlers(): void {
    this.io.on('connection', (rawSocket) => {
      const socket = rawSocket as SocketWithUser;
      const user = socket.data.user;
      socket.join(`user:${user.id}`);

      let record = this.users.get(user.id);
      if (!record) {
        record = {
          user,
          socketIds: new Set([socket.id]),
          status: 'online',
          connectedAt: new Date().toISOString(),
          activeCallId: null,
          activeCallRoomId: null,
        };
        this.users.set(user.id, record);
      } else {
        record.user = user;
        record.socketIds.add(socket.id);
      }

      socket.emit('session:ready', {
        user,
        rooms: this.getRoomSummariesForUser(user.id),
        onlineUsers: this.getOnlineUsers(),
        contacts: this.enrichContacts(user.id),
      });
      this.emitOnlineUsers();

      socket.on('presence:update', (payload: { status?: string } = {}) => {
        const rec = this.users.get(user.id);
        if (!rec || rec.activeCallId || rec.activeCallRoomId) return;
        rec.status = payload.status === 'away' ? 'away' : 'online';
        this.emitOnlineUsers();
      });

      socket.on(
        'room:join',
        (
          payload: { roomId?: string } = {},
          ack?: (res: { ok: boolean; error?: string; messages?: unknown[]; callPeers?: CallPeerState[] }) => void,
        ) => {
          const roomId = typeof payload.roomId === 'string' ? payload.roomId.trim() : '';
          if (!roomId || !store.canAccessRoom(roomId, user.id)) {
            ack?.({ ok: false, error: 'Room not found or access denied' });
            return;
          }
          socket.join(`room:${roomId}`);
          this.emitRoomPresence(roomId);
          const messages = store.getMessages(roomId, { limit: 100 });
          const callPeers = this.getRoomPeers(roomId);
          ack?.({ ok: true, messages, callPeers });
        },
      );

      socket.on('room:leave', (payload: { roomId?: string } = {}) => {
        const roomId = typeof payload.roomId === 'string' ? payload.roomId.trim() : '';
        if (!roomId) return;
        socket.leave(`room:${roomId}`);
        this.emitRoomPresence(roomId);
      });

      socket.on(
        'room:create',
        (
          payload: { name?: string; description?: string; kind?: RoomKind } = {},
          ack?: (res: { ok: boolean; error?: string; room?: RoomSummary | null }) => void,
        ) => {
          const name = typeof payload.name === 'string' ? payload.name.trim() : '';
          if (!name) {
            ack?.({ ok: false, error: 'Room name is required' });
            return;
          }
          const room = store.createRoom({
            name,
            description: payload.description,
            kind: payload.kind,
            createdBy: user.id,
          });
          this.broadcastRoomCreated(room.id);
          ack?.({ ok: true, room: this.buildRoomSummary(room.id, user.id) });
        },
      );

      socket.on(
        'room:dm',
        (
          payload: { targetUserId?: string; targetDisplayName?: string } = {},
          ack?: (res: { ok: boolean; error?: string; room?: RoomSummary | null }) => void,
        ) => {
          const targetUserId =
            typeof payload.targetUserId === 'string' ? payload.targetUserId.trim() : '';
          if (!targetUserId || targetUserId === user.id) {
            ack?.({ ok: false, error: 'Invalid DM target' });
            return;
          }
          const targetRecord = this.users.get(targetUserId);
          const targetAccount = store.findAccountById(targetUserId);
          const resolvedName =
            payload.targetDisplayName?.trim() ||
            targetRecord?.user.displayName ||
            targetAccount?.displayName ||
            'Direct Message';
          const { room, created } = store.getOrCreateDmRoom(user, targetUserId, resolvedName);
          if (created) {
            this.broadcastRoomCreated(room.id);
          }
          ack?.({ ok: true, room: this.buildRoomSummary(room.id, user.id) });
        },
      );

      socket.on(
        'message:send',
        (
          payload: {
            roomId?: string;
            kind?: MessageKind;
            text?: string;
            media?: MediaMetadata;
            replyToId?: string;
            clientNonce?: string;
          } = {},
          ack?: (res: { ok: boolean; error?: string; message?: unknown }) => void,
        ) => {
          const roomId = typeof payload.roomId === 'string' ? payload.roomId.trim() : '';
          if (!roomId || !store.canAccessRoom(roomId, user.id)) {
            ack?.({ ok: false, error: 'Cannot send to this room' });
            return;
          }

          const latestUser = this.users.get(user.id)?.user ?? user;
          const kind: MessageKind =
            payload.kind === 'voice' ||
            payload.kind === 'audio' ||
            payload.kind === 'video'
              ? payload.kind
              : 'text';
          const text = typeof payload.text === 'string' ? payload.text : '';
          if (kind === 'text' && !text.trim()) {
            ack?.({ ok: false, error: 'Message text is empty' });
            return;
          }
          if (kind !== 'text' && !payload.media?.url) {
            ack?.({ ok: false, error: 'Media attachment required' });
            return;
          }

          let safeMedia: MediaMetadata | undefined;
          if (payload.media) {
            const url = typeof payload.media.url === 'string' ? payload.media.url : '';
            if (!url.startsWith('/api/media/')) {
              ack?.({ ok: false, error: 'Invalid media URL' });
              return;
            }
            safeMedia = payload.media;
          }

          const { message, duplicate } = store.addMessage({
            roomId,
            sender: latestUser,
            kind,
            text: text.trim(),
            media: safeMedia,
            replyToId:
              typeof payload.replyToId === 'string' ? payload.replyToId : undefined,
            clientNonce:
              typeof payload.clientNonce === 'string' ? payload.clientNonce : undefined,
          });

          if (!duplicate) {
            this.clearTyping(roomId, latestUser.id, latestUser.displayName);
            this.io.to(`room:${roomId}`).emit('message:created', message);
            const room = store.getRoom(roomId);
            if (room?.isDm) {
              for (const participantId of room.participants) {
                this.io.to(`user:${participantId}`).emit('message:created', message);
              }
            } else {
              this.io.emit('room:summary-update', this.buildRoomSummary(roomId));
            }
          }
          ack?.({ ok: true, message });
        },
      );

      socket.on(
        'message:edit',
        (
          payload: { roomId?: string; messageId?: string; text?: string } = {},
          ack?: (res: { ok: boolean; error?: string }) => void,
        ) => {
          const roomId = typeof payload.roomId === 'string' ? payload.roomId : '';
          const messageId = typeof payload.messageId === 'string' ? payload.messageId : '';
          const text = typeof payload.text === 'string' ? payload.text.trim() : '';
          if (!roomId || !messageId || !text || !store.canAccessRoom(roomId, user.id)) {
            ack?.({ ok: false, error: 'Invalid edit request' });
            return;
          }
          const updated = store.editMessage(roomId, messageId, user.id, text);
          if (!updated) {
            ack?.({ ok: false, error: 'Message not editable' });
            return;
          }
          this.io.to(`room:${roomId}`).emit('message:updated', updated);
          ack?.({ ok: true });
        },
      );

      socket.on(
        'message:delete',
        (
          payload: { roomId?: string; messageId?: string } = {},
          ack?: (res: { ok: boolean; error?: string }) => void,
        ) => {
          const roomId = typeof payload.roomId === 'string' ? payload.roomId : '';
          const messageId = typeof payload.messageId === 'string' ? payload.messageId : '';
          if (!roomId || !messageId || !store.canAccessRoom(roomId, user.id)) {
            ack?.({ ok: false, error: 'Invalid delete request' });
            return;
          }
          const result = store.softDeleteMessage(roomId, messageId, user.id);
          if (!result) {
            ack?.({ ok: false, error: 'Cannot delete this message' });
            return;
          }
          this.broadcastMessageDeleted(roomId, messageId, result.deletedAt);
          ack?.({ ok: true });
        },
      );

      socket.on(
        'message:react',
        (payload: { roomId?: string; messageId?: string; emoji?: string } = {}) => {
          const roomId = typeof payload.roomId === 'string' ? payload.roomId : '';
          const messageId = typeof payload.messageId === 'string' ? payload.messageId : '';
          const emoji = typeof payload.emoji === 'string' ? payload.emoji : '';
          if (!roomId || !messageId || !emoji || !store.canAccessRoom(roomId, user.id)) {
            return;
          }
          const updated = store.toggleReaction(roomId, messageId, user.id, emoji);
          if (updated) {
            this.io.to(`room:${roomId}`).emit('message:updated', updated);
          }
        },
      );

      socket.on(
        'message:read',
        (payload: { roomId?: string; messageIds?: string[] } = {}) => {
          const roomId = typeof payload.roomId === 'string' ? payload.roomId : '';
          if (!roomId || !Array.isArray(payload.messageIds) || !store.canAccessRoom(roomId, user.id)) {
            return;
          }
          const updatedIds = store.markMessagesRead(
            roomId,
            user.id,
            payload.messageIds.filter((id): id is string => typeof id === 'string'),
          );
          if (updatedIds.length > 0) {
            this.io.to(`room:${roomId}`).emit('message:read-receipt', {
              roomId,
              userId: user.id,
              messageIds: updatedIds,
            });
          }
        },
      );

      socket.on('typing:start', (payload: { roomId?: string } = {}) => {
        const roomId = typeof payload.roomId === 'string' ? payload.roomId : '';
        if (!roomId || !store.canAccessRoom(roomId, user.id)) return;
        const latestUser = this.users.get(user.id)?.user ?? user;
        const timerKey = `${roomId}:${latestUser.id}`;
        const existing = this.typingTimers.get(timerKey);
        if (existing) clearTimeout(existing);

        socket.to(`room:${roomId}`).emit('typing:update', {
          roomId,
          userId: latestUser.id,
          displayName: latestUser.displayName,
          isTyping: true,
        });

        const timer = setTimeout(() => {
          this.clearTyping(roomId, latestUser.id, latestUser.displayName);
        }, 5000);
        this.typingTimers.set(timerKey, timer);
      });

      socket.on('typing:stop', (payload: { roomId?: string } = {}) => {
        const roomId = typeof payload.roomId === 'string' ? payload.roomId : '';
        if (!roomId) return;
        const latestUser = this.users.get(user.id)?.user ?? user;
        this.clearTyping(roomId, latestUser.id, latestUser.displayName);
      });

      // 1-on-1 Direct Calling
      socket.on(
        'call:invite',
        (
          payload: { targetUserId?: string; kind?: CallKind; roomId?: string } = {},
          ack?: (res: { ok: boolean; callId?: string; error?: string }) => void,
        ) => {
          const targetUserId =
            typeof payload.targetUserId === 'string' ? payload.targetUserId.trim() : '';
          const kind: CallKind = payload.kind === 'video' ? 'video' : 'audio';
          if (!targetUserId || targetUserId === user.id) {
            ack?.({ ok: false, error: 'Select another contact to call' });
            return;
          }

          const targetRec = this.users.get(targetUserId);
          if (!targetRec) {
            ack?.({ ok: false, error: 'Contact is currently offline' });
            return;
          }

          const callerRec = this.users.get(user.id);
          const callerUser = callerRec?.user ?? user;
          if (callerRec?.activeCallId || callerRec?.activeCallRoomId) {
            ack?.({ ok: false, error: 'You are already in another call' });
            return;
          }

          if (targetRec.activeCallId || targetRec.activeCallRoomId) {
            socket.emit('call:busy', {
              targetUserId,
              displayName: targetRec.user.displayName,
            });
            store.addCallLog({
              id: `call_${crypto.randomBytes(6).toString('hex')}`,
              kind,
              mode: 'direct',
              roomId: payload.roomId,
              callerId: callerUser.id,
              callerName: callerUser.displayName,
              callerColor: callerUser.avatarColor,
              calleeId: targetRec.user.id,
              calleeName: targetRec.user.displayName,
              calleeColor: targetRec.user.avatarColor,
              status: 'busy',
              startedAt: new Date().toISOString(),
              endedAt: new Date().toISOString(),
              durationSec: 0,
              endedBy: targetRec.user.id,
            });
            ack?.({ ok: false, error: `${targetRec.user.displayName} is busy` });
            return;
          }

          const callId = `call_${crypto.randomBytes(6).toString('hex')}`;
          const call: ActiveDirectCall = {
            callId,
            kind,
            caller: callerUser,
            callee: targetRec.user,
            roomId: typeof payload.roomId === 'string' ? payload.roomId : undefined,
            state: 'inviting',
            startedAt: new Date().toISOString(),
          };
          call.timeoutHandle = setTimeout(() => {
            if (this.activeCalls.has(callId) && call.state !== 'active') {
              this.finishDirectCall(callId, 'missed', 'system');
            }
          }, 45_000);

          this.activeCalls.set(callId, call);
          this.setUserCallState(callerUser.id, callId, null);
          this.setUserCallState(targetUserId, callId, null);

          this.io.to(`user:${targetUserId}`).emit('call:incoming', {
            callId,
            kind,
            fromUser: callerUser,
            roomId: call.roomId,
          });
          ack?.({ ok: true, callId });
        },
      );

      socket.on('call:ringing', (payload: { callId?: string } = {}) => {
        const call = payload.callId ? this.activeCalls.get(payload.callId) : undefined;
        if (!call || call.callee.id !== user.id || call.state !== 'inviting') return;
        call.state = 'ringing';
        this.io.to(`user:${call.caller.id}`).emit('call:ringing', {
          callId: call.callId,
        });
      });

      socket.on('call:accept', (payload: { callId?: string; kind?: CallKind } = {}) => {
        const call = payload.callId ? this.activeCalls.get(payload.callId) : undefined;
        if (!call || call.callee.id !== user.id || call.state === 'active') return;
        if (call.timeoutHandle) {
          clearTimeout(call.timeoutHandle);
          call.timeoutHandle = undefined;
        }
        if (call.kind === 'video' && payload.kind === 'audio') {
          call.kind = 'audio';
        }
        call.state = 'active';
        call.answeredAt = new Date().toISOString();

        const calleeUser = this.users.get(user.id)?.user ?? user;
        this.io.to(`user:${call.caller.id}`).emit('call:accepted', {
          callId: call.callId,
          kind: call.kind,
          acceptedBy: calleeUser,
        });
        this.io.to(`user:${call.callee.id}`).emit('call:accepted', {
          callId: call.callId,
          kind: call.kind,
          acceptedBy: calleeUser,
        });
      });

      socket.on('call:reject', (payload: { callId?: string } = {}) => {
        const call = payload.callId ? this.activeCalls.get(payload.callId) : undefined;
        if (!call || call.callee.id !== user.id) return;
        this.finishDirectCall(call.callId, 'rejected', user.id);
      });

      socket.on('call:cancel', (payload: { callId?: string } = {}) => {
        const call = payload.callId ? this.activeCalls.get(payload.callId) : undefined;
        if (!call || call.caller.id !== user.id) return;
        this.finishDirectCall(call.callId, 'cancelled', user.id);
      });

      socket.on('call:end', (payload: { callId?: string } = {}) => {
        const call = payload.callId ? this.activeCalls.get(payload.callId) : undefined;
        if (!call) return;
        if (call.caller.id !== user.id && call.callee.id !== user.id) return;
        const status: CallStatus = call.state === 'active' ? 'completed' : 'cancelled';
        this.finishDirectCall(call.callId, status, user.id);
      });

      socket.on(
        'call:media-state',
        (
          payload: {
            callId?: string;
            roomId?: string;
            audioMuted?: boolean;
            videoEnabled?: boolean;
            screenSharing?: boolean;
          } = {},
        ) => {
          const statePatch = {
            audioMuted: Boolean(payload.audioMuted),
            videoEnabled: Boolean(payload.videoEnabled),
            screenSharing: Boolean(payload.screenSharing),
          };
          if (payload.callId) {
            const call = this.activeCalls.get(payload.callId);
            if (!call) return;
            if (call.caller.id !== user.id && call.callee.id !== user.id) return;
            const targetId = call.caller.id === user.id ? call.callee.id : call.caller.id;
            this.io.to(`user:${targetId}`).emit('call:media-state', {
              callId: call.callId,
              userId: user.id,
              ...statePatch,
            });
          } else if (payload.roomId) {
            const callMap = this.roomCalls.get(payload.roomId);
            const peer = callMap?.get(user.id);
            if (!callMap || !peer) return;
            peer.audioMuted = statePatch.audioMuted;
            peer.videoEnabled = statePatch.videoEnabled;
            peer.screenSharing = statePatch.screenSharing;
            for (const otherId of callMap.keys()) {
              if (otherId !== user.id) {
                this.io.to(`user:${otherId}`).emit('call:media-state', {
                  roomId: payload.roomId,
                  userId: user.id,
                  ...statePatch,
                });
              }
            }
          }
        },
      );

      // WebRTC Signaling Relay
      socket.on(
        'webrtc:offer',
        (payload: { callId?: string; roomId?: string; targetUserId?: string; sdp?: unknown } = {}) => {
          if (!payload.targetUserId || !payload.sdp) return;
          this.io.to(`user:${payload.targetUserId}`).emit('webrtc:offer', {
            callId: payload.callId,
            roomId: payload.roomId,
            fromUserId: user.id,
            sdp: payload.sdp,
          });
        },
      );

      socket.on(
        'webrtc:answer',
        (payload: { callId?: string; roomId?: string; targetUserId?: string; sdp?: unknown } = {}) => {
          if (!payload.targetUserId || !payload.sdp) return;
          this.io.to(`user:${payload.targetUserId}`).emit('webrtc:answer', {
            callId: payload.callId,
            roomId: payload.roomId,
            fromUserId: user.id,
            sdp: payload.sdp,
          });
        },
      );

      socket.on(
        'webrtc:ice-candidate',
        (payload: { callId?: string; roomId?: string; targetUserId?: string; candidate?: unknown } = {}) => {
          if (!payload.targetUserId || !payload.candidate) return;
          this.io.to(`user:${payload.targetUserId}`).emit('webrtc:ice-candidate', {
            callId: payload.callId,
            roomId: payload.roomId,
            fromUserId: user.id,
            candidate: payload.candidate,
          });
        },
      );

      // Group Mesh Room Calls
      socket.on(
        'room:call-join',
        (
          payload: { roomId?: string; kind?: CallKind } = {},
          ack?: (res: { ok: boolean; error?: string; peers?: CallPeerState[] }) => void,
        ) => {
          const roomId = typeof payload.roomId === 'string' ? payload.roomId.trim() : '';
          if (!roomId || !store.canAccessRoom(roomId, user.id)) {
            ack?.({ ok: false, error: 'Cannot join call for this room' });
            return;
          }
          const kind: CallKind = payload.kind === 'video' ? 'video' : 'audio';
          const latestUser = this.users.get(user.id)?.user ?? user;

          const rec = this.users.get(latestUser.id);
          if (rec?.activeCallRoomId && rec.activeCallRoomId !== roomId) {
            this.removeUserFromRoomCall(rec.activeCallRoomId, latestUser.id);
          }

          let callMap = this.roomCalls.get(roomId);
          if (!callMap) {
            callMap = new Map();
            this.roomCalls.set(roomId, callMap);
          }

          const existingPeers = Array.from(callMap.values()).filter((p) => p.userId !== latestUser.id);
          const peer: CallPeerState = {
            userId: latestUser.id,
            displayName: latestUser.displayName,
            avatarColor: latestUser.avatarColor,
            avatarUrl: latestUser.avatarUrl,
            kind,
            audioMuted: false,
            videoEnabled: kind === 'video',
            screenSharing: false,
            joinedAt: new Date().toISOString(),
          };
          callMap.set(latestUser.id, peer);
          this.setUserCallState(latestUser.id, null, roomId);

          for (const other of existingPeers) {
            this.io.to(`user:${other.userId}`).emit('room:call-peer-joined', {
              roomId,
              peer,
            });
          }
          socket.emit('room:call-peers', { roomId, peers: existingPeers });
          this.emitRoomCallCount(roomId);
          ack?.({ ok: true, peers: existingPeers });
        },
      );

      socket.on('room:call-leave', (payload: { roomId?: string } = {}) => {
        const roomId = typeof payload.roomId === 'string' ? payload.roomId.trim() : '';
        if (!roomId) return;
        this.removeUserFromRoomCall(roomId, user.id);
      });

      socket.on('disconnecting', () => {
        for (const roomName of socket.rooms) {
          if (roomName.startsWith('room:')) {
            const roomId = roomName.slice(5);
            this.clearTyping(roomId, user.id, user.displayName);
          }
        }
      });

      socket.on('disconnect', () => {
        const rec = this.users.get(user.id);
        if (rec) {
          rec.socketIds.delete(socket.id);
          if (rec.socketIds.size === 0) {
            if (rec.activeCallId) {
              const call = this.activeCalls.get(rec.activeCallId);
              if (call) {
                this.finishDirectCall(
                  call.callId,
                  call.state === 'active' ? 'completed' : 'cancelled',
                  user.id,
                );
              }
            }
            if (rec.activeCallRoomId) {
              this.removeUserFromRoomCall(rec.activeCallRoomId, user.id);
            }
            this.users.delete(user.id);
            this.emitOnlineUsers();
          }
        }

        setTimeout(() => {
          for (const room of store.getAccessibleRooms(user.id)) {
            this.emitRoomPresence(room.id);
          }
        }, 20);
      });
    });
  }

  private clearTyping(roomId: string, userId: string, displayName: string): void {
    const key = `${roomId}:${userId}`;
    const timer = this.typingTimers.get(key);
    if (timer) {
      clearTimeout(timer);
      this.typingTimers.delete(key);
    }
    this.io.to(`room:${roomId}`).emit('typing:update', {
      roomId,
      userId,
      displayName,
      isTyping: false,
    });
  }

  private finishDirectCall(callId: string, status: CallStatus, endedBy: string): void {
    const call = this.activeCalls.get(callId);
    if (!call) return;
    if (call.timeoutHandle) {
      clearTimeout(call.timeoutHandle);
    }
    this.activeCalls.delete(callId);

    const endedAt = new Date().toISOString();
    const durationSec = call.answeredAt
      ? Math.max(0, Math.round((new Date(endedAt).getTime() - new Date(call.answeredAt).getTime()) / 1000))
      : 0;

    const log: CallLogEntry = store.addCallLog({
      id: call.callId,
      kind: call.kind,
      mode: 'direct',
      roomId: call.roomId,
      callerId: call.caller.id,
      callerName: call.caller.displayName,
      callerColor: call.caller.avatarColor,
      calleeId: call.callee.id,
      calleeName: call.callee.displayName,
      calleeColor: call.callee.avatarColor,
      status,
      startedAt: call.startedAt,
      answeredAt: call.answeredAt,
      endedAt,
      durationSec,
      endedBy,
    });

    this.setUserCallState(call.caller.id, null, null);
    this.setUserCallState(call.callee.id, null, null);

    const payload = { callId, status, endedBy, durationSec, log };
    this.io.to(`user:${call.caller.id}`).emit('call:ended', payload);
    this.io.to(`user:${call.callee.id}`).emit('call:ended', payload);
  }

  private removeUserFromRoomCall(roomId: string, userId: string): void {
    const callMap = this.roomCalls.get(roomId);
    if (!callMap) return;
    const peer = callMap.get(userId);
    if (!peer) return;

    callMap.delete(userId);
    if (callMap.size === 0) {
      this.roomCalls.delete(roomId);
    } else {
      for (const otherId of callMap.keys()) {
        this.io.to(`user:${otherId}`).emit('room:call-peer-left', {
          roomId,
          userId,
        });
      }
    }

    const joinedAtMs = new Date(peer.joinedAt).getTime();
    const endedAt = new Date().toISOString();
    const durationSec = Math.max(0, Math.round((new Date(endedAt).getTime() - joinedAtMs) / 1000));
    const room = store.getRoom(roomId);
    store.addCallLog({
      id: `grp_${crypto.randomBytes(6).toString('hex')}`,
      kind: peer.kind,
      mode: 'group',
      roomId,
      roomName: room?.name || roomId,
      callerId: peer.userId,
      callerName: peer.displayName,
      callerColor: peer.avatarColor,
      status: 'completed',
      startedAt: peer.joinedAt,
      answeredAt: peer.joinedAt,
      endedAt,
      durationSec,
      endedBy: userId,
    });

    this.setUserCallState(userId, null, null);
    this.emitRoomCallCount(roomId);
  }
}
