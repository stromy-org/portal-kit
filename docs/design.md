# Design guidance for portals and hosted pages

The one design note for every signed-in portal and every page a service hosts for a client.
It says what a tenant's theme controls, what stays the kit's, and what to read before you
draw something new.

**Before drawing anything on top of the kit, read [`frontend-design.md`](frontend-design.md)**,
Anthropic's guidance on avoiding generic design. It is a generated copy: never edit it. Where
it and this note disagree, this note wins, because a portal is someone else's brand and a
working tool first.

## What the tenant's theme controls

A client reads its own portal in its own brand. The theme is compiled from the brand's charter
and reaches the page after sign-in, so nothing here is chosen per portal.

| The theme says | The page does | When it is absent |
|---|---|---|
| `colors`: primary, accent, ink, surface, muted | sets the five `--pk-*` colours; every other neutral is mixed from them | the kit's own value for that token alone |
| `fonts.heading`, `fonts.body` | family, then its fallback; the brand's file when the theme names one | the family's fallback |
| `logo.light`, `logo.dark` | the logo in the app bar, by how dark the bar is | the name in text |
| `radius` | `--pk-radius`; every corner is a share of it, and 0 is square everywhere | 10 px |
| `accentDevice` | `rule`: a short line under the page title. `bar`: a bar beside it. `none` and `motif`: nothing | nothing |

- **Colour floors.** Ink and muted need 4.5:1 on the surface, primary and accent 3:1. A colour
  that fails falls back alone.
- **Words on primary.** 3:1 is enough for a mark, not for words. Write text on primary in
  `--pk-on-primary` and text in the brand's colour in `--pk-link`: both hold 4.5:1.
- **Dark surfaces are allowed.** Below a relative luminance of 0.18 the kit judges its fixed
  colours (chart series, stance and warning inks and tints) against that surface and moves them
  towards the ink until they read.
- **A logo must read on its bar.** Painted pixels with 3:1 or more against the bar must reach
  across at least 60% of the logo's width and 50% of its height. If not, the bar shows the name.
- **A logo is drawn whole or not at all.** An SVG with text, an image, a filter or an outside
  reference is refused, and the bar shows the name. Convert text to outlines in the source file.

## What stays the kit's

- **Layout, spacing and the type scale.** The `--pk-space-*` and `--pk-text-*` steps are the
  same in every portal. A brand changes the face, not the size.
- **The meaning of colours in a chart.** Support, opposition and mixed are fixed colours with a
  glyph and words beside them. A tenant's palette never recolours a stance.
- **States.** Loading, empty, withheld and refused are written in words. A number appears only
  when it is ready.
- **Access.** WCAG 2.2 AA, a visible focus ring on every control, real links and buttons, a
  table under every chart.
- **The policy.** No inline style, no `eval`, no font, image or script from another host.

## When you add something to a portal

1. Look for it in the kit first (`src/ui`, `src/charts`, `src/shell`). If every portal would
   want it, build it here.
2. Take every colour, corner and font from a `--pk-*` variable. A hex value, a `px` radius or a
   family name in a portal's own stylesheet is wrong for the next tenant. Pair a ground with an
   ink made for it: `--pk-ink` on `--pk-surface`, `--pk-canvas` or a tint, `--pk-on-primary` on
   `--pk-primary`, `--pk-warn` on `--pk-warn-tint`.
3. Give the page one thing to look at first: the figure or finding the reader came for. Keep the
   rest quiet. Boxes around everything, three equal cards and a decorative icon per heading are
   the generic look `frontend-design.md` warns about.
4. Say it in the reader's words, with the unit and the period.
5. Never tell two things apart by primary and accent alone: some tenants use one colour for both.
   Use shape, weight, position or words as well.
6. Check it against the test kit's tenants, `acme` (light, square corners), `borealis` (dark,
   round corners) and `cinder` (dark, one colour for primary and accent), on a desktop and a
   phone, with axe.

## A page a service renders itself

A review page or a form served as plain HTML follows the same table and the same limits, with
the values written into its own stylesheet by the service. It takes the theme only from the
signed-in reader's own tenant, and shows the neutral look to anyone else.
