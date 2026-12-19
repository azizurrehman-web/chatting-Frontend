import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  ArrowLeft,
  BookOpen,
  LogOut,
  MessageSquare,
  Mic,
  Moon,
  Paperclip,
  Phone,
  Plus,
  Search,
  Send,
  Sun,
  Trash2,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import { AddContactModal } from './components/AddContactModal.tsx';
import { Avatar } from './components/Avatar.tsx';
import { CallHistoryPanel } from './components/CallHistoryPanel.tsx';
import { CallOverlay } from './components/CallOverlay.tsx';
import { CreateRoomModal } from './components/CreateRoomModal.tsx';
import { DocsPanel } from './components/DocsPanel.tsx';
import { MessageBubble } from './components/MessageBubble.tsx';
import { ProfileModal } from './components/ProfileModal.tsx';
import { SessionGate } from './components/SessionGate.tsx';
import { VideoRecorderModal } from './components/VideoRecorderModal.tsx';
import {
  addContactApi,
  createRoomApi,
  deleteContactApi,
  fetchCallLogs,
  fetchContacts,
  fetchRoomMessages,
  updateProfile,
  uploadMediaWithProgress,
} from './lib/api.ts';
import {
  downsampleWaveform,
  extensionForMime,
  formatChatListTime,
  formatDuration,
  getDayLabel,
  pickAudioMimeType,
} from './lib/media.ts';
import { WebRtcManager } from './lib/webrtc.ts';
import type {
  ActiveCallSession,
  CallKind,
  CallLogEntry,
  CallPeerState,
  ChatMessage,
  ContactSummary,
  PublicUser,
  RoomKind,
  RoomSummary,
  SessionUser,
} from './types.ts';

type SidebarTab = 'chats' | 'contacts' | 'calls' | 'docs';

interface ToastNote {
  id: number;
  text: string;
  tone: 'info' | 'error';
}

