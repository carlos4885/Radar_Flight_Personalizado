// Punto de entrada: une radar, lista, modales y felicitación, y refresca los datos.
import { config, estado, tieneUbicacion, limpiarEstelas } from './estado.js';
import { obtenerAviones } from './api.js';
import { iniciarRadar, avionEn, aPixel } from './radar.js';
import { prepararAviones, posicion } from './movimiento.js';
import { fmtAltitud, fmtVelocidad, fmtVelocidadSecundaria } from './formato.js';
import { iniciarLista, pintarLista, mostrarSeleccionado } from './lista.js';
import { iniciarModales, abrirAjustes, abrirUbicacion } from './modales.js';
import { iniciarCumple } from './cumple.js';
import { iniciarHangar } from './hangar.js';
import { obtenerPersonalizacion, obtenerElevacion } from './api.js';
import { iniciarAvisos, reiniciarAvisos } from './aviso.js';
import { guardarConfig } from './estado.js';

// OpenSky da 4.000 créditos/día y cada consulta cuesta 1: a 25 s son 3.456/día,
// así que aguanta encendido 24 h. Entre consultas los aviones se mueven solos (movimiento.js).
const REFRESCO_MS = 25000;
const MAX_ESTELA = 30;

const $ = id => document.getElementById(id);
const canvas = $('radarCanvas');
const tooltip = $('tooltip');

// ---------- CABECERA / PIE ----------
function pintarConfig() {
  $('cfgRadio').textContent = config.radio_km;
  $('cfgMin').textContent = config.vmin_kt;
  const origen = $('cfgOrigen');
  $('radarAviso').classList.toggle('visible', !tieneUbicacion());
  if (!tieneUbicacion()) { origen.textContent = 'SIN CONFIGURAR (toca aquí)'; return; }
  const c = (v, pos, neg) => Math.abs(v).toFixed(2) + '°' + (v >= 0 ? pos : neg);
  const coords = c(config.lat, 'N', 'S') + ' ' + c(config.lon, 'E', 'W');
  origen.textContent = config.nombre ? `${config.nombre.toUpperCase()} (${coords})` : coords;
}

function estadoMsg(texto, color) {
  const s = $('statusMsg');
  s.textContent = texto;
  s.style.color = color;
}


function reloj() {
  const n = new Date();
  $('clockDisplay').textContent =
    [n.getUTCHours(), n.getUTCMinutes(), n.getUTCSeconds()].map(v => String(v).padStart(2, '0')).join(':') + ' UTC';
}

// ---------- DATOS ----------
let peticionActual = 0;

async function refrescar() {
  if (!tieneUbicacion()) {
    estado.aviones = [];
    pintarLista('Configura la ubicación para empezar a ver aviones');
    estadoMsg('SIN UBICACIÓN', '#f0c040');
    return;
  }
  const id = ++peticionActual;
  estadoMsg('ACTUALIZANDO...', '#00e5ff88');
  try {
    const { aviones } = await obtenerAviones(config);
    if (id !== peticionActual) return;  // llegó tarde: la config cambió mientras tanto

    const vivos = new Set(aviones.map(a => a.icao24));
    for (const icao of Object.keys(estado.estelas)) if (!vivos.has(icao)) delete estado.estelas[icao];
    for (const a of aviones) {
      const t = (estado.estelas[a.icao24] ||= []);
      const ult = t[t.length - 1];
      if (!ult || ult.lat !== a.latitud || ult.lon !== a.longitud) t.push({ lat: a.latitud, lon: a.longitud });
      if (t.length > MAX_ESTELA) t.shift();
    }
    if (estado.seleccionado && !vivos.has(estado.seleccionado)) estado.seleccionado = null;

    estado.aviones = prepararAviones(aviones, estado.aviones);
    pintarLista();
    const hora = new Date().toLocaleTimeString('es-ES');
    estadoMsg(`OK · ${hora}`, '#44ff88');
  } catch (err) {
    if (id !== peticionActual) return;
    const espera = err.datos?.reintentar_en;
    if (espera !== undefined) {
      // Sin créditos: el backend no llama a OpenSky hasta entonces, así que seguir preguntando no gasta
      const vuelta = new Date(Date.now() + espera * 1000).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
      estadoMsg(`SIN CRÉDITOS · VUELVE A LAS ${vuelta}`, '#f0c040');
      return;
    }
    estadoMsg('ERROR: ' + err.message, '#ff4444aa');
    console.error(err);
  }
}

