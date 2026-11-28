# 6. Jurisdiction rules are data, enforced on both sides

- Status: accepted
- Date: 2026-11-28

## Context

Markets regulate slots differently. Great Britain requires a game cycle of at least 2.5 seconds and bans turbo, quick spin and slam stop; other markets have other limits. A studio ships one game to many of them.

## Decision

A `JurisdictionRules` object (`engine/jurisdiction.ts`) carries the limits. The server is started with a rule set, sends it in `WELCOME`, and enforces what it can: a paid spin that starts too soon is refused. The client reads the same object and behaves accordingly: it holds the spin for the minimum time and ignores the skip press where skipping is not allowed.

Only limits the game really implements are in the object. Two rule sets exist: `default` and `ukgc`.

## Why both sides

The client's behaviour is what the player experiences and what a regulator sees. The server's check is the control: a modified client cannot play faster than the rule set allows.

## Consequences

- A new market is a new entry in a table, plus a row in `docs/compliance.md` mapping rule → code → test.
- In the static demo the page can ask for a rule set (`?rules=ukgc`), because the server is in the page. A real server ignores the request.
- Rules that need UI this demo does not have (net position, session time, reality checks) are listed as not implemented instead of being faked as flags.
