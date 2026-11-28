# 4. Money as whole cents, pays as hundredths of the bet

- Status: accepted
- Date: 2026-11-28

## Context

Binary floating point cannot represent most decimal fractions exactly. A slot multiplies a bet by a pay, by a number of ways, by a boost, then adds the results across cascades and free spins: plenty of room for a float to drift by a cent.

## Decision

Every amount is an integer number of cents: in the engine, in every message and in the store. The paytable is in hundredths of the bet. Bets are multiples of 20 cents and pays are multiples of 5 hundredths, so `bet × pay / 100` is always a whole number of cents and the engine never rounds.

Amounts become decimal text only when formatted for the screen (`formatCents`).

## Alternatives

- **A branded type** (`number & { __brand: 'Cents' }`) would stop a plain number being passed where money is expected. Not done yet; worth adding with the shared package.
- **A decimal library.** Unnecessary given the constraint above.

## Consequences

- No rounding code anywhere. A 20,000-spin test asserts every amount is a whole number and that totals add up.
- The bet ladder is constrained: a 0.10 bet would make a 0.15× pay land on 1.5 cents. The constraint is stated next to `BETS` in `config.ts`.
- A different currency needs its minor-unit exponent in the formatter; the integer rule stays.
