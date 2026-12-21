# Search: full-width map and filter bar: design

**Status:** Draft, for review (revised 16 Dec 2026 after the first review)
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
- **Panel:** 400 px wide, 16 px from the map's left edge and 28 px from its bottom (clear of the attribution line). A 120 px picture column on the left; the details on the right; × in the top-right corner. On phones: 8 px from each side, 70 px from the bottom (above the floating button), an 84 px picture, no chip, and the meta on one line.
- **Filter controls:** 40 px high, 12 px corners. The name is absolutely positioned inside the left of the control, and the select's left padding is the name's width plus 20 px. A 16 px chevron sits 12 px from the right.
- **Phone floating button:** bottom centre, ink pill, list or map icon with "List" or "Map".

## 3. Behaviour

### View state (R1)

- `Search.tsx` reads `view` from the URL: `"map"` means full map, anything else means map and list. Switching uses `setSearchParams` with a history push, so Back returns to the previous view (R1.4). Filter changes keep using `replace`, as today.
- Phones keep their own List/Map state, now switched by the floating button. `view=map` on a phone opens the map view.
- `.mapsplit` gets `data-view="split" | "map"`. Full map sets `grid-template-columns: minmax(0,1fr) 0` and animates it with `transition: grid-template-columns 220ms ease-out`. The list gets `visibility: hidden` once the slide ends, so it leaves the tab order. `@media (prefers-reduced-motion: reduce)` removes the transition (R1.5).
- The map already re-measures itself through its `ResizeObserver` (`MapView.tsx`). It also calls `invalidateSize({ pan: false })` on `transitionend`, so the centre stays put (R1.3).
- The map button is rendered by `MapView` when given a `viewToggle?: { label: string; icon: "expand" | "list"; expanded: boolean; onClick(): void }` prop. Other maps (plot page, Plot Code page) pass nothing and show no button.

### Selection (R2)

- `MapView` gets two optional props: `selectedId?: number` and `onSelect?: (id: number | null) => void`. When `onSelect` is given:
  - single pins call it instead of binding a popup;
  - clicking the map background calls `onSelect(null)`;
  - the selected plot is left out of clustering and drawn last, with the navy icon (R2.1, R2.2).

  Other pages pass neither prop and keep their popups.
- Pins are already `keyboard: true`. Leaflet turns Enter on a focused marker into a click, so keyboard selection needs no extra code.
- `Search.tsx` holds `selectedId`. If a new result page no longer contains it after a filter change, it is cleared (R2.5). It is kept when the map is only panned, so the panel does not vanish while the user looks around.
- **Map and list (R2.3):** `PlotCard` gets `selected?: boolean`. The selected card gets `is-selected` (`outline: 3px solid var(--brand)`) and scrolls into view with `scrollIntoView({ block: "nearest" })`, smoothly unless reduced motion is on.
- **Panel (R2.4–R2.6):** a new `PlotPanel` component.
  - Props: `plot`, `onClose`, `compact` (phones).
  - Picture: the same choice as the cards (plan picture via `useApcrdaPicture`, else photo, else `PlotArt`), with the ring.
  - "View plot" links to `/plots/:id`. Call reuses the card's reach logic, which moves out of `PlotCard` into a small `useReach(plot)` hook shared by both.
  - It is a `div role="region" aria-label="Selected plot"` (not `section`, which has page-level padding in `styles.css`). Escape closes it while focus is inside it or on the map.
  - When a pin is selected, the map pans with `panInside(latlng, { paddingBottomRight: [0, panelHeight] })` if the pin would be under the panel.

### Filter bar (R4)

