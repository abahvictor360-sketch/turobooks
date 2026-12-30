# FinAcctBook Design System (MASTER)

Source of truth: `tokens.css`. Generated with ui-ux-pro-max (`--design-system`), then
**overridden by hand**: the tool suggested OLED-dark + green + Fira Code, which does not
match the approved light sky-blue liquid-glass brand. Rules below win.

## Direction
Light, airy sky background; frosted-glass surfaces; one blue accent; Inter. Dense,
calm data UI for accountants-by-necessity (Turo hosts), not a marketing look.

## Rules (from ui-ux-pro-max priorities)
1. **Accessibility**: text >= 4.5:1. `--color-faint` is for large/decorative text only. Visible
   `:focus-visible` ring on every control. Icon-only buttons need `aria-label`. Status is never
   colour-only (pill carries a word).
2. **Touch**: interactive targets >= 44px (`--target`), 8px+ between them. Hover is never the only affordance.
3. **Icons**: inline SVG (stroke 1.8, `currentColor`). No emoji or unicode glyph icons in the app.
4. **Glass**: only for floating/navigation layers (sidebar, topbar, cards over the sky). Data tables
   sit on near-opaque surfaces for legibility. Always provide a solid fallback when `backdrop-filter` is unsupported.
5. **Feedback**: skeletons for loading (`aria-busy`), helpful empty states with a primary action,
   errors beside the field.
6. **Motion**: 150-250ms, transform/opacity only, disabled under `prefers-reduced-motion`.
7. **Money**: tabular numerals, right-aligned, currency always shown (workspace default CAD).
8. **Responsive**: mobile-first; sidebar becomes a drawer < 900px; no horizontal page scroll;
   wide tables scroll inside their own container.

## Components (see app/app.css)
Sidebar + collapsible groups, glass topbar, stat card, panel, table, pill, button (primary/secondary/ghost),
empty state, skeleton, toast.
