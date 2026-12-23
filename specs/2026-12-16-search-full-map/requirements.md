# Search: full-width map and filter bar: requirements

**Status:** Record
Agreed with the product manager on 22 Dec 2026. First drafted on 16 Dec 2026 and revised after the first review.
**Date:** 16 Dec 2026
**Design:** [design.md](design.md) · **Tasks:** [tasks.md](tasks.md) · **Mockups:** [mockups/](mockups/)

## Context

The search page (`/search`) shows a map on the left (48%) and a list of plot cards on the right (52%) on larger screens. On phones it shows a List/Map toggle instead. The list always follows the map: panning or zooming changes the results.

Now that the map can show APCRDA's LPS plan ([2026-12-15-apcrda-local-copy](../2026-12-15-apcrda-local-copy/requirements.md)), the map is often the most useful thing on the page. Buyers choose a plot by where it sits on the capital's plan (zone, roads, sector) as much as by price, and the left half of the screen is too small to read the plan. There is no way to make the map wider.

Other problems on the same page:

- **Pin popups:** clicking a pin opens a small Leaflet popup with a title link and one line of text. It is easy to miss and shows no picture or price per sq.yd.
- **Filter bar looks like a form:** each filter has a small all-caps label ("TYPE") above a plain box, and the Filters button is taller than the boxes beside it.
- **Filter bar on phones:** it takes three rows plus the List/Map buttons, about a quarter of the screen.

Mockups:

| | |
| --- | --- |
| [Today](mockups/0-today.jpg) | [Map and list](mockups/a-map-and-list.jpg) |
| [Full map](mockups/b-full-map.jpg) | [Filter bar, 1280 px](mockups/e-filter-bar.jpg) |
| [Phone, list](mockups/d-phone-list.jpg) | [Phone, map](mockups/c-phone-map.jpg) |

They were made by adding styles to the live page, so the map, plots and pictures are real.

## Goals

- On larger screens, the map can take the page's full width, and the list comes back with one click.
- A selected plot can be read and opened without the list.
- Switching views keeps the user's place: the same map area, filters and overlay.
- The filter bar is one tidy row of controls of the same height, on phones too.

## Non-goals

- Price labels on pins in place of the house pin (open question 1).
- Changing which filters exist or what the Filters panel contains.
- Showing more than the first 50 plots on the map. A wide, zoomed-out map makes the limit easier to notice; it could be a later change.
- Outlining the selected plot's boundary on the map (D8).
- Redesigning the plot cards.
- A list-only view on larger screens.
- Remembering the view between visits other than through the URL.

## Requirements

### R1 Two views on larger screens

Larger screens are wider than 900 px, the breakpoint the page already uses.

