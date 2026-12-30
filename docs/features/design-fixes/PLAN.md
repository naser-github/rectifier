# Design fixes

From the design critique of 2026-12-30 (25/40). The user chose all four areas, the
darker red, and the current three-column layout. Paper theme, fonts and tokens
stay, except the red. No new dependency.

Each step updates `doc/prd.md` where behaviour changes, adds or updates tests, and
passes `make check` and the browser tests.

## Step 1: Readability

- `--color-red`: `#ea4242` to `#c9302f`, everywhere through the token. Check every
  red-on-tint case (error mark, diff `del`/`ins`, error glyph) reaches 4.5:1;
  lighten the tint where it does not.
- No text below 12px.
- Schema placeholder uses the `muted` token.
- Panel titles are real headings (`h2`); "Rectifier" is the `h1`.
- Tree collapse arrows: 40px wide and high on phones.
- Likely-repair dialog on phones: the assumption list has no inner scroll; the
  dialog body scrolls as one.

## Step 2: Actions column

- Disabled Repair JSON: white, `border-line`, muted text. No red fill.
- Red only when Repair is the next step. After an accepted repair it is
  secondary; "Use as input" is the one primary button.
- The dock header shows "Actions" and one state line: "Checking…", "Valid JSON",
  "Repair available", "Fix by hand", "Repaired".
- Remove the "Validation runs automatically" footer.

## Step 3: Error panel

- One row per error: status mark, message, "Line x, Col y", short status word
  ("Safe fix", "Check fix", "By hand"). The explanation and full status show only
  for the selected row (the first one at the start).
- One scroll area, not a list inside a scrolling tray.
- A missing-comma message names the place where the comma goes (the end of the
  line before), and matches the repair preview.
- Phones: a one-line error bar above the actions ("3 errors, first on line 3"
  with "Go to error"), so errors are visible without scrolling.

## Step 4: Result panel

- Status in plain words: "Repaired", "Beautified", "Minified", "YAML", "XML",
  "CSV".
- A new repair result opens in Code view.
- Object view: the root card is labelled ("object · 4 keys"), the collapse
  control sits inside the card header, toggles do not collide.

## Step 5: Convert and shortcuts

Changes PRD 5.4, which puts Convert in a menu.

- Under a "Convert to" label: three direct buttons, YAML, XML, CSV. No menu and
  no Cancel.
- CSV is disabled with a reason when the JSON cannot become CSV (PRD 10.2).
- Ctrl/Cmd+Enter runs the main action: Repair when available, else Beautify. The
  button's tooltip names the shortcut.
