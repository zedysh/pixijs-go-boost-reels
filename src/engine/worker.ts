/// <reference lib="webworker" />
/**
 * The server in a Web Worker, for the static build where no WebSocket server runs.
 * Same class, same JSON protocol as server/ws-server.ts.
 *
 * Demo only. Here the outcome is decided on the player's own device, which no real-money game
 * may do: in production the client talks to a remote server and this file is not shipped.
 */
import { rulesFor } from './jurisdiction';
import { parseClientMessage } from './protocol';
import { SlotServer } from './server';

declare const self: DedicatedWorkerGlobalScope;

const ID = 'local-player';
let server: SlotServer | null = null;

self.onmessage = (e: MessageEvent<string>) => {
  const msg = parseClientMessage(e.data);
  if (!msg) return;
  if (!server) {
    if (msg.type !== 'HELLO') return;
    // This server only ever holds one demo wallet, so it may honour the page's ?debug and ?rules flags.
    server = new SlotServer(undefined, { allowForce: msg.debug === true, rules: rulesFor(msg.rules) });
    server.connect(ID, (out) => self.postMessage(JSON.stringify(out)));
    return;
  }
  server.handle(ID, msg);
};
