import { createClient } from 'npm:@supabase/supabase-js@2';
import { Chess, type Square } from 'npm:chess.js@1.4.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, 'Content-Type': 'application/json' },
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return respond({ error: 'Method not allowed.' }, 405);

  try {
    const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
    if (!token) return respond({ error: 'Sign in to play chess.' }, 401);

    const client = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );
    const { data: { user }, error: authError } = await client.auth.getUser(token);
    if (authError || !user) return respond({ error: 'Sign in to play chess.' }, 401);

    const body = await req.json();
    const { gameId, from, to, promotion } = body;
    if (typeof gameId !== 'string' || !/^[a-h][1-8]$/.test(from) || !/^[a-h][1-8]$/.test(to)) {
      return respond({ error: 'Choose a valid move.' }, 400);
    }
    if (promotion !== undefined && !['q', 'r', 'b', 'n'].includes(promotion)) {
      return respond({ error: 'Choose a valid promotion piece.' }, 400);
    }

    const { data: game, error: gameError } = await client
      .from('chat_games').select('*').eq('id', gameId).maybeSingle();
    if (gameError || !game || game.game_type !== 'chess') return respond({ error: 'Chess game not found.' }, 404);
    if (![game.player1_id, game.player2_id].includes(user.id)) return respond({ error: 'Players only.' }, 403);
    if (game.status !== 'active') return respond({ error: 'This game is not active.' }, 409);
    if (game.current_turn !== user.id) return respond({ error: 'Wait for your turn.' }, 409);

    const chess = new Chess();
    try {
      if (game.state?.pgn) chess.loadPgn(game.state.pgn);
      else chess.load(game.state?.fen || undefined);
    } catch {
      return respond({ error: 'The saved chess position is invalid.' }, 409);
    }

    let move;
    try {
      move = chess.move({ from: from as Square, to: to as Square, promotion });
    } catch {
      return respond({ error: 'That move is not legal.' }, 400);
    }

    const checkmate = chess.isCheckmate();
    const draw = chess.isDraw();
    const finished = checkmate || draw;
    const winnerId = checkmate ? user.id : null;
    const nextPlayer = game.player1_id === user.id ? game.player2_id : game.player1_id;
    const nextState = {
      fen: chess.fen(),
      pgn: chess.pgn(),
      lastMove: { from: move.from, to: move.to },
    };

    // The timestamp comparison makes simultaneous move submissions fail safely.
    const { data: updated, error: updateError } = await client
      .from('chat_games')
      .update({
        state: nextState,
        current_turn: finished ? null : nextPlayer,
        status: finished ? 'finished' : 'active',
        winner_id: winnerId,
      })
      .eq('id', game.id)
      .eq('updated_at', game.updated_at)
      .select('*')
      .maybeSingle();

    if (updateError) return respond({ error: 'Could not save the move.' }, 500);
    if (!updated) return respond({ error: 'The game changed. Try the move again.' }, 409);
    return respond({ game: updated });
  } catch {
    return respond({ error: 'Could not process the chess move.' }, 500);
  }
});
