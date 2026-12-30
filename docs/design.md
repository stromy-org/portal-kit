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

- **Defaults for layout and type.** Use the spacing and type steps as a starting point.
  The product owns hierarchy, density, composition, imagery, motion and voice. Use
  approved assets only where the runtime supports them. Never put client files in the shell.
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

## Opt-in compositions

The kit's default flow remains available. A product can opt into a different reading order by
adding `pk-compose` and one composition modifier to a semantic wrapper. The classes arrange
content and do not supply data, actions, permissions or copy.

```tsx
<main class="pk-compose pk-compose--briefing">
  <nav class="pk-compose__index" aria-label="Brief sections">…</nav>
  <article class="pk-compose__lead">…</article>
  <section class="pk-compose__evidence">…</section>
  <p class="pk-compose__meta">…</p>
</main>
```

`pk-compose--briefing` keeps an index beside one lead and its supporting evidence on a wide
screen, then places the index before the lead on a phone. Use `pk-compose__index`,
`__lead`, `__evidence` and `__meta` when those parts exist.

```tsx
<main class="pk-compose pk-compose--task">
  <aside class="pk-compose__queue">…</aside>
  <article class="pk-compose__work">…</article>
  <aside class="pk-compose__context">…</aside>
</main>
```

`pk-compose--task` gives the queue, current work and context separate columns. The context
drops below the work at medium widths and all three become a readable sequence on a phone.
Keep the primary action in the work or queue slot and use real buttons or links. The kit's
focus, state and chart rules still apply.

## Standalone guest choice

Save these three blocks together as `index.html`, `choice.css` and `choice.js`.
Open the page locally. Nothing leaves the browser. Confirming previews the response,
changing it preserves the selections, and clearing removes them.

```html
<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Our next walk</title>
<link rel="stylesheet" href="choice.css">
<script src="choice.js" defer></script>
<main class="guest-choice" aria-labelledby="choice-title">
  <p class="guest-choice__eyebrow">Choose a starting point</p>
  <h1 id="choice-title">Where would you like to begin?</h1>
  <p class="guest-choice__lede">Pick one destination and a date. You can change it before confirming.</p>
  <form>
    <fieldset>
      <legend>Destination</legend>
      <label><input type="radio" name="destination" value="North trail" required> North trail</label>
      <label><input type="radio" name="destination" value="Coast path"> Coast path</label>
    </fieldset>
    <label for="choice-date">Date</label>
    <input id="choice-date" name="date" type="date" required>
    <div class="guest-choice__actions">
      <button type="reset">Clear</button>
      <button type="submit">Confirm choice</button>
    </div>
  </form>
  <section hidden>
    <h2 tabindex="-1">Your choice</h2>
    <p></p>
    <button type="button">Change my choice</button>
  </section>
</main>
</html>
```

```css
body { margin: 0; background: #faf6ec; color: #193932; font: 1.1rem/1.5 system-ui; }
h1 { font: 2.75rem/1.04 Georgia, serif; max-width: 13ch; }
.guest-choice { width: min(42rem, calc(100% - 2rem)); margin: 3rem auto; }
.guest-choice__eyebrow { color: #53615e; font-size: .875rem; font-weight: 700; }
.guest-choice__lede { max-width: 42rem; color: #53615e; }
.guest-choice fieldset { display: grid; gap: .75rem; margin: 2rem 0 1.25rem; padding: 0; border: 0; }
.guest-choice label { display: flex; gap: .65rem; align-items: center; min-height: 2.75rem; }
.guest-choice input[type="date"] { min-height: 2.75rem; padding: .5rem; }
.guest-choice__actions { display: flex; gap: 1rem; align-items: center; margin-top: 2rem; }
.guest-choice button { min-height: 2.75rem; padding: .55rem 1rem; cursor: pointer; background: #193932; color: white; border: 0; border-radius: 2rem; font: inherit; }
```

```js
const form = document.querySelector("form");
const receipt = document.querySelector("section");
form.addEventListener("submit", (event) => {
  event.preventDefault();
  const data = new FormData(form);
  receipt.querySelector("p").textContent = data.get("destination") + " · " + data.get("date");
  form.hidden = true;
  receipt.hidden = false;
  receipt.querySelector("h2").focus();
});
receipt.querySelector("button").onclick = () => {
  receipt.hidden = true;
  form.hidden = false;
  form.querySelector(":checked").focus();
};
```

Check required fields, change destination, clear, confirm and go back on phone and desktop.
For an actual invitation, design consent, submission, persistence and recovery separately.
