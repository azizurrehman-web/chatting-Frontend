import {
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  RefreshCw,
  Users,
  Video,
} from 'lucide-react';
import { formatChatListTime, formatDuration } from '../lib/media.ts';
import type { CallKind, CallLogEntry, SessionUser } from '../types.ts';
import { Avatar } from './Avatar.tsx';

interface CallHistoryPanelProps {
  calls: CallLogEntry[];
  loading: boolean;
  currentUser: SessionUser;
  onRefresh: () => void;
  onCallback: (targetUserId: string, kind: CallKind) => void;
  onJoinRoomCall: (roomId: string, kind: CallKind) => void;
}

export function CallHistoryPanel({
  calls,
  loading,
  currentUser,
  onRefresh,
  onCallback,
  onJoinRoomCall,
}: CallHistoryPanelProps) {
  return (
    <div className="flex h-full flex-col bg-white dark:bg-[#111b21]">
      <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-white/10">
        <div>
          <h2 className="text-lg font-semibold text-[#111b21] dark:text-[#e9edef]">
            Call history
          </h2>
          <p className="text-xs text-[#667781] dark:text-[#aebac1]">
            Persisted 1-on-1 and group calls with duration tracking
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-[#54656f] hover:bg-slate-50 dark:border-white/10 dark:text-[#aebac1] dark:hover:bg-white/5"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="scrollbar-thin flex-1 overflow-y-auto">
        {loading && calls.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#667781] dark:text-[#aebac1]">
            Loading call history...
          </div>
        ) : calls.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
            <Phone className="h-10 w-10 text-[#667781]/50" />
            <p className="text-sm font-medium text-[#111b21] dark:text-[#e9edef]">
              No calls yet
            </p>
            <p className="max-w-xs text-xs text-[#667781] dark:text-[#aebac1]">
              Start an audio or video call with anyone online, or join a group call inside a channel.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-white/5">
            {calls.map((call) => {
              const isGroup = call.mode === 'group';
              const isOutgoing = call.callerId === currentUser.id;
              const isMissed =
                call.status === 'missed' ||
                call.status === 'rejected' ||
                call.status === 'busy' ||
                call.status === 'cancelled';

              const peerName = isGroup
                ? call.roomName || call.roomId || 'Group call'
                : isOutgoing
                  ? call.calleeName || 'Contact'
                  : call.callerName;
              const peerColor = isGroup
                ? '#027EB5'
                : isOutgoing
                  ? call.calleeColor || '#008069'
                  : call.callerColor;
              const peerId = isOutgoing ? call.calleeId : call.callerId;

              const DirectionIcon = isGroup
                ? Users
                : isMissed
                  ? PhoneMissed
                  : isOutgoing
                    ? PhoneOutgoing
                    : PhoneIncoming;

              return (
                <li
                  key={call.id}
                  className="flex items-center justify-between gap-4 px-6 py-3.5 hover:bg-[#f5f6f6] dark:hover:bg-[#202c33]"
                >
                  <div className="flex min-w-0 items-center gap-3.5">
                    <Avatar
                      name={peerName}
                      color={peerColor}
                      isRoom={isGroup}
                      roomKind={call.kind === 'video' ? 'video' : 'voice'}
                      size="md"
                    />
                    <div className="min-w-0">
                      <p
                        className={`truncate text-sm font-medium ${
                          isMissed && !isOutgoing && !isGroup
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-[#111b21] dark:text-[#e9edef]'
                        }`}
                      >
                        {peerName}
                      </p>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs tabular-nums text-[#667781] dark:text-[#aebac1]">
                        <DirectionIcon
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isMissed
                              ? 'text-red-500'
                              : 'text-[#008069] dark:text-[#00a884]'
                          }`}
                        />
                        <span className="capitalize">{call.status}</span>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">{call.kind}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatDuration(call.durationSec)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-3">
                    <span className="text-xs tabular-nums text-[#667781] dark:text-[#aebac1]">
                      {formatChatListTime(call.endedAt)}
                    </span>
                    {isGroup && call.roomId ? (
                      <button
                        type="button"
                        onClick={() => onJoinRoomCall(call.roomId!, call.kind)}
                        aria-label={`Join ${peerName}`}
                        className="flex h-9 w-9 items-center justify-center rounded-full text-[#008069] hover:bg-[#008069]/10 dark:text-[#00a884]"
                      >
                        {call.kind === 'video' ? (
                          <Video className="h-4 w-4" />
                        ) : (
                          <Phone className="h-4 w-4" />
                        )}
                      </button>
                    ) : (
                      peerId && (
                        <button
                          type="button"
                          onClick={() => onCallback(peerId, call.kind)}
                          aria-label={`Call ${peerName}`}
                          className="flex h-9 w-9 items-center justify-center rounded-full text-[#008069] hover:bg-[#008069]/10 dark:text-[#00a884]"
                        >
                          {call.kind === 'video' ? (
                            <Video className="h-4 w-4" />
                          ) : (
                            <Phone className="h-4 w-4" />
                          )}
                        </button>
                      )
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
