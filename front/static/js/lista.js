// Lista lateral de contactos + ficha del avión seleccionado (modelo y ruta).
// Todo se construye con textContent para que ningún dato externo se interprete como HTML.
import { estado } from './estado.js';
import { obtenerDetalles } from './api.js';
import { crearCielo } from './cielo.js';
import { crearCaptura } from './hangar.js';
import { crearFoto } from './foto.js';
import { fmtAltitud, fmtVelocidad, fmtVelocidadSecundaria, fmtVertical, colorAltitud } from './formato.js';

const lista = document.getElementById('planeList');
let alSeleccionar = () => {};

export function iniciarLista(callback) { alSeleccionar = callback; }

function el(tag, clase, texto) {
  const e = document.createElement(tag);
  if (clase) e.className = clase;
  if (texto !== undefined) e.textContent = texto;
  return e;
}

function fila(...hijos) {
  const f = el('div', 'plane-row');
  hijos.forEach(h => f.appendChild(h));
  return f;
}

function dato(etiqueta, valor) {
  const d = el('div', 'dato');
  d.append(el('span', '', etiqueta), el('span', '', valor));
  return d;
}

function aeropuerto(a) {
  const c = el('div', 'apt');
  c.append(el('b', '', a?.iata || a?.icao || '???'), el('small', '', a?.ciudad || a?.nombre || '—'));
  c.title = a ? [a.nombre, a.pais].filter(Boolean).join(' · ') : 'Ruta desconocida';
  return c;
}

const RUMBOS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
const rumbo = g => `${Math.round(g)}° ${RUMBOS[Math.round(g / 45) % 8]}`;


function rellenarFicha(ficha, avion, det) {
  ficha.replaceChildren();
  const r = det?.ruta, m = det?.modelo;

  if (r && (r.origen || r.destino)) {
    const ruta = el('div', 'ruta');
    ruta.append(aeropuerto(r.origen), el('span', 'flecha', '✈'), aeropuerto(r.destino));
    ficha.appendChild(ruta);
  }
  if (m) {
    const nombre = [m.fabricante, m.modelo].filter(Boolean).join(' ') || m.codigo_tipo;
    if (nombre) ficha.appendChild(dato('Avión', nombre));
    if (m.matricula) ficha.appendChild(dato('Matrícula', m.matricula));
    if (m.operador) ficha.appendChild(dato('Operador', m.operador));
  }
  if (r?.aerolinea) ficha.appendChild(dato('Aerolínea', r.aerolinea));
  if (avion.pais) ficha.appendChild(dato('Registro', avion.pais));
  ficha.appendChild(dato('Rumbo', rumbo(avion.heading)));
  ficha.appendChild(dato('Vertical', fmtVertical(avion.vertical_ms)));
  if (!r && !m) ficha.appendChild(el('div', 'cargando', 'Sin datos de modelo/ruta para este vuelo'));
  const nombreModelo = m ? [m.fabricante, m.modelo].filter(Boolean).join(' ') : '';
  if (m?.foto) {
    ficha.appendChild(crearFoto(m.foto, m.foto_credito));
  } else if (det?.foto_especie) {
    const fe = det.foto_especie;
    ficha.appendChild(crearFoto(fe.url, fe.credito, { deOtro: fe.matricula || '—', nombreModelo }));
  }
}

function crearFicha(avion) {
  const ficha = el('div', 'ficha');
  // Tocar dentro de la ficha (botones, foto...) no debe deseleccionar el avión
  ficha.addEventListener('click', e => e.stopPropagation());
  const info = el('div');
  info.appendChild(el('div', 'cargando', 'Consultando modelo y ruta...'));
  const captura = crearCaptura(avion);
  ficha.append(...[captura, crearCielo(avion.icao24), info].filter(Boolean));
  obtenerDetalles(avion.icao24, avion.callsign)
    .then(det => { if (info.isConnected) rellenarFicha(info, avion, det); })
    .catch(() => { if (info.isConnected) rellenarFicha(info, avion, null); });
  return ficha;
}

export function pintarLista(mensajeVacio) {
  const scroll = lista.scrollTop;
  lista.replaceChildren();
  document.getElementById('countDisplay').textContent = estado.aviones.length;

  if (!estado.aviones.length) {
    lista.appendChild(el('div', 'vacio', mensajeVacio || 'Sin contactos activos'));
    return;
  }

  for (const a of estado.aviones) {
    const card = el('div', 'plane-card' + (a.icao24 === estado.seleccionado ? ' active' : ''));
    card.dataset.icao = a.icao24;
    const punto = el('div', 'dot');
    punto.style.background = colorAltitud(a.altitud_m);
    card.append(
      punto,
      el('div', 'plane-callsign', a.callsign),
      el('div', 'plane-airline', a.modelo ? `${a.aerolinea} · ${a.modelo}` : a.aerolinea),
      fila(el('span', 'plane-speed', `⚡ ${fmtVelocidad(a)}`), el('span', 'plane-dist', `${a.distancia_km} km`)),
      fila(el('span', 'plane-alt', `↑ ${fmtAltitud(a.altitud_m)}`), el('span', 'plane-alt', fmtVelocidadSecundaria(a))),
    );
    if (a.icao24 === estado.seleccionado) card.appendChild(crearFicha(a));
    card.addEventListener('click', () => alSeleccionar(a.icao24));
    lista.appendChild(card);
  }
  lista.scrollTop = scroll;
}

export function mostrarSeleccionado() {
  const card = lista.querySelector('.plane-card.active');
  card?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
