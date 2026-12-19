import { useEffect, useMemo, useRef, useState } from 'react';
import { Music, Pause, Play } from 'lucide-react';
import { resolveMediaUrl } from '../lib/api.ts';
import { formatBytes, formatDuration } from '../lib/media.ts';
import type { MediaMetadata } from '../types.ts';

interface VoicePlayerProps {
  media: MediaMetadata;
  isOwn: boolean;
}

const SPEEDS = [1, 1.5, 2] as const;

export function VoicePlayer({ media, isOwn }: VoicePlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(media.durationSec ?? 0);
  const [speedIndex, setSpeedIndex] = useState(0);
  const [error, setError] = useState(false);

  const src = useMemo(() => resolveMediaUrl(media.url), [media.url]);
  const bars = useMemo(() => {
    if (media.waveform && media.waveform.length > 0) {
      return media.waveform.slice(0, 36);
    }
    return Array.from({ length: 28 }, (_, i) =>
      Number((0.28 + Math.abs(Math.sin(i * 0.55 + 1)) * 0.62).toFixed(2)),
    );
  }, [media.waveform]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.playbackRate = SPEEDS[speedIndex];
  }, [speedIndex]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;

    const onLoaded = () => {
      if (Number.isFinite(el.duration) && el.duration > 0) {
        setDuration(el.duration);
      }
    };
    const onTime = () => setCurrentTime(el.currentTime);
    const onEnded = () => {
      setPlaying(false);
      setCurrentTime(0);
    };
    const onErr = () => {
      setError(true);
      setPlaying(false);
    };

    el.addEventListener('loadedmetadata', onLoaded);
    el.addEventListener('timeupdate', onTime);
    el.addEventListener('ended', onEnded);
    el.addEventListener('error', onErr);

    return () => {
      el.removeEventListener('loadedmetadata', onLoaded);
      el.removeEventListener('timeupdate', onTime);
      el.removeEventListener('ended', onEnded);
      el.removeEventListener('error', onErr);
    };
  }, []);

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el || error) return;
    if (playing) {
      el.pause();
      setPlaying(false);
    } else {
      try {
        await el.play();
        setPlaying(true);
      } catch {
        setError(true);
      }
    }
  };

  const handleSeek = (index: number) => {
    const el = audioRef.current;
    const total = duration || (el && Number.isFinite(el.duration) ? el.duration : 0);
    if (!el || !total) return;
    const target = ((index + 0.5) / bars.length) * total;
    el.currentTime = target;
    setCurrentTime(target);
  };

  const progressRatio = duration > 0 ? Math.min(1, currentTime / duration) : 0;
  const activeBars = Math.round(progressRatio * bars.length);

  return (
    <div className="flex w-[260px] max-w-full flex-col gap-1.5 sm:w-[290px]">
      <audio ref={audioRef} src={src} preload="metadata" />

      {media.kind === 'audio' && (
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#54656f] dark:text-[#aebac1]">
          <Music className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{media.originalName}</span>
        </div>
      )}

      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={togglePlay}
          disabled={error}
          aria-label={playing ? 'Pause audio' : 'Play audio'}
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#008069] ${
            isOwn
              ? 'bg-[#008069] text-white hover:bg-[#016a57] dark:bg-[#00a884] dark:text-[#0b141a]'
              : 'bg-[#008069]/12 text-[#008069] hover:bg-[#008069]/20 dark:bg-[#00a884]/20 dark:text-[#00a884]'
          } disabled:opacity-50`}
        >
          {playing ? (
            <Pause className="h-4 w-4 fill-current" />
          ) : (
            <Play className="h-4 w-4 translate-x-0.5 fill-current" />
          )}
        </button>

        <div className="flex flex-1 flex-col gap-1">
          <div
            className="flex h-7 items-center gap-[2px]"
            role="slider"
            aria-label="Audio seek waveform"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(currentTime)}
            tabIndex={0}
          >
            {bars.map((peak, idx) => {
              const played = idx < activeBars;
              const heightPct = Math.max(18, Math.round(peak * 100));
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleSeek(idx)}
                  aria-label={`Seek to ${Math.round(((idx + 0.5) / bars.length) * 100)}%`}
                  className="flex h-full flex-1 items-center justify-center"
                >
                  <span
                    style={{ height: `${heightPct}%` }}
                    className={`w-[2.5px] rounded-full transition-colors ${
                      played
                        ? 'bg-[#008069] dark:bg-[#00a884]'
                        : isOwn
                          ? 'bg-[#111b21]/25 dark:bg-white/30'
                          : 'bg-[#667781]/35 dark:bg-[#8696a0]/40'
                    }`}
                  />
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between text-[11px] tabular-nums text-[#667781] dark:text-[#aebac1]">
            <span>
              {error
                ? 'Playback unavailable'
                : playing || currentTime > 0
                  ? `${formatDuration(currentTime)} / ${formatDuration(duration)}`
                  : `${formatDuration(duration)} · ${formatBytes(media.size)}`}
            </span>
            <button
              type="button"
              onClick={() => setSpeedIndex((prev) => (prev + 1) % SPEEDS.length)}
              className="rounded px-1 py-0.5 font-mono text-[10px] font-medium hover:bg-black/5 dark:hover:bg-white/10"
              title="Playback speed"
            >
              {SPEEDS[speedIndex]}x
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
