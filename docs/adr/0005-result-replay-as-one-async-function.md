# 5. A spin is replayed by one `async` function

- Status: accepted
- Date: 2026-11-28

## Context

A spin's presentation is a fixed sequence with variable length: modifier, five reel stops, optional wild stamps, zero to many cascades, an optional banner, an optional feature announcement. The whole outcome is known when it starts. The player may be allowed to skip the waits.

## Decision

`present()` in the controller is one `async` function that awaits scene moves in order. Tweens inside the scene are GSAP. Skipping is a `hurry` flag the function checks at each wait, plus `scene.skip()` to finish a running count-up; it shortens pauses and never changes what is shown.

The phases (`idle → spinning → resolving → idle`) are a field in the store. Guards in `spin()` are the transition table: a spin can only start from `idle`.

## Alternatives

- **A state-machine library (XState).** Worth it once the flow has real branches the client owns: bonus picks, gamble steps, buy-feature confirmations. Today the flow is a straight line with optional segments.
- **One GSAP master timeline built from the outcome.** Makes skipping trivial (`timeline.progress(1)`) and makes the presentation a pure function of the result, which is attractive. Not chosen because reel stops are scheduled against the music's clock at run time, and because sound and store updates would have to become timeline callbacks. It is the natural next refactor if skipping grows more complex.
- **`AbortController` per spin.** The cleaner form of the `hurry` flag; a candidate for the same refactor.

## Consequences

- The round reads top to bottom in one place.
- The function is testable with a fake clock and a stand-in scene (`controller.test.ts`).
- There is no hard cancel: a skipped spin still walks every step, quickly.
