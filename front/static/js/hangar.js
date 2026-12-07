// Hangar: avistar aviones (botón en la ficha), colección por modelos e insignias.
// Los datos viven en el servidor.
import { posicion } from './movimiento.js';
import { verDesdeCasa } from './cielo.js';
import { crearFoto } from './foto.js';

const RAREZA = {
  comun: 'Habitual', poco_comun: 'Poco habitual', rara: 'Rara', legendaria: 'Joya',
};

const $ = id => document.getElementById(id);
let activa = false;
let capturados = new Set();   // icao24 ya capturados

function el(tag, clase, texto) {
  const e = document.createElement(tag);
  if (clase) e.className = clase;
  if (texto !== undefined) e.textContent = texto;
  return e;
}

const numero = n => n ? '#' + String(n).padStart(3, '0') : '★';
const fecha = s => new Date(s * 1000).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' });

async function pdx(url, opciones = {}) {
  const resp = await fetch(url, { ...opciones, headers: { 'Content-Type': 'application/json' } });
  const datos = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(datos.error || `HTTP ${resp.status}`);
  return datos;
}

// ---------- AVISTAR (botón en la ficha) ----------
// Distancia a casa en el momento de capturar (se guarda; la usa el logro «Rozando el tejado»)
function distanciaAhora(a) {
  const p = posicion(a);
  return verDesdeCasa(p.lat, p.lon, a.altitud_m).suelo / 1000;
}

/** Elemento para la ficha del avión, o null si el hangar no está activado. */
export function crearCaptura(a) {
  if (!activa) return null;
  const caja = el('div', 'pdx-captura');
  const pintar = () => {
    caja.replaceChildren();
    if (capturados.has(a.icao24)) {
      caja.appendChild(el('div', 'pdx-ya', '✓ YA ESTÁ EN TU HANGAR'));
      return;
    }
    const boton = el('button', 'pdx-boton', '📷 AVISTAR');
    boton.addEventListener('click', () => capturar(a, boton, pintar));
    caja.appendChild(boton);
  };
  pintar();
  return caja;
}

async function capturar(a, boton, repintar) {
  boton.disabled = true;
  boton.textContent = '📷 AVISTANDO…';
  try {
    const r = await pdx('/api/hangar/avistar', {
      method: 'POST',
      body: JSON.stringify({
        icao24: a.icao24,
        callsign: a.callsign,
        distancia_km: distanciaAhora(a),
        altitud_m: a.altitud_m,
        hora_local: new Date().getHours(),
      }),
    });
    capturados.add(a.icao24);
    mostrarResultado(r);
    repintar();
  } catch (err) {
    boton.disabled = false;
    boton.textContent = '📷 AVISTAR';
    const nota = el('div', 'pdx-nota pdx-error', err.message);
    boton.parentElement?.querySelector('.pdx-error')?.remove();
    boton.after(nota);
  }
}

function mostrarResultado(r) {
  const ov = $('pdxResultado');
  const e = r.especie;
  const caja = el('div', `pdx-res-caja rareza-${e.rareza}`);
  const titulo = { nueva_especie: '¡NUEVO MODELO!', nueva_captura: '¡AVISTADO!', repetido: 'YA LO TENÍAS' }[r.resultado];
  caja.append(
    el('div', 'pdx-res-titulo', titulo),
    el('div', 'pdx-res-avion', '✈'),
    el('div', 'pdx-res-numero', numero(e.numero)),
    el('div', 'pdx-res-nombre', e.nombre),
    el('div', `pdx-rareza rareza-${e.rareza}`, RAREZA[e.rareza] + (e.especial ? ' · fuera de catálogo' : '')),
  );
  if (r.resultado === 'nueva_captura') caja.appendChild(el('div', 'pdx-res-extra', `Ya has avistado ${r.capturas_especie} de este modelo`));
  if (r.resultado === 'repetido') caja.appendChild(el('div', 'pdx-res-extra', `Este avión ya lo avistaste el ${fecha(r.capturado_el)}`));
  for (const l of r.logros_nuevos || []) {
    const lg = el('div', 'pdx-res-logro');
    lg.append(el('b', '', `🏆 ${l.nombre}`), el('span', '', l.descripcion));
    caja.appendChild(lg);
  }
  caja.appendChild(el('div', 'bd-cerrar', 'TOCA PARA CONTINUAR'));
  ov.replaceChildren(caja);
  ov.classList.add('visible');
}

// ---------- PANTALLA DEL HANGAR ----------
let resumen = null;

async function abrirHangar() {
  const ov = $('pdxPantalla');
  ov.classList.add('visible');
  $('pdxContenido').replaceChildren(el('div', 'pdx-cargando', 'Cargando…'));
  try {
    resumen = await pdx('/api/hangar');
    capturados = new Set(resumen.icao24_capturados);
    pintarHangar('modelos');
  } catch (err) {
    $('pdxContenido').replaceChildren(el('div', 'pdx-cargando', 'Error: ' + err.message));
  }
}

function tarjeta(f) {
  const t = el('button', `pdx-carta rareza-${f.rareza}` + (f.capturas ? '' : ' oculta'));
  t.append(el('div', 'pdx-num', numero(f.numero)));
  const img = el('div', 'pdx-img');
  if (f.capturas && f.foto) {
    const i = el('img'); i.src = f.foto; i.alt = ''; i.loading = 'lazy';
    i.onerror = () => { i.remove(); img.textContent = '✈'; };
    img.appendChild(i);
  } else {
    img.textContent = '✈';
  }
  t.append(img);
  const cr = f.capturas && f.foto ? f.foto_credito : null;
  if (cr && (cr.autor || cr.fuente)) t.appendChild(el('div', 'pdx-credito', '📷 ' + (cr.autor || cr.fuente)));
  t.appendChild(el('div', 'pdx-nombre', f.capturas ? f.nombre : '???'));
  if (f.capturas > 1) t.appendChild(el('div', 'pdx-cuenta', '×' + f.capturas));
  t.addEventListener('click', () => f.capturas ? abrirEspecie(f.tipo) : pista(f));
  return t;
}

