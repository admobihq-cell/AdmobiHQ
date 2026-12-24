import {
  MAP_FONT,
  SAMPLE_PLAYS,
  SAMPLE_ROUTES,
  areaLabels,
  areaShapes,
  mapBounds,
  mapColors,
  mapStyleUrl,
  type CoverageMapProps,
} from "@/components/maps/map-data"

/** Tells an open map page which layers to show, without reloading it. */
export const layersMessage = (layers: CoverageMapProps["layers"]) => JSON.stringify(layers)

/** MapLibre GL JS page, for Expo Go and the web, where the native map isn't available. */
export function buildMapHtml({ running, layers, dark }: CoverageMapProps): string {
  const { sw, ne } = mapBounds(running)
  const cfg = JSON.stringify({
    style: mapStyleUrl(dark),
    font: MAP_FONT,
    colors: mapColors(dark),
    bounds: [sw, ne],
    areas: areaShapes(running),
    labels: areaLabels(running),
    routes: SAMPLE_ROUTES,
    plays: SAMPLE_PLAYS,
    layers,
  })
  const ground = dark ? "#1b1a17" : "#efece4"

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
  <link href="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css" rel="stylesheet" />
  <style>
    html, body, #map { margin: 0; width: 100%; height: 100%; overflow: hidden; background: ${ground}; }
    .maplibregl-ctrl-bottom-right { bottom: 20px; }
  </style>
</head>
<body>
  <div id="map"></div>
  <script src="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js"></script>
  <script>
    (function () {
      if (!window.maplibregl) {
        document.body.innerHTML = '<p style="padding:120px 20px;font:15px system-ui;color:#777">The map didn\\'t load. Check your connection.</p>';
        return;
      }
      var cfg = ${cfg}, shown = cfg.layers, c = cfg.colors;
      var groups = { coverage: ['area-fill', 'area-line', 'other-line', 'area-name'], routes: ['routes'], plays: ['plays'] };
      var map = new maplibregl.Map({
        container: 'map', style: cfg.style, bounds: cfg.bounds,
        fitBoundsOptions: { padding: { top: 120, bottom: 60, left: 32, right: 32 }, maxZoom: 13 },
        attributionControl: { compact: true }
      });
      function apply() {
        Object.keys(groups).forEach(function (key) {
          groups[key].forEach(function (id) {
            if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', shown[key] ? 'visible' : 'none');
          });
        });
      }
      map.on('load', function () {
        ['areas', 'labels', 'routes', 'plays'].forEach(function (id) { map.addSource(id, { type: 'geojson', data: cfg[id] }); });
        map.addLayer({ id: 'area-fill', type: 'fill', source: 'areas', filter: ['==', ['get', 'on'], true], paint: { 'fill-color': c.area, 'fill-opacity': 0.22 } });
        map.addLayer({ id: 'area-line', type: 'line', source: 'areas', filter: ['==', ['get', 'on'], true], paint: { 'line-color': c.area, 'line-width': 2 } });
        map.addLayer({ id: 'other-line', type: 'line', source: 'areas', filter: ['==', ['get', 'on'], false], paint: { 'line-color': c.other, 'line-width': 1.5, 'line-dasharray': [3, 3] } });
        map.addLayer({ id: 'routes', type: 'line', source: 'routes', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.route, 'line-width': 4 } });
        map.addLayer({ id: 'plays', type: 'circle', source: 'plays', paint: { 'circle-radius': 6, 'circle-color': c.route, 'circle-stroke-color': c.halo, 'circle-stroke-width': 2 } });
        map.addLayer({ id: 'area-name', type: 'symbol', source: 'labels', layout: { 'text-field': ['get', 'name'], 'text-font': cfg.font, 'text-size': 14, 'text-allow-overlap': true }, paint: { 'text-color': ['case', ['get', 'on'], c.areaText, c.other], 'text-halo-color': c.halo, 'text-halo-width': 1.5 } });
        apply();
      });
      window.addEventListener('message', function (event) {
        try { var next = JSON.parse(event.data); if (next && 'coverage' in next) { shown = next; apply(); } } catch (e) {}
      });
      setTimeout(function () { map.resize(); }, 300);
    })();
  </script>
</body>
</html>`
}
