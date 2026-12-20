'use strict';
// Four-player chess server. No dependencies: run with `node server.js`.
const http = require('http');
const fs = require('fs');
const path = require('path');
const E = require('./engine.js');

const PORT = process.env.PORT || 3000;
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data.json');
const IDLE_MS = 90000;
const MAX_TABLES = 2000;
const EXPIRE_MS = 48 * 3600 * 1000;
const COLORS = E.COLORS;

const tables = new Map();    // code -> { state, touched }
const listeners = new Map(); // code -> Set<{res, pid}>
let dirty = false;

try {
  const saved = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  for (const [code, t] of Object.entries(saved)) tables.set(code, t);
  console.log('Loaded', tables.size, 'tables');
} catch (e) { /* first run */ }

const emptyNames = () => ({ g: '', y: '', r: '', b: '' });
const freshState = () => { const s = E.newState(); s.names = emptyNames(); return s; };
const cleanName = (n) => String(n || '').replace(/[^\p{L}\p{N} _.'-]/gu, '').trim().slice(0, 20);
const validCode = (c) => /^[a-z0-9-]{1,24}$/.test(c);

/* Apply one player's action to a state. Throws Error with a readable message. */
function act(cur, a, pid, now) {
  const s = cur ? E.clone(cur) : freshState();
  const seatedIn = () => COLORS.some((c) => s.seats[c] === pid);
  switch (a.type) {
    case 'claim': {
      if (!COLORS.includes(a.color)) throw new Error('Unknown seat.');
      if (s.status !== 'lobby') throw new Error('The game has already started.');
      const u = s.seats[a.color];
      if (u === pid) { s.seats[a.color] = ''; s.names[a.color] = ''; }
      else if (!u) { s.seats[a.color] = pid; s.names[a.color] = cleanName(a.name); }
      else throw new Error('That seat was just taken.');
      break;
    }
    case 'start': {
      if (s.status !== 'lobby') throw new Error('The game has already started.');
      if (!COLORS.every((c) => s.seats[c])) throw new Error('All four seats need a player.');
      if (!seatedIn()) throw new Error('Take a seat to start the game.');
      const names = s.names;
      const g = E.startGame(s, now);
      g.names = names;
      return g;
    }
    case 'move': {
      if (a.rev !== s.rev) throw new Error('The board changed. Try your move again.');
      if (s.status !== 'playing') throw new Error('The game is not running.');
      if (s.seats[s.turn] !== pid) throw new Error('It is not your turn.');
      if (!Number.isInteger(a.from) || !Number.isInteger(a.to)) throw new Error('Bad move.');
      const n = E.makeMove(s, a.from, a.to, now);
      n.names = s.names;
      return n;
    }
    case 'resign': {
      if (!COLORS.includes(a.color) || s.seats[a.color] !== pid) throw new Error('That is not your seat.');
      const n = E.resign(s, a.color, now);
      n.names = s.names;
      return n;
    }
    case 'idle': {
      if (s.status !== 'playing') throw new Error('The game is not running.');
      const c = s.turn;
      if (s.seats[c] === pid) throw new Error('Use Resign for your own seat.');
      if (!seatedIn()) throw new Error('Only seated players can remove someone.');
      if (now - s.turnAt < IDLE_MS) throw new Error('They still have time to move.');
      const n = E.resign(s, c, now, 'idle');
      n.names = s.names;
      return n;
    }
    case 'rematch': {
      if (s.status !== 'finished') throw new Error('The game is not over.');
      if (!seatedIn()) throw new Error('Only players can start a rematch.');
      const n = E.newState(s.seats);
      n.names = s.names;
      return n;
    }
    default:
      throw new Error('Unknown action.');
  }
  return s;
}

/* Seat ids are secrets, so each client only learns whether a seat is theirs. */
function tailor(state, pid) {
  const s = state ? E.clone(state) : freshState();
  for (const c of COLORS) s.seats[c] = s.seats[c] ? (s.seats[c] === pid ? 'me' : 'x') : '';
  if (!s.names) s.names = emptyNames();
  return s;
}

function broadcast(code) {
  const set = listeners.get(code);
  if (!set) return;
  const t = tables.get(code);
  for (const l of set) {
    try { l.res.write('data: ' + JSON.stringify(tailor(t && t.state, l.pid)) + '\n\n'); } catch (e) { /* closed */ }
  }
}

const send = (res, code, obj) => {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
};

const html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'));

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const m = url.pathname.match(/^\/api\/t\/([a-z0-9-]{1,24})\/(events|act)$/);
  if (!m) {
    if (url.pathname === '/healthz') return send(res, 200, { ok: true, tables: tables.size });
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    return res.end(html);
  }
  const code = m[1];

  if (m[2] === 'events' && req.method === 'GET') {
    const pid = (url.searchParams.get('pid') || '').slice(0, 64);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive', 'X-Accel-Buffering': 'no',
    });
    res.write('retry: 1500\n\n');
    const l = { res, pid };
    if (!listeners.has(code)) listeners.set(code, new Set());
    listeners.get(code).add(l);
    const t = tables.get(code);
    res.write('data: ' + JSON.stringify(tailor(t && t.state, pid)) + '\n\n');
    const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch (e) { /* closed */ } }, 20000);
    req.on('close', () => { clearInterval(ping); const set = listeners.get(code); if (set) { set.delete(l); if (!set.size) listeners.delete(code); } });
    return;
  }

  if (m[2] === 'act' && req.method === 'POST') {
    let body = '';
    req.on('data', (d) => { body += d; if (body.length > 2048) req.destroy(); });
    req.on('end', () => {
      let a;
      try { a = JSON.parse(body); } catch (e) { return send(res, 400, { error: 'Bad request.' }); }
      const pid = typeof a.pid === 'string' ? a.pid.slice(0, 64) : '';
      if (pid.length < 8) return send(res, 400, { error: 'Missing player id. Reload the page.' });
      const t = tables.get(code);
      if (!t && tables.size >= MAX_TABLES) return send(res, 503, { error: 'The server is full. Try again later.' });
      try {
        const next = act(t ? t.state : null, a, pid, Date.now());
        next.rev = (t ? t.state.rev : 0) + 1;
        tables.set(code, { state: next, touched: Date.now() });
        dirty = true;
        send(res, 200, { ok: true });
        broadcast(code);
      } catch (e) {
        send(res, 400, { error: e.message || 'That did not work.' });
      }
    });
    return;
  }
  send(res, 404, { error: 'Not found.' });
});

setInterval(() => {
  const now = Date.now();
  for (const [code, t] of tables) if (now - t.touched > EXPIRE_MS && !listeners.has(code)) { tables.delete(code); dirty = true; }
  if (dirty) {
    dirty = false;
    try { fs.writeFileSync(DATA_FILE, JSON.stringify(Object.fromEntries(tables))); } catch (e) { /* read-only disk is fine */ }
  }
}, 10000).unref();

server.listen(PORT, () => console.log('Four-player chess running on http://localhost:' + PORT));
module.exports = { act, tailor };
