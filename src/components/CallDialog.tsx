import { useEffect, useRef, useState } from 'react';
import { createCallPeer, type CallSignal } from '@/lib/callPeer';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Phone, PhoneOff, Mic, MicOff, Video, VideoOff } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';

const MAX_CALL_SECONDS = 10 * 60;
const ICE_SERVERS = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];

type Mode = 'outgoing' | 'incoming' | 'active';
type CallType = 'audio' | 'video';

interface Props {
  open: boolean;
  onClose: () => void;
  mode: Mode;
  callId: string;
  connectionId: string;
  peerId: string;
  peerName: string;
  isCaller: boolean;
  callType?: CallType;
}

/** Play a soft ringtone using WebAudio (no asset needed). */
function useRingtone(active: boolean) {
  const ctxRef = useRef<AudioContext | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const start = async () => {
      try {
        const Ctx = (window.AudioContext || (window as any).webkitAudioContext);
        const ctx = new Ctx();
        ctxRef.current = ctx;
        const beep = () => {
          if (cancelled) return;
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          o.frequency.value = 480;
          o.type = 'sine';
          g.gain.value = 0;
          o.connect(g).connect(ctx.destination);
          const now = ctx.currentTime;
          g.gain.setValueAtTime(0, now);
          g.gain.linearRampToValueAtTime(0.15, now + 0.05);
          g.gain.linearRampToValueAtTime(0, now + 0.5);
          o.start(now);
          o.stop(now + 0.55);
        };
        beep();
        intervalRef.current = setInterval(beep, 1400);
      } catch { /* ignored */ }
    };
    start();
    return () => {
      cancelled = true;
      if (intervalRef.current) clearInterval(intervalRef.current);
      ctxRef.current?.close().catch(() => {});
      ctxRef.current = null;
    };
  }, [active]);
}

