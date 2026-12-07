// Aviso de «pasando sobre tu casa»: cuando un avión entra a menos de
// config.umbral_aviso_km, sale un cartel (y un «ping» si está activado).
import { config, estado, tieneUbicacion } from './estado.js';
import { posicion } from './movimiento.js';
import { obtenerDetalles } from './api.js';
import { verDesdeCasa, puntoCardinal } from './cielo.js';
import { fmtAltitud } from './formato.js';

const DURACION_MS = 15000;
const MARGEN_SALIDA_KM = 1;   // tiene que alejarse un poco más para poder avisar de nuevo
const MAX_CARTELES = 3;

const contenedor = document.getElementById('avisos');
const dentro = new Set();      // aviones que ya están dentro del umbral (ya avisados)
let alTocar = () => {};

export function iniciarAvisos(callback) {
  alTocar = callback;
  setInterval(comprobar, 1000);
}

/** Al cambiar de ubicación, olvidamos a quién se avisó. */
export function reiniciarAvisos() {
  dentro.clear();
  contenedor.replaceChildren();
}

function comprobar() {
  const umbral = Number(config.umbral_aviso_km) || 0;
  if (!umbral || !tieneUbicacion()) return;
  const vivos = new Set();
  for (const a of estado.aviones) {
    vivos.add(a.icao24);
    const p = posicion(a);
    const v = verDesdeCasa(p.lat, p.lon, a.altitud_m);
    const km = v.suelo / 1000;
    if (km <= umbral && !dentro.has(a.icao24)) {
      dentro.add(a.icao24);
      avisar(a, v);
    } else if (km > umbral + MARGEN_SALIDA_KM) {
      dentro.delete(a.icao24);
    }
  }
  for (const icao of dentro) if (!vivos.has(icao)) dentro.delete(icao);
}

function avisar(a, v) {
  const cartel = document.createElement('div');
  cartel.className = 'aviso';
  cartel.setAttribute('role', 'status');
  const linea1 = document.createElement('div');
  linea1.className = 'aviso-titulo';
  linea1.textContent = `✈ ${a.callsign} pasa sobre ti`;
  const linea2 = document.createElement('div');
  linea2.className = 'aviso-ruta';
  linea2.textContent = a.modelo ? `${a.aerolinea} · ${a.modelo}` : a.aerolinea;
  const linea3 = document.createElement('div');
  linea3.className = 'aviso-detalle';
  linea3.textContent = `${fmtAltitud(a.altitud_m)} · mira al ${puntoCardinal(v.rumbo)}, ${Math.max(0, Math.round(v.elevacion))}° de altura`;
  cartel.append(linea1, linea2, linea3);
  cartel.addEventListener('click', () => { alTocar(a.icao24); quitar(cartel); });

  while (contenedor.children.length >= MAX_CARTELES) contenedor.firstChild.remove();
  contenedor.appendChild(cartel);
  setTimeout(() => quitar(cartel), DURACION_MS);
  if (config.sonido_aviso === 'si') ping();

  // La ruta tarda un poco: se añade cuando llega
  obtenerDetalles(a.icao24, a.callsign).then(det => {
    const r = det?.ruta;
    if (!r || !cartel.isConnected) return;
    const o = r.origen?.ciudad || r.origen?.iata, d = r.destino?.ciudad || r.destino?.iata;
    if (o || d) linea2.textContent = `${o || '?'} → ${d || '?'}` + (a.modelo ? ` · ${a.modelo}` : '');
  }).catch(() => {});
}

function quitar(cartel) {
  if (!cartel.isConnected) return;
  cartel.classList.add('saliendo');
  setTimeout(() => cartel.remove(), 400);
}

// «Ping» de radar generado al momento (sin archivos de audio)
let audio = null;
export function ping() {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
    const t = audio.currentTime;
    [[1320, 0], [990, 0.16]].forEach(([frecuencia, retraso]) => {
      const osc = audio.createOscillator(), vol = audio.createGain();
      osc.type = 'sine';
      osc.frequency.value = frecuencia;
      vol.gain.setValueAtTime(0.0001, t + retraso);
      vol.gain.exponentialRampToValueAtTime(0.25, t + retraso + 0.01);
      vol.gain.exponentialRampToValueAtTime(0.0001, t + retraso + 0.5);
      osc.connect(vol).connect(audio.destination);
      osc.start(t + retraso);
      osc.stop(t + retraso + 0.55);
    });
  } catch { /* sin audio disponible */ }
}