- Each filter becomes `<label class="fsel"><span>Type</span><select …/></label>`. Wrapping the select in its label keeps the name announced with the control, and a click on the name opens the select. The select is `appearance: none` with a background chevron. Its left padding comes from the name's width, measured once per language (names differ in Telugu) and set as `--lw`.
- A native select is as wide as its longest option, which leaves Location and Facing with empty space in the mockups. Each select gets a `max-width` (about 15rem), and the chosen value is cut off with an ellipsis if longer.
- `.fsel.on` is added when the select has a value (R4.3).
- The bar becomes a flex row: filters, then `.pop` (Filters), then Clear filters, then the count with `margin-left: auto` (R4.4). Every control is 40 px high (R4.1).
- **Phones (R4.5):** the row gets `flex-wrap: nowrap; overflow-x: auto`, with hidden scrollbars and an edge-to-edge bleed so the cut-off control at the edge shows that it scrolls. Filters takes `order: -1`. The count moves out of the row in the JSX, onto its own line. The Filters panel becomes a bottom sheet (`position: fixed; left: 0; right: 0; bottom: 0`, with a backdrop), so the scrolling row cannot clip it.

### Phones (R3)

- The `.view-toggle` row is removed from the filter bar. A `button.float-toggle` is rendered inside `.mapsplit`: "Map" over the list, "List" over the map.
- In the dark scheme `--ink` is light, so the floating button uses `background: var(--ink); color: var(--surface)`, which reads correctly in both schemes (R5.4).
- The map-only height becomes `calc(100dvh - <header> - <bar>)`, measured from the bar's real height, instead of today's fixed `100dvh - 240px` (R3.3).

## 4. Copy

| Where | Text | Telugu |
| --- | --- | --- |
| Map button, map and list | Expand map | to add to `i18n.tsx` |
| Map button, full map | Show list (245) · accessible name: Show list, 245 plots | to add |
| Panel buttons | View plot; Close and Call (accessible names) | to add "View plot"; "Close" and "Call" exist if used elsewhere |
| Filter names | Type, Location, Facing | existing |
| Phone button | List / Map | existing |

## 5. Files

| File | Change |
| --- | --- |
| `web/src/pages/Search.tsx` | `view` from the URL; `selectedId`; filter markup (`.fsel`), order and count placement; `PlotPanel`; phone floating button replaces `.view-toggle` |
| `web/src/components/MapView.tsx` | `selectedId`, `onSelect`, `viewToggle`; selected pin icon; selected plot left out of clusters; map click clears; `panInside` when selecting |
| `web/src/components/PlotPanel.tsx` | new |
| `web/src/components/PlotCard.tsx` | `selected` prop and scroll into view; reach logic moved to `useReach` |
| `web/src/styles.css` | `.mapsplit[data-view]`, map button, panel, selected card, `.fsel`, bar order and heights, phone row and bottom sheet, floating button, reduced motion |
| `web/src/i18n.tsx` | new strings |

No API changes.

## 6. Accessibility

- **Keyboard:** the map button is a `<button>` with a name, `aria-expanded` and `aria-controls` (the list). When the list is hidden it is also `visibility: hidden`, so tabbing never lands in it. The panel's buttons come in order: close, View plot, Call.
- **Filters:** native selects inside their labels, so names are announced and phone pickers are unchanged.
- **Focus:** the existing `:focus-visible` ring (3 px, brand at 55%) applies to all new controls.
- **Contrast:** `--muted` on white is 5.7:1, `--brand-2` on white 11.2:1, and white on `--ink` 14.2:1.
- **Motion:** only the list's slide, and none with reduced motion.

## 7. Testing

The web app has no test runner. Checks are scripted in a real browser (Playwright with Chrome, as for 2026-12-15-apcrda-local-copy) and recorded in `tasks.md`:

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
| Animating `grid-template-columns` jitters the map while Leaflet re-measures | The map re-measures on `transitionend` as well. If it still jitters, slide the list with `transform` and change the columns once at the end. |
| A selected plot taken out of its cluster makes the cluster's count look wrong | The count drops by one while the plot is shown on its own, which is accurate. |
| Telugu filter names are longer and the bar wraps on smaller laptops | The bar is a flex row that may wrap to a second line on larger screens; checked in the Telugu screenshots. |
| Hidden scrollbars hide that the phone row scrolls | The row bleeds to the screen edge, so the last visible control is cut off, which shows there is more. |