function pista(f) {
  const c = $('pdxContenido');
  c.querySelector('.pdx-pista')?.remove();
  const p = el('div', 'pdx-pista', `${numero(f.numero)} · Aún no lo has avistado. Rareza: ${RAREZA[f.rareza]}.`);
  c.prepend(p);
  setTimeout(() => p.remove(), 3000);
}

function pintarHangar(pestana) {
  const r = resumen, tot = r.totales;
  $('pdxProgreso').textContent = `${tot.especies} / ${tot.catalogo}`;
  $('pdxBarra').style.width = `${(tot.especies / tot.catalogo) * 100}%`;
  $('pdxStats').textContent = `${tot.capturas} avistamientos · ${tot.aerolineas} aerolíneas · ${tot.especiales} fuera de catálogo`;
  document.querySelectorAll('.pdx-tab').forEach(b => b.classList.toggle('activo', b.dataset.tab === pestana));

  const c = $('pdxContenido');
  c.replaceChildren();
  if (pestana === 'modelos') {
    const rejilla = el('div', 'pdx-rejilla');
    r.catalogo.forEach(f => rejilla.appendChild(tarjeta(f)));
    c.appendChild(rejilla);
    if (r.especiales.length) {
      c.appendChild(el('div', 'pdx-seccion', '★ FUERA DE CATÁLOGO'));
      const esp = el('div', 'pdx-rejilla');
      r.especiales.forEach(f => esp.appendChild(tarjeta(f)));
      c.appendChild(esp);
    }
  } else {
    const lista = el('div', 'pdx-logros');
    for (const l of r.logros) {
      const fila = el('div', 'pdx-logro' + (l.conseguido ? ' conseguido' : ''));
      fila.append(el('div', 'pdx-logro-icono', l.conseguido ? '🏆' : '🔒'));
      const txt = el('div');
      txt.append(el('b', '', l.nombre), el('div', '', l.descripcion));
      fila.appendChild(txt);
      lista.appendChild(fila);
    }
    c.appendChild(lista);
  }
}

async function abrirEspecie(tipo) {
  const c = $('pdxContenido');
  c.replaceChildren(el('div', 'pdx-cargando', 'Cargando…'));
  try {
    const e = await pdx('/api/hangar/modelo/' + encodeURIComponent(tipo));
    c.replaceChildren();
    const volver = el('button', 'btn-linea pdx-volver', '← VOLVER');
    volver.addEventListener('click', () => pintarHangar('modelos'));
    const cab = el('div', `pdx-especie rareza-${e.rareza}`);
    const propia = e.capturas.find(x => x.foto);
    if (propia) {
      cab.appendChild(crearFoto(propia.foto, propia.foto_credito, { clase: 'pdx-especie-foto' }));
    } else if (e.foto_especie) {
      cab.appendChild(crearFoto(e.foto_especie.url, e.foto_especie.credito,
        { deOtro: e.foto_especie.matricula || '—', nombreModelo: e.nombre, clase: 'pdx-especie-foto' }));
    }
    cab.append(
      el('div', 'pdx-res-numero', numero(e.numero)),
      el('div', 'pdx-res-nombre', e.nombre),
      el('div', `pdx-rareza rareza-${e.rareza}`, `${RAREZA[e.rareza]} · ${e.tipo}`),
      el('div', 'pdx-res-extra', `${e.capturas.length} avistado${e.capturas.length === 1 ? '' : 's'} · el primero el ${fecha(e.capturas[e.capturas.length - 1].momento)}`),
    );
    const lista = el('div', 'pdx-capturas');
    for (const x of e.capturas) {
      const fila = el('div', 'pdx-cap');
      const ruta = x.origen || x.destino ? `${x.origen || '?'} → ${x.destino || '?'}` : '';
      fila.append(
        el('div', 'pdx-cap-l1', [x.matricula, x.aerolinea].filter(Boolean).join(' · ') || x.icao24),
        el('div', 'pdx-cap-l2', [x.callsign, ruta].filter(Boolean).join(' · ')),
        el('div', 'pdx-cap-l3', `${fecha(x.momento)} · a ${x.distancia_km} km · ${Math.round(x.altitud_m)} m`),
      );
      lista.appendChild(fila);
    }
    c.append(volver, cab, lista);
  } catch (err) {
    c.replaceChildren(el('div', 'pdx-cargando', 'Error: ' + err.message));
  }
}

// ---------- ARRANQUE ----------
/** activada: true si personalizacion.json tiene "hangar": true. */
export function iniciarHangar(activada) {
  if (!activada) return;
  activa = true;
  const boton = $('btnHangar');
  boton.hidden = false;
  boton.addEventListener('click', abrirHangar);
  $('pdxCerrar').addEventListener('click', () => $('pdxPantalla').classList.remove('visible'));
  document.querySelectorAll('.pdx-tab').forEach(b => b.addEventListener('click', () => resumen && pintarHangar(b.dataset.tab)));
  $('pdxResultado').addEventListener('click', () => $('pdxResultado').classList.remove('visible'));
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    $('pdxResultado').classList.remove('visible');
    $('pdxPantalla').classList.remove('visible');
  });
  // Saber qué aviones están ya capturados
  pdx('/api/hangar').then(r => { capturados = new Set(r.icao24_capturados); }).catch(() => {});
}
