// National projection — MUST match scripts/lib/projection.mjs (the terrain raster is built in this projection).
// Lambert conformal conic, standard parallels 30°N/42°N, central meridian 137°E; units ≈ km, y grows southward.
import { geoConicConformal, type GeoProjection } from 'd3-geo';

export function nationalProjection(): GeoProjection {
  return geoConicConformal().parallels([30, 42]).rotate([-137, 0]).center([0, 36]).scale(6371).translate([0, 0]);
}
