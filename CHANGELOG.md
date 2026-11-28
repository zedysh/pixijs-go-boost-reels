# Changelog

Format: [Keep a Changelog](https://keepachangelog.com). Versions follow [SemVer](https://semver.org).

## [Unreleased]

## [0.2.0] - 2026-11-28

### Added
- **Rule sets per market** (`engine/jurisdiction.ts`). The server picks one, sends it in `WELCOME` and enforces it. The UKGC set holds a paid spin to at least 2.5 seconds and disables skipping. Try it with `?rules=ukgc`.
- The server refuses a paid spin that starts too soon after the last one (`REJECTED`, reason `pace`).
- A spin that returns no more than it cost plays no win jingle (`game/celebration.ts`).
- Messages are validated where they enter (`parseClientMessage`, `parseServerMessage`).
- `WELCOME` carries a protocol `version`.
- Tests: protocol parsing, server pace on a fake clock, reconnect resume, the controller on a fake clock with a mocked scene, the frame-rate governor. 71 in total.
- `ARCHITECTURE.md`, `CONTRIBUTING.md`, decision records and docs for the protocol, maths, compliance and performance.

### Changed
- ESLint moved to typescript-eslint's strict, type-aware preset; TypeScript gained `noImplicitOverride`, `exactOptionalPropertyTypes` and `verbatimModuleSyntax`.
- The frame-rate governor is its own tested class.
- Spine coin is created with the constructor (`Spine.from` is deprecated in the 4.3 runtime).
- Server tests no longer use type casts or non-null assertions.

## [0.1.0] - 2026-11-28

### Added
- First playable version: 5×3, 243 ways, cascades, boost ladder, modifier reel, free spins; server-authoritative over WebSocket or a Web Worker.
- Maths model at 95.98% RTP over 20 million simulated spins, with a simulator (`npm run rtp`) and an RTP guard in the tests.
- Blender-rendered symbols, backdrop and reel frame; synthesised, beat-synced audio; Spine win coin.
- Tiered win sequence, symbol win animations, scatter suspense, `?debug` panel with forced results.
- React chrome, Storybook, Vitest, ESLint, Prettier, CI.
