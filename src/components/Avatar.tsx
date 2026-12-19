import { useState } from 'react';
import { Hash, Mic, Video } from 'lucide-react';
import { resolveMediaUrl } from '../lib/api.ts';
import { getInitials } from '../lib/media.ts';
import type { RoomKind, UserPresenceStatus } from '../types.ts';

interface AvatarProps {
  name: string;
  color?: string;
  avatarUrl?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  roomKind?: RoomKind;
  isRoom?: boolean;
  status?: UserPresenceStatus | 'offline';
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'h-7 w-7 text-[11px]',
  sm: 'h-9 w-9 text-xs',
  md: 'h-11 w-11 text-sm',
  lg: 'h-12 w-12 text-base',
  xl: 'h-24 w-24 text-2xl',
};

const ICON_SIZES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'h-3.5 w-3.5',
  sm: 'h-4 w-4',
  md: 'h-5 w-5',
  lg: 'h-5 w-5',
  xl: 'h-9 w-9',
};

const ROOM_BG: Record<RoomKind, string> = {
  text: '#008069',
  voice: '#0F766E',
  video: '#027EB5',
};

export function Avatar({
  name,
  color = '#008069',
  avatarUrl,
  size = 'md',
  roomKind,
  isRoom = false,
  status,
}: AvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const bg = isRoom ? ROOM_BG[roomKind ?? 'text'] : color;
  const RoomIcon = roomKind === 'voice' ? Mic : roomKind === 'video' ? Video : Hash;
  const resolvedSrc = !isRoom && avatarUrl && !imgFailed ? resolveMediaUrl(avatarUrl) : '';

  return (
    <div className="relative shrink-0">
      <div
        style={{ backgroundColor: bg }}
        className={`${SIZE_CLASSES[size]} flex items-center justify-center overflow-hidden rounded-full font-semibold text-white select-none`}
        aria-hidden="true"
      >
        {resolvedSrc ? (
          <img
            src={resolvedSrc}
            alt={name}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover"
          />
        ) : isRoom ? (
          <RoomIcon className={ICON_SIZES[size]} />
        ) : (
          getInitials(name)
        )}
      </div>
      {status && status !== 'offline' && (
        <span
          title={
            status === 'in-call'
              ? 'In a call'
              : status === 'away'
                ? 'Away'
                : 'Online'
          }
          className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white dark:border-[#111b21] ${
            status === 'in-call'
              ? 'bg-amber-500'
              : status === 'away'
                ? 'bg-slate-400'
                : 'bg-[#00a884]'
          }`}
        />
      )}
    </div>
  );
}
