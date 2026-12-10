import { useMemo, useState } from 'react';
import type { Square } from 'chess.js';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { loadChess, type ChessState } from '@/lib/chessGame';

const PIECES: Record<string, string> = {
  wk: '♔', wq: '♕', wr: '♖', wb: '♗', wn: '♘', wp: '♙',
  bk: '♚', bq: '♛', br: '♜', bb: '♝', bn: '♞', bp: '♟',
};
const PIECE_NAMES: Record<string, string> = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
const FILES = 'abcdefgh';

interface ChessGame {
  id: string;
  player1_id: string;
  player2_id: string;
  state: ChessState;
  current_turn: string | null;
  status: 'pending' | 'active' | 'finished';
  winner_id: string | null;
}

export function ChatChess({
  game,
  userId,
  opponentName,
  onGameChange,
  onRefresh,
}: {
  game: ChessGame;
  userId: string;
  opponentName: string;
  onGameChange: (game: ChessGame) => void;
  onRefresh: () => void;
}) {
  const { toast } = useToast();
  const [selected, setSelected] = useState<Square | null>(null);
  const [promotion, setPromotion] = useState<{ from: Square; to: Square } | null>(null);
  const [saving, setSaving] = useState(false);
  const chess = useMemo(() => loadChess(game.state), [game.state]);
  const myColor = game.player1_id === userId ? 'w' : 'b';
  const isMyTurn = game.status === 'active' && game.current_turn === userId;
  const legalMoves = selected ? chess.moves({ square: selected, verbose: true }) : [];
  const squares = myColor === 'b' ? chess.board().flat().reverse() : chess.board().flat();

  const makeMove = async (from: Square, to: Square, promotionPiece?: 'q' | 'r' | 'b' | 'n') => {
    setSaving(true);
    setSelected(null);
    setPromotion(null);
    try {
      const { data, error } = await supabase.functions.invoke('chess-move', {
        body: { gameId: game.id, from, to, promotion: promotionPiece },
      });
      if (error || !data?.game) {
        toast({ title: 'Move not saved', description: 'Check the position and try again.', variant: 'destructive' });
        onRefresh();
        return;
      }
      onGameChange(data.game);
    } finally {
      setSaving(false);
    }
  };

  const chooseSquare = (square: Square) => {
    if (!isMyTurn || saving || promotion) return;
    const destination = legalMoves.filter(move => move.to === square);
    if (selected && destination.length) {
      if (destination.some(move => move.promotion)) setPromotion({ from: selected, to: square });
      else void makeMove(selected, square);
      return;
    }
    const piece = chess.get(square);
    setSelected(piece?.color === myColor ? square : null);
  };

  const status = game.status === 'pending'
    ? 'Waiting for opponent to accept…'
    : game.status === 'finished'
      ? game.winner_id === userId ? 'Checkmate — you won!' : game.winner_id ? `Checkmate — ${opponentName} won` : 'Game drawn'
      : saving ? 'Saving move…'
        : isMyTurn ? chess.inCheck() ? 'Your turn — your king is in check' : 'Your turn'
          : `Waiting for ${opponentName}…${chess.inCheck() ? ' They are in check.' : ''}`;

  return (
    <div className="space-y-3">
      <p className="text-center text-sm text-muted-foreground" aria-live="polite">{status}</p>
      <div className="grid grid-cols-8 w-full max-w-[min(420px,calc(100vh-220px))] aspect-square mx-auto overflow-hidden rounded-md border border-border" aria-label="Chess board">
        {squares.map((piece, index) => {
          const fileIndex = myColor === 'b' ? 7 - (index % 8) : index % 8;
          const rank = myColor === 'b' ? Math.floor(index / 8) + 1 : 8 - Math.floor(index / 8);
          const square = `${FILES[fileIndex]}${rank}` as Square;
          const file = FILES.indexOf(square[0]);
          const dark = (file + rank) % 2 === 1;
          const isSelected = selected === square;
          const isLastMove = game.state.lastMove?.from === square || game.state.lastMove?.to === square;
          const isDestination = legalMoves.some(move => move.to === square);
          return (
            <button
              key={square}
              type="button"
              aria-label={`${square}${piece ? ` ${piece.color === 'w' ? 'white' : 'black'} ${PIECE_NAMES[piece.type]}` : ''}`}
              aria-pressed={isSelected}
              disabled={!isMyTurn || saving}
              onClick={() => chooseSquare(square)}
              className={`relative flex items-center justify-center aspect-square text-[clamp(1.5rem,7vw,2.8rem)] leading-none transition-colors disabled:opacity-100 ${
                isSelected ? 'bg-accent' : isLastMove ? 'bg-primary/30' : dark ? 'bg-secondary' : 'bg-background'
              }`}
            >
              {piece && (
                <span className={piece.color === 'w' ? 'text-foreground drop-shadow-sm' : 'text-primary drop-shadow-sm'}>
                  {PIECES[`${piece.color}${piece.type}`]}
                </span>
              )}
              {isDestination && !piece && <span className="absolute w-1/5 aspect-square rounded-full bg-primary/60" />}
              {isDestination && piece && <span className="absolute inset-1 rounded-sm border-2 border-primary/70" />}
            </button>
          );
        })}
      </div>
      {promotion && (
        <div className="flex items-center justify-center gap-2" aria-label="Choose promotion piece">
          <span className="text-xs text-muted-foreground mr-1">Promote to</span>
          {(['q', 'r', 'b', 'n'] as const).map(piece => (
            <Button key={piece} variant="outline" size="sm" className="text-2xl px-3" onClick={() => void makeMove(promotion.from, promotion.to, piece)}>
              {PIECES[`${myColor}${piece}`]}
            </Button>
          ))}
        </div>
      )}
      <p className="text-center text-xs text-muted-foreground">You play {myColor === 'w' ? 'White' : 'Black'} · White moves first</p>
    </div>
  );
}
