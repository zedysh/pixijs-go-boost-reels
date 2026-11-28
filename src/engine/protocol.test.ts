import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES, UKGC_RULES, rulesFor } from './jurisdiction';
import { parseClientMessage, parseServerMessage } from './protocol';

describe('parseClientMessage', () => {
  it('reads each message a client may send', () => {
    expect(parseClientMessage('{"type":"HELLO"}')).toEqual({ type: 'HELLO' });
    expect(parseClientMessage('{"type":"HELLO","debug":true,"rules":"ukgc"}')).toEqual({ type: 'HELLO', debug: true, rules: 'ukgc' });
    expect(parseClientMessage('{"type":"SPIN","bet":100}')).toEqual({ type: 'SPIN', bet: 100 });
    expect(parseClientMessage('{"type":"SPIN","bet":100,"force":"bigWin"}')).toEqual({ type: 'SPIN', bet: 100, force: 'bigWin' });
    expect(parseClientMessage('{"type":"RESET"}')).toEqual({ type: 'RESET' });
  });

  it('drops anything that is not a known message', () => {
    for (const raw of [
      '',
      'not json',
      'null',
      '[]',
      '42',
      '{}',
      '{"type":"WIN","amount":1e9}',
      '{"type":"SPIN"}',
      '{"type":"SPIN","bet":"100"}',
    ]) {
      expect(parseClientMessage(raw)).toBeNull();
    }
  });

  it('keeps only the fields it knows, so extra ones never reach the server', () => {
    expect(parseClientMessage('{"type":"SPIN","bet":100,"balance":999999,"force":"jackpot"}')).toEqual({ type: 'SPIN', bet: 100 });
    expect(parseClientMessage('{"type":"HELLO","debug":"yes"}')).toEqual({ type: 'HELLO' });
  });
});

describe('parseServerMessage', () => {
  it('passes known messages and drops the rest', () => {
    expect(parseServerMessage('{"type":"REJECTED","reason":"funds","balance":5}')).toEqual({
      type: 'REJECTED',
      reason: 'funds',
      balance: 5,
    });
    expect(parseServerMessage('{"type":"JACKPOT"}')).toBeNull();
    expect(parseServerMessage('<html>502</html>')).toBeNull();
  });
});

describe('rulesFor', () => {
  it('finds a rule set by name and falls back to the default', () => {
    expect(rulesFor('ukgc')).toBe(UKGC_RULES);
    for (const unknown of [undefined, null, '', 'mars', 'constructor', 'toString']) expect(rulesFor(unknown)).toBe(DEFAULT_RULES);
  });
});
