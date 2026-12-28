# GIS V3 — national administrative and electoral analysis foundation

## Geographic scope
The GIS hierarchy is national: Indonesia, province, regency/city, district, village/kelurahan, RW, and RT. Electoral districts (Dapil) are a separate versioned geography keyed by election year, election type, and legislative level. TPS is the official polling-station observation unit and must be spatially joined to an administrative area using verified evidence.

## Analytical rules
- Official election observations retain election year, election type, TPS identity, and source URL.
- Aggregation excludes unverified TPS-to-boundary joins.
- Dapil aggregation accepts only a verified Dapil edition matching year, election type, and Dapil level.
- RT is not a source unit for official vote counts. The analysis API deliberately returns `not_estimable` for RT rather than distributing TPS votes to RT.
- Population, turnout, registered voters, valid votes, candidate votes, party votes, and operational canvassing are distinct measures and must not be conflated.
- Operational layers (PORA, agenda, canvassing) are not evidence of electoral support or vote intention.

## Current implementation status
This branch adds typed national layer metadata and pure TypeScript aggregation primitives with unit tests. It does not yet import official national boundaries, population, TPS, results, or Dapil geometries; it does not activate map overlays; it does not deploy to staging or production. A layer remains unavailable until its source, licence, edition, provenance, geometry integrity, and administrative crosswalk are verified.