- **R1.1** The search page shall have two views: **map and list** (today's layout, the default) and **full map**, where the map takes the full width under the filter bar and the list is hidden.
- **R1.2** A labelled button in the map's top-right corner, above the LPS overlay box, shall switch between them. It reads "Expand map" in map and list, and "Show list (n)" in full map, where n is the number of plots in the current view. It has an icon and its words are always visible.
- **R1.3** Switching views shall keep the map's centre and zoom, the filters, the selected plot and the LPS overlay as they were. Only the map's width changes.
- **R1.4** The view shall be part of the URL (`view=map` for full map), so a full-map link can be shared and the browser's Back button returns to the previous view.
- **R1.5** The list shall slide out and back in, taking about 220 ms. With reduced motion turned on, it shall change at once.
- **R1.6** The button shall be reachable and usable with the keyboard. It shall have a visible focus ring, an accessible name ("Expand map", or "Show list, 23 plots") and `aria-expanded` showing whether the list is open.

### R2 The selected plot

- **R2.1** Clicking a single pin, or pressing Enter on it, shall select its plot. The selected pin shall turn navy and grow slightly. Pins shall no longer open Leaflet popups. Clicking a cluster still zooms into it.
- **R2.2** The selected plot's pin shall always be drawn on its own, even where its neighbours are grouped into a cluster, so the selection never disappears.
- **R2.3** In map and list, selecting a plot shall scroll its card into view and outline it in navy.
- **R2.4** In full map, and in the map view on phones, the selected plot shall appear in a **plot panel** over the bottom-left of the map. On phones it spans the width, above the List button. The panel shows:
  - the plot's plan picture, with the ring on the plot (or its photo, or the generated art, as the cards choose today);
  - the title;
  - the price and the price per sq.yd;
  - the size and facing;
  - the fair-price chip (larger screens only);
  - a "View plot" button, a Call button and a WhatsApp button (D9).
- **R2.5** The × button, the Escape key, or a click on the map away from any pin shall close the panel and clear the selection. If a filter change means the selected plot no longer matches, the selection is cleared too. Moving the map keeps the selection, even when the plot leaves the results.
- **R2.6** "View plot" opens the plot page. Call and WhatsApp behave as the buttons on the cards do today: the number is fetched on the tap, and a signed-in buyer's lead reaches the seller.

### R3 Phones

- **R3.1** The List and Map buttons shall leave the filter bar. A floating button at the bottom centre of the screen shall switch views: "Map" over the list, "List" over the map. The phone's view is in the URL too (R1.4), so Back returns to the list.
- **R3.2** The map view on phones shall use the plot panel (R2.4), not popups.
- **R3.3** The map view shall fill the screen from the filter bar to the bottom edge.
- **R3.4** Over the map, the floating button and the plot panel shall sit above the map's credits (OpenStreetMap, and APCRDA with the copy date), which stay readable (D10).

### R4 Filter bar

- **R4.1** Every control in the bar shall be the same height (40 px): the Type, Location and Facing filters, the Filters button and Clear filters.
- **R4.2** Each filter shall show its name inside the control, before the chosen value ("Type Any", "Location Thullur"), instead of an all-caps label above it. It is still a native select, so it works with the keyboard, screen readers and phone pickers as today.
- **R4.3** A filter with a value chosen shall be tinted navy, so the active filters stand out.
- **R4.4** The order shall be: the filters, Filters, Clear filters (only when something is chosen), then the plot count at the right end.
- **R4.5** On phones, the controls shall sit in one row that scrolls sideways, with Filters first. The count goes on its own line under the row. The Filters panel opens from the bottom of the screen, because a menu inside a scrolling row would be cut off.

### R5 Kept as is

- **R5.1** The list shall still follow the map in both views: panning or zooming updates the results and the count.
- **R5.2** The page shall still have no footer, and on larger screens the map shall still fill the height under the filter bar.
- **R5.3** All new text shall be translated in the Telugu view, like the rest of the page.
- **R5.4** The new parts shall work in the dark colour scheme.

### R6 Filter changes zoom the map

Found while building (22 Dec 2026), on the live site too: after a filter change the page kept searching only the part of the map on screen, and the map never moved. Zoomed in on one village, picking another gave "0 plots" although it had 28; zoomed out, picking a village with one plot left a single pin to find on a map of the whole capital.

- **R6.1** Changing a filter, or clearing the filters, shall search the whole capital again and zoom the map to fit the plots found (no closer than the zoom the first load uses). After that the list follows the map again (R5.1). This holds however the filters change: a filter, Clear filters, Back or a link.
- **R6.2** Changing only the sort order shall leave the map where it is.
- **R6.3** A filter change shall not search with the old filters on the way.

### R7 When no plots are shown

Found while building (22 Dec 2026): in full map and on the phone's map the list is hidden, so with no plots the pins simply vanished and only "0 plots" changed. And when a buyer moved the map to an area without listings, the list said "No plots match. Try clearing a filter.", which is wrong advice: the filters were fine.

- **R7.1** When no plot matches the filters anywhere, the page shall say "No plots match your filters." with a Clear filters button. With no filters chosen, it says "No plots are listed yet.", with no button.
- **R7.2** When plots match but none is in the part of the map on screen, the page shall say "No plots in this part of the map." with a "Show all matching plots" button ("Show all plots" with no filters chosen). The button searches the whole capital and zooms the map to the plots, as after a filter change (R6.1).
- **R7.3** The message shall show in the list, or as a toast at the top of the map when the list is hidden (full map, the phone's map), clear of the map's buttons, and be announced to screen readers.

## Decisions

| # | Decision | Why |
| --- | --- | --- |
| D1 | The switch is a labelled button in the map's top-right corner, in the same place in both views | First draft: a chevron handle on the seam between map and list, with a tooltip. Review (16 Dec): it needs improving. A labelled button says what it does, sits where map controls are expected, and does not move between views. |
| D2 | The plot panel shows only the plot that was clicked. There is no previous/next and no carousel of cards. | First draft had previous/next to step through the plots in view. Review asked what it was for. It repeated the list, which is one click away, and added complexity. A carousel of cards along the bottom would hide the part of the map being read. |
| D3 | In map and list, a selected plot is shown by its card, not by a panel | The list already has room for the full card. Two copies of the same plot would compete. |
| D4 | The view lives in the URL only | Shareable and works with Back, with no stored state to surprise anyone on their next visit. |
| D5 | Filters keep native selects, restyled | The names-inside look needs no custom dropdown, and native selects keep keyboard, screen reader and phone picker behaviour for free. |
| D6 | No price labels on pins for now (open question 1) | Agreed 22 Dec 2026. The gold house pin is part of PropSara's look, and at the zooms people use most, plots are grouped into clusters anyway. |
| D7 | Map and list stays the default on larger screens (open question 3) | Agreed 22 Dec 2026. Full map only through the button or a `view=map` link. |
| D8 | The selected plot's boundary is not outlined in this change (open question 4) | Agreed 22 Dec 2026. Drawing it is developer work on the APCRDA drawings, and for a listing whose plot number is hidden, an outline makes the plot easier to find in APCRDA's app. It could come later, for plots whose number is shown. The selection is marked by the navy pin, the outlined card and the panel. |
| D9 | The panel has WhatsApp as well as Call | Agreed 22 Dec 2026. The list cards have both, and many buyers prefer WhatsApp. |
| D10 | On the phone map, the floating button and the panel are lifted above the map's credits | Found while building: in the mockup the List button covered part of the credit line. PropSara credits OpenStreetMap and APCRDA, with the copy date, wherever the data is shown. |
| D11 | A filter change zooms the map to fit the plots found (R6) | Agreed 22 Dec 2026. It is what the page was meant to do, and how map searches usually behave. The other choice, leaving the map where it is with a note such as "28 more plots outside this view", keeps a buyer's place but leaves them to find the plots. |
| D12 | Tell "nothing matches" apart from "nothing here" (R7) | Agreed 22 Dec 2026. Moving the map is the only way to reach "nothing here", and it cannot be prevented without the list no longer following the map, so the page says which case it is and offers the way back. |

## Open questions

All answered on 22 Dec 2026:

1. **Price labels on pins?** No, not now (D6).
2. **Turn the LPS overlay on in full map?** Answered 17 Dec 2026: on by default on every map (spec 2026-12-15-apcrda-local-copy, R5.1). Visitors can still untick it.
3. **Default view on larger screens?** Map and list (D7).
4. **Outline the selected plot on the map?** Not in this change (D8).
