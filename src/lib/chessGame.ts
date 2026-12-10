import { Chess, type Square } from 'chess.js';

export const INITIAL_CHESS_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export interface ChessState {
  fen: string;
  pgn: string;
  lastMove?: { from: Square; to: Square };
}

export function loadChess(state?: Partial<ChessState>): Chess {
  const chess = new Chess();
  if (state?.pgn) {
    chess.loadPgn(state.pgn);
  } else if (state?.fen) {
    chess.load(state.fen);
  }
  return chess;
}

export function playChessMove(
  state: ChessState,
  from: Square,
  to: Square,
  promotion?: 'q' | 'r' | 'b' | 'n',
): { state: ChessState; checkmate: boolean; draw: boolean; winner: 'w' | 'b' | null } {
  const chess = loadChess(state);
  chess.move({ from, to, promotion });
  return {
    state: { fen: chess.fen(), pgn: chess.pgn(), lastMove: { from, to } },
    checkmate: chess.isCheckmate(),
    draw: chess.isDraw(),
    winner: chess.isCheckmate() ? (chess.turn() === 'w' ? 'b' : 'w') : null,
  };
}
