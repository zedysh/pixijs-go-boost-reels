/**
 * Rule sets per market. Regulators differ on how fast a slot may be played and which shortcuts
 * it may offer, so those limits are data, not code: the server picks a rule set, enforces what
 * it can, and sends it to the client in WELCOME so the client behaves the same way.
 *
 * Only limits this game actually implements are listed. docs/compliance.md maps each field to
 * the rule it comes from, the code that enforces it and the test that proves it.
 */
export interface JurisdictionRules {
  readonly id: 'default' | 'ukgc';
  /**
   * Shortest time, in ms, from the start of one paid spin to the start of the next.
   * Free spins are part of the spin that triggered them, so they are not held to it.
   */
  readonly minSpinMs: number;
  /** Whether a second press may skip the waits of the spin on screen (a "slam stop"). */
  readonly allowSkip: boolean;
}

/** No market-specific limits: the demo's own pacing, and skipping allowed. */
export const DEFAULT_RULES: JurisdictionRules = { id: 'default', minSpinMs: 0, allowSkip: true };

/**
 * Great Britain, UKGC remote technical standards, RTS 14: a slot's game cycle is at least
 * 2.5 seconds, and turbo, quick spin and slam stop are not permitted.
 */
export const UKGC_RULES: JurisdictionRules = { id: 'ukgc', minSpinMs: 2500, allowSkip: false };

/** Every rule set, by id. */
export const RULE_SETS: Readonly<Record<JurisdictionRules['id'], JurisdictionRules>> = { default: DEFAULT_RULES, ukgc: UKGC_RULES };

/** Look a rule set up by name; anything unknown gets the default. */
export const rulesFor = (id: string | null | undefined): JurisdictionRules =>
  id !== null && id !== undefined && Object.hasOwn(RULE_SETS, id) ? RULE_SETS[id as JurisdictionRules['id']] : DEFAULT_RULES;
