// WebSocket game server for local development: `npm run server`, then open the game with
// ?server=ws://localhost:8788. One wallet per connection, same JSON protocol as the worker.
import { randomUUID } from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import type { ClientMessage } from '../src/engine/protocol';
import { cryptoRng, seededRng } from '../src/engine/rng';
import { SlotServer } from '../src/engine/server';

const PORT = Number(process.env.PORT ?? 8788);
// SEED=123 makes every spin reproducible, for demos and automated tests. Never set it in production.
const seed = process.env.SEED;
// ALLOW_FORCE=1 lets the debug panel ask for a kind of result. Off unless you turn it on.
const server = new SlotServer(seed ? seededRng(Number(seed)) : cryptoRng, { allowForce: process.env.ALLOW_FORCE === '1' });
const wss = new WebSocketServer({ port: PORT });

wss.on('connection', (socket: WebSocket) => {
  const id = randomUUID();
  let joined = false;
  const send = (msg: unknown) => {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(msg));
  };

  socket.on('message', (raw) => {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(String(raw)) as ClientMessage;
    } catch {
      return; // not JSON: ignore
    }
    if (!joined && msg.type === 'HELLO') {
      joined = true;
      server.connect(id, send);
    } else if (joined) {
      server.handle(id, msg);
    }
  });
  socket.on('close', () => server.disconnect(id));
});

console.log(`Go!Boost Reels server on ws://localhost:${PORT}${seed ? ` (seed ${seed})` : ''}`);
