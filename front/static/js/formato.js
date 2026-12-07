// Unidades, color por altitud y tamaño del icono según el modelo de avión.
import { config } from './estado.js';

// ---------- UNIDADES ----------
export function fmtAltitud(m) {
  if (config.unidad_altitud === 'ft') return `${Math.round(m * 3.28084).toLocaleString('es-ES')} ft`;
  return `${Math.round(m).toLocaleString('es-ES')} m`;
}

export function fmtVelocidad(a) {
  return config.unidad_velocidad === 'kt' ? `${a.velocidad_knots} kt` : `${a.velocidad_kmh} km/h`;
}

/** La otra unidad, para mostrarla como dato secundario. */
export function fmtVelocidadSecundaria(a) {
  return config.unidad_velocidad === 'kt' ? `${a.velocidad_kmh} km/h` : `${a.velocidad_knots} kt`;
}

export function fmtVertical(ms) {
  if (Math.abs(ms) < 1) return 'Nivelado';
  const v = config.unidad_altitud === 'ft' ? `${Math.abs(Math.round(ms * 196.85))} ft/min` : `${Math.abs(ms).toFixed(1)} m/s`;
  return `${ms > 0 ? '↗ Subiendo' : '↘ Bajando'} ${v}`;
}

// ---------- COLOR POR ALTITUD ----------
// Bajos (despegando/aterrizando) en naranja, medios en dorado, crucero en cian.
const ESCALA = [
  [0, [255, 150, 80]],
  [2500, [255, 220, 90]],
  [6000, [150, 255, 180]],
  [9500, [120, 240, 255]],
];

export function colorAltitud(m, alfa = 1) {
  const h = Math.max(0, m || 0);
  let i = 0;
  while (i < ESCALA.length - 2 && h > ESCALA[i + 1][0]) i++;
  const [h0, c0] = ESCALA[i], [h1, c1] = ESCALA[i + 1];
  const t = Math.min(1, Math.max(0, (h - h0) / (h1 - h0)));
  const c = c0.map((v, k) => Math.round(v + (c1[k] - v) * t));
  return `rgba(${c[0]},${c[1]},${c[2]},${alfa})`;
}

export const LEYENDA_ALTITUD = [0, 2500, 6000, 9500];

// ---------- TAMAÑO SEGÚN MODELO (código OACI de tipo) ----------
const GRANDES = /^(A3[3-5]\d|A3[45]K|A38\d|A34\d|B74\d|B77\w|B78\w|B76\d|IL96|A124|A225|MD11|DC10|C17|A400)$/;
const MEDIANOS_GRANDES = /^(B75\d|A30\d|A310)$/;
const PEQUENOS = /^(C1\d\d|C2\d\d|C25\w|C5\d\w?|C56X|C68A|C700|E55P|E50P|PC12|PC24|LJ\d\d|CL3\d|CL6\d|GL\w\w|GLF\d|F2TH|FA\d\w|BE\d\d|PA\d\d|P28\w|SR2\d|DA\d\d|TBM\d|H25B|PRM1|HDJT|EA50|SF50)$/;
const HELICOPTEROS = /^(EC\d\d|H1\d\d|H160|AS\d\d|A1[0-6]9|A139|AW\d+|B06|B407|B412|B429|S76|S92|R22|R44|R66|NH90|EH10|BK17|MI8)$/;

/** { escala, helicoptero } para dibujar el icono. */
export function formaAvion(tipo) {
  if (!tipo) return { escala: 1, helicoptero: false };
  if (HELICOPTEROS.test(tipo)) return { escala: 1, helicoptero: true };
  if (GRANDES.test(tipo)) return { escala: 1.45, helicoptero: false };
  if (MEDIANOS_GRANDES.test(tipo)) return { escala: 1.2, helicoptero: false };
  if (PEQUENOS.test(tipo)) return { escala: 0.75, helicoptero: false };
  return { escala: 1, helicoptero: false };
}
