// «Míralo en el cielo»: hacia dónde mirar (rumbo) y a qué altura (elevación)
// para encontrar un avión desde casa. Con el móvil, la flecha puede usar la
// brújula del dispositivo y apuntar al avión de verdad.
import { config, estado } from './estado.js';
import { posicion } from './movimiento.js';

const R_TIERRA = 6371000;
const RAD = Math.PI / 180;
const PUNTOS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];
const NOMBRES = {
  N: 'el norte', S: 'el sur', E: 'el este', O: 'el oeste',
  NE: 'el noreste', NO: 'el noroeste', SE: 'el sureste', SO: 'el suroeste',
};

/** Rumbo (0-360, desde el norte), distancia en el suelo (m), elevación (grados) y distancia directa (m). */
export function verDesdeCasa(lat, lon, altitudAvion) {
  const f1 = config.lat * RAD, f2 = lat * RAD, dl = (lon - config.lon) * RAD;
  const y = Math.sin(dl) * Math.cos(f2);
  const x = Math.cos(f1) * Math.sin(f2) - Math.sin(f1) * Math.cos(f2) * Math.cos(dl);
  const rumbo = (Math.atan2(y, x) / RAD + 360) % 360;

  const a = Math.sin((f2 - f1) / 2) ** 2 + Math.cos(f1) * Math.cos(f2) * Math.sin(dl / 2) ** 2;
  const suelo = 2 * R_TIERRA * Math.asin(Math.min(1, Math.sqrt(a)));

  // Altura relativa, descontando la curvatura de la Tierra
  const dh = (altitudAvion || 0) - (config.altitud_casa || 0) - (suelo * suelo) / (2 * R_TIERRA);
  const elevacion = Math.atan2(dh, suelo) / RAD;
  return { rumbo, suelo, elevacion, directa: Math.hypot(suelo, dh) };
}

export const puntoCardinal = g => PUNTOS[Math.round(g / 22.5) % 16];

export function descripcion(v) {
  const p = puntoCardinal(v.rumbo);
  const hacia = NOMBRES[p] ? `hacia ${NOMBRES[p]}` : `al ${p}`;
  if (v.elevacion >= 75) return { titulo: '¡Justo encima de ti!', detalle: 'Mira hacia arriba' };
  if (v.elevacion < 0) return { titulo: `Mira ${hacia} (${Math.round(v.rumbo)}°)`, detalle: 'Por debajo del horizonte: no se ve desde casa' };
  let nota = '';
  if (v.elevacion < 5) nota = 'Pegado al horizonte, difícil de ver';
  else if (v.elevacion < 15) nota = 'Bajo, cerca del horizonte';
  else if (v.elevacion > 50) nota = 'Bien alto: mira casi hacia arriba';
  return {
    titulo: `Mira ${hacia} (${Math.round(v.rumbo)}°)`,
    detalle: `${Math.round(v.elevacion)}° sobre el horizonte${nota ? ' · ' + nota : ''}`,
  };
}

// ---------- BRÚJULA DEL MÓVIL ----------
let rumboMovil = null;   // hacia dónde apunta la parte de arriba del móvil (grados), o null
let escuchando = false;

function alOrientar(e) {
  let r = null;
  if (typeof e.webkitCompassHeading === 'number') r = e.webkitCompassHeading;  // iOS
  else if (e.absolute && typeof e.alpha === 'number') r = 360 - e.alpha;       // Android
  if (r === null) return;
  const giroPantalla = (screen.orientation && screen.orientation.angle) || 0;
  rumboMovil = (r + giroPantalla + 360) % 360;
}

export const hayBrujula = () => typeof window.DeviceOrientationEvent !== 'undefined' && matchMedia('(pointer: coarse)').matches;

export async function activarBrujula() {
  if (escuchando) { // segundo toque: desactivar
    window.removeEventListener('deviceorientationabsolute', alOrientar);
    window.removeEventListener('deviceorientation', alOrientar);
    escuchando = false; rumboMovil = null;
    return false;
  }
  if (typeof DeviceOrientationEvent.requestPermission === 'function') {
    const permiso = await DeviceOrientationEvent.requestPermission();  // iOS lo exige
    if (permiso !== 'granted') throw new Error('Permiso de brújula denegado');
  }
  window.addEventListener('deviceorientationabsolute', alOrientar);
  window.addEventListener('deviceorientation', alOrientar);
  escuchando = true;
  return true;
}

// ---------- WIDGET ----------
const SVG = 'http://www.w3.org/2000/svg';
function svg(tag, attrs, padre) {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (padre) padre.appendChild(e);
  return e;
}

