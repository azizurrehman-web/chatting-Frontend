export type RoomKind = 'text' | 'voice' | 'video';
export type MessageKind = 'text' | 'voice' | 'audio' | 'video' | 'system';
export type CallKind = 'audio' | 'video';
export type UserPresenceStatus = 'online' | 'away' | 'in-call';
export type CallStatus =
  | 'completed'
  | 'missed'
  | 'rejected'
  | 'cancelled'
  | 'busy'
  | 'failed';

export type AuthChannel = 'phone' | 'email';

export interface SessionUser {
  id: string;
  phone?: string;
  email?: string;
  authProvider?: 'phone' | 'google';
  displayName: string;
  avatarColor: string;
  avatarUrl?: string;
  description?: string;
}

export interface ContactSummary {
  id: string;
  contactName: string;
  phone: string;
  email?: string;
  isRegistered: boolean;
  linkedUserId?: string;
  displayName?: string;
  avatarColor: string;
  avatarUrl?: string;
  description?: string;
  status: UserPresenceStatus | 'offline';
  createdAt: string;
}

export interface PublicUser extends SessionUser {
  status: UserPresenceStatus;
  connectedAt: string;
  activeCallId?: string | null;
  activeCallRoomId?: string | null;
}

export interface MediaMetadata {
  id: string;
  filename: string;
  originalName: string;
  url: string;
  mimeType: string;
  size: number;
  kind: 'voice' | 'audio' | 'video';
  durationSec?: number;
  waveform?: number[];
}

export interface ChatMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderColor: string;
  kind: MessageKind;
  text: string;
  media?: MediaMetadata;
  replyToId?: string;
  clientNonce?: string;
  reactions: Record<string, string[]>;
  readBy: string[];
  createdAt: string;
  editedAt?: string;
  deletedAt?: string;
}

export interface RoomSummary {
  id: string;
  name: string;
  description: string;
  kind: RoomKind;
  isDm: boolean;
  participants: string[];
  createdBy: string;
  createdAt: string;
  onlineCount: number;
  messageCount: number;
  activeCallParticipants: number;
  lastMessage: ChatMessage | null;
}

export interface CallPeerState {
  userId: string;
  displayName: string;
  avatarColor: string;
  avatarUrl?: string;
  kind: CallKind;
  audioMuted: boolean;
  videoEnabled: boolean;
  screenSharing: boolean;
  joinedAt: string;
}

export interface CallLogEntry {
  id: string;
  kind: CallKind;
  mode: 'direct' | 'group';
  roomId?: string;
  roomName?: string;
  callerId: string;
  callerName: string;
  callerColor: string;
  calleeId?: string;
  calleeName?: string;
  calleeColor?: string;
  status: CallStatus;
  startedAt: string;
  answeredAt?: string;
  endedAt: string;
  durationSec: number;
  endedBy?: string;
}

export interface HealthResponse {
  status: string;
  uptimeSec: number;
  onlineUsers: number;
  roomCount: number;
  timestamp: string;
}

export interface ActiveCallSession {
  mode: 'direct' | 'group';
  callId?: string;
  roomId?: string;
  roomName?: string;
  kind: CallKind;
  direction?: 'outgoing' | 'incoming';
  status: 'calling' | 'ringing' | 'incoming' | 'connecting' | 'connected';
  peerUser?: SessionUser;
  startedAt?: number;
}
