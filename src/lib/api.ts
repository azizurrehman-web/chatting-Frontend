import type {
  CallLogEntry,
  ChatMessage,
  ContactSummary,
  HealthResponse,
  MediaMetadata,
  RoomKind,
  RoomSummary,
  SessionUser,
} from '../types.ts';

const API_BASE = '';

export function resolveMediaUrl(url: string | undefined): string {
  if (!url) return '';
  if (url.startsWith('/api/media/')) {
    return `${API_BASE}${url}`;
  }
  return '';
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data?.error) message = data.error;
    } catch {
      // ignore parse error
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export async function requestOtp(payload: {
  channel: 'phone' | 'email';
  phone?: string;
  email?: string;
}): Promise<{
  ok: boolean;
  channel: 'phone' | 'email';
  target: string;
  expiresInSec: number;
  isExistingUser: boolean;
}> {
  const res = await fetch(`${API_BASE}/api/auth/request-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow(res);
}

export async function verifyOtp(payload: {
  channel: 'phone' | 'email';
  phone?: string;
  email?: string;
  code: string;
}): Promise<
  | { isNewUser: true; channel: 'phone' | 'email'; target: string; onboardingToken: string }
  | {
      isNewUser: false;
      token: string;
      user: SessionUser;
      onboardingToken: string;
    }
> {
  const res = await fetch(`${API_BASE}/api/auth/verify-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow(res);
}

export async function completeProfile(params: {
  onboardingToken: string;
  displayName: string;
  avatarUrl?: string;
  description?: string;
}): Promise<{ token: string; user: SessionUser }> {
  const res = await fetch(`${API_BASE}/api/auth/complete-profile`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonOrThrow(res);
}

export async function updateProfile(
  token: string,
  patch: { displayName?: string; avatarUrl?: string | null; description?: string },
): Promise<{ token: string; user: SessionUser }> {
  const res = await fetch(`${API_BASE}/api/profile`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(patch),
  });
  return parseJsonOrThrow(res);
}

export async function uploadAvatarImage(params: {
  file: File;
  token?: string;
  onboardingToken?: string;
}): Promise<string> {
  const form = new FormData();
  form.append('file', params.file);
  const headers: Record<string, string> = {};
  if (params.token) {
    headers.Authorization = `Bearer ${params.token}`;
  } else if (params.onboardingToken) {
    headers['X-Onboarding-Token'] = params.onboardingToken;
  }

  const res = await fetch(`${API_BASE}/api/media/avatar`, {
    method: 'POST',
    headers,
    body: form,
  });
  const data = await parseJsonOrThrow<{ avatarUrl: string }>(res);
  return data.avatarUrl;
}

export async function fetchContacts(token: string): Promise<ContactSummary[]> {
  const res = await fetch(`${API_BASE}/api/contacts`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await parseJsonOrThrow<{ contacts: ContactSummary[] }>(res);
  return data.contacts;
}

export async function addContactApi(
  token: string,
  payload: { name: string; phone?: string; email?: string },
): Promise<ContactSummary> {
  const res = await fetch(`${API_BASE}/api/contacts`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await parseJsonOrThrow<{ contact: ContactSummary }>(res);
  return data.contact;
}

export async function deleteContactApi(
  token: string,
  contactId: string,
): Promise<void> {
  const res = await fetch(`${API_BASE}/api/contacts/${encodeURIComponent(contactId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  await parseJsonOrThrow<{ ok: boolean }>(res);
}

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch(`${API_BASE}/api/health`);
  return parseJsonOrThrow(res);
}

export async function fetchWebRtcConfig(): Promise<{ iceServers: RTCIceServer[] }> {
  const res = await fetch(`${API_BASE}/api/webrtc/config`);
  return parseJsonOrThrow(res);
}

export async function fetchDocsReadme(): Promise<string> {
  const res = await fetch(`${API_BASE}/api/docs/readme`);
  if (!res.ok) throw new Error('Unable to load server documentation');
  return res.text();
}

export async function fetchRooms(token: string): Promise<RoomSummary[]> {
  const res = await fetch(`${API_BASE}/api/rooms`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await parseJsonOrThrow<{ rooms: RoomSummary[] }>(res);
  return data.rooms;
}

export async function createRoomApi(
  token: string,
  payload: { name: string; description?: string; kind: RoomKind },
): Promise<RoomSummary> {
  const res = await fetch(`${API_BASE}/api/rooms`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await parseJsonOrThrow<{ room: RoomSummary }>(res);
  return data.room;
}

export async function fetchRoomMessages(
  token: string,
  roomId: string,
  options?: { limit?: number; before?: string },
): Promise<ChatMessage[]> {
  const params = new URLSearchParams();
  if (options?.limit) params.set('limit', String(options.limit));
  if (options?.before) params.set('before', options.before);
  const query = params.toString();
  const res = await fetch(
    `${API_BASE}/api/rooms/${encodeURIComponent(roomId)}/messages${query ? `?${query}` : ''}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    },
  );
  const data = await parseJsonOrThrow<{ messages: ChatMessage[] }>(res);
  return data.messages;
}

export async function fetchCallLogs(
  token: string,
  limit = 100,
): Promise<CallLogEntry[]> {
  const res = await fetch(`${API_BASE}/api/calls?limit=${limit}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await parseJsonOrThrow<{ calls: CallLogEntry[] }>(res);
  return data.calls;
}

export function uploadMediaWithProgress(params: {
  token: string;
  file: Blob;
  filename: string;
  kind: 'voice' | 'audio' | 'video';
  durationSec?: number;
  waveform?: number[];
  onProgress?: (percent: number) => void;
}): Promise<MediaMetadata> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append('kind', params.kind);
    if (params.durationSec !== undefined && Number.isFinite(params.durationSec)) {
      form.append('durationSec', String(params.durationSec));
    }
    if (params.waveform && params.waveform.length > 0) {
      form.append('waveform', JSON.stringify(params.waveform.slice(0, 64)));
    }
    form.append('file', params.file, params.filename);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_BASE}/api/media/upload`, true);
    xhr.setRequestHeader('Authorization', `Bearer ${params.token}`);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && params.onProgress) {
        const pct = Math.min(100, Math.round((event.loaded / event.total) * 100));
        params.onProgress(pct);
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}') as {
          media?: MediaMetadata;
          error?: string;
        };
        if (xhr.status >= 200 && xhr.status < 300 && parsed.media) {
          resolve(parsed.media);
        } else {
          reject(new Error(parsed.error || `Upload failed (${xhr.status})`));
        }
      } catch {
        reject(new Error(`Upload failed (${xhr.status})`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during media upload'));
    xhr.onabort = () => reject(new Error('Upload cancelled'));
    xhr.send(form);
  });
}
