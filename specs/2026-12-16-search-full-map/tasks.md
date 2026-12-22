# Search: full-width map and filter bar: tasks

**Requirements:** [requirements.md](requirements.md) · **Design:** [design.md](design.md)

Built on 22 Dec 2026, after the product manager agreed the brief and the answers to the open questions.

## Phase 1: Filter bar

- [x] **T1 Filter controls.** `.fsel` markup with the name inside; native selects restyled to 40 px; `.on` tint for a chosen value; order filters, Filters, Clear filters, count; every control 40 px high.
  *Covers R4.1–R4.4. Done when:* the bar fits one row at 1280 px and 1440 px, all controls line up, and a chosen filter is tinted.
- [x] **T2 Phone filter row.** One sideways-scrolling row with Filters first; the count on its own line; the Filters panel as a bottom sheet.
  *Covers R4.5.*

## Phase 2: Views

- [x] **T3 View state and layout.** `view` from the URL in `Search.tsx` (push on switch, replace on filter changes); `data-view` on `.mapsplit`; full-map columns, slide transition, reduced motion; list hidden from the tab order after the slide; map re-measures on `transitionend`.
  *Covers R1.1, R1.3, R1.4, R1.5. Done when:* switching keeps the map's centre and zoom, Back restores the view, and reduced motion switches at once.
- [x] **T4 Map button.** `viewToggle` on `MapView`: "Expand map" and "Show list (n)" as a Leaflet control above the LPS box; name, `aria-expanded`, `aria-controls`.
  *Covers R1.2, R1.6.*

## Phase 3: Selection

- [x] **T5 Map selection.** `selectedId` and `onSelect` in `MapView`; navy selected icon; the selected plot left out of clusters; a map click clears; popups stay on pages that pass no `onSelect`.
  *Covers R2.1, R2.2. Done when:* a clustered plot stays visible when selected, and the plot page's map still shows its popup.
- [x] **T6 Card highlight.** `selected` on `PlotCard`; outline and scroll into view in map and list.
  *Covers R2.3.*
- [x] **T7 Plot panel.** `PlotPanel` with picture, title, price, size and facing, chip, View plot, Call and WhatsApp (`useReach` and `PlotThumb` shared with `PlotCard`); pan a pin out from under it; close by ×, Escape or a map click; cleared when a filter drops the plot.
  *Covers R2.4–R2.6.*
- ~~**T8 Selected plot outline.**~~ Not built: open question 4 was answered no for this change (D8).

## Phase 4: Phones and finish

- [x] **T9 Phone floating button and map height.** Remove `.view-toggle` from the bar; floating List/Map button; the map fills to the bottom; the panel as a compact bottom card; both above the map's credits.
  *Covers R3.1–R3.4.*
- [x] **T10 Telugu and dark scheme.** New strings in `i18n.tsx`; check both colour schemes.
  *Covers R5.3, R5.4.*
- [x] **T11 Browser checks.** Run the checks in design section 7 on a 1440 px and a 1280 px screen and a 390 px phone. Record the results here.
  *Covers R1–R5.*
- [x] **T13 Filter changes zoom the map.** `fitting` set when the URL's filters change, not before; fit only to the results of the whole-area search (`from` from `useGet`); sort order excluded; the selection check asks the server about the selected plot alone.
  *Covers R6, R2.5. Done when:* zoomed in on one village, picking another shows all its plots with the map moved to them, and no search uses the old filters.
- [x] **T12 Close.** Status `Record` in `specs/README.md`, as for every change made with a product manager.

## T11 results

Run on 22 Dec 2026 against the local app (`npm run dev`, local copy of the APCRDA layers dated 22 Dec 2026, about 418 plots), with Playwright 1.56 driving Chrome. All checks passed. Two failures in a first run came from the test itself: running the suites back to back tripped the local API's rate limit (429), and one drag left no pin under the panel's spot. Both passed on the rerun.

**1440 × 900 and 1280 × 800**

