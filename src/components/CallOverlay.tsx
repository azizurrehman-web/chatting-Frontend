import { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  Phone,
  PhoneOff,
  Video,
  VideoOff,
} from 'lucide-react';
import { formatDuration } from '../lib/media.ts';
import type { ActiveCallSession, CallKind, CallPeerState } from '../types.ts';
import { Avatar } from './Avatar.tsx';

interface RemoteMediaTileProps {
  userId: string;
  displayName: string;
  avatarColor: string;
  avatarUrl?: string;
  stream: MediaStream | null;
  audioMuted?: boolean;
  videoEnabled?: boolean;
  screenSharing?: boolean;
  isLarge?: boolean;
}

function RemoteMediaTile({
  displayName,
  avatarColor,
  avatarUrl,
  stream,
  audioMuted,
  videoEnabled,
  screenSharing,
  isLarge = false,
}: RemoteMediaTileProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const hasLiveVideo =
    Boolean(stream && stream.getVideoTracks().some((t) => t.readyState === 'live')) &&
    videoEnabled !== false;

  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
      videoRef.current.play().catch(() => undefined);
    }
    if (audioRef.current && stream) {
      audioRef.current.srcObject = stream;
      audioRef.current.play().catch(() => undefined);
    }
  }, [stream, hasLiveVideo]);

  return (
    <div
      className={`relative flex items-center justify-center overflow-hidden rounded-2xl bg-[#1f2c33] ${
        isLarge ? 'h-full w-full' : 'aspect-video min-h-[180px]'
      }`}
    >
      <audio ref={audioRef} autoPlay playsInline />
      {hasLiveVideo ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          className={`h-full w-full ${screenSharing ? 'object-contain bg-black' : 'object-cover'}`}
        />
      ) : (
        <div className="flex flex-col items-center gap-3">
          <Avatar name={displayName} color={avatarColor} avatarUrl={avatarUrl} size="xl" />
          <span className="text-base font-medium text-[#e9edef]">{displayName}</span>
        </div>
      )}

      <div className="absolute bottom-3 left-3 flex items-center gap-2 rounded-lg bg-black/55 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-sm">
        <span className="truncate max-w-[160px]">{displayName}</span>
        {screenSharing && (
          <>
            <span aria-hidden="true">·</span>
            <span className="text-[#00d4a4]">Sharing</span>
          </>
        )}
        {audioMuted && <MicOff className="h-3.5 w-3.5 text-red-400" />}
      </div>
    </div>
  );
}

interface CallOverlayProps {
  session: ActiveCallSession;
  localStream: MediaStream | null;
  remoteStreams: Record<string, MediaStream>;
  peerStates: Record<string, CallPeerState>;
  audioMuted: boolean;
  videoEnabled: boolean;
  screenSharing: boolean;
  errorText: string | null;
  onAccept: (kind: CallKind) => void;
  onReject: () => void;
  onHangup: () => void;
  onToggleMute: () => void;
  onToggleVideo: () => void;
  onToggleScreenShare: () => void;
}

