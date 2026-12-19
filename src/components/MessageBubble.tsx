import { useState, type FormEvent } from 'react';
import {
  Ban,
  Check,
  CheckCheck,
  Pencil,
  Reply,
  SmilePlus,
  Trash2,
  X,
} from 'lucide-react';
import { resolveMediaUrl } from '../lib/api.ts';
import { formatBytes, formatMessageTime } from '../lib/media.ts';
import type { ChatMessage } from '../types.ts';
import { VoicePlayer } from './VoicePlayer.tsx';

const QUICK_EMOJIS = ['👍', '❤️', '😂', '😮', '🎉', '🙏'];

interface MessageBubbleProps {
  message: ChatMessage;
  isOwn: boolean;
  showSenderName: boolean;
  replyTarget?: ChatMessage | null;
  currentUserId: string;
  onReply: (msg: ChatMessage) => void;
  onReact: (messageId: string, emoji: string) => void;
  onEdit: (messageId: string, text: string) => void;
  onDelete: (messageId: string) => void;
}

export function MessageBubble({
  message,
  isOwn,
  showSenderName,
  replyTarget,
  currentUserId,
  onReply,
  onReact,
  onEdit,
  onDelete,
}: MessageBubbleProps) {
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draftText, setDraftText] = useState(message.text);

  if (message.kind === 'system') {
    return (
      <div className="my-2 flex justify-center px-4">
        <span className="max-w-lg rounded-lg bg-white/85 px-3.5 py-1.5 text-center text-xs text-[#54656f] shadow-xs dark:bg-[#182229] dark:text-[#aebac1]">
          {message.text}
        </span>
      </div>
    );
  }

  const isDeleted = Boolean(message.deletedAt);
  const readByOthers = message.readBy.some((id) => id !== message.senderId);
  const reactionEntries = Object.entries(message.reactions || {}).filter(
    ([, users]) => users.length > 0,
  );

  const handleSaveEdit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = draftText.trim();
    if (!cleaned) return;
    onEdit(message.id, cleaned);
    setEditing(false);
  };

  return (
    <div
      className={`animate-msg-in group flex w-full px-3 py-0.5 sm:px-6 ${
        isOwn ? 'justify-end' : 'justify-start'
      }`}
    >
      <div className={`relative max-w-[85%] sm:max-w-[70%] md:max-w-[62%]`}>
        {/* Hover Action Toolbar */}
        {!isDeleted && !editing && (
          <div
            className={`absolute -top-3 z-20 hidden items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-0.5 shadow-sm group-hover:flex dark:border-white/10 dark:bg-[#233138] ${
              isOwn ? 'right-1' : 'left-1'
            }`}
          >
            <button
              type="button"
              onClick={() => setShowEmojiPicker((v) => !v)}
              aria-label="React with emoji"
              className="flex h-6 w-6 items-center justify-center rounded text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
            >
              <SmilePlus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onReply(message)}
              aria-label="Reply"
              className="flex h-6 w-6 items-center justify-center rounded text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
            >
              <Reply className="h-3.5 w-3.5" />
            </button>
            {isOwn && message.kind === 'text' && (
              <button
                type="button"
                onClick={() => {
                  setDraftText(message.text);
                  setEditing(true);
                }}
                aria-label="Edit message"
                className="flex h-6 w-6 items-center justify-center rounded text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            )}
            {isOwn && (
              <button
                type="button"
                onClick={() => onDelete(message.id)}
                aria-label="Delete message"
                className="flex h-6 w-6 items-center justify-center rounded text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Emoji Quick Picker Popover */}
        {showEmojiPicker && !isDeleted && (
          <div
            className={`absolute -top-11 z-30 flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-1 shadow-md dark:border-white/10 dark:bg-[#233138] ${
              isOwn ? 'right-0' : 'left-0'
            }`}
          >
            {QUICK_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => {
                  onReact(message.id, emoji);
                  setShowEmojiPicker(false);
                }}
                className="flex h-7 w-7 items-center justify-center rounded-full text-base transition-transform hover:scale-115 hover:bg-black/5 dark:hover:bg-white/10"
              >
                {emoji}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setShowEmojiPicker(false)}
              aria-label="Close emoji picker"
              className="flex h-6 w-6 items-center justify-center rounded-full text-[#667781] hover:bg-black/5"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}

        {/* Bubble Surface */}
        <div
          className={`rounded-xl px-3 py-2 shadow-[0_1px_0.5px_rgba(11,20,26,0.13)] ${
            isOwn
              ? 'rounded-tr-xs bg-[#d9fdd3] text-[#111b21] dark:bg-[#005c4b] dark:text-[#e9edef]'
              : 'rounded-tl-xs bg-white text-[#111b21] dark:bg-[#202c33] dark:text-[#e9edef]'
          }`}
        >
          {showSenderName && !isOwn && (
            <p
              style={{ color: message.senderColor }}
              className="mb-0.5 text-xs font-semibold leading-tight"
            >
              {message.senderName}
            </p>
          )}

          {replyTarget && !isDeleted && (
            <div className="mb-1.5 rounded-lg bg-black/5 px-2.5 py-1.5 text-xs dark:bg-black/20">
              <p
                style={{ color: replyTarget.senderColor }}
                className="font-semibold leading-tight"
              >
                {replyTarget.senderName}
              </p>
              <p className="mt-0.5 truncate text-[#54656f] dark:text-[#aebac1]">
                {replyTarget.deletedAt
                  ? 'Message deleted'
                  : replyTarget.text ||
                    (replyTarget.kind === 'voice'
                      ? 'Voice message'
                      : replyTarget.kind === 'audio'
                        ? 'Audio clip'
                        : 'Video message')}
              </p>
            </div>
          )}

          {isDeleted ? (
            <p className="flex items-center gap-1.5 text-sm italic text-[#667781] dark:text-[#aebac1]">
              <Ban className="h-3.5 w-3.5 shrink-0" />
              <span>This message was deleted</span>
            </p>
          ) : editing ? (
            <form onSubmit={handleSaveEdit} className="flex min-w-[220px] flex-col gap-2">
              <input
                type="text"
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                autoFocus
                maxLength={4000}
                className="rounded-md border border-[#008069]/40 bg-white px-2.5 py-1.5 text-sm text-[#111b21] outline-none dark:bg-[#2a3942] dark:text-[#e9edef]"
              />
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="rounded px-2 py-1 text-xs font-medium text-[#54656f] hover:bg-black/5 dark:text-[#aebac1]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded bg-[#008069] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#016a57]"
                >
                  Save
                </button>
              </div>
            </form>
          ) : (
            <div className="flex flex-col gap-1.5">
              {(message.kind === 'voice' || message.kind === 'audio') &&
                message.media && (
                  <VoicePlayer media={message.media} isOwn={isOwn} />
                )}

              {message.kind === 'video' && message.media && (
                <div className="flex flex-col gap-1">
                  <video
                    src={resolveMediaUrl(message.media.url)}
                    controls
                    preload="metadata"
                    playsInline
                    className="max-h-72 w-[300px] max-w-full rounded-lg bg-black object-contain sm:w-[360px]"
                  />
                  <span className="text-[11px] tabular-nums text-[#667781] dark:text-[#aebac1]">
                    {message.media.originalName} · {formatBytes(message.media.size)}
                  </span>
                </div>
              )}

              {message.text && (
                <p className="whitespace-pre-wrap break-words text-[14.5px] leading-[1.45]">
                  {message.text}
                </p>
              )}
            </div>
          )}

          {/* Timestamp & Read Receipts */}
          <div className="mt-1 flex items-center justify-end gap-1 text-[10.5px] tabular-nums text-[#667781] dark:text-[#aebac1]">
            {message.editedAt && !isDeleted && <span>edited</span>}
            <span>{formatMessageTime(message.createdAt)}</span>
            {isOwn && !isDeleted && (
              readByOthers ? (
                <CheckCheck className="h-3.5 w-3.5 text-[#027eb5] dark:text-[#53bdeb]" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )
            )}
          </div>
        </div>

        {/* Reaction Chips */}
        {reactionEntries.length > 0 && !isDeleted && (
          <div
            className={`mt-1 flex flex-wrap gap-1 ${isOwn ? 'justify-end' : 'justify-start'}`}
          >
            {reactionEntries.map(([emoji, users]) => {
              const reacted = users.includes(currentUserId);
              return (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => onReact(message.id, emoji)}
                  className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-xs shadow-xs transition-colors ${
                    reacted
                      ? 'border-[#008069]/40 bg-[#008069]/10 text-[#008069] dark:border-[#00a884]/40 dark:bg-[#00a884]/20 dark:text-[#e9edef]'
                      : 'border-slate-200 bg-white text-[#3b4a54] dark:border-white/10 dark:bg-[#202c33] dark:text-[#e9edef]'
                  }`}
                >
                  <span>{emoji}</span>
                  <span className="tabular-nums text-[11px]">{users.length}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
