// Modales de ajustes (radio / velocidad) y de ubicación (ciudad, coordenadas o GPS).
import { config, guardarConfig, tieneUbicacion } from './estado.js';
import { buscarLugar } from './api.js';
import { ping } from './aviso.js';

const $ = id => document.getElementById(id);
let alCambiar = () => {};

function abrir(modal) { modal.classList.add('visible'); }
function cerrar(modal) { modal.classList.remove('visible'); }

function mensaje(elMsg, texto, tipo = 'error') {
  elMsg.textContent = texto;
  elMsg.className = 'msg ' + tipo;
}

// ---------- AJUSTES ----------
const ajustes = $('ajustesModal');

const unidadesElegidas = {};

function pintarSelectores() {
  ajustes.querySelectorAll('.selector').forEach(sel => {
    sel.querySelectorAll('button').forEach(b =>
      b.classList.toggle('activo', b.dataset.valor === unidadesElegidas[sel.dataset.campo]));
  });
}

export function abrirAjustes(enfocar = 'radio') {
  $('modalRadio').value = config.radio_km;
  $('modalVelocidad').value = config.vmin_kt;
  unidadesElegidas.unidad_altitud = config.unidad_altitud;
  unidadesElegidas.unidad_velocidad = config.unidad_velocidad;
  unidadesElegidas.sonido_aviso = config.sonido_aviso;
  $('modalUmbral').value = config.umbral_aviso_km;
  pintarSelectores();
  mensaje($('ajustesMsg'), '');
  abrir(ajustes);
  (enfocar === 'radio' ? $('modalRadio') : $('modalVelocidad')).focus();
}

function guardarAjustes() {
  const radio = Number($('modalRadio').value);
  const vmin = Number($('modalVelocidad').value);
  if (!(radio >= 1 && radio <= 200)) return mensaje($('ajustesMsg'), 'El radio debe estar entre 1 y 200 km');
  if ($('modalVelocidad').value === '' || !(vmin >= 0 && vmin <= 600))
    return mensaje($('ajustesMsg'), 'La velocidad debe estar entre 0 y 600 nudos');
  const umbral = Number($('modalUmbral').value);
  if ($('modalUmbral').value === '' || !(umbral >= 0 && umbral <= 20))
    return mensaje($('ajustesMsg'), 'El aviso debe estar entre 0 y 20 km');
  guardarConfig({ radio_km: radio, vmin_kt: vmin, umbral_aviso_km: umbral, ...unidadesElegidas });
  cerrar(ajustes);
  alCambiar({ ubicacion: false });
}

// ---------- UBICACIÓN ----------
const ubicacion = $('ubicacionModal');
const msgUbic = $('ubicacionMsg');
const resultados = $('resultadosCiudad');
let nombreElegido = '';

export function abrirUbicacion() {
  $('modalLat').value = tieneUbicacion() ? config.lat : '';
  $('modalLon').value = tieneUbicacion() ? config.lon : '';
  $('buscarCiudad').value = '';
  resultados.replaceChildren();
  nombreElegido = config.nombre || '';
  mensaje(msgUbic, '');
  abrir(ubicacion);
}

function ponerCoords(lat, lon, nombre) {
  $('modalLat').value = lat.toFixed(6);
  $('modalLon').value = lon.toFixed(6);
  nombreElegido = nombre;
}

let ultimaBusqueda = 0;
async function buscar() {
  const texto = $('buscarCiudad').value.trim();
  if (texto.length < 2) return;
  if (Date.now() - ultimaBusqueda < 1100) return;  // política de Nominatim: 1 req/s
  ultimaBusqueda = Date.now();
  mensaje(msgUbic, 'Buscando...', 'info');
  resultados.replaceChildren();
  try {
    const lugares = await buscarLugar(texto);
    if (!lugares.length) return mensaje(msgUbic, 'No se encontró ningún lugar');
    mensaje(msgUbic, 'Elige un resultado:', 'info');
    for (const l of lugares) {
      const li = document.createElement('li');
      li.textContent = l.nombre;
      li.addEventListener('click', () => {
        resultados.querySelectorAll('li').forEach(x => x.classList.remove('elegido'));
        li.classList.add('elegido');
        ponerCoords(l.lat, l.lon, l.corto);
        mensaje(msgUbic, `✓ ${l.corto} — pulsa GUARDAR`, 'info');
      });
      resultados.appendChild(li);
    }
  } catch (err) {
    mensaje(msgUbic, 'Error buscando: ' + err.message);
  }
}

function miUbicacion() {
  if (!window.isSecureContext) {
    return mensaje(msgUbic, 'El navegador solo da la ubicación en HTTPS. Usa la búsqueda o las coordenadas.');
  }
  if (!navigator.geolocation) return mensaje(msgUbic, 'Este navegador no permite geolocalización');
  mensaje(msgUbic, 'Obteniendo ubicación...', 'info');
  navigator.geolocation.getCurrentPosition(
    pos => {
      ponerCoords(pos.coords.latitude, pos.coords.longitude, 'Mi ubicación');
      mensaje(msgUbic, '✓ Ubicación obtenida — pulsa GUARDAR', 'info');
    },
    err => mensaje(msgUbic, 'No se pudo obtener: ' + err.message),
    { enableHighAccuracy: true, timeout: 15000 },
  );
}

function guardarUbicacion() {
  const latTxt = $('modalLat').value, lonTxt = $('modalLon').value;
  const lat = Number(latTxt), lon = Number(lonTxt);
  if (latTxt === '' || lonTxt === '' || isNaN(lat) || isNaN(lon))
    return mensaje(msgUbic, 'Busca un lugar o introduce latitud y longitud');
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180)
    return mensaje(msgUbic, 'Latitud entre -90 y 90, longitud entre -180 y 180');
  if (lat === 0 && lon === 0) return mensaje(msgUbic, '0,0 está en mitad del océano 🙂');
  // nombreElegido se vacía si se editan las coordenadas a mano
  guardarConfig({ lat, lon, nombre: nombreElegido, altitud_casa: null });
  cerrar(ubicacion);
  alCambiar({ ubicacion: true });
}

export function iniciarModales(callback) {
  alCambiar = callback;
  $('btnGuardarAjustes').addEventListener('click', guardarAjustes);
  ajustes.querySelectorAll('.selector button').forEach(b => b.addEventListener('click', () => {
    unidadesElegidas[b.parentElement.dataset.campo] = b.dataset.valor;
    pintarSelectores();
    if (b.parentElement.dataset.campo === 'sonido_aviso' && b.dataset.valor === 'si') ping();  // para oírlo
  }));
  $('btnGuardarUbicacion').addEventListener('click', guardarUbicacion);
  $('btnBuscar').addEventListener('click', buscar);
  $('btnMiUbicacion').addEventListener('click', miUbicacion);
  $('buscarCiudad').addEventListener('keydown', e => { if (e.key === 'Enter') buscar(); });
  ['modalLat', 'modalLon'].forEach(id => $(id).addEventListener('input', () => {
    nombreElegido = '';
    resultados.querySelectorAll('li').forEach(x => x.classList.remove('elegido'));
  }));
  [ajustes, ubicacion].forEach(modal => {
    modal.addEventListener('click', e => { if (e.target === modal || e.target.hasAttribute('data-cerrar')) cerrar(modal); });
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { cerrar(ajustes); cerrar(ubicacion); }
    if (e.key === 'Enter' && ajustes.classList.contains('visible')) guardarAjustes();
  });
}