function crearBrujula() {
  const s = svg('svg', { viewBox: '-50 -50 100 100', class: 'cielo-brujula', 'aria-hidden': 'true' });
  svg('circle', { r: 44, class: 'cielo-aro' }, s);
  const rosa = svg('g', {}, s);
  for (let i = 0; i < 360; i += 30) {
    svg('line', { x1: 0, y1: -44, x2: 0, y2: i % 90 ? -40 : -36, transform: `rotate(${i})`, class: 'cielo-marca' }, rosa);
  }
  [['N', 0], ['E', 90], ['S', 180], ['O', 270]].forEach(([t, g]) => {
    const txt = svg('text', { x: 0, y: -26, transform: `rotate(${g})`, class: t === 'N' ? 'cielo-n' : 'cielo-letra' }, rosa);
    txt.textContent = t;
  });
  const flecha = svg('g', {}, s);
  svg('path', { d: 'M0,-34 L7,-10 L0,-15 L-7,-10 Z', class: 'cielo-flecha' }, flecha);
  svg('line', { x1: 0, y1: -12, x2: 0, y2: 8, class: 'cielo-flecha-linea' }, flecha);
  svg('circle', { r: 3, class: 'cielo-centro' }, s);
  return { s, rosa, flecha };
}

function crearElevacion() {
  // Cuarto de círculo: horizonte (0°) a la derecha, vertical (90°) arriba
  const s = svg('svg', { viewBox: '-8 -92 100 100', class: 'cielo-elev', 'aria-hidden': 'true' });
  svg('path', { d: 'M0,0 L84,0 A84,84 0 0 0 0,-84 Z', class: 'cielo-cuadrante' }, s);
  [30, 60].forEach(g => svg('line', { x1: 0, y1: 0, x2: 84, y2: 0, transform: `rotate(${-g})`, class: 'cielo-marca' }, s));
  svg('line', { x1: -6, y1: 0, x2: 90, y2: 0, class: 'cielo-horizonte' }, s);
  const rayo = svg('line', { x1: 0, y1: 0, x2: 84, y2: 0, class: 'cielo-rayo' }, s);
  const avion = svg('circle', { cx: 84, cy: 0, r: 5, class: 'cielo-avion' }, s);
  return { s, rayo, avion };
}

/** Bloque para la ficha del avión. Se actualiza solo mientras esté en pantalla. */
export function crearCielo(icao24) {
  const caja = document.createElement('div');
  caja.className = 'cielo';
  const cab = document.createElement('div');
  cab.className = 'cielo-cab';
  cab.textContent = '◎ MÍRALO EN EL CIELO';
  const graficos = document.createElement('div');
  graficos.className = 'cielo-graficos';
  const brujula = crearBrujula(), elev = crearElevacion();
  graficos.append(brujula.s, elev.s);
  const titulo = document.createElement('div'); titulo.className = 'cielo-titulo';
  const detalle = document.createElement('div'); detalle.className = 'cielo-detalle';
  const pista = document.createElement('div'); pista.className = 'cielo-pista';
  caja.append(cab, graficos, titulo, detalle, pista);

  if (hayBrujula()) {
    const boton = document.createElement('button');
    boton.className = 'btn-linea cielo-boton';
    const rotulo = () => { boton.textContent = escuchando ? '✕ DEJAR DE USAR LA BRÚJULA' : '📱 APUNTAR CON EL MÓVIL'; };
    rotulo();
    boton.addEventListener('click', async e => {
      e.stopPropagation();  // que no deseleccione la tarjeta
      try { await activarBrujula(); } catch (err) { pista.textContent = err.message; }
      rotulo();
    });
    caja.appendChild(boton);
  }

  const actualizar = () => {
    if (!caja.isConnected) return false;
    const a = estado.aviones.find(x => x.icao24 === icao24);
    if (!a) return true;
    const p = posicion(a);
    const v = verDesdeCasa(p.lat, p.lon, a.altitud_m);
    const d = descripcion(v);
    titulo.textContent = d.titulo;
    detalle.textContent = d.detalle;

    if (rumboMovil !== null) {
      // La rosa gira con el móvil; la flecha marca hacia dónde girarse
      brujula.rosa.setAttribute('transform', `rotate(${-rumboMovil})`);
      const giro = ((v.rumbo - rumboMovil + 540) % 360) - 180;
      brujula.flecha.setAttribute('transform', `rotate(${giro})`);
      pista.textContent = Math.abs(giro) < 10
        ? '✓ ¡Estás mirando hacia él! Ahora sube la vista'
        : `Gira ${Math.round(Math.abs(giro))}° a la ${giro > 0 ? 'derecha' : 'izquierda'}`;
    } else {
      brujula.rosa.removeAttribute('transform');
      brujula.flecha.setAttribute('transform', `rotate(${v.rumbo})`);
      if (!pista.textContent.startsWith('Permiso')) pista.textContent = '';
    }
    const e = Math.max(0, Math.min(90, v.elevacion));
    elev.rayo.setAttribute('transform', `rotate(${-e})`);
    elev.avion.setAttribute('transform', `rotate(${-e})`);
    return true;
  };
  // Primera pintura en cuanto entre en el DOM, luego 4 veces por segundo
  setTimeout(actualizar, 0);
  const t = setInterval(() => { if (!actualizar()) clearInterval(t); }, 250);
  return caja;
}
