/// <reference lib="webworker" />
// The server in a Web Worker, for the static build where no WebSocket server runs.
// Same class, same JSON protocol as server/ws-server.ts.
import type { ClientMessage } from './protocol';
import { SlotServer } from './server';

declare const self: DedicatedWorkerGlobalScope;

const ID = 'local-player';
let server: SlotServer | null = null;

self.onmessage = (e: MessageEvent<string>) => {
  const msg = JSON.parse(e.data) as ClientMessage;
  if (!server) {
    if (msg.type !== 'HELLO') return;
    // This server only ever holds one demo wallet, so it may honour the page's ?debug flag.
    server = new SlotServer(undefined, { allowForce: msg.debug === true });
    server.connect(ID, (out) => self.postMessage(JSON.stringify(out)));
    return;
  }
  server.handle(ID, msg);
};