export function CallOverlay({
  session,
  localStream,
  remoteStreams,
  peerStates,
  audioMuted,
  videoEnabled,
  screenSharing,
  errorText,
  onAccept,
  onReject,
  onHangup,
  onToggleMute,
  onToggleVideo,
  onToggleScreenShare,
}: CallOverlayProps) {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
      localVideoRef.current.play().catch(() => undefined);
    }
  }, [localStream, videoEnabled, screenSharing, session.status]);

  useEffect(() => {
    if (session.status !== 'connected' || !session.startedAt) {
      setElapsed(0);
      return;
    }
    const tick = () => setElapsed((Date.now() - (session.startedAt ?? Date.now())) / 1000);
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [session.status, session.startedAt]);

  const remoteIds = Array.from(
    new Set([...Object.keys(peerStates), ...Object.keys(remoteStreams)]),
  );

  const hasLocalVideo =
    Boolean(localStream && localStream.getVideoTracks().length > 0) &&
    (videoEnabled || screenSharing);

  const title =
    session.mode === 'group'
      ? session.roomName || 'Group Call'
      : session.peerUser?.displayName || 'Call';

  const statusLabel =
    session.status === 'incoming'
      ? session.kind === 'video'
        ? 'Incoming video call'
        : 'Incoming voice call'
      : session.status === 'calling'
        ? 'Calling...'
        : session.status === 'ringing'
          ? 'Ringing...'
          : session.status === 'connecting'
            ? 'Connecting...'
            : formatDuration(elapsed);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#0b141a] text-[#e9edef]">
      {/* Top Call Bar */}
      <div className="flex items-center justify-between px-6 py-4">
        <div className="flex items-center gap-3 min-w-0">
          <Avatar
            name={title}
            color={session.peerUser?.avatarColor || '#008069'}
            avatarUrl={session.peerUser?.avatarUrl}
            isRoom={session.mode === 'group'}
            roomKind={session.kind === 'video' ? 'video' : 'voice'}
            size="sm"
          />
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold">{title}</h2>
            <p className="text-xs tabular-nums text-[#aebac1]">
              {statusLabel}
              {session.mode === 'group' && ` · ${remoteIds.length + 1} in call`}
            </p>
          </div>
        </div>

        {errorText && (
          <div className="rounded-lg bg-red-500/20 px-3 py-1.5 text-xs text-red-200">
            {errorText}
          </div>
        )}
      </div>

      {/* Main Call Stage */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden px-6 pb-4">
        {session.status === 'incoming' ? (
          <div className="flex flex-col items-center gap-6">
            <div className="relative flex items-center justify-center">
              <span className="animate-ring-pulse absolute h-32 w-32 rounded-full bg-[#00a884]/40" />
              <Avatar
                name={title}
                color={session.peerUser?.avatarColor || '#008069'}
                avatarUrl={session.peerUser?.avatarUrl}
                size="xl"
              />
            </div>
            <div className="text-center">
              <p className="text-2xl font-semibold">{title}</p>
              <p className="mt-1 text-sm text-[#aebac1]">{statusLabel}</p>
            </div>
          </div>
        ) : session.mode === 'direct' && session.status !== 'connected' ? (
          <div className="flex flex-col items-center gap-5">
            <div className="relative flex items-center justify-center">
              <span className="animate-ring-pulse absolute h-32 w-32 rounded-full bg-[#00a884]/35" />
              <Avatar
                name={title}
                color={session.peerUser?.avatarColor || '#008069'}
                avatarUrl={session.peerUser?.avatarUrl}
                size="xl"
              />
            </div>
            <div className="text-center">
              <p className="text-2xl font-semibold">{title}</p>
              <p className="mt-1 text-sm text-[#aebac1]">{statusLabel}</p>
            </div>
          </div>
        ) : session.mode === 'direct' ? (
          <div className="h-full w-full max-w-5xl">
            <RemoteMediaTile
              userId={session.peerUser?.id || 'peer'}
              displayName={session.peerUser?.displayName || 'Participant'}
              avatarColor={session.peerUser?.avatarColor || '#008069'}
              avatarUrl={session.peerUser?.avatarUrl}
              stream={session.peerUser ? remoteStreams[session.peerUser.id] ?? null : null}
              audioMuted={
                session.peerUser ? peerStates[session.peerUser.id]?.audioMuted : false
              }
              videoEnabled={
                session.peerUser
                  ? (peerStates[session.peerUser.id]?.videoEnabled ??
                    session.kind === 'video')
                  : session.kind === 'video'
              }
              screenSharing={
                session.peerUser ? peerStates[session.peerUser.id]?.screenSharing : false
              }
              isLarge
            />
          </div>
        ) : (
          <div
            className={`grid h-full w-full max-w-6xl gap-4 ${
              remoteIds.length === 0
                ? 'grid-cols-1'
                : remoteIds.length === 1
                  ? 'grid-cols-1 md:grid-cols-2'
                  : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
            }`}
          >
            {remoteIds.length === 0 && (
              <div className="flex flex-col items-center justify-center gap-3 rounded-2xl bg-[#1f2c33]">
                <Avatar name="You" color="#008069" size="xl" />
                <p className="text-sm text-[#aebac1]">
                  Waiting for others to join {session.roomName}...
                </p>
              </div>
            )}
            {remoteIds.map((uid) => {
              const peer = peerStates[uid];
              return (
                <RemoteMediaTile
                  key={uid}
                  userId={uid}
                  displayName={peer?.displayName || 'Participant'}
                  avatarColor={peer?.avatarColor || '#027EB5'}
                  avatarUrl={peer?.avatarUrl}
                  stream={remoteStreams[uid] ?? null}
                  audioMuted={peer?.audioMuted}
                  videoEnabled={peer?.videoEnabled}
                  screenSharing={peer?.screenSharing}
                />
              );
            })}
          </div>
        )}

        {/* Picture-in-Picture Local Video Preview */}
        {session.status !== 'incoming' && hasLocalVideo && (
          <div className="absolute bottom-6 right-8 h-32 w-48 overflow-hidden rounded-xl border border-white/15 bg-black shadow-2xl">
            <video
              ref={localVideoRef}
              muted
              autoPlay
              playsInline
              className={`h-full w-full object-cover ${screenSharing ? '' : '-scale-x-100'}`}
            />
            <span className="absolute bottom-1.5 left-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-medium text-white">
              You{screenSharing ? ' · Screen' : ''}
            </span>
          </div>
        )}
      </div>

      {/* Bottom Controls Dock */}
      <div className="flex items-center justify-center gap-4 pb-8 pt-3">
        {session.status === 'incoming' ? (
          <>
            <button
              type="button"
              onClick={onReject}
              aria-label="Decline call"
              className="flex h-14 w-14 items-center justify-center rounded-full bg-red-600 text-white transition-transform hover:scale-105 hover:bg-red-700"
            >
              <PhoneOff className="h-6 w-6" />
            </button>
            <button
              type="button"
              onClick={() => onAccept('audio')}
              aria-label="Accept audio call"
              className="flex h-14 items-center gap-2 rounded-full bg-[#00a884] px-6 text-sm font-semibold text-[#0b141a] transition-transform hover:scale-105 hover:bg-[#02c39a]"
            >
              <Phone className="h-5 w-5" />
              <span>Audio</span>
            </button>
            {session.kind === 'video' && (
              <button
                type="button"
                onClick={() => onAccept('video')}
                aria-label="Accept video call"
                className="flex h-14 items-center gap-2 rounded-full bg-[#008069] px-6 text-sm font-semibold text-white transition-transform hover:scale-105 hover:bg-[#01967b]"
              >
                <Video className="h-5 w-5" />
                <span>Video</span>
              </button>
            )}
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={audioMuted ? 'Unmute microphone' : 'Mute microphone'}
              className={`flex h-13 w-13 items-center justify-center rounded-full transition-colors ${
                audioMuted
                  ? 'bg-white text-[#111b21]'
                  : 'bg-[#2a3942] text-white hover:bg-[#374a55]'
              }`}
            >
              {audioMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
            </button>

            {session.kind === 'video' && (
              <>
                <button
                  type="button"
                  onClick={onToggleVideo}
                  aria-label={videoEnabled ? 'Turn camera off' : 'Turn camera on'}
                  className={`flex h-13 w-13 items-center justify-center rounded-full transition-colors ${
                    !videoEnabled
                      ? 'bg-white text-[#111b21]'
                      : 'bg-[#2a3942] text-white hover:bg-[#374a55]'
                  }`}
                >
                  {videoEnabled ? (
                    <Video className="h-5 w-5" />
                  ) : (
                    <VideoOff className="h-5 w-5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={onToggleScreenShare}
                  aria-label={screenSharing ? 'Stop screen share' : 'Share screen'}
                  className={`flex h-13 w-13 items-center justify-center rounded-full transition-colors ${
                    screenSharing
                      ? 'bg-[#00a884] text-[#0b141a]'
                      : 'bg-[#2a3942] text-white hover:bg-[#374a55]'
                  }`}
                >
                  {screenSharing ? (
                    <MonitorOff className="h-5 w-5" />
                  ) : (
                    <Monitor className="h-5 w-5" />
                  )}
                </button>
              </>
            )}

            <button
              type="button"
              onClick={onHangup}
              aria-label="End call"
              className="flex h-13 w-16 items-center justify-center rounded-full bg-red-600 text-white transition-transform hover:scale-105 hover:bg-red-700"
            >
              <PhoneOff className="h-5 w-5" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