export default function App() {
  const [darkMode, setDarkMode] = useState(false);

  // Auth session held strictly in React memory
  const [token, setToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<SessionUser | null>(null);
  const [connected, setConnected] = useState(false);

  // Live data
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [contacts, setContacts] = useState<ContactSummary[]>([]);
  const [onlineUsers, setOnlineUsers] = useState<PublicUser[]>([]);
  const [activeRoomId, setActiveRoomId] = useState<string>('');
  const [messagesByRoom, setMessagesByRoom] = useState<Record<string, ChatMessage[]>>({});
  const [typingByRoom, setTypingByRoom] = useState<Record<string, Record<string, string>>>({});
  const [callLogs, setCallLogs] = useState<CallLogEntry[]>([]);
  const [callsLoading, setCallsLoading] = useState(false);

  // UI Navigation
  const [activeTab, setActiveTab] = useState<SidebarTab>('chats');
  const [mobileShowThread, setMobileShowThread] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [addContactOpen, setAddContactOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [createRoomOpen, setCreateRoomOpen] = useState(false);
  const [videoModalOpen, setVideoModalOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastNote[]>([]);

  // Composer state
  const [composerText, setComposerText] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);

  // Voice Note Recording state
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [voiceElapsed, setVoiceElapsed] = useState(0);
  const [voiceLevels, setVoiceLevels] = useState<number[]>([]);

  // WebRTC / Call state
  const [callSession, setCallSession] = useState<ActiveCallSession | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [peerStates, setPeerStates] = useState<Record<string, CallPeerState>>({});
  const [audioMuted, setAudioMuted] = useState(false);
  const [videoEnabled, setVideoEnabled] = useState(true);
  const [screenSharing, setScreenSharing] = useState(false);
  const [callError, setCallError] = useState<string | null>(null);

  // Refs
  const socketRef = useRef<Socket | null>(null);
  const rtcRef = useRef<WebRtcManager | null>(null);
  const callSessionRef = useRef<ActiveCallSession | null>(null);
  const activeRoomIdRef = useRef<string>(activeRoomId);
  const currentUserRef = useRef<SessionUser | null>(currentUser);
  const tokenRef = useRef<string | null>(token);
  const messageEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const isTypingSentRef = useRef(false);

  // Voice recorder refs
  const voiceRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const voiceTimerRef = useRef<number | null>(null);
  const voiceSamplesRef = useRef<number[]>([]);
  const voiceAudioCtxRef = useRef<AudioContext | null>(null);
  const voiceCancelledRef = useRef(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  useEffect(() => {
    callSessionRef.current = callSession;
  }, [callSession]);

  useEffect(() => {
    activeRoomIdRef.current = activeRoomId;
  }, [activeRoomId]);

  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);

  useEffect(() => {
    tokenRef.current = token;
  }, [token]);

  const showToast = useCallback((text: string, tone: 'info' | 'error' = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-2), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3500);
  }, []);

  const resetCallState = useCallback(() => {
    rtcRef.current?.cleanup();
    setCallSession(null);
    setLocalStream(null);
    setRemoteStreams({});
    setPeerStates({});
    setAudioMuted(false);
    setVideoEnabled(true);
    setScreenSharing(false);
    setCallError(null);
  }, []);

  const refreshContacts = useCallback(async (authToken?: string) => {
    const activeTok = authToken ?? tokenRef.current;
    if (!activeTok) return;
    try {
      const list = await fetchContacts(activeTok);
      setContacts(list);
    } catch {
      // ignore transient error
    }
  }, []);

  const loadCallHistory = useCallback(
    async (authToken?: string) => {
      const activeTok = authToken ?? tokenRef.current;
      if (!activeTok) return;
      setCallsLoading(true);
      try {
        const list = await fetchCallLogs(activeTok, 100);
        setCallLogs(list);
      } catch {
        // ignore transient error
      } finally {
        setCallsLoading(false);
      }
    },
    [],
  );

  const joinRoom = useCallback((roomId: string) => {
    const socket = socketRef.current;
    if (!socket || !roomId) return;
    socket.emit(
      'room:join',
      { roomId },
      (ack: { ok: boolean; messages?: ChatMessage[]; callPeers?: CallPeerState[] }) => {
        if (ack?.ok && Array.isArray(ack.messages)) {
          setMessagesByRoom((prev) => ({
            ...prev,
            [roomId]: ack.messages!,
          }));
          const unreadIds = ack.messages
            .filter(
              (m) =>
                currentUserRef.current &&
                m.senderId !== currentUserRef.current.id &&
                !m.readBy.includes(currentUserRef.current.id),
            )
            .map((m) => m.id);
          if (unreadIds.length > 0) {
            socket.emit('message:read', { roomId, messageIds: unreadIds });
          }
        }
      },
    );
  }, []);

  // Connect Socket.io & WebRTC after phone or Gmail OTP verification + profile setup
  const handleAuthenticated = (newToken: string, user: SessionUser) => {
    setToken(newToken);
    setCurrentUser(user);
    tokenRef.current = newToken;
    currentUserRef.current = user;

    const socket = io({
      auth: { token: newToken },
      transports: ['websocket', 'polling'],
      reconnection: true,
    });
    socketRef.current = socket;

    const rtc = new WebRtcManager(socket, {
      onRemoteStream: (peerUserId, stream) => {
        setRemoteStreams((prev) => ({ ...prev, [peerUserId]: stream }));
        setCallSession((prev) =>
          prev && prev.status === 'connecting'
            ? { ...prev, status: 'connected', startedAt: prev.startedAt ?? Date.now() }
            : prev,
        );
      },
      onPeerRemoved: (peerUserId) => {
        setRemoteStreams((prev) => {
          if (!(peerUserId in prev)) return prev;
          const next = { ...prev };
          delete next[peerUserId];
          return next;
        });
      },
    });
    rtcRef.current = rtc;

    socket.on('connect', () => {
      setConnected(true);
    });

    socket.on('disconnect', () => {
      setConnected(false);
    });

    socket.on(
      'session:ready',
      (payload: {
        user: SessionUser;
        rooms: RoomSummary[];
        onlineUsers: PublicUser[];
        contacts?: ContactSummary[];
      }) => {
        setCurrentUser(payload.user);
        setRooms(payload.rooms);
        setOnlineUsers(payload.onlineUsers);
        if (Array.isArray(payload.contacts)) {
          setContacts(payload.contacts);
        } else {
          refreshContacts(newToken);
        }

        // Prefer opening the first DM chat if saved contacts already have chats
        const firstDm = payload.rooms.find((r) => r.isDm);
        const preferred =
          activeRoomIdRef.current && payload.rooms.some((r) => r.id === activeRoomIdRef.current)
            ? activeRoomIdRef.current
            : firstDm?.id || payload.rooms[0]?.id || '';
        if (preferred) {
          setActiveRoomId(preferred);
          joinRoom(preferred);
        }
        loadCallHistory(newToken);
      },
    );

    socket.on('users:online', (list: PublicUser[]) => {
      setOnlineUsers(list);
      // Mirror live online/in-call state onto saved contacts
      setContacts((prev) =>
        prev.map((c) => {
          if (!c.linkedUserId) return c;
          const live = list.find((u) => u.id === c.linkedUserId);
          return live
            ? {
                ...c,
                status: live.status,
                avatarUrl: live.avatarUrl ?? c.avatarUrl,
                displayName: live.displayName,
              }
            : { ...c, status: 'offline' };
        }),
      );
    });

    socket.on('profile:updated', () => {
      refreshContacts();
    });

    socket.on('room:created', (room: RoomSummary) => {
      setRooms((prev) => (prev.some((r) => r.id === room.id) ? prev : [...prev, room]));
    });

    socket.on('room:summary-update', (summary: RoomSummary | null) => {
      if (!summary) return;
      setRooms((prev) =>
        prev.map((r) => (r.id === summary.id ? { ...r, ...summary } : r)),
      );
    });

    socket.on('room:presence', (payload: { roomId: string; onlineCount: number }) => {
      setRooms((prev) =>
        prev.map((r) =>
          r.id === payload.roomId ? { ...r, onlineCount: payload.onlineCount } : r,
        ),
      );
    });

    socket.on('room:call-count', (payload: { roomId: string; count: number }) => {
      setRooms((prev) =>
        prev.map((r) =>
          r.id === payload.roomId ? { ...r, activeCallParticipants: payload.count } : r,
        ),
      );
    });

    socket.on('message:created', (msg: ChatMessage) => {
      setMessagesByRoom((prev) => {
        const list = prev[msg.roomId] ?? [];
        if (list.some((m) => m.id === msg.id)) return prev;
        return { ...prev, [msg.roomId]: [...list, msg] };
      });
      setRooms((prev) =>
        prev.map((r) =>
          r.id === msg.roomId
            ? { ...r, lastMessage: msg, messageCount: r.messageCount + 1 }
            : r,
        ),
      );

      if (
        msg.roomId === activeRoomIdRef.current &&
        currentUserRef.current &&
        msg.senderId !== currentUserRef.current.id
      ) {
        socket.emit('message:read', { roomId: msg.roomId, messageIds: [msg.id] });
      }
    });

    socket.on('message:updated', (msg: ChatMessage) => {
      setMessagesByRoom((prev) => {
        const list = prev[msg.roomId];
        if (!list) return prev;
        return {
          ...prev,
          [msg.roomId]: list.map((m) => (m.id === msg.id ? msg : m)),
        };
      });
    });

    socket.on(
      'message:deleted',
      (payload: { roomId: string; messageId: string; deletedAt: string }) => {
        setMessagesByRoom((prev) => {
          const list = prev[payload.roomId];
          if (!list) return prev;
          return {
            ...prev,
            [payload.roomId]: list.map((m) =>
              m.id === payload.messageId
                ? { ...m, deletedAt: payload.deletedAt, text: '', media: undefined }
                : m,
            ),
          };
        });
      },
    );

    socket.on(
      'message:read-receipt',
      (payload: { roomId: string; userId: string; messageIds: string[] }) => {
        const idSet = new Set(payload.messageIds);
        setMessagesByRoom((prev) => {
          const list = prev[payload.roomId];
          if (!list) return prev;
          return {
            ...prev,
            [payload.roomId]: list.map((m) =>
              idSet.has(m.id) && !m.readBy.includes(payload.userId)
                ? { ...m, readBy: [...m.readBy, payload.userId] }
                : m,
            ),
          };
        });
      },
    );

    socket.on(
      'typing:update',
      (payload: { roomId: string; userId: string; displayName: string; isTyping: boolean }) => {
        if (currentUserRef.current && payload.userId === currentUserRef.current.id) return;
        setTypingByRoom((prev) => {
          const roomMap = { ...(prev[payload.roomId] ?? {}) };
          if (payload.isTyping) {
            roomMap[payload.userId] = payload.displayName;
          } else {
            delete roomMap[payload.userId];
          }
          return { ...prev, [payload.roomId]: roomMap };
        });
      },
    );

    // 1-on-1 Direct Call Events
    socket.on(
      'call:incoming',
      (payload: { callId: string; kind: CallKind; fromUser: SessionUser; roomId?: string }) => {
        setCallError(null);
        setPeerStates({
          [payload.fromUser.id]: {
            userId: payload.fromUser.id,
            displayName: payload.fromUser.displayName,
            avatarColor: payload.fromUser.avatarColor,
            avatarUrl: payload.fromUser.avatarUrl,
            kind: payload.kind,
            audioMuted: false,
            videoEnabled: payload.kind === 'video',
            screenSharing: false,
            joinedAt: new Date().toISOString(),
          },
        });
        setCallSession({
          mode: 'direct',
          callId: payload.callId,
          roomId: payload.roomId,
          kind: payload.kind,
          direction: 'incoming',
          status: 'incoming',
          peerUser: payload.fromUser,
        });
        socket.emit('call:ringing', { callId: payload.callId });
      },
    );

    socket.on('call:ringing', (payload: { callId: string }) => {
      setCallSession((prev) =>
        prev && prev.callId === payload.callId ? { ...prev, status: 'ringing' } : prev,
      );
    });

    socket.on('call:busy', (payload: { displayName: string }) => {
      showToast(`${payload.displayName} is currently on another call`, 'info');
      resetCallState();
    });

    socket.on(
      'call:accepted',
      async (payload: { callId: string; kind: CallKind; acceptedBy: SessionUser }) => {
        const current = callSessionRef.current;
        if (!current || current.callId !== payload.callId) return;

        setCallSession((prev) =>
          prev
            ? { ...prev, kind: payload.kind, status: 'connected', startedAt: Date.now() }
            : prev,
        );

        if (current.direction === 'outgoing' && current.peerUser) {
          try {
            rtc.setContext({ callId: payload.callId });
            const stream = await rtc.acquireLocalMedia(payload.kind);
            setLocalStream(stream);
            setVideoEnabled(payload.kind === 'video');
            await rtc.createOffer(current.peerUser.id);
          } catch {
            setCallError('Could not access microphone/camera.');
          }
        }
      },
    );

    socket.on(
      'call:media-state',
      (payload: {
        userId: string;
        audioMuted: boolean;
        videoEnabled: boolean;
        screenSharing: boolean;
      }) => {
        setPeerStates((prev) => {
          const existing = prev[payload.userId];
          if (!existing) return prev;
          return {
            ...prev,
            [payload.userId]: {
              ...existing,
              audioMuted: payload.audioMuted,
              videoEnabled: payload.videoEnabled,
              screenSharing: payload.screenSharing,
            },
          };
        });
      },
    );

    socket.on(
      'call:ended',
      (payload: { callId: string; status: string; log?: CallLogEntry }) => {
        if (callSessionRef.current?.callId === payload.callId) {
          resetCallState();
        }
        if (payload.log) {
          setCallLogs((prev) =>
            prev.some((l) => l.id === payload.log!.id) ? prev : [payload.log!, ...prev],
          );
        }
        if (payload.status === 'rejected') {
          showToast('Call declined', 'info');
        } else if (payload.status === 'missed') {
          showToast('Call went unanswered', 'info');
        }
      },
    );

    socket.on(
      'webrtc:offer',
      async (payload: {
        callId?: string;
        roomId?: string;
        fromUserId: string;
        sdp: RTCSessionDescriptionInit;
      }) => {
        try {
          rtc.setContext({ callId: payload.callId, roomId: payload.roomId });
          await rtc.handleOffer(payload.fromUserId, payload.sdp);
        } catch {
          setCallError('Failed to negotiate call connection.');
        }
      },
    );

    socket.on(
      'webrtc:answer',
      async (payload: { fromUserId: string; sdp: RTCSessionDescriptionInit }) => {
        try {
          await rtc.handleAnswer(payload.fromUserId, payload.sdp);
        } catch {
          setCallError('Failed to finalize call connection.');
        }
      },
    );

    socket.on(
      'webrtc:ice-candidate',
      async (payload: { fromUserId: string; candidate: RTCIceCandidateInit }) => {
        await rtc.handleIceCandidate(payload.fromUserId, payload.candidate);
      },
    );

    socket.on(
      'room:call-peer-joined',
      async (payload: { roomId: string; peer: CallPeerState }) => {
        const current = callSessionRef.current;
        if (!current || current.mode !== 'group' || current.roomId !== payload.roomId) return;
        setPeerStates((prev) => ({ ...prev, [payload.peer.userId]: payload.peer }));
        try {
          rtc.setContext({ roomId: payload.roomId });
          await rtc.createOffer(payload.peer.userId);
        } catch {
          // Wait for peer to re-offer
        }
      },
    );

    socket.on(
      'room:call-peer-left',
      (payload: { roomId: string; userId: string }) => {
        const current = callSessionRef.current;
        if (!current || current.mode !== 'group' || current.roomId !== payload.roomId) return;
        rtc.removePeer(payload.userId);
        setPeerStates((prev) => {
          const next = { ...prev };
          delete next[payload.userId];
          return next;
        });
      },
    );
  };

  const handleSignOut = () => {
    if (callSessionRef.current) handleHangup();
    socketRef.current?.disconnect();
    socketRef.current = null;
    rtcRef.current?.cleanup();
    rtcRef.current = null;
    setToken(null);
    setCurrentUser(null);
    setConnected(false);
    setRooms([]);
    setContacts([]);
    setOnlineUsers([]);
    setMessagesByRoom({});
    setCallLogs([]);
    setReplyTo(null);
    setActiveRoomId('');
    setActiveTab('chats');
  };

  useEffect(() => {
    return () => {
      socketRef.current?.disconnect();
      rtcRef.current?.cleanup();
      if (voiceTimerRef.current) window.clearInterval(voiceTimerRef.current);
    };
  }, []);

  const activeMessages = messagesByRoom[activeRoomId] ?? [];
  useEffect(() => {
    messageEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeMessages.length, activeRoomId]);

  const activeRoom = useMemo(
    () => rooms.find((r) => r.id === activeRoomId) ?? null,
    [rooms, activeRoomId],
  );

  // Saved contacts lookup by linkedUserId
  const contactByUserId = useMemo(() => {
    const map = new Map<string, ContactSummary>();
    for (const c of contacts) {
      if (c.linkedUserId) map.set(c.linkedUserId, c);
    }
    return map;
  }, [contacts]);

  const getRoomDisplayName = useCallback(
    (room: RoomSummary) => {
      if (!room.isDm) return room.name;
      const otherId = room.participants.find((id) => id !== currentUser?.id);
      if (otherId) {
        const saved = contactByUserId.get(otherId);
        if (saved) return saved.contactName;
        const liveUser = onlineUsers.find((u) => u.id === otherId);
        if (liveUser) return liveUser.displayName;
      }
      return room.name;
    },
    [currentUser?.id, contactByUserId, onlineUsers],
  );

  const getDmPeerMeta = useCallback(
    (room: RoomSummary | null) => {
      if (!room?.isDm) return null;
      const otherId = room.participants.find((id) => id !== currentUser?.id);
      if (!otherId) return null;
      const saved = contactByUserId.get(otherId);
      const live = onlineUsers.find((u) => u.id === otherId);
      return {
        userId: otherId,
        displayName: saved?.contactName || live?.displayName || room.name,
        avatarColor: live?.avatarColor || saved?.avatarColor || '#008069',
        avatarUrl: live?.avatarUrl || saved?.avatarUrl,
        phone: live?.phone || saved?.phone,
        email: live?.email || saved?.email,
        status: live ? live.status : ('offline' as const),
      };
    },
    [currentUser?.id, contactByUserId, onlineUsers],
  );

  const filteredRooms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const sorted = [...rooms].sort((a, b) => {
      // DMs with saved contacts first, then newest activity
      if (a.isDm !== b.isDm) return a.isDm ? -1 : 1;
      const aTime = a.lastMessage?.createdAt || a.createdAt;
      const bTime = b.lastMessage?.createdAt || b.createdAt;
      return bTime.localeCompare(aTime);
    });
    if (!q) return sorted;
    return sorted.filter(
      (r) =>
        getRoomDisplayName(r).toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q),
    );
  }, [rooms, searchQuery, getRoomDisplayName]);

  const filteredContacts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        c.contactName.toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q) ||
        (c.displayName || '').toLowerCase().includes(q),
    );
  }, [contacts, searchQuery]);

  const handleSelectRoom = (roomId: string) => {
    setActiveRoomId(roomId);
    setActiveTab('chats');
    setReplyTo(null);
    setMobileShowThread(true);
    joinRoom(roomId);
  };

  const handleAddContact = async (payload: { name: string; phone?: string; email?: string }) => {
    if (!token) return;
    const saved = await addContactApi(token, payload);
    setContacts((prev) => {
      const idx = prev.findIndex((c) => c.id === saved.id);
      if (idx !== -1) {
        const next = [...prev];
        next[idx] = saved;
        return next;
      }
      return [saved, ...prev];
    });
    showToast(
      saved.isRegistered
        ? `${saved.contactName} saved — ready to chat`
        : `${saved.contactName} saved (not on HM Chat yet)`,
      'info',
    );
  };

  const handleDeleteContact = async (contactId: string) => {
    if (!token) return;
    try {
      await deleteContactApi(token, contactId);
      setContacts((prev) => prev.filter((c) => c.id !== contactId));
    } catch {
      showToast('Could not remove contact', 'error');
    }
  };

  const handleStartChatWithContact = (contact: ContactSummary) => {
    if (!contact.isRegistered || !contact.linkedUserId) {
      showToast(`${contact.email || contact.phone} hasn't joined HM Chat yet.`, 'info');
      return;
    }
    const socket = socketRef.current;
    if (!socket) return;
    socket.emit(
      'room:dm',
      {
        targetUserId: contact.linkedUserId,
        targetDisplayName: contact.contactName,
      },
      (ack: { ok: boolean; room?: RoomSummary; error?: string }) => {
        if (ack?.ok && ack.room) {
          setRooms((prev) =>
            prev.some((r) => r.id === ack.room!.id) ? prev : [ack.room!, ...prev],
          );
          handleSelectRoom(ack.room.id);
        } else {
          showToast(ack?.error || 'Could not open chat', 'error');
        }
      },
    );
  };

  const handleSaveProfile = async (patch: {
    displayName?: string;
    avatarUrl?: string | null;
    description?: string;
  }) => {
    if (!token) return;
    const res = await updateProfile(token, patch);
    setToken(res.token);
    setCurrentUser(res.user);
    showToast('Profile updated', 'info');
  };

  const handleCreateRoom = async (payload: {
    name: string;
    description: string;
    kind: RoomKind;
  }) => {
    if (!token) return;
    const room = await createRoomApi(token, payload);
    setRooms((prev) => (prev.some((r) => r.id === room.id) ? prev : [...prev, room]));
    handleSelectRoom(room.id);
  };

  const handleLoadOlder = async () => {
    if (!token || !activeRoomId || activeMessages.length === 0 || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const oldestId = activeMessages[0].id;
      const older = await fetchRoomMessages(token, activeRoomId, {
        limit: 50,
        before: oldestId,
      });
      if (older.length === 0) {
        showToast('No earlier messages', 'info');
      } else {
        setMessagesByRoom((prev) => {
          const current = prev[activeRoomId] ?? [];
          const existingIds = new Set(current.map((m) => m.id));
          return {
            ...prev,
            [activeRoomId]: [...older.filter((m) => !existingIds.has(m.id)), ...current],
          };
        });
      }
    } catch {
      showToast('Failed to load older messages', 'error');
    } finally {
      setLoadingOlder(false);
    }
  };

  const notifyTyping = () => {
    const socket = socketRef.current;
    if (!socket || !activeRoomId) return;
    if (!isTypingSentRef.current) {
      socket.emit('typing:start', { roomId: activeRoomId });
      isTypingSentRef.current = true;
    }
    if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = window.setTimeout(() => {
      socket.emit('typing:stop', { roomId: activeRoomId });
      isTypingSentRef.current = false;
    }, 2200);
  };

  const handleSendText = (e?: FormEvent) => {
    e?.preventDefault();
    const socket = socketRef.current;
    const text = composerText.trim();
    if (!socket || !activeRoomId || !text) return;

    socket.emit('message:send', {
      roomId: activeRoomId,
      kind: 'text',
      text,
      replyToId: replyTo?.id,
      clientNonce: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    });

    if (typingTimeoutRef.current) {
      window.clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }
    if (isTypingSentRef.current) {
      socket.emit('typing:stop', { roomId: activeRoomId });
      isTypingSentRef.current = false;
    }
    setComposerText('');
    setReplyTo(null);
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendText();
    }
  };

  const uploadAndBroadcastMedia = async (params: {
    blob: Blob;
    filename: string;
    kind: 'voice' | 'audio' | 'video';
    durationSec?: number;
    waveform?: number[];
    caption?: string;
  }) => {
    if (!token || !socketRef.current || !activeRoomId) {
      throw new Error('Not connected to a chat');
    }
    setUploadPct(0);
    try {
      const media = await uploadMediaWithProgress({
        token,
        file: params.blob,
        filename: params.filename,
        kind: params.kind,
        durationSec: params.durationSec,
        waveform: params.waveform,
        onProgress: setUploadPct,
      });
      socketRef.current.emit('message:send', {
        roomId: activeRoomId,
        kind: params.kind,
        text: params.caption || '',
        media,
        replyToId: replyTo?.id,
        clientNonce: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      });
      setReplyTo(null);
    } finally {
      setUploadPct(null);
    }
  };

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const isVideo = file.type.startsWith('video/') || /\.(mp4|webm|mov|ogv)$/i.test(file.name);
    const isAudio =
      file.type.startsWith('audio/') ||
      /\.(mp3|wav|m4a|ogg|aac|flac)$/i.test(file.name);
    if (!isVideo && !isAudio) {
      showToast(
        'Select an audio (.mp3, .wav, .m4a, .ogg, .webm) or video (.mp4, .webm, .mov) file.',
        'error',
      );
      return;
    }
    try {
      await uploadAndBroadcastMedia({
        blob: file,
        filename: file.name,
        kind: isVideo ? 'video' : 'audio',
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Upload failed', 'error');
    }
  };

  const stopVoiceResources = () => {
    if (voiceTimerRef.current) {
      window.clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    if (voiceAudioCtxRef.current) {
      voiceAudioCtxRef.current.close().catch(() => undefined);
      voiceAudioCtxRef.current = null;
    }
    if (voiceStreamRef.current) {
      voiceStreamRef.current.getTracks().forEach((t) => t.stop());
      voiceStreamRef.current = null;
    }
  };

  const startVoiceRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      voiceStreamRef.current = stream;
      voiceChunksRef.current = [];
      voiceSamplesRef.current = [];
      voiceCancelledRef.current = false;

      const mimeType = pickAudioMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      voiceRecorderRef.current = recorder;

      const audioCtx = new AudioContext();
      voiceAudioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 128;
      source.connect(analyser);
      const freqData = new Uint8Array(analyser.frequencyBinCount);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) voiceChunksRef.current.push(ev.data);
      };

      const started = Date.now();
      recorder.onstop = async () => {
        const durationSec = Number(((Date.now() - started) / 1000).toFixed(1));
        const cancelled = voiceCancelledRef.current;
        const waveform = downsampleWaveform(voiceSamplesRef.current, 36);
        const finalType = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(voiceChunksRef.current, { type: finalType });
        stopVoiceResources();
        setIsRecordingVoice(false);
        setVoiceElapsed(0);
        setVoiceLevels([]);

        if (!cancelled && blob.size > 0 && durationSec >= 0.4) {
          try {
            const ext = extensionForMime(finalType, 'webm');
            await uploadAndBroadcastMedia({
              blob,
              filename: `voice-note-${Date.now()}.${ext}`,
              kind: 'voice',
              durationSec,
              waveform,
            });
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'Voice note upload failed', 'error');
          }
        }
      };

      recorder.start(150);
      setIsRecordingVoice(true);
      setVoiceElapsed(0);
      setVoiceLevels([]);

      voiceTimerRef.current = window.setInterval(() => {
        setVoiceElapsed((Date.now() - started) / 1000);
        analyser.getByteFrequencyData(freqData);
        let sum = 0;
        for (let i = 0; i < freqData.length; i += 1) sum += freqData[i];
        const normalized = Math.min(1, Math.max(0.08, sum / (freqData.length * 160)));
        voiceSamplesRef.current.push(normalized);
        setVoiceLevels((prev) => [...prev.slice(-27), normalized]);
      }, 120);
    } catch {
      showToast('Microphone permission denied or unavailable.', 'error');
      stopVoiceResources();
      setIsRecordingVoice(false);
    }
  };

  const finishVoiceRecording = (cancel: boolean) => {
    voiceCancelledRef.current = cancel;
    const rec = voiceRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    } else {
      stopVoiceResources();
      setIsRecordingVoice(false);
    }
  };

  const handleReact = (messageId: string, emoji: string) => {
    socketRef.current?.emit('message:react', { roomId: activeRoomId, messageId, emoji });
  };

  const handleEditMessage = (messageId: string, text: string) => {
    socketRef.current?.emit('message:edit', { roomId: activeRoomId, messageId, text });
  };

  const handleDeleteMessage = (messageId: string) => {
    socketRef.current?.emit('message:delete', { roomId: activeRoomId, messageId });
  };

  const startDirectCall = (targetUserId: string, kind: CallKind) => {
    const socket = socketRef.current;
    if (!socket) return;
    const targetUser = onlineUsers.find((u) => u.id === targetUserId);
    if (!targetUser) {
      showToast('That contact is currently offline.', 'error');
      return;
    }

    socket.emit(
      'call:invite',
      { targetUserId, kind, roomId: activeRoomId },
      (ack: { ok: boolean; callId?: string; error?: string }) => {
        if (!ack?.ok || !ack.callId) {
          showToast(ack?.error || 'Unable to place call', 'error');
          return;
        }
        setPeerStates({
          [targetUser.id]: {
            userId: targetUser.id,
            displayName: targetUser.displayName,
            avatarColor: targetUser.avatarColor,
            avatarUrl: targetUser.avatarUrl,
            kind,
            audioMuted: false,
            videoEnabled: kind === 'video',
            screenSharing: false,
            joinedAt: new Date().toISOString(),
          },
        });
        setCallSession({
          mode: 'direct',
          callId: ack.callId,
          roomId: activeRoomId,
          kind,
          direction: 'outgoing',
          status: 'calling',
          peerUser: targetUser,
        });
      },
    );
  };

  const startGroupRoomCall = async (roomId: string, kind: CallKind) => {
    const socket = socketRef.current;
    const rtc = rtcRef.current;
    if (!socket || !rtc) return;
    const room = rooms.find((r) => r.id === roomId);

    try {
      rtc.setContext({ roomId });
      const stream = await rtc.acquireLocalMedia(kind);
      setLocalStream(stream);
      setVideoEnabled(kind === 'video');
      setAudioMuted(false);
      setScreenSharing(false);
      setCallError(null);

      socket.emit(
        'room:call-join',
        { roomId, kind },
        (ack: { ok: boolean; error?: string; peers?: CallPeerState[] }) => {
          if (!ack?.ok) {
            rtc.cleanup();
            setLocalStream(null);
            showToast(ack?.error || 'Could not join group call', 'error');
            return;
          }
          const map: Record<string, CallPeerState> = {};
          for (const peer of ack.peers ?? []) {
            map[peer.userId] = peer;
          }
          setPeerStates(map);
          setCallSession({
            mode: 'group',
            roomId,
            roomName: room?.name || roomId,
            kind,
            status: 'connected',
            startedAt: Date.now(),
          });
        },
      );
    } catch {
      showToast('Microphone or camera access is required to join the call.', 'error');
    }
  };

  const handleAcceptCall = async (acceptedKind: CallKind) => {
    const current = callSessionRef.current;
    const socket = socketRef.current;
    const rtc = rtcRef.current;
    if (!current?.callId || !socket || !rtc) return;

    try {
      rtc.setContext({ callId: current.callId });
      const stream = await rtc.acquireLocalMedia(acceptedKind);
      setLocalStream(stream);
      setVideoEnabled(acceptedKind === 'video');
      setAudioMuted(false);
      setCallSession((prev) =>
        prev
          ? { ...prev, kind: acceptedKind, status: 'connecting', startedAt: Date.now() }
          : prev,
      );
      socket.emit('call:accept', { callId: current.callId, kind: acceptedKind });
    } catch {
      setCallError('Microphone or camera permission denied.');
    }
  };

  const handleRejectCall = () => {
    const current = callSessionRef.current;
    if (current?.callId) {
      socketRef.current?.emit('call:reject', { callId: current.callId });
    }
    resetCallState();
  };

  const handleHangup = () => {
    const current = callSessionRef.current;
    const socket = socketRef.current;
    if (current && socket) {
      if (current.mode === 'group' && current.roomId) {
        socket.emit('room:call-leave', { roomId: current.roomId });
        window.setTimeout(() => loadCallHistory(), 300);
      } else if (current.callId) {
        if (current.status === 'calling' || current.status === 'ringing') {
          socket.emit('call:cancel', { callId: current.callId });
        } else {
          socket.emit('call:end', { callId: current.callId });
        }
      }
    }
    resetCallState();
  };

  const syncMediaState = (muted: boolean, video: boolean, screen: boolean) => {
    const current = callSessionRef.current;
    if (!current || !socketRef.current) return;
    socketRef.current.emit('call:media-state', {
      callId: current.mode === 'direct' ? current.callId : undefined,
      roomId: current.mode === 'group' ? current.roomId : undefined,
      audioMuted: muted,
      videoEnabled: video,
      screenSharing: screen,
    });
  };

  const handleToggleMute = () => {
    const next = !audioMuted;
    setAudioMuted(next);
    rtcRef.current?.setAudioMuted(next);
    syncMediaState(next, videoEnabled, screenSharing);
  };

  const handleToggleVideo = () => {
    const next = !videoEnabled;
    setVideoEnabled(next);
    rtcRef.current?.setVideoEnabled(next);
    syncMediaState(audioMuted, next, screenSharing);
  };

  const handleToggleScreenShare = async () => {
    const rtc = rtcRef.current;
    if (!rtc) return;
    if (screenSharing) {
      await rtc.stopScreenShare();
      setScreenSharing(false);
      syncMediaState(audioMuted, videoEnabled, false);
      return;
    }
    try {
      const displayStream = await rtc.startScreenShare(() => {
        setScreenSharing(false);
        syncMediaState(audioMuted, videoEnabled, false);
      });
      if (displayStream) {
        setScreenSharing(true);
        syncMediaState(audioMuted, videoEnabled, true);
      }
    } catch {
      showToast('Screen sharing was cancelled or blocked.', 'info');
    }
  };

  if (!token || !currentUser) {
    return <SessionGate onAuthenticated={handleAuthenticated} />;
  }

  const activeTypingNames = Object.values(typingByRoom[activeRoomId] ?? {});
  const dmPeer = getDmPeerMeta(activeRoom);

  const renderLastPreview = (room: RoomSummary): string => {
    const last = room.lastMessage;
    if (!last) return room.isDm ? 'Say hi to start chatting' : room.description || 'No messages yet';
    if (last.deletedAt) return 'Message deleted';
    if (last.kind === 'voice') return 'Voice message';
    if (last.kind === 'audio') return `Audio · ${last.media?.originalName || 'Clip'}`;
    if (last.kind === 'video') return last.text ? `Video · ${last.text}` : 'Video message';
    return last.text;
  };

  return (
    <div className="relative flex h-full w-full overflow-hidden bg-[#f0f2f5] text-[#111b21] dark:bg-[#0b141a] dark:text-[#e9edef]">
      {/* Left App Rail */}
      <nav
        aria-label="Primary navigation"
        className="hidden w-16 shrink-0 flex-col items-center justify-between border-r border-slate-200 bg-[#f0f2f5] py-3 sm:flex dark:border-white/10 dark:bg-[#202c33]"
      >
        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('chats')}
            aria-label="Chats"
            title="Chats"
            className={`flex h-11 w-11 items-center justify-center rounded-xl transition-colors ${
              activeTab === 'chats'
                ? 'bg-[#008069]/12 text-[#008069] dark:bg-[#00a884]/20 dark:text-[#00a884]'
                : 'text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10'
            }`}
          >
            <MessageSquare className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('contacts');
              refreshContacts();
            }}
            aria-label="Saved contacts"
            title="Saved contacts"
            className={`flex h-11 w-11 items-center justify-center rounded-xl transition-colors ${
              activeTab === 'contacts'
                ? 'bg-[#008069]/12 text-[#008069] dark:bg-[#00a884]/20 dark:text-[#00a884]'
                : 'text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10'
            }`}
          >
            <Users className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('calls');
              loadCallHistory();
            }}
            aria-label="Call history"
            title="Calls"
            className={`flex h-11 w-11 items-center justify-center rounded-xl transition-colors ${
              activeTab === 'calls'
                ? 'bg-[#008069]/12 text-[#008069] dark:bg-[#00a884]/20 dark:text-[#00a884]'
                : 'text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10'
            }`}
          >
            <Phone className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('docs')}
            aria-label="API documentation"
            title="API Docs"
            className={`flex h-11 w-11 items-center justify-center rounded-xl transition-colors ${
              activeTab === 'docs'
                ? 'bg-[#008069]/12 text-[#008069] dark:bg-[#00a884]/20 dark:text-[#00a884]'
                : 'text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10'
            }`}
          >
            <BookOpen className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            aria-label="Toggle color theme"
            title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
          >
            {darkMode ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            aria-label="Sign out"
            title="Sign out"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
          >
            <LogOut className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => setProfileOpen(true)}
            title={`${currentUser.displayName} (${currentUser.phone || currentUser.email}) — Edit profile`}
            className="pt-1"
          >
            <Avatar
              name={currentUser.displayName}
              color={currentUser.avatarColor}
              avatarUrl={currentUser.avatarUrl}
              size="sm"
              status={connected ? 'online' : 'away'}
            />
          </button>
        </div>
      </nav>

      {/* Left Sidebar (Chats & Saved Contacts) */}
      <aside
        className={`${
          mobileShowThread && activeTab === 'chats' ? 'hidden sm:flex' : 'flex'
        } w-full shrink-0 flex-col border-r border-slate-200 bg-white sm:w-[330px] lg:w-[360px] dark:border-white/10 dark:bg-[#111b21]`}
      >
        <div className="flex h-16 shrink-0 items-center justify-between px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <h1 className="truncate text-lg font-bold tracking-tight text-[#111b21] dark:text-[#e9edef]">
              HM Chat
            </h1>
            <span className="text-xs tabular-nums text-[#667781] dark:text-[#8696a0]">
              {contacts.length} saved
            </span>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setAddContactOpen(true)}
              aria-label="Add contact"
              title="Save new contact"
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#008069] hover:bg-[#008069]/10 dark:text-[#00a884]"
            >
              <UserPlus className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => setCreateRoomOpen(true)}
              aria-label="Create channel"
              title="New channel"
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
            >
              <Plus className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => setProfileOpen(true)}
              aria-label="Edit profile"
              className="flex h-9 w-9 items-center justify-center rounded-full sm:hidden"
            >
              <Avatar
                name={currentUser.displayName}
                color={currentUser.avatarColor}
                avatarUrl={currentUser.avatarUrl}
                size="xs"
              />
            </button>
          </div>
        </div>

        {/* Search Input */}
        <div className="px-3 pb-2.5">
          <div className="flex items-center gap-2.5 rounded-lg bg-[#f0f2f5] px-3 py-2 dark:bg-[#202c33]">
            <Search className="h-4 w-4 shrink-0 text-[#54656f] dark:text-[#aebac1]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                activeTab === 'contacts'
                  ? 'Search saved contacts, number or Gmail'
                  : 'Search chats or channels'
              }
              className="w-full bg-transparent text-sm text-[#111b21] outline-none placeholder:text-[#667781] dark:text-[#e9edef] dark:placeholder:text-[#8696a0]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="text-[#667781] hover:text-[#111b21] dark:hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Mobile Tab Strip */}
        <div className="grid grid-cols-4 border-b border-slate-100 px-2 pb-1.5 sm:hidden dark:border-white/5">
          {(
            [
              { id: 'chats', label: 'Chats' },
              { id: 'contacts', label: 'Contacts' },
              { id: 'calls', label: 'Calls' },
              { id: 'docs', label: 'Docs' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                if (tab.id === 'contacts') refreshContacts();
                if (tab.id === 'calls') loadCallHistory();
                if (tab.id !== 'chats') setMobileShowThread(false);
              }}
              className={`rounded-md py-1.5 text-xs font-medium ${
                activeTab === tab.id
                  ? 'bg-[#008069]/12 text-[#008069] dark:bg-[#00a884]/20 dark:text-[#00a884]'
                  : 'text-[#54656f] dark:text-[#aebac1]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Sidebar List */}
        <div className="scrollbar-thin flex-1 overflow-y-auto">
          {activeTab === 'contacts' ? (
            filteredContacts.length === 0 ? (
              <div className="flex flex-col items-center gap-3 p-8 text-center">
                <Users className="h-9 w-9 text-[#667781]/45" />
                <div>
                  <p className="text-sm font-medium text-[#111b21] dark:text-[#e9edef]">
                    No saved contacts yet
                  </p>
                  <p className="mt-1 text-xs text-[#667781] dark:text-[#aebac1]">
                    Save a friend&apos;s phone number or Gmail address to start chatting and calling directly.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAddContactOpen(true)}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#008069] px-4 py-2 text-xs font-semibold text-white hover:bg-[#016a57]"
                >
                  <UserPlus className="h-4 w-4" />
                  <span>Save contact</span>
                </button>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-white/5">
                {filteredContacts.map((contact) => (
                  <li
                    key={contact.id}
                    className="flex items-center justify-between gap-2 px-4 py-3 hover:bg-[#f5f6f6] dark:hover:bg-[#202c33]"
                  >
                    <button
                      type="button"
                      onClick={() => handleStartChatWithContact(contact)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      <Avatar
                        name={contact.contactName}
                        color={contact.avatarColor}
                        avatarUrl={contact.avatarUrl}
                        size="md"
                        status={contact.status}
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[#111b21] dark:text-[#e9edef]">
                          {contact.contactName}
                        </p>
                        <p className="truncate text-[11px] text-[#667781] dark:text-[#aebac1]">
                          {contact.isRegistered
                            ? contact.description ||
                              (contact.status === 'online'
                                ? 'Online'
                                : contact.status === 'in-call'
                                  ? 'In a call'
                                  : contact.phone || contact.email)
                            : `${contact.phone || contact.email} · Not registered`}
                        </p>
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-0.5">
                      {contact.isRegistered && contact.linkedUserId && (
                        <>
                          <button
                            type="button"
                            onClick={() => startDirectCall(contact.linkedUserId!, 'audio')}
                            aria-label={`Voice call ${contact.contactName}`}
                            className="flex h-8 w-8 items-center justify-center rounded-full text-[#008069] hover:bg-[#008069]/10 dark:text-[#00a884]"
                          >
                            <Phone className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => startDirectCall(contact.linkedUserId!, 'video')}
                            aria-label={`Video call ${contact.contactName}`}
                            className="flex h-8 w-8 items-center justify-center rounded-full text-[#008069] hover:bg-[#008069]/10 dark:text-[#00a884]"
                          >
                            <Video className="h-4 w-4" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteContact(contact.id)}
                        aria-label={`Delete ${contact.contactName}`}
                        className="flex h-8 w-8 items-center justify-center rounded-full text-[#667781] hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )
          ) : (
            <div>
              {/* Quick Saved Contacts strip when user has saved contacts */}
              {contacts.length > 0 && !searchQuery && (
                <div className="border-b border-slate-100 px-4 py-2.5 dark:border-white/5">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-[#667781] dark:text-[#8696a0]">
                      Saved contacts
                    </span>
                    <button
                      type="button"
                      onClick={() => setAddContactOpen(true)}
                      className="text-[11px] font-medium text-[#008069] hover:underline dark:text-[#00a884]"
                    >
                      Add
                    </button>
                  </div>
                  <div className="scrollbar-thin flex gap-3 overflow-x-auto pb-1">
                    {contacts.map((contact) => (
                      <button
                        key={contact.id}
                        type="button"
                        onClick={() => handleStartChatWithContact(contact)}
                        className="flex w-14 shrink-0 flex-col items-center gap-1 text-center"
                      >
                        <Avatar
                          name={contact.contactName}
                          color={contact.avatarColor}
                          avatarUrl={contact.avatarUrl}
                          size="md"
                          status={contact.status}
                        />
                        <span className="w-full truncate text-[11px] text-[#3b4a54] dark:text-[#d1d7db]">
                          {contact.contactName.split(' ')[0]}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {contacts.length === 0 && !searchQuery && (
                <div className="mx-3 my-2.5 flex items-center justify-between gap-2 rounded-xl bg-[#008069]/8 px-3.5 py-2.5 dark:bg-[#00a884]/12">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#006a57] dark:text-[#7ef0d4]">
                      Save your contacts
                    </p>
                    <p className="truncate text-[11px] text-[#54656f] dark:text-[#aebac1]">
                      Add friends by phone number or Gmail to chat privately
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAddContactOpen(true)}
                    className="shrink-0 rounded-lg bg-[#008069] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#016a57]"
                  >
                    Add
                  </button>
                </div>
              )}

              <ul className="divide-y divide-slate-100 dark:divide-white/5">
                {filteredRooms.map((room) => {
                  const isActive = room.id === activeRoomId && activeTab === 'chats';
                  const displayName = getRoomDisplayName(room);
                  const peer = getDmPeerMeta(room);
                  const timeIso = room.lastMessage?.createdAt || room.createdAt;

                  return (
                    <li key={room.id}>
                      <button
                        type="button"
                        onClick={() => handleSelectRoom(room.id)}
                        className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors ${
                          isActive
                            ? 'bg-[#f0f2f5] dark:bg-[#2a3942]'
                            : 'hover:bg-[#f5f6f6] dark:hover:bg-[#202c33]'
                        }`}
                      >
                        <Avatar
                          name={displayName}
                          color={peer?.avatarColor || '#008069'}
                          avatarUrl={peer?.avatarUrl}
                          isRoom={!room.isDm}
                          roomKind={room.kind}
                          size="md"
                          status={peer?.status}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="truncate text-[15px] font-medium text-[#111b21] dark:text-[#e9edef]">
                              {displayName}
                            </span>
                            <span className="shrink-0 text-[11px] tabular-nums text-[#667781] dark:text-[#8696a0]">
                              {formatChatListTime(timeIso)}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center justify-between gap-2">
                            <p className="truncate text-xs text-[#667781] dark:text-[#aebac1]">
                              {renderLastPreview(room)}
                            </p>
                            {room.activeCallParticipants > 0 && (
                              <span className="shrink-0 text-[11px] font-medium tabular-nums text-[#008069] dark:text-[#00a884]">
                                {room.activeCallParticipants} in call
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <main
        className={`${
          !mobileShowThread && activeTab === 'chats' ? 'hidden sm:flex' : 'flex'
        } min-w-0 flex-1 flex-col`}
      >
        {activeTab === 'calls' ? (
          <CallHistoryPanel
            calls={callLogs}
            loading={callsLoading}
            currentUser={currentUser}
            onRefresh={() => loadCallHistory()}
            onCallback={(userId, kind) => startDirectCall(userId, kind)}
            onJoinRoomCall={(roomId, kind) => startGroupRoomCall(roomId, kind)}
          />
        ) : activeTab === 'docs' ? (
          <DocsPanel />
        ) : activeRoom ? (
          <>
            <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-[#f0f2f5] px-4 dark:border-white/10 dark:bg-[#202c33]">
              <div className="flex min-w-0 items-center gap-3">
                <button
                  type="button"
                  onClick={() => setMobileShowThread(false)}
                  aria-label="Back to chats"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 sm:hidden dark:text-[#aebac1]"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <Avatar
                  name={getRoomDisplayName(activeRoom)}
                  color={dmPeer?.avatarColor || '#008069'}
                  avatarUrl={dmPeer?.avatarUrl}
                  isRoom={!activeRoom.isDm}
                  roomKind={activeRoom.kind}
                  size="sm"
                  status={dmPeer?.status}
                />
                <div className="min-w-0">
                  <h2 className="truncate text-[15px] font-semibold text-[#111b21] dark:text-[#e9edef]">
                    {getRoomDisplayName(activeRoom)}
                  </h2>
                  <p className="truncate text-xs text-[#667781] dark:text-[#aebac1]">
                    {activeTypingNames.length > 0
                      ? `${activeTypingNames.join(', ')} typing...`
                      : activeRoom.isDm
                        ? dmPeer
                          ? dmPeer.status === 'in-call'
                            ? 'In a call'
                            : dmPeer.status === 'online'
                              ? 'Online'
                              : dmPeer.phone || dmPeer.email || 'Offline'
                          : 'Offline'
                        : `${activeRoom.onlineCount} active · ${activeRoom.messageCount} messages`}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    activeRoom.isDm && dmPeer
                      ? startDirectCall(dmPeer.userId, 'video')
                      : startGroupRoomCall(activeRoom.id, 'video')
                  }
                  disabled={activeRoom.isDm && (!dmPeer || dmPeer.status === 'offline')}
                  aria-label="Start video call"
                  title="Video call"
                  className="flex h-10 w-10 items-center justify-center rounded-full text-[#54656f] transition-colors hover:bg-black/5 hover:text-[#008069] disabled:opacity-40 dark:text-[#aebac1] dark:hover:bg-white/10 dark:hover:text-[#00a884]"
                >
                  <Video className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    activeRoom.isDm && dmPeer
                      ? startDirectCall(dmPeer.userId, 'audio')
                      : startGroupRoomCall(activeRoom.id, 'audio')
                  }
                  disabled={activeRoom.isDm && (!dmPeer || dmPeer.status === 'offline')}
                  aria-label="Start voice call"
                  title="Voice call"
                  className="flex h-10 w-10 items-center justify-center rounded-full text-[#54656f] transition-colors hover:bg-black/5 hover:text-[#008069] disabled:opacity-40 dark:text-[#aebac1] dark:hover:bg-white/10 dark:hover:text-[#00a884]"
                >
                  <Phone className="h-5 w-5" />
                </button>
              </div>
            </header>

            {!activeRoom.isDm && activeRoom.activeCallParticipants > 0 && !callSession && (
              <div className="flex items-center justify-between gap-3 border-b border-[#008069]/15 bg-[#008069]/10 px-4 py-2 text-xs dark:bg-[#00a884]/15">
                <span className="font-medium text-[#006a57] dark:text-[#7ef0d4]">
                  {activeRoom.activeCallParticipants}{' '}
                  {activeRoom.activeCallParticipants === 1 ? 'person is' : 'people are'} in a live call
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => startGroupRoomCall(activeRoom.id, 'audio')}
                    className="rounded-md bg-[#008069] px-3 py-1 font-medium text-white hover:bg-[#016a57]"
                  >
                    Join audio
                  </button>
                  <button
                    type="button"
                    onClick={() => startGroupRoomCall(activeRoom.id, 'video')}
                    className="rounded-md bg-white px-3 py-1 font-medium text-[#008069] hover:bg-slate-50 dark:bg-[#202c33] dark:text-[#00a884]"
                  >
                    Join video
                  </button>
                </div>
              </div>
            )}

            <div className="chat-wallpaper scrollbar-thin flex-1 overflow-y-auto py-4">
              {activeMessages.length >= 40 && (
                <div className="mb-3 flex justify-center">
                  <button
                    type="button"
                    onClick={handleLoadOlder}
                    disabled={loadingOlder}
                    className="rounded-lg bg-white/90 px-3.5 py-1.5 text-xs font-medium text-[#008069] shadow-xs hover:bg-white dark:bg-[#182229] dark:text-[#00a884]"
                  >
                    {loadingOlder ? 'Loading...' : 'Load earlier messages'}
                  </button>
                </div>
              )}

              <div className="flex flex-col gap-1">
                {activeMessages.map((msg, index) => {
                  const prev = index > 0 ? activeMessages[index - 1] : null;
                  const dayLabel = getDayLabel(msg.createdAt);
                  const prevDayLabel = prev ? getDayLabel(prev.createdAt) : '';
                  const showDayDivider = Boolean(dayLabel && dayLabel !== prevDayLabel);
                  const isOwn = msg.senderId === currentUser.id;
                  const showSenderName =
                    !activeRoom.isDm &&
                    !isOwn &&
                    msg.kind !== 'system' &&
                    (!prev ||
                      prev.senderId !== msg.senderId ||
                      prev.kind === 'system' ||
                      showDayDivider);
                  const replyTarget = msg.replyToId
                    ? activeMessages.find((m) => m.id === msg.replyToId) ?? null
                    : null;

                  return (
                    <div key={msg.id}>
                      {showDayDivider && (
                        <div className="my-3 flex justify-center">
                          <span className="rounded-lg bg-white/90 px-3 py-1 text-[11px] font-medium text-[#54656f] shadow-xs dark:bg-[#182229] dark:text-[#aebac1]">
                            {dayLabel}
                          </span>
                        </div>
                      )}
                      <MessageBubble
                        message={msg}
                        isOwn={isOwn}
                        showSenderName={showSenderName}
                        replyTarget={replyTarget}
                        currentUserId={currentUser.id}
                        onReply={setReplyTo}
                        onReact={handleReact}
                        onEdit={handleEditMessage}
                        onDelete={handleDeleteMessage}
                      />
                    </div>
                  );
                })}
                <div ref={messageEndRef} />
              </div>
            </div>

            {(replyTo || uploadPct !== null) && (
              <div className="flex flex-col border-t border-slate-200 bg-[#f0f2f5] px-4 py-2 dark:border-white/10 dark:bg-[#202c33]">
                {uploadPct !== null && (
                  <div className="flex items-center gap-3 text-xs text-[#54656f] dark:text-[#aebac1]">
                    <span className="tabular-nums">Uploading media · {uploadPct}%</span>
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                      <div
                        style={{ width: `${uploadPct}%` }}
                        className="h-full bg-[#008069] transition-all dark:bg-[#00a884]"
                      />
                    </div>
                  </div>
                )}
                {replyTo && (
                  <div className="flex items-center justify-between gap-3 rounded-lg bg-white px-3 py-2 dark:bg-[#2a3942]">
                    <div className="min-w-0">
                      <p
                        style={{ color: replyTo.senderColor }}
                        className="text-xs font-semibold"
                      >
                        Replying to {replyTo.senderName}
                      </p>
                      <p className="truncate text-xs text-[#667781] dark:text-[#aebac1]">
                        {replyTo.text || `${replyTo.kind} message`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReplyTo(null)}
                      aria-label="Cancel reply"
                      className="text-[#667781] hover:text-[#111b21] dark:hover:text-white"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="shrink-0 border-t border-slate-200 bg-[#f0f2f5] px-3 py-2.5 sm:px-4 dark:border-white/10 dark:bg-[#202c33]">
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*,video/*,.mp3,.wav,.m4a,.ogg,.webm,.aac,.flac,.mp4,.mov,.ogv"
                onChange={handleFileUpload}
                className="hidden"
              />

              {isRecordingVoice ? (
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => finishVoiceRecording(true)}
                    aria-label="Discard voice recording"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-red-600 hover:bg-red-500/10"
                  >
                    <Trash2 className="h-5 w-5" />
                  </button>

                  <div className="flex flex-1 items-center gap-3 rounded-xl bg-white px-4 py-2.5 dark:bg-[#2a3942]">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-red-500" />
                    <span className="shrink-0 font-mono text-xs font-medium tabular-nums text-[#111b21] dark:text-[#e9edef]">
                      {formatDuration(voiceElapsed)}
                    </span>
                    <div className="flex h-6 flex-1 items-center justify-end gap-[2px] overflow-hidden">
                      {voiceLevels.map((lvl, idx) => (
                        <span
                          key={idx}
                          style={{ height: `${Math.max(16, Math.round(lvl * 100))}%` }}
                          className="w-[3px] rounded-full bg-[#008069] dark:bg-[#00a884]"
                        />
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => finishVoiceRecording(false)}
                    aria-label="Send voice note"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#008069] text-white hover:bg-[#016a57]"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSendText} className="flex items-end gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    aria-label="Attach audio or video file"
                    title="Upload audio or video clip"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
                  >
                    <Paperclip className="h-5 w-5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setVideoModalOpen(true)}
                    aria-label="Record video message"
                    title="Record video message"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
                  >
                    <Video className="h-5 w-5" />
                  </button>

                  <div className="flex-1 rounded-xl bg-white px-4 py-2 dark:bg-[#2a3942]">
                    <textarea
                      rows={1}
                      value={composerText}
                      onChange={(e) => {
                        setComposerText(e.target.value);
                        notifyTyping();
                      }}
                      onKeyDown={handleComposerKeyDown}
                      placeholder="Type a message"
                      maxLength={4000}
                      className="max-h-28 w-full resize-none bg-transparent text-sm leading-relaxed text-[#111b21] outline-none placeholder:text-[#667781] dark:text-[#e9edef] dark:placeholder:text-[#8696a0]"
                    />
                  </div>

                  {composerText.trim() ? (
                    <button
                      type="submit"
                      aria-label="Send message"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#008069] text-white transition-colors hover:bg-[#016a57]"
                    >
                      <Send className="h-4 w-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={startVoiceRecording}
                      aria-label="Record voice note"
                      title="Record voice note"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#54656f] transition-colors hover:bg-black/5 hover:text-[#008069] dark:text-[#aebac1] dark:hover:bg-white/10 dark:hover:text-[#00a884]"
                    >
                      <Mic className="h-5 w-5" />
                    </button>
                  )}
                </form>
              )}
            </div>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <MessageSquare className="h-12 w-12 text-[#008069]/40" />
            <p className="mt-3 text-base font-medium">Select a chat or contact to start messaging</p>
          </div>
        )}
      </main>

      {/* Modals */}
      <AddContactModal
        open={addContactOpen}
        onClose={() => setAddContactOpen(false)}
        onAdd={handleAddContact}
      />

      <ProfileModal
        open={profileOpen}
        token={token}
        user={currentUser}
        onClose={() => setProfileOpen(false)}
        onSave={handleSaveProfile}
      />

      <CreateRoomModal
        open={createRoomOpen}
        onClose={() => setCreateRoomOpen(false)}
        onCreate={handleCreateRoom}
      />

      <VideoRecorderModal
        open={videoModalOpen}
        onClose={() => setVideoModalOpen(false)}
        onSend={async (blob, filename, durationSec, caption) => {
          await uploadAndBroadcastMedia({
            blob,
            filename,
            kind: 'video',
            durationSec,
            caption,
          });
        }}
      />

      {callSession && (
        <CallOverlay
          session={callSession}
          localStream={localStream}
          remoteStreams={remoteStreams}
          peerStates={peerStates}
          audioMuted={audioMuted}
          videoEnabled={videoEnabled}
          screenSharing={screenSharing}
          errorText={callError}
          onAccept={handleAcceptCall}
          onReject={handleRejectCall}
          onHangup={handleHangup}
          onToggleMute={handleToggleMute}
          onToggleVideo={handleToggleVideo}
          onToggleScreenShare={handleToggleScreenShare}
        />
      )}

      {toasts.length > 0 && (
        <div className="pointer-events-none fixed bottom-20 left-1/2 z-50 flex -translate-x-1/2 flex-col gap-2">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`rounded-lg px-4 py-2 text-xs font-medium text-white shadow-lg ${
                toast.tone === 'error' ? 'bg-red-600' : 'bg-[#111b21]/90 dark:bg-[#233138]'
              }`}
            >
              {toast.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
