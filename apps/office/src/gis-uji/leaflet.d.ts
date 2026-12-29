// Trial page only: Leaflet is used untyped (see main.ts). Avoids @types/leaflet pulling a different @types/geojson into the rest of the app.
declare module "leaflet"
