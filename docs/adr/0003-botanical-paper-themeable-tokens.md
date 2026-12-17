# Adopt Botanical Paper 2-Tier Themeable Token Architecture

Atrium previously used the *Atelier* design system with static hex/rgba palette tokens and `Georgia` serif display headings, alongside several large feature stylesheets (`1,200–1,700+` lines) containing scattered color literals. We are replacing Atelier outright with the **Botanical Paper** design system: a matte alabaster/forest-sage light palette and deep matte charcoal/sage dark palette, `Outfit` + `Inter` + `IBM Plex Mono` self-hosted typography, standardized spring motion tokens, and a strict **2-tier CSS custom property contract** in `web/src/styles/tokens.css`.

Under this contract, Tier 1 defines ~14 base color variables (`--bg`, `--surface`, `--surface-rail`, `--surface-subtle`, `--border`, `--border-strong`, `--text`, `--text-muted`, `--text-faint`, `--accent`, `--accent-fg`, `--live`, `--ok`, `--warn`, `--danger`), and Tier 2 derives all translucent tints (`--accent-soft`, `--live-soft`, `--ok-soft`, `--warn-soft`, `--danger-soft`) dynamically via `color-mix(in srgb, ...)`. Feature stylesheets are prohibited from hardcoding `#hex`, `rgb()`, or `rgba()` values.

## Considered Options

- **Maintain Atelier alongside Botanical Paper as a dual-theme**: Rejected because supporting two structurally different design systems (layout primitives, radii, typography, and token sets) doubles CSS maintenance and test surface.
- **Static hex tokens for every tint/hover variant**: Rejected because future community themes would have to specify 30+ hand-tuned RGBA/hex values instead of overriding a small set of base colors.

## Consequences

- Future community themes only need to override the Tier 1 base tokens on `:root` (or a theme scope) to re-skin the entire application consistently.
- Oversized feature stylesheets (`notes.css`, `learning.css`, `university.css`, `study.css`) will be split by sub-surface and pruned as each phase of the UI rework lands.
- Automated CSS invariant tests in `web/tests/` will enforce zero hardcoded color literals outside `tokens.css` and `mobile-guard.css` cascade order.
