import {
  BASEMAP_PRESETS,
  NAIROBI_CENTER,
  NAIROBI_DEFAULT_ZOOM,
  resolveBasemapStyleUrl,
  type BasemapId,
} from "@workspace/geo"

import { FLY_MS, FOLLOW_MS, fleetLayers, type CameraMove, type FleetShapes } from "@/components/maps/fleet-map-model"

/** From the app to the map page. */
export const drawMessage = (draw: Partial<FleetShapes>) => JSON.stringify({ draw })
export const moveMessage = (move: CameraMove) => JSON.stringify({ move })

type PageMessage = { ready: true } | { drag: true } | { select: string | null }

/** From the map page to the app; null for anything else that posts a message. */
export function readPageMessage(data: unknown): PageMessage | null {
  try {
    const message: unknown = JSON.parse(String(data))
    if (typeof message !== "object" || message === null) return null
    return "ready" in message || "drag" in message || "select" in message ? (message as PageMessage) : null
  } catch {
    return null
  }
}

/** MapLibre GL JS page, for Expo Go and the web, where the native map isn't available. */
export function buildOpsMapHtml(opts: { dark: boolean; basemap: BasemapId; images: Record<string, string> }) {
  const { dark, basemap, images } = opts
  const { pitch, buildings } = BASEMAP_PRESETS[basemap]
  const cfg = JSON.stringify({
    center: NAIROBI_CENTER,
    zoom: NAIROBI_DEFAULT_ZOOM,
    pitch,
    buildings,
    buildingColor: dark ? "#4a4654" : "#c8c2b8",
    style: resolveBasemapStyleUrl(basemap, dark),
    images,
    layers: fleetLayers(basemap, dark),
    // Carto has no Noto Sans, so the fallback map needs its own layers.
    fallback: { style: resolveBasemapStyleUrl("clean", dark), layers: fleetLayers("clean", dark) },
    fly: FLY_MS,
    follow: FOLLOW_MS,
  })

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
  <link href="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css" rel="stylesheet" />
  <style>
    html, body, #map { margin: 0; width: 100%; height: 100%; overflow: hidden; background: ${dark ? "#11151F" : "#FAF9F7"}; }
  </style>
</head>
<body>
  <div id="map"></div>
  <script src="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js"></script>
  <script>
    (function () {
      if (!window.maplibregl) {
        document.body.innerHTML = '<p style="padding:24px 20px;font:15px system-ui;color:#777">The map didn\\'t load. Check your connection.</p>';
        return;
      }
      var cfg = ${cfg}, layers = cfg.layers, drawn = {}, ready = false;
      function tell(message) {
        var text = JSON.stringify(message);
        if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(text);
        else window.parent.postMessage(text, '*');
      }
      var map = new maplibregl.Map({
        container: 'map', style: cfg.style, center: cfg.center, zoom: cfg.zoom, pitch: cfg.pitch,
        attributionControl: { compact: true }, fadeDuration: 0
      });

      function install() {
        if (cfg.buildings && map.getSource('openmaptiles') && !map.getLayer('admobi-3d')) {
          map.addLayer({
            id: 'admobi-3d', source: 'openmaptiles', 'source-layer': 'building', type: 'fill-extrusion', minzoom: 13,
            paint: {
              'fill-extrusion-color': cfg.buildingColor,
              'fill-extrusion-height': ['coalesce', ['get', 'render_height'], ['get', 'height'], 12],
              'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], ['get', 'min_height'], 0],
              'fill-extrusion-opacity': 0.7
            }
          });
        }
        Object.keys(cfg.images).forEach(function (id) {
          map.loadImage(cfg.images[id]).then(function (image) {
            if (!map.hasImage(id)) map.addImage(id, image.data, { sdf: /-screen$/.test(id) });
          }, function () {}); // without its picture a vehicle still has its glow
        });
        layers.forEach(function (layer) {
          var source = 'fleet-' + layer.source;
          if (!map.getSource(source)) {
            map.addSource(source, { type: 'geojson', data: drawn[layer.source] || { type: 'FeatureCollection', features: [] } });
          }
          map.addLayer(Object.assign({}, layer, { id: 'fleet-' + layer.id, source: source }));
        });
        if (!ready) { ready = true; tell({ ready: true }); }
      }
      map.on('style.load', install);
      setTimeout(function () {
        if (ready || cfg.style === cfg.fallback.style) return;
        layers = cfg.fallback.layers;
        cfg.buildings = false;
        map.setStyle(cfg.fallback.style, { diff: false });
      }, 3500);

      // Any camera move cancels a drag that has just begun, so following waits while the map is held.
      var held = false;
      ['mousedown', 'touchstart'].forEach(function (type) { map.getCanvas().addEventListener(type, function () { held = true; }); });
      ['mouseup', 'touchend', 'touchcancel'].forEach(function (type) { window.addEventListener(type, function () { held = false; }); });
      map.on('dragstart', function () { tell({ drag: true }); });
      map.on('click', function (e) {
        var p = e.point;
        var hits = ready ? map.queryRenderedFeatures([[p.x - 18, p.y - 18], [p.x + 18, p.y + 18]], { layers: ['fleet-vehicle-screen'] }) : [];
        tell({ select: hits.length ? hits[0].properties.id : null });
      });

      window.addEventListener('message', function (event) {
        var message;
        try { message = JSON.parse(event.data); } catch (e) { return; }
        if (!message) return;
        if (message.draw) {
          Object.assign(drawn, message.draw);
          Object.keys(message.draw).forEach(function (id) {
            var source = map.getSource('fleet-' + id);
            if (source) source.setData(message.draw[id]);
          });
        }
        var move = message.move;
        if (!move) return;
        if (move.kind === 'fit') map.fitBounds([move.sw, move.ne], { padding: 32, duration: cfg.fly });
        else if (move.kind === 'follow') {
          if (!held) map.easeTo({ center: move.center, duration: cfg.follow, easing: function (x) { return x; } });
        }
        else map.flyTo({ center: move.center, zoom: Math.max(map.getZoom(), move.zoom), duration: cfg.fly });
      });
    })();
  </script>
</body>
</html>`
}
