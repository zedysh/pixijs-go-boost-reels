// Every colour and font the scene uses. The look is a mixing desk at night: ink-blue room,
// brushed aluminium rack, cream print, and level-meter colours that run green to red.

/** Every colour the scene uses, in one place. */
export const THEME = {
  ink: 0x061018,
  deep: 0x0b2130,
  recess: 0x04090e,
  alu: [0xaab3bf, 0x5a6470, 0x2b323b] as const,
  cream: 0xf2e6cf,
  dim: 0x7f8b97,
  amber: 0xffb52e,
  red: 0xff3b4e,
  cyan: 0x39d0d8,
  gold: 0xffc24a,
  /** One colour per step of the boost ladder, like the LEDs on a level meter. */
  ladder: [0x3de07a, 0xa4e23c, 0xffd23e, 0xff8a2e, 0xff3b4e] as const,
} as const;

/** A colour for each symbol's sparks and win frame, same order as SYMBOLS. */
export const SYMBOL_COLORS: readonly number[] = [
  0x26c4b0, 0x3a86ff, 0x9a6bff, 0xff9226, 0xff3d57, 0xf2e6cf, 0xffa51e, 0xe8203a, 0xdfe6f0, 0xffc24a, 0xbfd4ff,
];

/** Font family names, as loaded through CSS by @fontsource. */
export const FONT_DISPLAY = 'Unbounded';
export const FONT_UI = 'Hanken Grotesk';
/** Name of the glyph atlas built by `installBitmapFont`, used for every number that changes. */
export const BITMAP_FONT = 'BoostDigits';
