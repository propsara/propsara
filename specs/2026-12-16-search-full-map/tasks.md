# Search: full-width map and filter bar: tasks

**Requirements:** [requirements.md](requirements.md) · **Design:** [design.md](design.md)

Build only after the spec is approved and the open questions are answered.

## Phase 1: Filter bar

- [ ] **T1 Filter controls.** `.fsel` markup with the name inside; native selects restyled to 40 px; `.on` tint for a chosen value; order filters, Filters, Clear filters, count; every control 40 px high.
  *Covers R4.1–R4.4. Done when:* the bar fits one row at 1280 px and 1440 px, all controls line up, and a chosen filter is tinted.
- [ ] **T2 Phone filter row.** One sideways-scrolling row with Filters first; the count on its own line; the Filters panel as a bottom sheet.
  *Covers R4.5.*

## Phase 2: Views

- [ ] **T3 View state and layout.** `view` from the URL in `Search.tsx` (push on switch, replace on filter changes); `data-view` on `.mapsplit`; full-map columns, slide transition, reduced motion; list hidden from the tab order after the slide; map re-measures on `transitionend`.
  *Covers R1.1, R1.3, R1.4, R1.5. Done when:* switching keeps the map's centre and zoom, Back restores the view, and reduced motion switches at once.
- [ ] **T4 Map button.** `viewToggle` on `MapView`: "Expand map" and "Show list (n)" as a Leaflet control above the LPS box; name, `aria-expanded`, `aria-controls`.
  *Covers R1.2, R1.6.*

## Phase 3: Selection

- [ ] **T5 Map selection.** `selectedId` and `onSelect` in `MapView`; navy selected icon; the selected plot left out of clusters; a map click clears; popups stay on pages that pass no `onSelect`.
  *Covers R2.1, R2.2. Done when:* a clustered plot stays visible when selected, and the plot page's map still shows its popup.
- [ ] **T6 Card highlight.** `selected` on `PlotCard`; outline and scroll into view in map and list.
  *Covers R2.3.*
- [ ] **T7 Plot panel.** `PlotPanel` with picture, title, price, size and facing, chip, View plot and Call (`useReach` shared with `PlotCard`); pan a pin out from under it; close by ×, Escape or a map click; cleared when a filter drops the plot.
  *Covers R2.4–R2.6.*
- [ ] **T8 Selected plot outline** (only if open question 4 is answered yes). Gold boundary from zoom 16, for plots whose code is shown.

## Phase 4: Phones and finish

- [ ] **T9 Phone floating button and map height.** Remove `.view-toggle` from the bar; floating List/Map button; the map fills to the bottom; the panel as a compact bottom card.
  *Covers R3.1–R3.3.*
- [ ] **T10 Telugu and dark scheme.** New strings in `i18n.tsx`; check both colour schemes.
  *Covers R5.3, R5.4.*
- [ ] **T11 Browser checks.** Run the checks in design section 7 on a 1440 px and a 1280 px screen and a 390 px phone. Record the results here.
  *Covers R1–R5.*
- [ ] **T12 Close.** Status `Done` in `specs/README.md`.
