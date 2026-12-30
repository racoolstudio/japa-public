/**
 * The voice-note walker for the server (docs/PLACE-CHAT-SPEC.md §5.4 step 5). PURE LAYER. The walker itself is
 * src/lib/game/voiceSniff.ts (Uint8Array and DataView only, no imports at run time), outside /server/ so the admin voice
 * lab can run the very same file in a phone's browser (§12.10); this file only re-exports it.
 */
export { sniff, SniffError, SNIFF_LIMITS, type Sniffed, type SniffLimits } from '../../game/voiceSniff.ts';
