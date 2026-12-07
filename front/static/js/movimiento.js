// Movimiento suave entre actualizaciones.
// Los datos llegan cada ~25 s; mientras tanto cada avión avanza según su
// velocidad y rumbo. Cuando llega la posición real, la diferencia se corrige
// poco a poco en vez de con un salto.

const KM_POR_GRADO = 111.0;
const MAX_EXTRAPOLACION_S = 60;   // si no llegan datos, no lo mandamos volando al infinito
const SUAVIZADO_MS = 2500;        // tiempo para absorber la corrección
const SALTO_MAX_KM = 8;           // diferencias mayores = dato raro: se coloca directamente
const EDAD_MAX_S = 45;            // posiciones más viejas no se mueven: estimarlas sería inventar

function extrapolar(a, ahora) {
  const seg = Math.min(Math.max((ahora - a._t0) / 1000, 0), MAX_EXTRAPOLACION_S);
  const km = (a.velocidad_ms || 0) * seg / 1000;
  const rumbo = (a.heading || 0) * Math.PI / 180;
  const cosLat = Math.max(Math.cos(a.latitud * Math.PI / 180), 0.01);
  return {
    lat: a.latitud + km * Math.cos(rumbo) / KM_POR_GRADO,
    lon: a.longitud + km * Math.sin(rumbo) / (KM_POR_GRADO * cosLat),
  };
}

/** Posición estimada del avión en este instante (lo que se dibuja). */
export function posicion(a, ahora = performance.now()) {
  if (a._t0 === undefined) return { lat: a.latitud, lon: a.longitud };
  const p = extrapolar(a, ahora);
  if (a._corr) {
    const f = 1 - (ahora - a._corr.t) / SUAVIZADO_MS;
    if (f > 0) {
      // ease-out: la mayor parte de la corrección se hace al principio
      const k = f * f;
      p.lat += a._corr.dlat * k;
      p.lon += a._corr.dlon * k;
    } else {
      a._corr = null;
    }
  }
  return p;
}

/**
 * Prepara la lista nueva para animarla: apunta cuándo era válida cada posición
 * y, si el avión ya se veía, guarda la diferencia entre donde se dibujaba y
 * donde dicen los datos nuevos para corregirla suavemente.
 */
export function prepararAviones(nuevos, anteriores, ahora = performance.now()) {
  const previos = new Map(anteriores.map(a => [a.icao24, a]));
  for (const a of nuevos) {
    a._corr = null;
    if ((a.edad_s || 0) > EDAD_MAX_S) continue;  // se dibuja quieto en su última posición
    a._t0 = ahora - (a.edad_s || 0) * 1000;
    const p = previos.get(a.icao24);
    if (!p) continue;
    const antes = posicion(p, ahora);
    const despues = extrapolar(a, ahora);
    const dlat = antes.lat - despues.lat;
    const dlon = antes.lon - despues.lon;
    const km = Math.hypot(dlat * KM_POR_GRADO, dlon * KM_POR_GRADO * Math.cos(a.latitud * Math.PI / 180));
    if (km < SALTO_MAX_KM) a._corr = { dlat, dlon, t: ahora };
  }
  return nuevos;
}
