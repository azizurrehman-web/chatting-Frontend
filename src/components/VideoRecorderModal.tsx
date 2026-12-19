import { useEffect, useRef, useState } from 'react';
import { Circle, RotateCcw, Send, Square, Video, X } from 'lucide-react';
import { extensionForMime, formatDuration, pickVideoMimeType } from '../lib/media.ts';

interface VideoRecorderModalProps {
  open: boolean;
  onClose: () => void;
  onSend: (blob: Blob, filename: string, durationSec: number, caption: string) => Promise<void>;
}

export function VideoRecorderModal({ open, onClose, onSend }: VideoRecorderModalProps) {
  const previewRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  const [phase, setPhase] = useState<'idle' | 'recording' | 'review' | 'uploading'>('idle');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [error, setError] = useState<string | null>(null);

  const stopStream = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  const initCamera = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        audio: true,
      });
      streamRef.current = stream;
      if (previewRef.current) {
        previewRef.current.srcObject = stream;
        await previewRef.current.play().catch(() => undefined);
      }
    } catch {
      setError('Camera or microphone permission is unavailable. You can still upload a video file using the paperclip icon.');
    }
  };

  useEffect(() => {
    if (!open) {
      stopStream();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
      setRecordedBlob(null);
      setPhase('idle');
      setElapsedSec(0);
      setCaption('');
      setError(null);
      return;
    }

    initCamera();
    return () => {
      stopStream();
    };
  }, [open]);

  if (!open) return null;

  const startRecording = () => {
    if (!streamRef.current) {
      setError('Camera stream is not ready.');
      return;
    }
    chunksRef.current = [];
    const mimeType = pickVideoMimeType();
    const recorder = mimeType
      ? new MediaRecorder(streamRef.current, { mimeType })
      : new MediaRecorder(streamRef.current);
    recorderRef.current = recorder;

    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    recorder.onstop = () => {
      const finalType = recorder.mimeType || mimeType || 'video/webm';
      const blob = new Blob(chunksRef.current, { type: finalType });
      setRecordedBlob(blob);
      const url = URL.createObjectURL(blob);
      setPreviewUrl(url);
      setPhase('review');
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };

    recorder.start(200);
    setElapsedSec(0);
    setPhase('recording');
    const started = Date.now();
    timerRef.current = window.setInterval(() => {
      const secs = (Date.now() - started) / 1000;
      setElapsedSec(secs);
      if (secs >= 120) {
        stopRecording();
      }
    }, 200);
  };

  const stopRecording = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const handleReset = async () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setRecordedBlob(null);
    setElapsedSec(0);
    setPhase('idle');
    await initCamera();
  };

  const handleSend = async () => {
    if (!recordedBlob) return;
    setPhase('uploading');
    setError(null);
    try {
      const ext = extensionForMime(recordedBlob.type, 'webm');
      await onSend(
        recordedBlob,
        `video-note-${Date.now()}.${ext}`,
        Number(elapsedSec.toFixed(1)),
        caption.trim(),
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send video message');
      setPhase('review');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="flex w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-[#202c33]">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-white/10">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#111b21] dark:text-[#e9edef]">
            <Video className="h-4 w-4 text-[#008069] dark:text-[#00a884]" />
            <span>Record video message</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close video recorder"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="relative aspect-video w-full bg-[#0b141a]">
          {phase === 'review' && previewUrl ? (
            <video
              src={previewUrl}
              controls
              playsInline
              className="h-full w-full object-contain"
            />
          ) : (
            <video
              ref={previewRef}
              muted
              autoPlay
              playsInline
              className="h-full w-full -scale-x-100 object-cover"
            />
          )}

          {phase === 'recording' && (
            <div className="absolute left-3 top-3 flex items-center gap-2 rounded-full bg-black/65 px-3 py-1 text-xs font-medium tabular-nums text-white">
              <span className="h-2 w-2 rounded-full bg-red-500" />
              <span>REC {formatDuration(elapsedSec)}</span>
            </div>
          )}

          {error && (
            <div className="absolute inset-x-4 bottom-4 rounded-xl bg-black/80 p-3 text-center text-xs text-white">
              {error}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-3 p-4">
          {phase === 'review' && (
            <input
              type="text"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Add a caption (optional)"
              maxLength={300}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-[#111b21] outline-none focus:border-[#008069] dark:border-white/10 dark:bg-[#2a3942] dark:text-[#e9edef]"
            />
          )}

          <div className="flex items-center justify-between">
            <span className="text-xs tabular-nums text-[#667781] dark:text-[#aebac1]">
              {phase === 'idle' && 'Max 2:00 · MP4 / WebM'}
              {phase === 'recording' && `Recording ${formatDuration(elapsedSec)}`}
              {phase === 'review' && `Recorded ${formatDuration(elapsedSec)}`}
              {phase === 'uploading' && 'Uploading video clip...'}
            </span>

            <div className="flex items-center gap-2">
              {phase === 'idle' && (
                <button
                  type="button"
                  onClick={startRecording}
                  disabled={Boolean(error)}
                  className="inline-flex items-center gap-2 rounded-full bg-[#008069] px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-[#016a57] disabled:opacity-50"
                >
                  <Circle className="h-3.5 w-3.5 fill-current text-red-300" />
                  <span>Record</span>
                </button>
              )}

              {phase === 'recording' && (
                <button
                  type="button"
                  onClick={stopRecording}
                  className="inline-flex items-center gap-2 rounded-full bg-red-600 px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-red-700"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span>Stop</span>
                </button>
              )}

              {(phase === 'review' || phase === 'uploading') && (
                <>
                  <button
                    type="button"
                    onClick={handleReset}
                    disabled={phase === 'uploading'}
                    className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-4 py-2 text-sm font-medium text-[#54656f] hover:bg-black/5 disabled:opacity-50 dark:border-white/15 dark:text-[#aebac1]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Retake</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSend}
                    disabled={phase === 'uploading'}
                    className="inline-flex items-center gap-2 rounded-full bg-[#008069] px-5 py-2 text-sm font-medium text-white hover:bg-[#016a57] disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{phase === 'uploading' ? 'Sending...' : 'Send'}</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
