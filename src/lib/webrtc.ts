import type { Socket } from 'socket.io-client';
import { fetchWebRtcConfig } from './api.ts';
import type { CallKind } from '../types.ts';

export interface PeerCallbacks {
  onRemoteStream: (peerUserId: string, stream: MediaStream) => void;
  onPeerRemoved: (peerUserId: string) => void;
  onConnectionState?: (peerUserId: string, state: RTCPeerConnectionState) => void;
}

export class WebRtcManager {
  private socket: Socket;
  private callbacks: PeerCallbacks;
  private peers = new Map<string, RTCPeerConnection>();
  private pendingIce = new Map<string, RTCIceCandidateInit[]>();
  private localStream: MediaStream | null = null;
  private screenStream: MediaStream | null = null;
  private cameraTrack: MediaStreamTrack | null = null;
  private iceServers: RTCIceServer[] | null = null;
  private activeContext: { callId?: string; roomId?: string } = {};

  constructor(socket: Socket, callbacks: PeerCallbacks) {
    this.socket = socket;
    this.callbacks = callbacks;
  }

  public getLocalStream(): MediaStream | null {
    return this.localStream;
  }

  public setContext(ctx: { callId?: string; roomId?: string }): void {
    this.activeContext = ctx;
  }

  public async ensureIceServers(): Promise<RTCIceServer[]> {
    if (this.iceServers) return this.iceServers;
    try {
      const config = await fetchWebRtcConfig();
      this.iceServers = config.iceServers;
    } catch {
      this.iceServers = [{ urls: 'stun:stun.l.google.com:19302' }];
    }
    return this.iceServers;
  }

  public async acquireLocalMedia(kind: CallKind): Promise<MediaStream> {
    if (this.localStream) {
      this.stopAllLocalTracks();
    }
    const constraints: MediaStreamConstraints = {
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video:
        kind === 'video'
          ? {
              width: { ideal: 1280 },
              height: { ideal: 720 },
              facingMode: 'user',
            }
          : false,
    };

    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    this.localStream = stream;
    this.cameraTrack = stream.getVideoTracks()[0] ?? null;
    return stream;
  }

  private async getOrCreatePeer(targetUserId: string): Promise<RTCPeerConnection> {
    const existing = this.peers.get(targetUserId);
    if (existing && existing.signalingState !== 'closed') {
      return existing;
    }

    const iceServers = await this.ensureIceServers();
    const pc = new RTCPeerConnection({ iceServers });

    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        pc.addTrack(track, this.localStream);
      }
    }

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        this.socket.emit('webrtc:ice-candidate', {
          callId: this.activeContext.callId,
          roomId: this.activeContext.roomId,
          targetUserId,
          candidate: event.candidate.toJSON(),
        });
      }
    };

    pc.ontrack = (event) => {
      const stream = event.streams[0] ?? new MediaStream([event.track]);
      this.callbacks.onRemoteStream(targetUserId, stream);
    };

    pc.onconnectionstatechange = () => {
      this.callbacks.onConnectionState?.(targetUserId, pc.connectionState);
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        this.callbacks.onPeerRemoved(targetUserId);
      }
    };

    this.peers.set(targetUserId, pc);
    return pc;
  }

  public async createOffer(targetUserId: string): Promise<void> {
    const pc = await this.getOrCreatePeer(targetUserId);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    this.socket.emit('webrtc:offer', {
      callId: this.activeContext.callId,
      roomId: this.activeContext.roomId,
      targetUserId,
      sdp: pc.localDescription,
    });
  }

  public async handleOffer(
    fromUserId: string,
    sdp: RTCSessionDescriptionInit,
  ): Promise<void> {
    const pc = await this.getOrCreatePeer(fromUserId);
    await pc.setRemoteDescription(new RTCSessionDescription(sdp));
    await this.flushPendingIce(fromUserId, pc);
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    this.socket.emit('webrtc:answer', {
      callId: this.activeContext.callId,
      roomId: this.activeContext.roomId,
      targetUserId: fromUserId,
      sdp: pc.localDescription,
    });
  }

  public async handleAnswer(
    fromUserId: string,
    sdp: RTCSessionDescriptionInit,
  ): Promise<void> {
    const pc = this.peers.get(fromUserId);
    if (!pc) return;
    await pc.setRemoteDescription(new RTCSessionDescription(sdp));
    await this.flushPendingIce(fromUserId, pc);
  }

  public async handleIceCandidate(
    fromUserId: string,
    candidate: RTCIceCandidateInit,
  ): Promise<void> {
    const pc = this.peers.get(fromUserId);
    if (!pc || !pc.remoteDescription) {
      const queue = this.pendingIce.get(fromUserId) ?? [];
      queue.push(candidate);
      this.pendingIce.set(fromUserId, queue);
      return;
    }
    try {
      await pc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch {
      // Ignore stale ICE candidates
    }
  }

  private async flushPendingIce(
    peerUserId: string,
    pc: RTCPeerConnection,
  ): Promise<void> {
    const queue = this.pendingIce.get(peerUserId);
    if (!queue || queue.length === 0) return;
    this.pendingIce.delete(peerUserId);
    for (const candidate of queue) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore stale candidate
      }
    }
  }

  public setAudioMuted(muted: boolean): void {
    if (!this.localStream) return;
    for (const track of this.localStream.getAudioTracks()) {
      track.enabled = !muted;
    }
  }

  public setVideoEnabled(enabled: boolean): void {
    if (!this.localStream) return;
    for (const track of this.localStream.getVideoTracks()) {
      track.enabled = enabled;
    }
  }

  public async startScreenShare(onEnded: () => void): Promise<MediaStream | null> {
    if (!navigator.mediaDevices?.getDisplayMedia) return null;
    const displayStream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: false,
    });
    const screenTrack = displayStream.getVideoTracks()[0];
    if (!screenTrack) {
      displayStream.getTracks().forEach((t) => t.stop());
      return null;
    }
    this.screenStream = displayStream;
    screenTrack.onended = () => {
      onEnded();
    };

    for (const pc of this.peers.values()) {
      const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) {
        await sender.replaceTrack(screenTrack);
      } else if (this.localStream) {
        pc.addTrack(screenTrack, this.localStream);
      }
    }
    return displayStream;
  }

  public async stopScreenShare(): Promise<void> {
    if (this.screenStream) {
      this.screenStream.getTracks().forEach((t) => t.stop());
      this.screenStream = null;
    }
    if (this.cameraTrack) {
      for (const pc of this.peers.values()) {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) {
          await sender.replaceTrack(this.cameraTrack);
        }
      }
    }
  }

  public removePeer(peerUserId: string): void {
    const pc = this.peers.get(peerUserId);
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      pc.close();
      this.peers.delete(peerUserId);
    }
    this.pendingIce.delete(peerUserId);
    this.callbacks.onPeerRemoved(peerUserId);
  }

  private stopAllLocalTracks(): void {
    if (this.screenStream) {
      this.screenStream.getTracks().forEach((t) => t.stop());
      this.screenStream = null;
    }
    if (this.localStream) {
      this.localStream.getTracks().forEach((t) => t.stop());
      this.localStream = null;
    }
    this.cameraTrack = null;
  }

  public cleanup(): void {
    for (const peerId of Array.from(this.peers.keys())) {
      this.removePeer(peerId);
    }
    this.stopAllLocalTracks();
    this.activeContext = {};
  }
}
