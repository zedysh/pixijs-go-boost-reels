/**
 * How much ceremony a result gets. Pure rules on server amounts, kept apart from the controller
 * so they can be tested without a scene.
 *
 * Money is whole cents; `stake` is what the spin cost the player (0 for a free spin).
 */

/** A win below this many bets is counted in the panel only, with no banner. */
export const BANNER_FROM = 5;

/**
 * Whether a spin's return may be presented as a win at all. A return at or below the stake is a
 * loss or a push; dressing it up with a win jingle is a "loss disguised as a win" (banned under
 * UKGC RTS 14, and bad practice everywhere else).
 */
export const beatsStake = (win: number, stake: number): boolean => win > stake;

/** Whether a win is big enough for the banner and its count-up. */
export const earnsBanner = (win: number, bet: number): boolean => win >= bet * BANNER_FROM;
