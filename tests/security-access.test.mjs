import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';

// Uses temporary accounts only. Ordinary runs skip these live permission checks.
const enabled = Boolean(process.env.SECURITY_TEST_SESSION_A && process.env.SECURITY_TEST_SESSION_B);
test('selected security rules reject bypasses and preserve normal user actions', { skip: !enabled }, async t => {
  const a = JSON.parse(readFileSync(process.env.SECURITY_TEST_SESSION_A, 'utf8'));
  const b = JSON.parse(readFileSync(process.env.SECURITY_TEST_SESSION_B, 'utf8'));
  const env = readFileSync(new URL('../.env', import.meta.url), 'utf8');
  const value = name => env.match(new RegExp(`^${name}=["']?([^"'\\n]+)`, 'm'))?.[1];
  const url = value('VITE_SUPABASE_URL'); const key = value('VITE_SUPABASE_PUBLISHABLE_KEY');
  async function api(who, path, method = 'GET', body, headers = {}) {
    const response = await fetch(`${url}/${path}`, { method, headers: { apikey: key, Authorization: `Bearer ${who?.access_token || key}`, 'Content-Type': 'application/json', Prefer: 'return=representation', ...headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const text = await response.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: response.status, ok: response.ok, data };
  }
  const rpc = (who, name, args = {}) => api(who, `rest/v1/rpc/${name}`, 'POST', args);
  const insert = (who, table, body) => api(who, `rest/v1/${table}`, 'POST', body);
  const update = (who, table, id, body) => api(who, `rest/v1/${table}?id=eq.${id}`, 'PATCH', body);
  const del = (who, table, id) => api(who, `rest/v1/${table}?id=eq.${id}`, 'DELETE');
  const ok = r => { assert.ok(r.ok, `${r.status}: ${typeof r.data === 'object' ? r.data?.message || r.data?.error || '' : ''}`); return r.data; };
  let connection, group, beta, ban;
  const games = [], requests = [];
  try {
    await t.test('private linking codes are hidden while owners and exact-code lookup still work', async () => {
      const mine = ok(await rpc(a, 'my_profile'))[0];
      assert.equal(mine.id, a.user_id); assert.ok(mine.connection_code);
      assert.equal((await api(a, 'rest/v1/profiles?select=connection_code')).ok, false);
      const found = ok(await rpc(b, 'find_profile_by_code', { code: mine.connection_code }));
      assert.equal(found[0].id, a.user_id); assert.equal('connection_code' in found[0], false);
      assert.ok(ok(await api(a, `rest/v1/profiles?select=id,username&id=eq.${b.user_id}`)).length);
    });
    await t.test('ordinary users cannot inspect another account’s admin status or ban reason', async () => {
      assert.equal(ok(await rpc(b, 'has_role', { _user_id: b.user_id, _role: 'admin' })), true);
      assert.equal(ok(await rpc(a, 'has_role', { _user_id: b.user_id, _role: 'admin' })), false);
      ban = ok(await insert(b, 'user_bans', { user_id: b.user_id, banned_by: b.user_id, reason: 'Temporary security-test reason' }))[0].id;
      assert.deepEqual(ok(await rpc(a, 'is_user_banned', { _user_id: b.user_id })), []);
      assert.equal(ok(await rpc(b, 'is_user_banned', { _user_id: b.user_id }))[0].reason, 'Temporary security-test reason');
    });
    await t.test('a user cannot approve their own request or create a connection directly', async () => {
      assert.equal((await insert(a, 'friend_requests', { from_user_id: a.user_id, to_user_id: b.user_id, status: 'accepted' })).ok, false);
      assert.equal((await insert(a, 'connections', { user1_id: a.user_id, user2_id: b.user_id })).ok, false);
      const request = ok(await insert(a, 'friend_requests', { from_user_id: a.user_id, to_user_id: b.user_id }))[0]; requests.push(request.id);
      const forged = await update(a, 'friend_requests', request.id, { status: 'accepted' });
      assert.ok(!forged.ok || forged.data.length === 0);
      ok(await update(b, 'friend_requests', request.id, { status: 'accepted' }));
      const rows = ok(await api(a, `rest/v1/connections?user1_id=eq.${b.user_id}&user2_id=eq.${a.user_id}`));
      assert.equal(rows.length, 1); connection = rows[0].id;
    });
    await t.test('non-premium accounts cannot create paid groups or calls; admins retain access', async () => {
      assert.equal(ok(await rpc(a, 'has_premium_access')), false);
      assert.equal(ok(await rpc(b, 'has_premium_access')), true);
      assert.equal((await insert(a, 'group_chats', { name: 'Nonpremium security test', creator_id: a.user_id })).ok, false);
      assert.equal((await insert(a, 'call_sessions', { connection_id: connection, caller_id: a.user_id, callee_id: b.user_id })).ok, false);
      group = ok(await insert(b, 'group_chats', { name: 'Temporary security test group', creator_id: b.user_id }))[0].id;
    });
    await t.test('members cannot rejoin after leaving, but creators can add them', async () => {
      ok(await api(b, 'rest/v1/group_members', 'POST', [{ group_id: group, user_id: b.user_id }, { group_id: group, user_id: a.user_id }], { Prefer: 'return=minimal' }));
      assert.equal(ok(await rpc(a, 'is_group_member', { _user_id: a.user_id, _group_id: group })), true);
      const member = ok(await api(a, `rest/v1/group_members?group_id=eq.${group}&user_id=eq.${a.user_id}`))[0];
      ok(await del(a, 'group_members', member.id));
      assert.equal(ok(await rpc(a, 'is_group_member', { _user_id: b.user_id, _group_id: group })), false);
      assert.equal((await insert(a, 'group_members', { group_id: group, user_id: a.user_id })).ok, false);
      ok(await insert(b, 'group_members', { group_id: group, user_id: a.user_id }));
    });
    await t.test('equipping a tag is allowed but swapping BETA for ADMIN is rejected', async () => {
      const tags = ok(await api(a, 'rest/v1/tags?select=id,name&name=in.(BETA,ADMIN)'));
      const tag = tags.find(tag => tag.name === 'BETA'); const admin = tags.find(tag => tag.name === 'ADMIN');
      assert.ok(tag && admin);
      beta = ok(await insert(a, 'user_tags', { user_id: a.user_id, tag_id: tag.id }))[0].id;
      ok(await update(a, 'user_tags', beta, { equipped: true, custom_color: '#00aaaa' }));
      assert.equal((await update(a, 'user_tags', beta, { tag_id: admin.id })).ok, false);
      assert.equal(ok(await rpc(a, 'has_premium_access')), false);
    });
    await t.test('Tic-Tac-Toe rejects forged wins, multi-square moves, and out-of-turn play', async () => {
      const game = ok(await insert(a, 'chat_games', { connection_id: connection, player1_id: a.user_id, player2_id: b.user_id, game_type: 'tictactoe', status: 'finished', winner_id: a.user_id, state: { board: Array(9).fill('X') } }))[0]; games.push(game.id);
      assert.equal(game.status, 'pending'); assert.equal(game.winner_id, null);
      ok(await update(b, 'chat_games', game.id, { status: 'active' }));
      assert.equal((await update(a, 'chat_games', game.id, { winner_id: a.user_id, status: 'finished' })).ok, false);
      assert.equal((await update(a, 'chat_games', game.id, { state: { board: ['X','X','','','','','','',''] } })).ok, false);
      assert.equal((await update(b, 'chat_games', game.id, { state: { board: ['O','','','','','','','',''] } })).ok, false);
      const row = ok(await update(a, 'chat_games', game.id, { state: { board: ['X','','','','','','','',''] }, winner_id: a.user_id, status: 'finished' }))[0];
      assert.equal(row.status, 'active'); assert.equal(row.winner_id, null); assert.equal(row.current_turn, b.user_id);
      for (const [who, board] of [[b,['X','','','O','','','','','']],[a,['X','X','','O','','','','','']],[b,['X','X','','O','O','','','','']],[a,['X','X','X','O','O','','','','']]]) {
        const row = ok(await update(who, 'chat_games', game.id, { state: { board } }))[0];
        if (who === a && board[2] === 'X') { assert.equal(row.status, 'finished'); assert.equal(row.winner_id, a.user_id); }
      }
    });
    await t.test('Rock-Paper-Scissors derives scores and refuses opponent-choice forgery', async () => {
      const game = ok(await insert(a, 'chat_games', { connection_id: connection, player1_id: a.user_id, player2_id: b.user_id, game_type: 'rps' }))[0]; games.push(game.id);
      ok(await update(b, 'chat_games', game.id, { status: 'active' }));
      assert.equal((await update(a, 'chat_games', game.id, { state: { picks: { [a.user_id]: 'rock', [b.user_id]: 'scissors' } }, winner_id: a.user_id, status: 'finished' })).ok, false);
      let row = ok(await update(a, 'chat_games', game.id, { state: { picks: { [a.user_id]: 'rock' }, scores: { [a.user_id]: 100 } }, winner_id: a.user_id, status: 'finished' }))[0];
      assert.equal(row.status, 'active'); assert.equal(row.winner_id, null); assert.equal(row.state.scores[a.user_id], 0);
      row = ok(await update(b, 'chat_games', game.id, { state: { picks: { [a.user_id]: 'rock', [b.user_id]: 'scissors' } } }))[0];
      assert.equal(row.state.scores[a.user_id], 1); assert.equal(row.winner_id, null);
      row = ok(await update(a, 'chat_games', game.id, { state: { picks: {}, round: 2, scores: { [a.user_id]: 99 } }, winner_id: a.user_id }))[0];
      assert.equal(row.state.scores[a.user_id], 1); assert.equal(row.winner_id, null);
    });
    await t.test('legacy Tic-Tac-Toe allows joining and derives results instead of trusting winner fields', async () => {
      const game = ok(await insert(a, 'tictactoe_games', { player_x_id: a.user_id }))[0];
      try {
        ok(await update(b, 'tictactoe_games', game.id, { player_o_id: b.user_id, status: 'playing' }));
        assert.equal((await update(a, 'tictactoe_games', game.id, { winner: 'X', status: 'finished' })).ok, false);
        const row = ok(await update(a, 'tictactoe_games', game.id, { board: ['X',null,null,null,null,null,null,null,null], winner: 'X', status: 'finished' }))[0];
        assert.equal(row.status, 'playing'); assert.equal(row.winner, null);
      } finally { writeFileSync('/tmp/security-legacy-game.json', JSON.stringify({ id: game.id })); }
    });
    await t.test('network presence cannot be spoofed from the browser', async () => {
      assert.equal((await insert(a, 'user_presence', { user_id: a.user_id, ip_address: '198.51.100.1' })).ok, false);
      assert.equal((await api(a, `rest/v1/user_presence?user_id=eq.${a.user_id}`, 'PATCH', { ip_address: '198.51.100.1' })).ok, false);
    });
    await t.test('image moderation rejects signed-out callers and external URLs without spending credits', async () => {
      assert.equal((await api(null, 'functions/v1/moderate-image', 'POST', { imageUrl: 'https://example.com/image.png' })).status, 401);
      assert.equal((await api(a, 'functions/v1/moderate-image', 'POST', { imageUrl: 'https://example.com/image.png' })).status, 403);
    });
    await t.test('the removed game proxy cannot fetch or relay caller-chosen sites', async () => {
      assert.equal((await api(null, 'functions/v1/game-proxy?url=https://example.com')).status, 410);
    });
    await t.test('uploads work in the owner folder but not another account’s folder', async () => {
      const name = `security-test-${Date.now()}.png`;
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j8WQAAAAASUVORK5CYII=', 'base64');
      const upload = async folder => fetch(`${url}/storage/v1/object/chat-media/${folder}/${name}`, { method: 'POST', headers: { apikey: key, Authorization: `Bearer ${a.access_token}`, 'Content-Type': 'image/png' }, body: png });
      assert.equal((await upload(b.user_id)).ok, false);
      const result = await upload(a.user_id); assert.ok(result.ok);
      ok(await api(a, 'storage/v1/object/chat-media', 'DELETE', { prefixes: [`${a.user_id}/${name}`] }));
    });
    writeFileSync('/tmp/security-ui-fixtures.json', JSON.stringify({ connection, group, a: a.user_id, b: b.user_id }));
  } finally {
    if (!process.env.SECURITY_KEEP_FIXTURES) {
      for (const id of games) await del(a, 'chat_games', id);
      if (group) await del(b, 'group_chats', group);
      if (connection) await del(a, 'connections', connection);
      for (const id of requests) await del(a, 'friend_requests', id);
      if (beta) await del(b, 'user_tags', beta);
      if (ban) await del(b, 'user_bans', ban);
    }
  }
});
