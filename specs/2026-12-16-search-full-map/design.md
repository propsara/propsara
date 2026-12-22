# Search: full-width map and filter bar: design

**Status:** Record (agreed with the product manager on 22 Dec 2026). Updated while building to say what was built.
**Requirements:** [requirements.md](requirements.md) · **Tasks:** [tasks.md](tasks.md)

## 1. Design tokens used

PropSara has no separate design-system document. Its tokens are the custom properties at the top of `web/src/styles.css` (lines 1–16, with a dark set). This change uses only existing tokens:

| Role | Token | Light | Used for |
| --- | --- | --- | --- |
| Ink | `--ink` | `#0b2f3a` | Phone floating button background |
| Selection | `--brand` | `#1d4b9c` | Selected pin, card outline, active filter border |
| Control text | `--brand-2` | `#16367f` | Map button, select chevrons, active filter text, panel icon buttons |
| Primary action | `--grad-gold`, `--on-gold` | `#f0d684 → #b8861f`, `#1a1405` | "View plot" (the panel's only gold element) |
| Surface, line | `--surface`, `--line` | `#ffffff`, `#dce5ec` | Map button, panel, filter controls |
| Muted | `--muted` | `#58697a` | Filter names, counts, price per sq.yd, size and facing, Clear filters |
| Corners, shadow | `--r`, `--shadow`, `--shadow-lg` | 16 px | Panel (`--r`, `--shadow-lg`); controls and map button (12 px, matching `.btn`; `--shadow` on the map) |
| Type | `--font` | Plus Jakarta Sans | Price 800 with tabular figures; title and map button 700; filter values 600; filter names and meta 500 and 400 |

Derived values:
- **Control border:** `color-mix(in srgb, var(--brand) 28%, var(--line))`, and `var(--brand)` on hover.
- **Active filter:** border `--brand`, background `color-mix(in srgb, var(--brand) 9%, var(--surface))`, value and name in `--brand-2`.
- **Selected pin:** the pin's SVG (`MapView.tsx`) with a navy body (`#1d4b9c`, stroke `#0b2f3a`) and a white house, scaled 1.18×.

## 2. Layout

```
Map and list (larger screens, default)
┌ [Type Residential ▾] [Location Any ▾] [Facing Any ▾] [⚙ Filters] [× Clear filters]   245 plots ┐
├────────────────────────────────────────┬─────────────────────────────────────────────────────────┤
│ [+]                    [⤢ Expand map]  │ ┌ card (outlined navy when its pin is selected) ┐       │
│ [-]                    [▢ APCRDA LPS]  │ └────────────────────────────────────────────────┘       │
│        ● navy selected pin             │ ┌ card ┐                                                 │
└────────────────────────────────────────┴─────────────────────────────────────────────────────────┘

Full map (view=map)
┌ same filter bar ─────────────────────────────────────────────────────────────────── 245 plots ┐
│ [+]                                                                    [≡ Show list (245)]     │
│ [-]                                                                    [☑ APCRDA LPS, Zones]   │
│        ● navy selected pin                                                                     │
│ ┌ panel ─────────────────────────┐                                                             │
│ │ picture │ title             ×  │                                                             │
│ │  (ring) │ ₹14.18 Cr ₹45,000/…  │                                                             │
│ │         │ size · facing, chip  │                                                             │
│ │         │ [View plot] [☎]      │                                                             │
│ └────────────────────────────────┘                                                             │
└────────────────────────────────────────────────────────────────────────────────────────────────┘

Phone
┌ [⚙ Filters] [Type …] [Location …] → scrolls ┐
│ 271 plots · first 50                         │
├──────────────────────────────────────────────┤
│ map or list                                  │
│ ┌ panel (map view) ────────────────────────┐ │
│ └──────────────────────────────────────────┘ │
│              (≡ List) / (▦ Map)              │
└──────────────────────────────────────────────┘
```

- **Map button:** a Leaflet control (`leaflet-control`, so it gets Leaflet's corner margins), added first in the top-right corner so the LPS box sits under it. 40 px high, 12 px corners, icon and label, `--brand-2` text. Expand icon in map and list; list icon with the muted count in full map.
- **Panel:** 400 px wide, 16 px from the map's left edge and 28 px from its bottom (clear of the attribution line). A 120 px picture column on the left; the details on the right; × in the top-right corner. On phones: 8 px from each side, 100 px from the bottom (above the floating button, which is above the credits: R3.4), an 84 px picture, no chip, and the meta on one line. It is rendered next to the map, not inside Leaflet's container, so clicks on it never reach the map.
- **Filter controls:** 40 px high, 12 px corners. The name is absolutely positioned inside the left of the control, and the select's left padding is the name's width plus 21 px. A 16 px chevron, drawn with a CSS mask in `--brand-2` so it follows the colour scheme, sits 12 px from the right.
- **Phone floating button:** bottom centre, ink pill, list or map icon with "List" or "Map". 14 px from the bottom over the list; 44 px over the map, above the credits (R3.4).
- **Compare tray:** it sits at the bottom left, where the panel goes. On the search page it moves to the bottom right on larger screens (above the credits), and on phones it sits above the floating button, with the panel above it.

## 3. Behaviour

### View state (R1)

- `Search.tsx` reads `view` from the URL: `"map"` means the map alone (full map on larger screens, the map view on phones), anything else means map and list (the list view on phones). Switching uses `setSearchParams` with a history push, so Back returns to the previous view on phones too (R1.4, R3.1). Filter changes keep using `replace`, as today. Clear filters keeps `view`.
- On a phone, switching views searches the whole area again, as the List/Map buttons did: a map that is not on screen must not narrow the search. This is done when `view` changes, however it changes (button, Back, a link), not in the button's handler. On larger screens the map is never remounted, so it keeps its centre and zoom (R1.3).
- `.mapsplit` gets `data-view="split" | "map"`. Full map changes `grid-template-columns` from `minmax(0,1fr) minmax(480px,52%)` to `minmax(0,1fr) minmax(0px,0%)`, with `transition: grid-template-columns 220ms ease-out`. Both values have the same form, which is what lets the browser animate between them. The list gets `visibility: hidden` once the slide ends (a delayed `visibility` transition), so it leaves the tab order. The existing reduced-motion rule turns all transitions off (R1.5). `.mapsplit` clips its overflow, because the list's padding keeps it a few pixels wide in a zero-width column.
- The map re-measures itself through its `ResizeObserver` (`MapView.tsx`) on every frame of the slide. `invalidateSize` keeps the centre by default (`pan: true`), which is what R1.3 needs; the first draft's `pan: false` would have kept the top-left corner instead. It is now called with `debounceMoveend: true`, so the list searches once when the slide ends, not on every frame.
- The map button is a `cornerControl` prop on `MapView`: React content that `MapView` renders, through a portal, into a Leaflet control. The control is moved to the top of the top-right corner after it is added, so it sits above the LPS box whichever was added first, and it stops click propagation so a click on it does not clear the selection. Other maps (plot page, Plot Code page) pass nothing and show no button.

### Selection (R2)

- `MapView` gets two optional props: `selected?: Plot | null` and `onSelect?: (p: Plot | null) => void`. When `onSelect` is given:
  - single pins call it instead of binding a popup;
  - clicking the map background calls `onSelect(null)`;
  - the selected plot is left out of clustering and drawn last, with the navy icon and a raised `zIndexOffset` (R2.1, R2.2). It is drawn even when it is not in `plots`.

  Other pages pass neither prop and keep their popups.
- **Keyboard.** Leaflet 1.9.4 gives pins a tab stop and `role="button"` but does nothing on Enter, contrary to the first draft. Pins and clusters now act on Enter and Space through a `keydown` handler. Every pin has a `title` (plot title and price), which names it for screen readers. Redrawing replaces all pins, so the pin that had the keyboard focus gets it back afterwards (found by its `data-plot`), including when it has just become the selected pin.
- `Search.tsx` holds the selected plot itself, not only its id, so the pin and the panel survive a pan that moves the plot out of the results or past the first 50 (R2.5).
- **Clearing after a filter change.** When the filters in the URL change and a plot is selected, the page asks the server whether that plot still matches: the same search with the new filters, limited to a tiny area (±0.0000001°) around its pin. If the plot is not in the answer, the selection is cleared. Checking against the page's own results was tried first, but they hold at most 50 plots, so a plot that still matched could be cleared after a broad filter such as Type. The sort order does not start a check. If the check fails, the selection stays.
- **Map and list (R2.3):** `PlotCard` gets `selected?: boolean` (row cards). The selected card gets `is-selected` (`outline: 3px solid var(--brand)`), `aria-current`, and scrolls into view with `scrollIntoView({ block: "nearest" })`, smoothly unless reduced motion is on. Cards are only marked while the list is showing.
- **Panel (R2.4–R2.6):** a new `PlotPanel` component.
  - Props: `plot`, `onClose`, `compact` (phones), and a `ref` for the map to keep clear of. It is keyed by plot id, so each selection starts fresh.
  - Picture: `PlotThumb`, moved out of `PlotCard` so both use the same choice (plan picture via `useApcrdaPicture`, else photo, else `PlotArt`), with the ring. The picture also opens the plot for a mouse; it is out of the tab order, since View plot does the same.
  - "View plot" links to `/plots/:id`. Call and WhatsApp reuse the card's reach logic, which moves out of `PlotCard` into a `useReach(plot)` hook shared by both.
  - It is a `div role="region" aria-label="Selected plot"` (not `section`, which has page-level padding in `styles.css`). Escape on the map or in the panel clears the selection. When the panel closes with focus inside it (× or Escape), focus moves to the map.
  - `MapView` takes the panel's element as `keepClear`. When a pin is selected under the panel, the map pans up by just enough to show the whole pin above it. Pins elsewhere do not move the map.

### Filter changes (R6)

- Before: `set()` set `first` to true before the URL had the new filter, so the page first searched the *old* filters over the whole area. An effect then set `first` back to false as soon as any results were on screen, which were the old ones, so the new filters were searched only within the map's area and the map never fitted.
- Now `fitting` replaces `first`. It is set during render whenever the filters in the URL change (all of `KEYS` but `sort`), and on a phone when the view changes, together with clearing `bounds`. So it follows the URL however it changes, and never runs ahead of it.
- While `fitting`, the search leaves out the map's area. `useGet` now also returns `from`, the path its `data` came from, and the map is told to fit (`fit={fitNow}`) only when `from` is the current path, so it never fits to the previous results still on screen. `fitting` then ends. Because `bounds` was cleared, that causes no new search; the fit's own `moveend` narrows the list to the fitted view, as on first load.
- Each filter change makes two searches, the whole area and then the fitted view, instead of three or four.

### No plots shown (R7)

- When a search of the map's area finds nothing, the page asks once more, without the area and with `limit=1`, whether any plot matches the filters at all. That answer tells "no plots in this part of the map" from "no plots match your filters". A search of the whole area that finds nothing needs no second question. While a fit is on its way, or the second answer is not in yet, no message shows, so a wrong one never flashes.
- The second answer is read only when its `from` is the current question, so an answer for earlier filters is never used.
- "Show all matching plots" clears `bounds` and starts a fit, the same as a filter change (R6), without changing the filters or the selection.
- The message is one `div.noplots` with `role="status"`. It goes in the list, or over the map when the list is hidden; in full map it is not also put in the hidden list.
- Over the map it is a toast: one row (it wraps if it must), top centre, 12 px down; on a phone 84 px down, below the zoom buttons and layers. It has the phone floating button's colours (ink, with the surface colour for text, so they swap in the dark scheme) and its button is outlined in the text colour. It slides in over 0.2 s, not with reduced motion. A first version in the middle of the map was changed to this at the product manager's request (22 Dec 2026).

### Filter bar (R4)

- Each filter becomes `<label class="fsel"><span>Type</span><select …/></label>` (a `FilterSelect` component in `Search.tsx`). Wrapping the select in its label keeps the name announced with the control, and the name does not take clicks, so a click on it opens the select. The select is `appearance: none`. Its left padding comes from the name's width, measured per language (names differ in Telugu) and again once the font has loaded, and set as `--lw`.
- A native select is as wide as its longest option, which leaves Location and Facing with empty space in the mockups. Each select gets a `max-width` (about 15rem), and the chosen value is cut off with an ellipsis if longer.
- `.fsel.on` is added when the select has a value (R4.3). The Filters button gets the same tint when it has filters chosen.
- The bar becomes a flex row: filters, then `.pop` (Filters), then Clear filters, then the count with `margin-left: auto` (R4.4). Every control is 40 px high (R4.1).
- **Phones (R4.5):** the row gets `flex-wrap: nowrap; overflow-x: auto`, with hidden scrollbars and an edge-to-edge bleed so the cut-off control at the edge shows that it scrolls. Filters takes `order: -1`. The count is outside the row in the JSX, so it sits at the right end of the bar on larger screens and on its own line on phones. The Filters panel becomes a bottom sheet (`position: fixed; left: 0; right: 0; bottom: 0`, over a shade that closes it on a tap), so the scrolling row cannot clip it.

### Phones (R3)

- The `.view-toggle` row is removed from the filter bar. A `button.float-toggle` is rendered inside `.mapsplit`: "Map" over the list, "List" over the map. Over the list, the list gets 80 px of bottom padding so the button never hides the last card.
- In the dark scheme `--ink` is light, so the floating button uses `background: var(--ink); color: var(--surface)`, which reads correctly in both schemes (R5.4).
- In the map view the page is `100dvh` minus the header, as on larger screens, and the map takes the rest of the column with flex, below the bar. Nothing is measured, unlike the first draft (R3.3). The header is 69 px (68 px bar and its border); the page used 66 px before, which left the map 3 px short of the screen's bottom edge.

## 4. Copy

| Where | Text | Telugu |
| --- | --- | --- |
| Map button, map and list | Expand map | మ్యాప్ పెద్దది చేయండి |
| Map button, full map | Show list (245) · accessible name: Show list, 245 plots | జాబితా చూపించండి; "plots" existed |
| Panel | Selected plot (region name), View plot, Close, Call the seller, WhatsApp the seller | ఎంచుకున్న ప్లాట్, ప్లాట్ చూడండి, మూసివేయండి, అమ్మకందారుకు కాల్ చేయండి, అమ్మకందారుకు వాట్సాప్ చేయండి |
| Filter names | Type, Location, Facing | existing |
| Filters button | Filters | ఫిల్టర్లు (it had no Telugu before) |
| Phone button | List / Map | జాబితా / మ్యాప్ (not in `i18n.tsx` before, contrary to the first draft) |
| No plots (R7) | No plots match your filters. · No plots in this part of the map. · No plots are listed yet. · Show all matching plots · Show all plots | the first existed; మ్యాప్‌లోని ఈ భాగంలో ప్లాట్లు లేవు. · ఇంకా ఏ ప్లాట్లూ లిస్ట్ కాలేదు. · సరిపోలే అన్ని ప్లాట్లు చూపించండి · అన్ని ప్లాట్లు చూపించండి |

The panel's size and facing line uses the plot's facing as stored ("East-West facing"), as the cards do.

## 5. Files

| File | Change |
| --- | --- |
| `web/src/pages/Search.tsx` | `view` from the URL for both screen sizes; filter changes search the whole area and fit the map (R6); the no-plots messages (R7); the selected plot and the check after a filter change; `FilterSelect` (`.fsel`), order and count placement; the map button; `PlotPanel`; phone floating button replaces `.view-toggle`; Escape |
| `web/src/components/MapView.tsx` | `selected`, `onSelect`, `keepClear`, `cornerControl`; selected pin icon; selected plot left out of clusters; Enter and Space on pins and clusters; focus kept across redraws; map click clears; pan clear of the panel; one search after a resize |
| `web/src/components/PlotPanel.tsx` | new |
| `web/src/components/PlotCard.tsx` | `selected` prop, outline and scroll into view; `PlotThumb` and `useReach` moved out of the card for the panel to share |
| `web/src/components/Icon.tsx` | `expand` and `list` icons |
| `web/src/api.ts` | `useGet` also returns `from`, the path its data came from, so the search page can tell when the results it waits for have arrived (added field; nothing else changes) |
| `web/src/styles.css` | `.mapsplit[data-view]`, map button, panel, selected card, `.fsel`, bar order and heights, phone row and bottom sheet, floating button, reduced motion |
| `web/src/i18n.tsx` | new strings |

No API changes.

## 6. Accessibility

- **Keyboard:** the map button is a `<button>` with a name, `aria-expanded` and `aria-controls` (the list). When the list is hidden it is also `visibility: hidden`, so tabbing never lands in it. Pins and clusters act on Enter and Space and keep the focus when the map redraws. The panel's buttons come in order: close, View plot, Call, WhatsApp.
- **Filters:** native selects inside their labels, so names are announced and phone pickers are unchanged.
- **Focus:** the existing `:focus-visible` ring (3 px, brand at 55%) applies to all new controls.
- **Contrast:** `--muted` on white is 5.7:1, `--brand-2` on white 11.2:1, and white on `--ink` 14.2:1.
- **Motion:** only the list's slide, and none with reduced motion.

## 7. Testing

The web app has no test runner. Checks are scripted in a real browser (Playwright with Chrome, as for 2026-12-15-apcrda-local-copy) and the results are recorded in `tasks.md` (T11):

| Check | Requirements |
| --- | --- |
| The map button hides and shows the list; the URL gains and loses `view=map`; Back restores the view; the map's centre and zoom are unchanged | R1.1–R1.4 |
| The list is out of the tab order in full map; the button has the right name and `aria-expanded` | R1.6 |
| Reduced motion: no transition | R1.5 |
| Pin click selects; a clustered plot stays visible when selected; the card scrolls and is outlined in map and list | R2.1–R2.3 |
| Panel contents; a pin under the panel is panned into view; ×, Escape and a map click close it; a filter change that drops the plot clears it | R2.4–R2.6 |
| Filter bar: all controls 40 px high; names inside; active tint; order; at 1280 px and 1440 px it fits one row | R4.1–R4.4 |
| Phone: one scrolling row with Filters first; the Filters panel is a bottom sheet; floating button switches views; the map fills to the bottom; the panel is compact | R3, R4.5 |
| Telugu view (longer names) and dark scheme screenshots | R5.3, R5.4 |

## 8. Risks

| Risk | Mitigation |
| --- | --- |
| Animating `grid-template-columns` jitters the map while Leaflet re-measures | Checked in Chrome: the map re-measures each frame and keeps its centre, and searches once at the end. If it jitters on slower machines, slide the list with `transform` and change the columns once at the end. |
| Zooming on every filter change moves a buyer away from the area they were studying | Agreed with the product manager (D11). The sort order does not move the map. |
| A selected plot taken out of its cluster makes the cluster's count look wrong | The count drops by one while the plot is shown on its own, which is accurate. |
| Telugu filter names are longer and the bar wraps on smaller laptops | The bar is a flex row that may wrap to a second line on larger screens; checked in the Telugu screenshots. |
| Hidden scrollbars hide that the phone row scrolls | The row bleeds to the screen edge, so the last visible control is cut off, which shows there is more. |
