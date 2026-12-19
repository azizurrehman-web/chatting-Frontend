import { useState, type FormEvent } from 'react';
import { Hash, Mic, Video, X } from 'lucide-react';
import type { RoomKind } from '../types.ts';

interface CreateRoomModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (payload: { name: string; description: string; kind: RoomKind }) => Promise<void>;
}

const ROOM_TYPES: { kind: RoomKind; label: string; icon: typeof Hash }[] = [
  { kind: 'text', label: 'Text', icon: Hash },
  { kind: 'voice', label: 'Voice', icon: Mic },
  { kind: 'video', label: 'Video', icon: Video },
];

export function CreateRoomModal({ open, onClose, onCreate }: CreateRoomModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [kind, setKind] = useState<RoomKind>('text');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      setError('Room name must be at least 2 characters.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onCreate({ name: name.trim(), description: description.trim(), kind });
      setName('');
      setDescription('');
      setKind('text');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create room');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
      <form
        onSubmit={handleSubmit}
        className="flex w-full max-w-md flex-col gap-4 rounded-2xl bg-white p-6 shadow-2xl dark:bg-[#202c33]"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-[#111b21] dark:text-[#e9edef]">
            Create a channel
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="room-name"
            className="text-xs font-medium text-[#54656f] dark:text-[#aebac1]"
          >
            Channel name
          </label>
          <input
            id="room-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Design Critique"
            maxLength={48}
            autoFocus
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#008069] dark:border-white/10 dark:bg-[#2a3942] dark:text-[#e9edef]"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="room-desc"
            className="text-xs font-medium text-[#54656f] dark:text-[#aebac1]"
          >
            Description (optional)
          </label>
          <input
            id="room-desc"
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What is this channel about?"
            maxLength={160}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#008069] dark:border-white/10 dark:bg-[#2a3942] dark:text-[#e9edef]"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-[#54656f] dark:text-[#aebac1]">
            Default mode
          </span>
          <div className="grid grid-cols-3 gap-2">
            {ROOM_TYPES.map((item) => {
              const Icon = item.icon;
              const active = kind === item.kind;
              return (
                <button
                  key={item.kind}
                  type="button"
                  onClick={() => setKind(item.kind)}
                  className={`flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                    active
                      ? 'border-[#008069] bg-[#008069]/10 text-[#008069] dark:border-[#00a884] dark:bg-[#00a884]/15 dark:text-[#00a884]'
                      : 'border-slate-200 text-[#54656f] hover:bg-slate-50 dark:border-white/10 dark:text-[#aebac1] dark:hover:bg-white/5'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {error && (
          <p className="text-xs text-red-600 dark:text-red-400">{error}</p>
        )}

        <div className="mt-1 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-sm font-medium text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-[#008069] px-5 py-2 text-sm font-medium text-white hover:bg-[#016a57] disabled:opacity-50"
          >
            {submitting ? 'Creating...' : 'Create channel'}
          </button>
        </div>
      </form>
    </div>
  );
}
