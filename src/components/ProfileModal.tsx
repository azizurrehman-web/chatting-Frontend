import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Camera, Check, Trash2, X } from 'lucide-react';
import { uploadAvatarImage } from '../lib/api.ts';
import type { SessionUser } from '../types.ts';
import { Avatar } from './Avatar.tsx';

interface ProfileModalProps {
  open: boolean;
  token: string;
  user: SessionUser;
  onClose: () => void;
  onSave: (patch: {
    displayName?: string;
    avatarUrl?: string | null;
    description?: string;
  }) => Promise<void>;
}

export function ProfileModal({ open, token, user, onClose, onSave }: ProfileModalProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [name, setName] = useState(user.displayName);
  const [description, setDescription] = useState(user.description || '');
  const [avatarUrl, setAvatarUrl] = useState<string | null | undefined>(user.avatarUrl);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName(user.displayName);
      setDescription(user.description || '');
      setAvatarUrl(user.avatarUrl);
      setError(null);
    }
  }, [open, user.displayName, user.description, user.avatarUrl]);

  if (!open) return null;

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const uploaded = await uploadAvatarImage({ file, token });
      setAvatarUrl(uploaded);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload DP');
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      setError('Display name must be at least 2 characters.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave({
        displayName: name.trim(),
        avatarUrl,
        description: description.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update profile');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
      <form
        onSubmit={handleSubmit}
        className="flex w-full max-w-md flex-col gap-5 rounded-2xl bg-white p-6 shadow-2xl dark:bg-[#202c33]"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-[#111b21] dark:text-[#e9edef]">
            Your profile
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-col items-center gap-3">
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            onChange={handleFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            className="group relative rounded-full"
          >
            <Avatar
              name={name || user.displayName}
              color={user.avatarColor}
              avatarUrl={avatarUrl || undefined}
              size="xl"
            />
            <span className="absolute bottom-0 right-0 flex h-8 w-8 items-center justify-center rounded-full bg-[#008069] text-white shadow">
              <Camera className="h-4 w-4" />
            </span>
          </button>

          <div className="flex items-center gap-3 text-xs">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
              className="font-medium text-[#008069] hover:underline dark:text-[#00a884]"
            >
              {uploading ? 'Uploading...' : 'Change DP'}
            </button>
            {avatarUrl && (
              <button
                type="button"
                onClick={() => setAvatarUrl(null)}
                className="inline-flex items-center gap-1 text-red-600 hover:underline dark:text-red-400"
              >
                <Trash2 className="h-3 w-3" />
                <span>Remove</span>
              </button>
            )}
          </div>
          <p className="font-mono text-xs text-[#667781] dark:text-[#8696a0]">
            {user.phone || user.email}
          </p>
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="profile-name"
            className="text-xs font-medium text-[#54656f] dark:text-[#aebac1]"
          >
            Display name
          </label>
          <input
            id="profile-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={40}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#008069] dark:border-white/10 dark:bg-[#2a3942] dark:text-[#e9edef]"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="profile-description"
            className="text-xs font-medium text-[#54656f] dark:text-[#aebac1]"
          >
            Description (About)
          </label>
          <textarea
            id="profile-description"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Hey there! I am using HM Chat."
            maxLength={160}
            className="resize-none rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#008069] dark:border-white/10 dark:bg-[#2a3942] dark:text-[#e9edef]"
          />
          <p className="text-right text-[11px] tabular-nums text-[#667781] dark:text-[#8696a0]">
            {description.length} / 160
          </p>
        </div>

        {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-sm font-medium text-[#54656f] hover:bg-black/5 dark:text-[#aebac1]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || uploading}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#008069] px-5 py-2 text-sm font-medium text-white hover:bg-[#016a57] disabled:opacity-50"
          >
            <Check className="h-4 w-4" />
            <span>{saving ? 'Saving...' : 'Save'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
