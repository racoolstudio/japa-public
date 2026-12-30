// Not prerendered (BLUEPRINT-GAPS §6 asked for it; the security review undid it): a prerendered file is
// served without the hooks.server.ts headers (CSP, X-Frame-Options), bakes the root layout's
// `user: null` into its data, and needs ORIGIN at build time for its link previews. The page is
// small and renders in a few milliseconds per visit instead.
export const prerender = false;
