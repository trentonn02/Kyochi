// National projection shared by the build scripts and the app (src/geo/projection.ts must match).
// Lambert conformal conic, standard parallels 30°N / 42°N, central meridian 137°E.
// Output units ≈ kilometres (scale = Earth radius in km), y grows southward (d3 screen convention).
import { geoConicConformal } from 'd3-geo';

export const NATIONAL_PROJ = { parallels: [30, 42], rotate: [-137, 0], center: [0, 36], scale: 6371 };

export function nationalProjection() {
  return geoConicConformal()
    .parallels(NATIONAL_PROJ.parallels)
    .rotate(NATIONAL_PROJ.rotate)
    .center(NATIONAL_PROJ.center)
    .scale(NATIONAL_PROJ.scale)
    .translate([0, 0]);
}