let intervalo = null;
function arrancarRefresco() {
  clearInterval(intervalo);
  refrescar();
  intervalo = setInterval(refrescar, REFRESCO_MS);
}

// No gastamos créditos de OpenSky si la pestaña no se ve
document.addEventListener('visibilitychange', () => {
  if (document.hidden) clearInterval(intervalo);
  else arrancarRefresco();
});

// ---------- SELECCIÓN ----------
function seleccionar(icao24) {
  estado.seleccionado = estado.seleccionado === icao24 ? null : icao24;
  pintarLista();
  mostrarSeleccionado();
}

function posRaton(e) {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

canvas.addEventListener('mousemove', e => {
  const { x, y } = posRaton(e);
  const a = avionEn(x, y);
  canvas.style.cursor = a ? 'pointer' : 'default';
  if (!a) { tooltip.style.display = 'none'; return; }
  $('tt-cs').textContent = a.callsign;
  $('tt-al').textContent = a.modelo ? `${a.aerolinea} · ${a.modelo}` : a.aerolinea;
  $('tt-sp').textContent = `⚡ ${fmtVelocidad(a)}  /  ${fmtVelocidadSecundaria(a)}`;
  $('tt-alt').textContent = `↑ ${fmtAltitud(a.altitud_m)}  ·  ${a.distancia_km} km`;
  tooltip.style.display = 'block';
  const pos = posicion(a);
  const p = aPixel(pos.lat, pos.lon);
  // Que no se salga por la derecha
  const izq = p.x + 16 + tooltip.offsetWidth > canvas.clientWidth ? p.x - 16 - tooltip.offsetWidth : p.x + 16;
  tooltip.style.left = izq + 'px';
  tooltip.style.top = (p.y - 10) + 'px';
});
canvas.addEventListener('mouseleave', () => { tooltip.style.display = 'none'; });
canvas.addEventListener('click', e => {
  const { x, y } = posRaton(e);
  const tactil = e.pointerType === 'touch' || matchMedia('(pointer: coarse)').matches;
  const a = avionEn(x, y, tactil ? 26 : 16);
  if (a) seleccionar(a.icao24);
});

// ---------- ARRANQUE ----------
iniciarLista(seleccionar);
// Altitud del terreno en casa: hace falta para el ángulo de «míralo en el cielo»
function asegurarElevacion() {
  if (!tieneUbicacion() || config.altitud_casa !== null) return;
  const { lat, lon } = config;
  obtenerElevacion(lat, lon)
    .then(m => { if (config.lat === lat && config.lon === lon) guardarConfig({ altitud_casa: m }); })
    .catch(err => console.warn('Sin elevación de casa (se usa 0 m):', err));
}

iniciarAvisos(icao => { if (estado.seleccionado !== icao) seleccionar(icao); });
iniciarModales(({ ubicacion }) => {
  if (ubicacion) { limpiarEstelas(); estado.seleccionado = null; reiniciarAvisos(); asegurarElevacion(); }
  pintarConfig();
  arrancarRefresco();
});

$('cfgRadio').addEventListener('click', () => abrirAjustes('radio'));
$('cfgMin').addEventListener('click', () => abrirAjustes('velocidad'));
$('cfgOrigen').addEventListener('click', abrirUbicacion);
$('btnConfigurarUbicacion').addEventListener('click', abrirUbicacion);
$('btnRefresh').addEventListener('click', arrancarRefresco);

pintarConfig();
asegurarElevacion();
iniciarRadar(canvas);
reloj(); setInterval(reloj, 1000);
arrancarRefresco();

// Personalización (título + felicitación). Si falla, se queda la versión genérica.
obtenerPersonalizacion().then(p => {
  $('titulo').textContent = `✈ ${p.titulo} ✈`;
  document.title = '✈ ' + p.titulo;
  iniciarCumple(p.felicitacion);
  iniciarHangar(p.hangar);
}).catch(err => console.warn('Sin personalización:', err));

// Primera vez sin ubicación: abrimos el modal (queda debajo de la felicitación)
if (!tieneUbicacion()) abrirUbicacion();
