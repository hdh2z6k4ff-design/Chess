/* Four-player chess engine: pure functions, no DOM. */
const Engine = (() => {
  const N = 14;
  const COLORS = ['g', 'y', 'r', 'b']; // clockwise turn order, starting at the bottom
  const NAMES = { g: 'Green', y: 'Yellow', r: 'Red', b: 'Blue' };
  const PNAMES = { P: 'pawn', N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', q: 'queen', K: 'king' };
  const VALUE = { P: 1, N: 3, B: 5, R: 5, Q: 9, q: 1, K: 0 };
  const FWD = { g: [0, -1], y: [1, 0], r: [0, 1], b: [-1, 0] };
  const PROMOTE_RANK = 10;

  const idx = (x, y) => y * N + x;
  const valid = (x, y) => x >= 0 && x < N && y >= 0 && y < N && !((x < 3 || x > 10) && (y < 3 || y > 10));
  const rankOf = (c, x, y) => (c === 'g' ? 13 - y : c === 'r' ? y : c === 'y' ? x : 13 - x);
  const isLive = (p) => p && p[0] !== 'x';

  const KN = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
  const KG = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  const ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  function initialBoard() {
    const b = Array(N * N).fill('');
    const std = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];
    const blue = ['R', 'N', 'B', 'K', 'Q', 'B', 'N', 'R'];
    for (let i = 0; i < 8; i++) {
      const p = 3 + i;
      b[idx(p, 0)] = 'r' + std[i]; b[idx(p, 1)] = 'rP';
      b[idx(p, 13)] = 'g' + std[i]; b[idx(p, 12)] = 'gP';
      b[idx(0, p)] = 'y' + std[i]; b[idx(1, p)] = 'yP';
      b[idx(13, p)] = 'b' + blue[i]; b[idx(12, p)] = 'bP';
    }
    return b;
  }

  /* Squares a piece can move to (attack=false) or attacks (attack=true). */
  function gen(board, i, attack) {
    const p = board[i];
    const c = p[0];
    let t = p[1];
    if (t === 'q') t = 'Q';
    const x = i % N, y = Math.floor(i / N);
    const out = [];
    const takeable = (q) => q[0] !== c && !(q[1] === 'K' && q[0] !== 'x');
    const add = (nx, ny) => {
      if (!valid(nx, ny)) return false;
      const j = idx(nx, ny), q = board[j];
      if (!q) { out.push(j); return true; }
      if (attack || takeable(q)) out.push(j);
      return false;
    };
    if (t === 'P') {
      const [fx, fy] = FWD[c];
      const sx = -fy, sy = fx;
      for (const s of [1, -1]) {
        const nx = x + fx + sx * s, ny = y + fy + sy * s;
        if (!valid(nx, ny)) continue;
        const j = idx(nx, ny), q = board[j];
        if (attack) out.push(j);
        else if (q && takeable(q)) out.push(j);
      }
      if (!attack) {
        const nx = x + fx, ny = y + fy;
        if (valid(nx, ny) && !board[idx(nx, ny)]) {
          out.push(idx(nx, ny));
          if (rankOf(c, x, y) === 1) {
            const mx = x + 2 * fx, my = y + 2 * fy;
            if (valid(mx, my) && !board[idx(mx, my)]) out.push(idx(mx, my));
          }
        }
      }
    } else if (t === 'N') {
      for (const [dx, dy] of KN) add(x + dx, y + dy);
    } else if (t === 'K') {
      for (const [dx, dy] of KG) add(x + dx, y + dy);
    } else {
      const dirs = t === 'B' ? DIAG : t === 'R' ? ORTH : DIAG.concat(ORTH);
      for (const [dx, dy] of dirs) {
        let nx = x + dx, ny = y + dy;
        while (add(nx, ny)) { nx += dx; ny += dy; }
      }
    }
    return out;
  }

  function applyRaw(board, from, to) {
    const nb = board.slice();
    let p = nb[from];
    if (p[1] === 'P' && rankOf(p[0], to % N, Math.floor(to / N)) === PROMOTE_RANK) p = p[0] + 'q';
    nb[to] = p;
    nb[from] = '';
    return nb;
  }

  const kingIdx = (board, c) => board.indexOf(c + 'K');

  /* Colours with a live piece attacking square `target`, other than victim. */
  function attackers(board, target, victim) {
    const res = [];
    for (let i = 0; i < board.length; i++) {
      const p = board[i];
      if (!p || p[0] === 'x' || p[0] === victim || res.includes(p[0])) continue;
      if (gen(board, i, true).includes(target)) res.push(p[0]);
    }
    return res;
  }

  const inCheck = (board, c) => {
    const k = kingIdx(board, c);
    return k >= 0 && attackers(board, k, c).length > 0;
  };

  function legalFrom(board, i) {
    const c = board[i][0];
    const res = [];
    for (const j of gen(board, i, false)) {
      const nb = applyRaw(board, i, j);
      const k = kingIdx(nb, c);
      if (k >= 0 && attackers(nb, k, c).length === 0) res.push(j);
    }
    return res;
  }

  function legalMoves(board, c) {
    const res = [];
    for (let i = 0; i < board.length; i++) {
      if (board[i] && board[i][0] === c) for (const j of legalFrom(board, i)) res.push([i, j]);
    }
    return res;
  }

  function hasLegal(board, c) {
    for (let i = 0; i < board.length; i++) {
      if (board[i] && board[i][0] === c && legalFrom(board, i).length) return true;
    }
    return false;
  }

  function newState(seats) {
    return {
      v: 1, rev: 0, status: 'lobby',
      seats: seats ? { ...seats } : { g: '', y: '', r: '', b: '' },
      board: initialBoard(), turn: 'g',
      active: { g: true, y: true, r: true, b: true },
      scores: { g: 0, y: 0, r: 0, b: 0 },
      last: null, log: [], turnAt: 0, winner: null,
    };
  }

  const clone = (s) => JSON.parse(JSON.stringify(s));
  const countActive = (st) => COLORS.filter((c) => st.active[c]).length;
  const nextColor = (c) => COLORS[(COLORS.indexOf(c) + 1) % 4];
  function nextActive(st, from) {
    let c = from;
    for (let k = 0; k < 4; k++) { c = nextColor(c); if (st.active[c]) return c; }
    return from;
  }
  function pushLog(st, c, t) {
    st.log.push({ c, t });
    if (st.log.length > 80) st.log.splice(0, st.log.length - 80);
  }

  function startGame(st, now) {
    const s = newState(st.seats);
    s.status = 'playing';
    s.rev = st.rev;
    s.turnAt = now;
    pushLog(s, 'g', 'Game started. Green moves first.');
    return s;
  }

  function eliminate(st, c) {
    st.active[c] = false;
    st.board = st.board.map((p) => (p && p[0] === c ? 'x' + p[1] : p));
  }

  function finish(st) {
    st.status = 'finished';
    const best = Math.max(...COLORS.map((c) => st.scores[c]));
    let w = COLORS.filter((c) => st.scores[c] === best);
    const alive = COLORS.filter((c) => st.active[c]);
    if (w.length > 1 && alive.length === 1 && w.includes(alive[0])) w = [alive[0]];
    st.winner = w;
    pushLog(st, w[0], w.length > 1
      ? 'Game over. Tie on ' + best + ' points between ' + w.map((c) => NAMES[c]).join(' and ') + '.'
      : 'Game over. ' + NAMES[w[0]] + ' wins with ' + best + ' points.');
  }

  /* Pass the turn on from colour `from`, resolving mates and stalemates. */
  function advance(st, from, now) {
    for (let guard = 0; guard < 8; guard++) {
      if (countActive(st) <= 1) { finish(st); return; }
      const n = nextActive(st, from);
      if (hasLegal(st.board, n)) { st.turn = n; st.turnAt = now; return; }
      const k = kingIdx(st.board, n);
      const att = attackers(st.board, k, n);
      if (att.length) {
        const by = att.includes(from) && st.active[from] ? from : att[0];
        st.scores[by] += 20;
        eliminate(st, n);
        pushLog(st, n, NAMES[n] + ' is checkmated by ' + NAMES[by] + ' (+20).');
      } else {
        st.scores[n] += 20;
        eliminate(st, n);
        pushLog(st, n, NAMES[n] + ' is stalemated and out of the game (+20).');
      }
      from = n;
    }
  }

  /* Returns a new state, or throws Error with a readable message. */
  function makeMove(state, from, to, now) {
    if (state.status !== 'playing') throw new Error('The game is not running.');
    const c = state.turn;
    const p = state.board[from];
    if (!p || p[0] !== c) throw new Error('That is not your piece.');
    if (!legalFrom(state.board, from).includes(to)) throw new Error('Illegal move.');
    const st = clone(state);
    const q = st.board[to];
    let gain = 0;
    if (q && q[0] !== 'x') gain = VALUE[q[1]] || 0;
    const nb = applyRaw(st.board, from, to);
    const promoted = nb[to] !== p;
    st.board = nb;
    st.last = { f: from, t: to };
    st.scores[c] += gain;
    let text = NAMES[c] + ' ' + PNAMES[p[1]];
    if (q) {
      text += ' takes ' + (q[0] === 'x' ? 'a dead ' : NAMES[q[0]] + ' ') + PNAMES[q[1]] + (gain ? ' (+' + gain + ')' : '');
    }
    if (promoted) text += ', promotes to queen';
    pushLog(st, c, text);
    advance(st, c, now);
    return st;
  }

  function resign(state, c, now, reason) {
    if (state.status !== 'playing') throw new Error('The game is not running.');
    if (!state.active[c]) throw new Error('That player is already out.');
    const st = clone(state);
    const wasTurn = st.turn === c;
    eliminate(st, c);
    pushLog(st, c, NAMES[c] + (reason === 'idle' ? ' was removed for inactivity.' : ' resigned.'));
    if (countActive(st) <= 1) finish(st);
    else if (wasTurn) advance(st, c, now);
    return st;
  }

  return {
    N, COLORS, NAMES, PNAMES, VALUE, idx, valid, rankOf, isLive, initialBoard, gen, applyRaw,
    kingIdx, attackers, inCheck, legalFrom, legalMoves, hasLegal, newState, startGame, makeMove,
    resign, advance, countActive, clone,
  };
})();
if (typeof module !== 'undefined') module.exports = Engine;
