// Exporta a GLB una zona del mundo con el código de map3d (cartesiancs/map3d), pero con los datos de
// OpenStreetMap pedidos a su API oficial en vez del CDN de map3d (que solo atiende a su web).
// Uso: node map3d-glb.mjs --repo <checkout de map3d> --lat <lat> --lng <lng> [--radio 300] [--sin-calles] [--terreno] [--salida zona.glb]
import path from "node:path";
import { pathToFileURL } from "node:url";
import fs from "node:fs";
import { chromium } from "playwright";

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i < 0 ? d : argv[i + 1]; };
const flag = (k) => argv.includes(`--${k}`);

const repo = path.resolve(opt("repo", ""));
const lat = Number(opt("lat")), lng = Number(opt("lng"));
const radio = Number(opt("radio", 300)); // metros del centro a cada borde
const salida = path.resolve(opt("salida", "zona.glb"));
if (!opt("repo") || !Number.isFinite(lat) || !Number.isFinite(lng)) {
  console.error("Faltan --repo, --lat o --lng");
  process.exit(2);
}
if (!(radio > 0 && radio <= 1000)) {
  console.error("--radio va de 1 a 1000 m: la API de OpenStreetMap no entrega zonas más grandes en una consulta");
  process.exit(2);
}

const dLat = radio / 111320;
const dLng = radio / (111320 * Math.cos((lat * Math.PI) / 180));
const bbox = { south: lat - dLat, north: lat + dLat, west: lng - dLng, east: lng + dLng };

// Reemplazo de src/api/osmSource.ts solo para exportArea.ts: las mismas tres funciones, contra la API de
// OpenStreetMap. osmSource.ts documenta que sus consultas equivalen a way["building"] y way["highway"].
const DATOS_OSM = `
// /map de la API 0.6 de OpenStreetMap: todas las vías con algún nodo en la caja, con todos sus nodos;
// es lo mismo que way[...](bbox) en Overpass. Una sola consulta sirve para edificios y calles.
let pedido;
function mapa(b) {
  pedido ??= fetch("https://api.openstreetmap.org/api/0.6/map.json?bbox=" + [b.west, b.south, b.east, b.north].join(","))
    .then(async (r) => {
      if (!r.ok) throw new Error("La API de OpenStreetMap respondió " + r.status + ": " + (await r.text()).slice(0, 200));
      const els = (await r.json()).elements;
      const nodos = new Map(els.filter((e) => e.type === "node").map((e) => [e.id, [e.lon, e.lat]]));
      return els.filter((e) => e.type === "way" && e.nodes.every((n) => nodos.has(n)))
        .map((e) => ({ type: "way", id: e.id, tags: e.tags || {}, parts: [[e.nodes.map((n) => nodos.get(n))]] }))
        .sort((a, c) => a.id - c.id);
    });
  return pedido;
}
// solo vías: exportArea saltea las relaciones (wayGeometry no les da geometría), como con los datos de map3d
export async function fetchBuildings(b) { return (await mapa(b)).filter((f) => f.tags.building); }
export async function fetchRoads(b) { return (await mapa(b)).filter((f) => f.tags.highway); }
export function wayGeometry(f) {
  if (f.type !== "way") return undefined;
  return f.parts[0][0].map(([lon, lat]) => ({ lat, lon }));
}
`;
const ID = "\0map3d-osm-api";
const reemplazo = {
  name: "map3d-osm-api",
  enforce: "pre",
  resolveId(fuente, importador) {
    if (importador?.split("?")[0].endsWith("/src/three/exportArea.ts") && /(^@|\/src)\/api\/osmSource(\.ts)?$/.test(fuente)) return ID;
  },
  load(id) { if (id === ID) return DATOS_OSM; },
};

process.chdir(repo); // el plugin de React resuelve Babel desde la carpeta actual
const vite = await import(pathToFileURL(path.join(repo, "node_modules/vite/dist/node/index.js")).href);
const servidor = await vite.createServer({
  root: repo,
  configFile: path.join(repo, "vite.config.ts"),
  plugins: [reemplazo],
  server: { port: 5179, strictPort: false, host: "127.0.0.1" },
  logLevel: "error",
});
await servidor.listen();
const origen = servidor.resolvedUrls.local[0].replace(/\/$/, "");

// En la nube la salida a internet pasa por HTTPS_PROXY. Va directo a Chromium: con la opción proxy de
// Playwright también viajaba localhost por el proxy.
const flagsChromium = process.env.HTTPS_PROXY ? [`--proxy-server=${process.env.HTTPS_PROXY}`, "--proxy-bypass-list=localhost;127.0.0.1"] : [];
// Chromium ya instalado en la nube (/opt/pw-browsers), aunque no sea la versión que espera este Playwright
function chromiumLocal() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const base = process.env.PLAYWRIGHT_BROWSERS_PATH || "/opt/pw-browsers";
  if (!fs.existsSync(base)) return undefined;
  for (const d of fs.readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse())
    for (const sub of ["chrome-linux64", "chrome-linux"]) {
      const exe = path.join(base, d, sub, "chrome");
      if (fs.existsSync(exe)) return exe;
    }
}
const navegador = await chromium.launch({ executablePath: chromiumLocal(), args: flagsChromium });
try {
  const pagina = await navegador.newPage({ acceptDownloads: true });
  // una página cualquiera del servidor, para importar módulos desde ese origen sin arrancar la app entera
  await pagina.goto(`${origen}/package.json`);
  const [descarga, datos] = await Promise.all([
    pagina.waitForEvent("download", { timeout: 600000 }),
    pagina.evaluate(async ({ bbox, opciones }) => {
      // la primera vez Vite optimiza dependencias y la importación puede fallar: se reintenta
      let m;
      for (let i = 0; !m; i++) {
        try { m = await import(`/src/three/exportArea.ts?i=${i}`); }
        catch (e) { if (i >= 4) throw e; await new Promise((r) => setTimeout(r, 3000)); }
      }
      return m.exportAreaGLB(bbox, opciones, "zona.glb");
    }, { bbox, opciones: { roads: !flag("sin-calles"), terrain: flag("terreno") } }),
  ]);
  await descarga.saveAs(salida);
  console.log(JSON.stringify({ salida, bbox, ...datos }));
} finally {
  await navegador.close();
  await servidor.close();
}
