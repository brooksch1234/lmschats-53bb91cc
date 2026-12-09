export type CallSignal =
  | { type: 'ready' }
  | { type: 'offer' | 'answer'; sdp: RTCSessionDescriptionInit }
  | { type: 'ice'; candidate: RTCIceCandidateInit };

/** Serialize negotiation and hold early ICE until an SDP has been applied. */
export function createCallPeer(
  pc: RTCPeerConnection,
  isCaller: boolean,
  send: (signal: CallSignal) => Promise<unknown>,
) {
  let offerSent = false;
  let chain = Promise.resolve();
  const candidates: RTCIceCandidateInit[] = [];

  const flush = async () => {
    while (candidates.length && pc.remoteDescription && pc.signalingState !== 'closed') {
      const candidate = candidates.shift();
      if (candidate) await pc.addIceCandidate(candidate);
    }
  };
  const handle = async (signal: CallSignal) => {
    if (pc.signalingState === 'closed') return;
    if (signal.type === 'ready' && isCaller && !offerSent) {
      offerSent = true;
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await send({ type: 'offer', sdp: offer });
    } else if (signal.type === 'offer' && !isCaller) {
      await pc.setRemoteDescription(signal.sdp);
      await flush();
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await send({ type: 'answer', sdp: answer });
    } else if (signal.type === 'answer' && isCaller) {
      await pc.setRemoteDescription(signal.sdp);
      await flush();
    } else if (signal.type === 'ice') {
      candidates.push(signal.candidate);
      await flush();
    }
  };
  return {
    receive(signal: CallSignal) {
      const next = chain.then(() => handle(signal));
      chain = next.catch(() => {});
      return next;
    },
  };
}