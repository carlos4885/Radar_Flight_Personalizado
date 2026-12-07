// Llamadas de red: backend propio + geocoding de OpenStreetMap (Nominatim).

async function getJSON(url, opciones) {
  const resp = await fetch(url, opciones);
  const datos = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const err = new Error(datos.error || `HTTP ${resp.status}`);
    err.datos = datos;
    throw err;
  }
  return datos;
}

/** Devuelve { aviones, creditos }. Si no hay créditos, el error trae datos.reintentar_en (s). */
export async function obtenerAviones({ lat, lon, radio_km, vmin_kt }) {
  const q = new URLSearchParams({ lat, lon, radio: radio_km, vmin: vmin_kt });
  const datos = await getJSON('/api/aviones?' + q);
  return { aviones: datos.aviones || [], creditos: datos.creditos };
}

/** Altitud del terreno (m) en un punto, para calcular bien a qué altura mirar. */
export async function obtenerElevacion(lat, lon) {
  const q = new URLSearchParams({ latitude: lat, longitude: lon });
  const datos = await getJSON('https://api.open-meteo.com/v1/elevation?' + q);
  const m = datos.elevation?.[0];
  if (typeof m !== 'number') throw new Error('Sin dato de elevación');
  return m;
}

export const obtenerPersonalizacion = () => getJSON('/api/personalizacion');

// Detalles (modelo + ruta) cacheados en memoria: solo se piden al seleccionar un avión
const detalles = new Map();

export function obtenerDetalles(icao24, callsign) {
  const clave = icao24 + '|' + callsign;
  if (!detalles.has(clave)) {
    const q = new URLSearchParams({ callsign });
    const promesa = getJSON(`/api/avion/${encodeURIComponent(icao24)}?` + q)
      .catch(err => { detalles.delete(clave); throw err; });
    detalles.set(clave, promesa);
  }
  return detalles.get(clave);
}

// Nominatim: máx. 1 petición/segundo y sin autocompletar (política de uso de OSM),
// por eso solo se busca al pulsar BUSCAR / Enter.
export async function buscarLugar(texto) {
  const q = new URLSearchParams({ q: texto, format: 'jsonv2', limit: '5', 'accept-language': 'es' });
  const resultados = await getJSON('https://nominatim.openstreetmap.org/search?' + q);
  return resultados.map(r => ({
    nombre: r.display_name,
    corto: r.name || r.display_name.split(',')[0],
    lat: parseFloat(r.lat),
    lon: parseFloat(r.lon),
  }));
}