| Check | Result |
| --- | --- |
| R4.1 Type, Location, Facing and Filters are 40 px high | Pass |
| R4.2 Names inside the controls; each select is named by its label for screen readers | Pass |
| R4.3 A chosen filter is tinted | Pass |
| R4.4 Order: filters, Filters, Clear filters, count; one row at 1440, and at 1280 with a location chosen, in English and Telugu | Pass |
| R1.2 "Expand map", then "Show list (417)" | Pass |
| R1.6 `aria-expanded` true, then false; name "Show list, 417 plots"; focus ring; Enter on the button switches | Pass |
| R1.6 The hidden list is never reached by Tab | Pass |
| R1.3 Centre unchanged (to 0.0002°) and scale unchanged (twice the width shows 2.09 times the longitude) | Pass |
| One search after the slide, not one per frame | Pass |
| R1.4 `view=map` in the URL; Back returns to full map, then to map and list | Pass |
| R1.5 The list slides out over 0.22 s (part-way after 100 ms); with reduced motion the transition is 0 s and the change is immediate | Pass |
| R2.1 A click selects: navy pin, no popup. Enter on a focused pin selects it, and the focus stays on it | Pass |
| R2.2 Zoomed out two levels, the selected pin is still drawn on its own | Pass |
| R2.3 In map and list the card is outlined and scrolled into view; no panel (D3) | Pass |
| R1.3 The selection is kept when switching to full map, where the panel appears | Pass |
| R2.4 Panel: picture, title, price and price per sq.yd, size and facing, chip, View plot, Call, WhatsApp | Pass |
| R2.4 A pin selected under the panel is panned clear (pin bottom 651 px, panel top 660 px) | Pass |
| R2.5 × closes (focus moves to the map), Escape closes, a map click closes; the map button does not clear the selection | Pass |
| R2.5 A filter that still matches keeps the selection; one that drops the plot clears it | Pass |
| Clear filters keeps full map | Pass |
| The plot page's map still opens its popup and has no map button | Pass |
| No page errors | Pass |

**390 × 844 phone (touch)**

| Check | Result |
| --- | --- |
| R4.5 One row, Filters first, scrolls sideways, count on its own line under it; controls 40 px | Pass |
| R4.5 Filters opens as a bottom sheet across the full width; a tap on the shade closes it | Pass |
| R3.1 No List/Map buttons in the bar; floating "Map" at the bottom centre; `view=map` after the tap; "List" over the map; Back returns to the list | Pass |
| R3.3 The map runs from the bar to the bottom edge, and the page does not scroll | Pass |
| R3.2 A tap selects; the compact panel spans the width (8 px each side) above the List button, with no chip; no popups | Pass |
| R3.4 The List button and the panel sit above the credits | Pass |
| The floating button does not cover the last card in the list | Pass |

**R6, filter changes (1440 × 900, T13)**

Before the fix, on the live code and on this branch: zoomed in over Velagapudi, picking Rayapudi (28 plots) gave "0 plots"; from the whole capital, picking Borupalem (1 plot) left the map at zoom 12.

| Check | Result |
| --- | --- |
| R6.1 Zoomed in over Velagapudi, picking Rayapudi finds its 28 plots, all on screen | Pass |
| R6.1 From the whole capital, picking Borupalem (1 plot) zooms from 12 to 15 onto it | Pass |
| R6.1 Clear filters shows all 417 plots again and zooms out (14 to 12) | Pass |
| R6.1 A filter with no plots anywhere (min size 1000, max size 150) says "0 plots" and "No plots match"; widening it brings plots back | Pass |
| R6.2 Changing the sort order leaves the map where it is and keeps searching its area | Pass |
| R6.3 Picking a village makes two searches, both with the new filter: the whole area, then the fitted view | Pass |
| R2.5 Type: Residential (275 plots, more than the 50 shown) keeps a selected residential plot; Type: Commercial clears it | Pass |
| The 1440, 1280 and 390 px suites above, rerun after the fix | All pass |

**R5.3, R5.4:** screenshots in Telugu (map and list with a selection, full map, filter bar at 1280 px) and in the dark scheme (full map with the panel, phone map with the panel) were checked by eye. All new text shows in Telugu; the panel, map button, filters and floating button read correctly in both schemes.
