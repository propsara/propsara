# SaraProps

Plot and property listing website: filterable listings, map view, favorites, and WhatsApp/call enquiry. Static site, no build step.

## Run locally

```
python3 -m http.server 8000
```

Open http://localhost:8000 (needed so `data/plots.json` can load).

## Customize

- `config.js`: business name, WhatsApp number, phone.
- `data/plots.json`: listings (sample data, replace with real ones).

## Deploy

Any static host works (GitHub Pages, Netlify, Azure Static Web Apps).
