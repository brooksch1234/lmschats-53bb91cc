import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../src/lib/chessGame.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } });
const chessLibrary = new URL('../node_modules/chess.js/dist/esm/chess.js', import.meta.url).href;
const { INITIAL_CHESS_FEN, loadChess, playChessMove } = await import(`data:text/javascript;base64,${Buffer.from(outputText.replace("from 'chess.js'", `from '${chessLibrary}'`)).toString('base64')}`);
const initial = { fen: INITIAL_CHESS_FEN, pgn: '' };

test('chess chat games start from the standard position and allow a legal opening move', () => {
  const result = playChessMove(initial, 'e2', 'e4');
  assert.equal(result.state.lastMove.to, 'e4');
  assert.equal(loadChess(result.state).turn(), 'b');
  assert.equal(result.checkmate, false);
});

test('chess rejects an illegal pawn move instead of changing the board', () => {
  assert.throws(() => playChessMove(initial, 'e2', 'e5'));
});

test('fools mate is recorded as a black checkmate win', () => {
  let state = initial;
  for (const [from, to] of [['f2', 'f3'], ['e7', 'e5'], ['g2', 'g4']]) {
    state = playChessMove(state, from, to).state;
  }
  const result = playChessMove(state, 'd8', 'h4');
  assert.equal(result.checkmate, true);
  assert.equal(result.winner, 'b');
});

test('castling moves both the king and rook', () => {
  const result = playChessMove({ fen: 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', pgn: '' }, 'e1', 'g1');
  const chess = loadChess(result.state);
  assert.equal(chess.get('g1').type, 'k');
  assert.equal(chess.get('f1').type, 'r');
});

test('promotion creates the selected piece', () => {
  const result = playChessMove({ fen: '7k/P7/8/8/8/8/8/7K w - - 0 1', pgn: '' }, 'a7', 'a8', 'q');
  assert.equal(loadChess(result.state).get('a8').type, 'q');
});

test('stalemate and king-versus-king positions are draws', () => {
  assert.equal(loadChess({ fen: '7k/5K2/6Q1/8/8/8/8/8 b - - 0 1', pgn: '' }).isStalemate(), true);
  const result = playChessMove({ fen: '7k/8/8/8/8/8/1r6/K7 w - - 0 1', pgn: '' }, 'a1', 'b2');
  assert.equal(result.draw, true);
  assert.equal(result.winner, null);
});
