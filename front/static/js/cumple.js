// Felicitación personalizada. Los textos vienen de personalizacion.json (vía
// /api/personalizacion). Sin felicitación configurada, el botón no aparece.
// Solo se abre con el botón 🎂. La dedicatoria se escribe letra a letra;
// un toque la completa y otro toque cierra.

const MS_POR_LETRA = 45;

const $ = id => document.getElementById(id);
const overlay = $('bdOverlay');
const dedicatoria = $('bdDedicatoria');
let texto = '';
let escribiendo = null;

function terminarEscritura() {
  clearInterval(escribiendo);
  escribiendo = null;
  dedicatoria.textContent = texto;
}

function escribir() {
  clearInterval(escribiendo);
  dedicatoria.textContent = '';
  if (!texto) return;
  const cursor = document.createElement('span');
  cursor.className = 'cursor';
  cursor.textContent = '▌';
  const escrito = document.createTextNode('');
  dedicatoria.append(escrito, cursor);
  let i = 0;
  escribiendo = setInterval(() => {
    escrito.data = texto.slice(0, ++i);
    if (i >= texto.length) terminarEscritura();
  }, MS_POR_LETRA);
}

export function mostrarCumple() {
  overlay.classList.add('visible');
  // Si se prefiere menos movimiento, sin efecto de escritura
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) terminarEscritura();
  else escribir();
}

function cerrarCumple() {
  terminarEscritura();
  overlay.classList.remove('visible');
}

export function iniciarCumple(felicitacion) {
  if (!felicitacion) return;  // versión genérica: sin botón
  $('bdEncabezado').textContent = felicitacion.encabezado;
  $('bdNombre').textContent = felicitacion.nombre;
  $('bdFirma').textContent = felicitacion.firma;
  $('bdFirmaCaja').hidden = !felicitacion.firma;
  texto = felicitacion.dedicatoria || '';

  const boton = $('btnCumple');
  boton.hidden = false;
  boton.addEventListener('click', mostrarCumple);
  overlay.addEventListener('click', () => (escribiendo ? terminarEscritura() : cerrarCumple()));
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && overlay.classList.contains('visible')) cerrarCumple();
  });
}
