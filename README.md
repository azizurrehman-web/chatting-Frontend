# HM Chat — Real-Time Chat, Media & Calling Server

A real-time communication platform built with Node.js, Express.js, Socket.io, and WebRTC signaling, paired with a responsive web client and HTTP Range-streamable audio/video upload pipeline.

## Capabilities

- **Text Chat & Rooms**: Public channels (`text`, `voice`, `video`), private 1-on-1 direct conversations, typing indicators, emoji reactions, read receipts, inline edit, and soft delete.
- **Voice Notes**: Live microphone recording (`MediaRecorder` + waveform peak metadata) uploaded via multipart REST and streamed back with byte-range seeking.
- **Audio & Video Messaging**: Secure disk uploads for audio (`.mp3`, `.wav`, `.m4a`, `.ogg`, `.webm`, `.aac`, `.flac`) and video (`.mp4`, `.webm`, `.mov`, `.ogv`) clips with strict MIME allowlisting and random UUID filenames.
- **Audio & Video Calling (WebRTC)**:
  - 1-on-1 direct calls (invite, ringing, accept, reject, cancel, busy, end)
  - Group mesh room calls (`room:call-join`, `room:call-leave`, peer sync)
  - Live mute/camera state sync and screen sharing
  - Persisted call history with duration tracking
- **Session Auth**: HMAC-SHA256 signed Bearer tokens issued by `POST /api/session` and validated on both protected REST routes and Socket.io handshakes.

## REST API Reference

All protected routes require `Authorization: Bearer <SESSION_TOKEN>`.

- `GET /api/health` — Server status, uptime, online users count, room count
- `GET /api/webrtc/config` — Returns `{ iceServers: RTCIceServer[] }`
- `GET /api/docs/readme` — Returns raw `README.md` content
- `POST /api/session` — Creates a session `{ displayName }` and returns `{ token, user }`
- `GET /api/users` — List currently online users and call status
- `GET /api/rooms` — List accessible rooms with summary metadata
- `POST /api/rooms` — Create a new room and broadcast `room:created`
- `GET /api/rooms/:roomId/messages?limit=80&before=<messageId>` — Paginated message history
- `DELETE /api/rooms/:roomId/messages/:messageId` — Soft-delete message (author only)
- `GET /api/calls?limit=100` — Persisted call history logs
- `POST /api/media/upload` — Multipart upload (`file`, `kind`, `durationSec`, `waveform`)
- `GET /api/media/:filename` — Byte-range (`206 Partial Content`) media streaming

## Socket.io Events

Client → Server:
`presence:update`, `room:join`, `room:leave`, `room:create`, `room:dm`, `message:send`, `message:edit`, `message:delete`, `message:react`, `message:read`, `typing:start`, `typing:stop`, `call:invite`, `call:ringing`, `call:accept`, `call:reject`, `call:cancel`, `call:end`, `call:media-state`, `webrtc:offer`, `webrtc:answer`, `webrtc:ice-candidate`, `room:call-join`, `room:call-leave`.

Server → Client:
`session:ready`, `users:online`, `room:created`, `room:presence`, `room:call-count`, `room:call-peers`, `room:call-peer-joined`, `room:call-peer-left`, `message:created`, `message:updated`, `message:deleted`, `message:read-receipt`, `typing:update`, `call:incoming`, `call:ringing`, `call:accepted`, `call:media-state`, `call:ended`, `call:busy`, `webrtc:offer`, `webrtc:answer`, `webrtc:ice-candidate`.

## Environment Variables

- `PORT` (default `3000`) — HTTP and WebSocket port
- `CORS_ORIGINS` — Comma-separated allowed origins for external frontends
- `SESSION_SECRET` — Secret used to sign session tokens (set a stable value in production)
- `ICE_SERVERS_JSON` — JSON array of `RTCIceServer` objects including TURN servers for production NAT traversal
- `MAX_MEDIA_SIZE_MB` (default `50`) — Maximum upload size for audio/video messages (5–100 MB)
