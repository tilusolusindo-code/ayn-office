# GIS Map Stack Decision — Jakarta

Status: engineering decision for staging implementation; no runtime configuration changed.
Target: AYN Office V3.1 GIS, Jakarta-first.

## Decision

Keep **MapLibre GL JS** as the single browser map renderer. Do not replace it with Leaflet and do not introduce a second renderer.

The current `apps/office/package.json` already depends on `maplibre-gl` (`^5.24.2`). `apps/office/src/pora-map.tsx` already dynamically imports MapLibre, uses a GeoJSON source, and draws local synthetic region/venue layers. The current style is constructed locally from AYN CSS theme tokens; it does not currently configure a street basemap source or an official boundary source. Therefore this is an integration/configuration gap, not a library-selection gap.

## Layered architecture

1. **Renderer — MapLibre GL JS**
   - WebGL renderer for interactive vector/raster sources and data-driven styling.
   - Reuse existing component and CSS theme integration.
   - Keep native/mobile schematic fallback when WebGL is unavailable.

2. **Basemap — provider adapter**
   - Basemap provider is configurable independently from AYN thematic GIS data.
   - For limited staging/UAT, an OSM-derived source may be used with visible attribution and compliant request behavior.
   - Do not treat `tile.openstreetmap.org` as an unlimited free production tile API: OSMF states its standard tile service is best-effort, capacity-limited, and may block inappropriate use.
   - Before production, select an OSM-derived tile provider with terms/SLA suitable for the expected traffic, or operate a self-hosted vector/PMTiles distribution with a documented update pipeline. No provider API key or paid plan is assumed in this change.

3. **AYN thematic layers — owned and versioned separately**
   - BIG administrative boundaries.
   - KPU electoral districts/Dapil, keyed by election year and electoral level.
   - PORA and Agenda operational points/coverage.
   - Campaign Register activity locations.
   - DPT/TPS and demographic data only as reviewed aggregates.
   - Historical election results as source-versioned aggregates.
   These layers must never be silently sourced from the basemap provider.

4. **Data/API**
   - Existing Postgres staging API remains the authorization boundary.
   - The browser receives only scoped GeoJSON or vector-tile URLs; it never connects directly to Postgres.
   - Dataset version, source, validity period, scope, disclosure state, and attribution travel with layer metadata.
   - Geometry storage/analysis may use PostGIS after availability and migration are explicitly approved. The current inspected database did not expose the PostGIS extension, so no PostGIS dependency is assumed in this implementation phase.

## Basemap rollout

### Staging
- Add a configurable style/source URL through a non-secret public runtime setting.
- Use an OSM-derived basemap only for controlled UAT volume, with visible `© OpenStreetMap contributors` attribution and compliant caching/request behavior.
- Keep the map usable when the basemap fails: retain AYN thematic layers and show a clear basemap-unavailable state.
- Do not commit provider tokens, keys, or secrets into the browser bundle or repository.

### Production decision gate
Before production, document expected map loads, tile volume, usage rights, attribution, caching, uptime, update cadence, and cost. Choose a hosted provider or a self-hosted PMTiles/vector-tile approach only after that review.

## Visual and interaction conventions

- Jakarta is the initial map extent; zoom and bounds must come from the selected dataset coverage, not hard-coded synthetic rectangles.
- Distinguish basemap, official boundary, synthetic fixture, and operational layers in the layer panel.
- Use neutral boundary outlines; use choropleth/heatmap only when the selected metric has source, period, unit, and disclosure metadata.
- Click/tap a polygon to open its administrative identity and dataset provenance; click an activity marker to open the source record subject to mandate scope.
- Support layer toggles, legend, filters, fit-to-scope, selected-feature state, loading/empty/error states, and keyboard-accessible controls.
- On mobile, provide a compact layer drawer and bottom detail sheet; do not require hover.

## Acceptance criteria for map integration

- [ ] Confirm existing MapLibre renderer remains the only map engine.
- [ ] Add provider adapter/configuration; no hard-coded provider credentials.
- [ ] Show OSM attribution only when the corresponding OSM-derived source is active.
- [ ] Show explicit synthetic badge for fixture geometries; never label them BIG/KPU official.
- [ ] Basemap failure does not remove AYN thematic layers or crash the GIS panel.
- [ ] Thematic layer requests enforce workspace, mandate, role, and feature scope server-side.
- [ ] Map starts at Jakarta extent only when Jakarta dataset coverage exists; otherwise use a clearly marked staging fixture extent.
- [ ] Test desktop, Android/iOS touch interactions, WebGL loss, slow network, empty datasets, and unauthorized direct API requests.
- [ ] No Quick Count feature is introduced.

## Explicit non-goals

- No replacement of MapLibre with Leaflet.
- No automatic geocoding of activity addresses.
- No fabricated Jakarta polygons, Dapil, TPS, demographics, or election results.
- No paid tile provider selection or production SLA assumption in this change.
- No database migration, feature-flag activation, or deployment.
