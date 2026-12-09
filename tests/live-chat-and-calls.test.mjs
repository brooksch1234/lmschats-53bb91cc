import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

async function loadModule(name) {
  const source = readFileSync(new URL(`../src/lib/${name}.ts`, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } });
  return import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
}
const { createMessageRecovery, reconcileMessages } = await loadModule('messageRecovery');
const { createCallPeer } = await loadModule('callPeer');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
function environment() {
  const document = new EventTarget();
  document.visibilityState = 'visible';
  return { document, window: new EventTarget() };
}

test('returning after one second in another tab recovers missed messages without a page reload', async () => {
  const env = environment();
  let displayed = [];
  const persisted = [];
  const recovery = createMessageRecovery(async () => { displayed = [...persisted]; }, env);
  try {
    env.document.visibilityState = 'hidden';
    env.document.dispatchEvent(new Event('visibilitychange'));
    persisted.push({ id: 'other-person-image', media_url: '/image.png' });
    await wait(1000);
    assert.equal(displayed.length, 0);
    env.document.visibilityState = 'visible';
    env.document.dispatchEvent(new Event('visibilitychange'));
    await wait(160);
    assert.deepEqual(displayed, [{ id: 'other-person-image', media_url: '/image.png' }]);
  } finally { recovery.stop(); }
});

test('subscription reconnects reconcile persisted messages and wake events are batched', async () => {
  const env = environment();
  let refreshes = 0;
  const recovery = createMessageRecovery(async () => { refreshes++; }, env);
  recovery.onStatus('SUBSCRIBED');
  env.window.dispatchEvent(new Event('focus'));
  env.window.dispatchEvent(new Event('online'));
  await wait(160);
  assert.equal(refreshes, 1);
  recovery.onStatus('SUBSCRIBED');
  await wait(160);
  assert.equal(refreshes, 2);
  recovery.stop();
  env.window.dispatchEvent(new Event('focus'));
  recovery.onStatus('SUBSCRIBED');
  await wait(160);
  assert.equal(refreshes, 2);
});

test('message recovery preserves arrivals during fetch, deduplicates, and drops deleted rows', () => {
  const row = id => ({ id, created_at: `2026-12-09T01:00:0${id}Z` });
  assert.deepEqual(reconcileMessages([row('2')], [row('1'), row('2'), row('3')], new Set(['1', '2'])), [row('2'), row('3')]);
});

function fakePeer() {
  return {
    signalingState: 'stable', remoteDescription: null, localDescription: null,
    candidates: [], offers: 0,
    async createOffer() { this.offers++; return { type: 'offer', sdp: 'offer-sdp' }; },
    async createAnswer() { return { type: 'answer', sdp: 'answer-sdp' }; },
    async setLocalDescription(sdp) { this.localDescription = sdp; },
    async setRemoteDescription(sdp) { this.remoteDescription = sdp; },
    async addIceCandidate(candidate) { assert.ok(this.remoteDescription); this.candidates.push(candidate); },
  };
}

test('video negotiation waits for peer readiness and sends only one offer', async () => {
  const pc = fakePeer(); const sent = [];
  const peer = createCallPeer(pc, true, async signal => sent.push(signal));
  assert.equal(pc.offers, 0);
  await Promise.all([peer.receive({ type: 'ready' }), peer.receive({ type: 'ready' })]);
  assert.equal(pc.offers, 1);
  assert.equal(sent[0].type, 'offer');
});

test('early ICE candidates are queued until the video answer/offer arrives', async () => {
  for (const caller of [true, false]) {
    const pc = fakePeer(); const sent = [];
    const peer = createCallPeer(pc, caller, async signal => sent.push(signal));
    const candidate = { candidate: 'candidate:1' };
    await peer.receive({ type: 'ice', candidate });
    assert.equal(pc.candidates.length, 0);
    const type = caller ? 'answer' : 'offer';
    await peer.receive({ type, sdp: { type, sdp: 'remote-sdp' } });
    assert.deepEqual(pc.candidates, [candidate]);
    if (!caller) assert.equal(sent[0].type, 'answer');
  }
});
