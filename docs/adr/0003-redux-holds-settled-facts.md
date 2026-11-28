# 3. Redux holds settled facts; the scene holds animation

- Status: accepted
- Date: 2026-11-28

## Context

Both the React chrome and the PixiJS scene need the game's state. Some of it changes a few times a spin (phase, balance, win so far, boost step); some changes every frame (reel positions, a count-up).

## Decision

One Redux Toolkit slice holds what is settled: phase, balance, bet, the win counted so far, the boost step, free-spin counters, the rule set, settings. Anything that changes per frame stays inside the scene and never enters the store.

The scene does not read the store. The controller dispatches facts to the store and calls scene methods, in that order, as it plays a result back.

There is one prediction: the stake leaves the on-screen balance when spin is pressed, before the server answers. `rejected` and `settled` always overwrite it with the server's balance.

## Consequences

- React renders only when something a person can read has changed.
- The reducers are pure functions of small actions and are unit-tested without a browser.
- The store is a module-level singleton, which makes the controller tests share state (each test has to hand it back idle). Passing the store in would be cleaner; it is on the list.