export function CallDialog({ open, onClose, mode: initialMode, callId, connectionId, peerId, peerName, isCaller, callType = 'audio' }: Props) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [muted, setMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const endedRef = useRef(false);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const negotiationRef = useRef<ReturnType<typeof createCallPeer> | null>(null);
  const setupRef = useRef<Promise<RTCPeerConnection> | null>(null);
  const subscribedRef = useRef(false);
  const startingRef = useRef(false);
  const mountedRef = useRef(false);
  const pendingSignalsRef = useRef<CallSignal[]>([]);
  const isVideo = callType === 'video';

  useRingtone(open && (mode === 'incoming' || mode === 'outgoing'));

  useEffect(() => { setMode(initialMode); }, [initialMode]);

  const sendSignal = async (signal: CallSignal) => {
    if (!user || !subscribedRef.current || !channelRef.current) return;
    const result = await channelRef.current.send({ type: 'broadcast', event: 'signal', payload: { ...signal, from: user.id } });
    if (result !== 'ok') throw new Error('Call connection interrupted. Please try again.');
  };

  useEffect(() => {
    if (!open || !user) return;
    mountedRef.current = true;
    endedRef.current = false;
    // Broadcast peers share a room; database listeners must have unique names.
    const ch = supabase.channel(`call-${callId}`, { config: { broadcast: { self: false } } });
    channelRef.current = ch;
    ch.on('broadcast', { event: 'signal' }, async ({ payload }) => {
      if (payload.from !== peerId) return;
      const signal = payload as CallSignal;
      if (!negotiationRef.current) { pendingSignalsRef.current.push(signal); return; }
      try { await negotiationRef.current.receive(signal); }
      catch (e) { toast({ title: 'Call could not connect', description: e instanceof Error ? e.message : 'Please try again.', variant: 'destructive' }); void endCall(true); }
    });
    const applyStatus = (row: { status: string } | null) => {
      if (!mountedRef.current || !row) return;
      if (row.status === 'ended' || row.status === 'declined') void endCall(false);
      if (row.status === 'active') startActive();
    };
    const statusChannel = supabase.channel(`call-status-${callId}-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'call_sessions', filter: `id=eq.${callId}` }, ({ new: row }) => applyStatus(row as { status: string }))
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          void supabase.from('call_sessions').select('status').eq('id', callId).maybeSingle().then(({ data }) => applyStatus(data));
        }
      });
    ch.subscribe((status) => {
      subscribedRef.current = status === 'SUBSCRIBED';
      if (subscribedRef.current && negotiationRef.current && !isCaller) void sendSignal({ type: 'ready' }).catch(() => {});
    });
    // Repeat readiness until SDP arrives, covering subscription/media permission races.
    const readyTimer = setInterval(() => {
      if (negotiationRef.current && !isCaller && subscribedRef.current && !pcRef.current?.remoteDescription) {
        void sendSignal({ type: 'ready' }).catch(() => {});
      }
    }, 1000);
    return () => {
      mountedRef.current = false;
      subscribedRef.current = false;
      clearInterval(readyTimer);
      cleanup();
      void supabase.removeChannel(ch);
      void supabase.removeChannel(statusChannel);
      channelRef.current = null;
    };
  }, [open, callId, user?.id, peerId, isCaller]);

  const setupPeer = () => {
    if (setupRef.current) return setupRef.current;
    const setup = (async () => {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        throw new Error('Camera and microphone need HTTPS or a locally opened HTML file. Open this page directly in your browser, not inside a restricted preview.');
      }
      const constraints: MediaStreamConstraints = isVideo
        ? { audio: true, video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' } }
        : { audio: true };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      if (!mountedRef.current || endedRef.current || setupRef.current !== setup) {
        stream.getTracks().forEach(t => t.stop());
        throw new Error('Call closed.');
      }
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      pcRef.current = pc;
      localStreamRef.current = stream;
      stream.getTracks().forEach(t => pc.addTrack(t, stream));
      if (localVideoRef.current) localVideoRef.current.srcObject = stream;
      pc.ontrack = (e) => {
        const remote = e.streams[0] || remoteStreamRef.current || new MediaStream();
        if (!remote.getTracks().some(t => t.id === e.track.id)) remote.addTrack(e.track);
        remoteStreamRef.current = remote;
        if (remoteVideoRef.current) remoteVideoRef.current.srcObject = remote;
        if (!isVideo && remoteAudioRef.current) remoteAudioRef.current.srcObject = remote;
      };
      pc.onicecandidate = (e) => {
        if (e.candidate) void sendSignal({ type: 'ice', candidate: e.candidate.toJSON() }).catch(() => {});
      };
      negotiationRef.current = createCallPeer(pc, isCaller, sendSignal);
      for (const signal of pendingSignalsRef.current.splice(0)) await negotiationRef.current.receive(signal);
      if (!isCaller) await sendSignal({ type: 'ready' });
      return pc;
    })();
    setupRef.current = setup;
    return setup;
  };

  const startActive = () => {
    if (startingRef.current || endedRef.current) return;
    startingRef.current = true;
    setMode('active');
    const started = Date.now();
    timerRef.current = setInterval(() => {
      const elapsed = Math.floor((Date.now() - started) / 1000);
      setSeconds(Math.min(elapsed, MAX_CALL_SECONDS));
      if (elapsed >= MAX_CALL_SECONDS) void endCall(true);
    }, 1000);
  };

  const showMediaError = (error: unknown) => {
    if (!mountedRef.current || endedRef.current) return;
    toast({ title: 'Camera or microphone unavailable', description: error instanceof Error ? error.message : 'Allow camera and microphone access in your browser.', variant: 'destructive' });
    void endCall(true);
  };

  useEffect(() => {
    if (open && isCaller) void setupPeer().catch(showMediaError);
  }, [open, isCaller]);

  const acceptCall = async () => {
    try {
      await setupPeer();
      const { error } = await supabase.from('call_sessions').update({ status: 'active', started_at: new Date().toISOString() }).eq('id', callId);
      if (error) throw error;
      startActive();
    } catch (error) { showMediaError(error); }
  };

  const declineCall = async () => {
    await supabase.from('call_sessions').update({ status: 'declined', ended_at: new Date().toISOString() }).eq('id', callId);
    cleanup();
    onClose();
  };

  const endCall = async (notify: boolean) => {
    if (endedRef.current) return;
    endedRef.current = true;
    if (notify) {
      await supabase.from('call_sessions').update({ status: 'ended', ended_at: new Date().toISOString() }).eq('id', callId);
    }
    cleanup();
    onClose();
  };

  const cleanup = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    localStreamRef.current?.getTracks().forEach(t => t.stop());
    pcRef.current?.close();
    pcRef.current = null;
    localStreamRef.current = null;
    remoteStreamRef.current = null;
    setupRef.current = null;
    negotiationRef.current = null;
    pendingSignalsRef.current = [];
    startingRef.current = false;
  };

  const toggleMute = () => {
    const tracks = localStreamRef.current?.getAudioTracks() || [];
    tracks.forEach(t => t.enabled = !t.enabled);
    setMuted(m => !m);
  };

  const toggleCam = () => {
    const tracks = localStreamRef.current?.getVideoTracks() || [];
    tracks.forEach(t => t.enabled = !t.enabled);
    setCamOff(c => !c);
  };

  const fmt = (s: number) => `${Math.floor(s/60)}:${(s%60).toString().padStart(2,'0')}`;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) endCall(true); }}>
      <DialogContent className={`glass-card ${isVideo ? 'sm:max-w-2xl' : 'sm:max-w-sm'}`}>
        <DialogHeader>
          <DialogTitle className="text-center">
            {mode === 'incoming' ? `Incoming ${isVideo ? 'video' : 'voice'} call` : mode === 'outgoing' ? 'Calling...' : `${isVideo ? 'Video' : 'Voice'} call`}
          </DialogTitle>
        </DialogHeader>
        <div className="flex flex-col items-center gap-6 py-4">
          {isVideo && mode === 'active' ? (
            <div className="relative w-full aspect-video bg-muted rounded-lg overflow-hidden">
              <video ref={(element) => { remoteVideoRef.current = element; if (element) element.srcObject = remoteStreamRef.current; }} autoPlay playsInline className="w-full h-full object-cover" />
              <video ref={(element) => { localVideoRef.current = element; if (element) element.srcObject = localStreamRef.current; }} autoPlay playsInline muted className="absolute bottom-3 right-3 w-32 h-24 object-cover rounded-lg border-2 border-border shadow-lg" />
            </div>
          ) : (
            <div className="w-24 h-24 rounded-full bg-primary/10 flex items-center justify-center">
              <span className="text-3xl font-semibold text-primary">{peerName.charAt(0).toUpperCase()}</span>
            </div>
          )}
          <div className="text-lg font-medium">{peerName}</div>
          {mode === 'active' && (
            <div className="font-mono text-muted-foreground">{fmt(seconds)} / {fmt(MAX_CALL_SECONDS)}</div>
          )}
          <audio ref={remoteAudioRef} autoPlay muted={isVideo} />
          <div className="flex gap-4">
            {mode === 'incoming' && (
              <>
                <Button aria-label="Decline call" variant="destructive" size="icon" className="h-14 w-14 rounded-full" onClick={declineCall}>
                  <PhoneOff className="w-6 h-6" />
                </Button>
                <Button aria-label="Accept call" className="h-14 w-14 rounded-full" onClick={acceptCall}>
                  {isVideo ? <Video className="w-6 h-6" /> : <Phone className="w-6 h-6" />}
                </Button>
              </>
            )}
            {mode !== 'incoming' && (
              <>
                {mode === 'active' && (
                  <Button aria-label={muted ? 'Unmute microphone' : 'Mute microphone'} variant="outline" size="icon" className="h-14 w-14 rounded-full" onClick={toggleMute}>
                    {muted ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
                  </Button>
                )}
                {mode === 'active' && isVideo && (
                  <Button aria-label={camOff ? 'Turn camera on' : 'Turn camera off'} variant="outline" size="icon" className="h-14 w-14 rounded-full" onClick={toggleCam}>
                    {camOff ? <VideoOff className="w-6 h-6" /> : <Video className="w-6 h-6" />}
                  </Button>
                )}
                <Button aria-label="End call" variant="destructive" size="icon" className="h-14 w-14 rounded-full" onClick={() => endCall(true)}>
                  <PhoneOff className="w-6 h-6" />
                </Button>
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
