/**
 * WebSocket game server for local development: `npm run server`, then open the game with
 * `?server=ws://localhost:8788`. One wallet per connection, same JSON protocol as the worker.
 *
 * Environment: PORT (default 8788), SEED (reproducible spins), ALLOW_FORCE=1 (debug panel may
 * ask for a kind of result), RULES=ukgc (rule set; the client's own request is ignored).
 */
import { randomUUID } from 'node:crypto';
import { type RawData, WebSocketServer, type WebSocket } from 'ws';
import { rulesFor } from '../src/engine/jurisdiction';
import { parseClientMessage, type ServerMessage } from '../src/engine/protocol';
import { cryptoRng, seededRng } from '../src/engine/rng';
import { SlotServer } from '../src/engine/server';

const PORT = Number(process.env.PORT ?? 8788);
// SEED=123 makes every spin reproducible, for demos and automated tests. Never set it in production.
const seed = process.env.SEED;
// ALLOW_FORCE=1 lets the debug panel ask for a kind of result. Off unless you turn it on.
const server = new SlotServer(seed ? seededRng(Number(seed)) : cryptoRng, {
  allowForce: process.env.ALLOW_FORCE === '1',
  rules: rulesFor(process.env.RULES),
});
const wss = new WebSocketServer({ port: PORT });

/** A frame as text, whichever of ws's buffer shapes it arrived in. */
const textOf = (raw: RawData): string => (Array.isArray(raw) ? Buffer.concat(raw) : Buffer.from(raw as ArrayBuffer)).toString('utf8');

wss.on('connection', (socket: WebSocket) => {
  const id = randomUUID();
  let joined = false;
  const send = (msg: ServerMessage) => {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(msg));
  };

  socket.on('message', (raw) => {
    const msg = parseClientMessage(textOf(raw));
    if (!msg) return; // malformed input is dropped, never trusted
    if (msg.type === 'HELLO') {
      if (!joined) server.connect(id, send);
      joined = true;
    } else if (joined) {
      server.handle(id, msg);
    }
  });
  socket.on('close', () => server.disconnect(id));
});

console.log(`Go!Boost Reels server on ws://localhost:${PORT}${seed ? ` (seed ${seed})` : ''}`);
