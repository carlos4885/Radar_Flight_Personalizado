// Dibujo del radar en <canvas> y detección de aviones bajo el ratón / dedo.
import { config, estado, tieneUbicacion } from './estado.js';
import { posicion } from './movimiento.js';
import { colorAltitud, formaAvion, fmtAltitud, fmtVelocidad, LEYENDA_ALTITUD } from './formato.js';

const KM_POR_GRADO = 111.0;
const VEL_BARRIDO = 1.5;      // rad/s (una vuelta cada ~4 s), igual en cualquier pantalla
const BRILLO_MIN = 0.7;       // lo que queda de un avión justo antes de que vuelva a pasar el barrido
const DESVANECIMIENTO = 0.7;  // cuanto mayor, más rápido se apaga tras el barrido
const DOS_PI = Math.PI * 2;

let canvas, ctx, ancho = 0, alto = 0, barrido = 0;

export function iniciarRadar(elCanvas) {
  canvas = elCanvas;
  ctx = canvas.getContext('2d');
  const ajustar = () => {
    // Nitidez en pantallas retina: el canvas interno usa devicePixelRatio
    const dpr = window.devicePixelRatio || 1;
    ancho = canvas.clientWidth;
    alto = canvas.clientHeight;
    canvas.width = Math.round(ancho * dpr);
    canvas.height = Math.round(alto * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  new ResizeObserver(ajustar).observe(canvas);
  ajustar();
  requestAnimationFrame(bucle);
}

function bucle() {
  dibujar();
  requestAnimationFrame(bucle);
}

function radioPx() { return Math.min(ancho, alto) * 0.42; }

export function aPixel(lat, lon) {
  const escala = radioPx() / config.radio_km;
  const dx = (lon - config.lon) * KM_POR_GRADO * Math.cos(config.lat * Math.PI / 180);
  const dy = -(lat - config.lat) * KM_POR_GRADO;
  return { x: ancho / 2 + dx * escala, y: alto / 2 + dy * escala };
}

export function avionEn(x, y, tolerancia = 16) {
  let mejor = null, mejorDist = tolerancia;
  const ahora = performance.now();
  for (const a of estado.aviones) {
    const pos = posicion(a, ahora);
    const p = aPixel(pos.lat, pos.lon);
    const d = Math.hypot(x - p.x, y - p.y);
    if (d < mejorDist) { mejor = a; mejorDist = d; }
  }
  return mejor;
}

function etiquetaKm(km) {
  return (km >= 10 ? Math.round(km) : km.toFixed(1).replace(/\.0$/, '')) + 'km';
}

function dibujar() {
  if (!ancho || !alto) return;
  const cx = ancho / 2, cy = alto / 2, R = radioPx();

  ctx.fillStyle = '#0a0e14';
  ctx.fillRect(0, 0, ancho, alto);

  // Anillos + etiquetas según el radio real
  [1, 0.75, 0.5, 0.25].forEach((f, i) => {
    ctx.beginPath(); ctx.arc(cx, cy, R * f, 0, Math.PI * 2);
    ctx.strokeStyle = i === 0 ? '#00e5ff44' : '#00e5ff1a';
    ctx.lineWidth = i === 0 ? 1 : 0.5;
    ctx.stroke();
    ctx.fillStyle = '#00e5ff33'; ctx.font = '9px "Share Tech Mono"'; ctx.textAlign = 'left';
    ctx.fillText(etiquetaKm(config.radio_km * f), cx + R * f + 3, cy - 3);
  });

  // Cruz y diagonales
  ctx.strokeStyle = '#00e5ff1a'; ctx.lineWidth = 0.5;
  [0, 45, 90, 135].forEach(a => {
    const r = a * Math.PI / 180;
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(r) * R, cy - Math.sin(r) * R);
    ctx.lineTo(cx + Math.cos(r) * R, cy + Math.sin(r) * R);
    ctx.stroke();
  });

  // Puntos cardinales
  ctx.fillStyle = '#00e5ff55'; ctx.font = '11px "Share Tech Mono"';
  ctx.textAlign = 'center'; ctx.fillText('N', cx, cy - R - 10); ctx.fillText('S', cx, cy + R + 16);
  ctx.textAlign = 'right'; ctx.fillText('O', cx - R - 8, cy + 4);
  ctx.textAlign = 'left'; ctx.fillText('E', cx + R + 8, cy + 4);

  // Barrido (depende del tiempo, no de los fotogramas)
  const ahora = performance.now();
  barrido = (ahora / 1000 * VEL_BARRIDO) % DOS_PI;
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(barrido);
  const grad = ctx.createLinearGradient(0, -R, 0, 0);
  grad.addColorStop(0, '#00e5ff00'); grad.addColorStop(1, '#00e5ff15');
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R, -Math.PI / 2 - Math.PI / 10, -Math.PI / 2); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#00e5ff55'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -R); ctx.stroke();
  ctx.restore();

  // Casa
  ctx.beginPath(); ctx.arc(cx, cy, 6, 0, Math.PI * 2); ctx.fillStyle = '#ff444422'; ctx.fill();
  ctx.beginPath(); ctx.arc(cx, cy, 3, 0, Math.PI * 2); ctx.fillStyle = '#ff4444'; ctx.fill();
  ctx.fillStyle = '#ff444477'; ctx.font = '9px "Share Tech Mono"'; ctx.textAlign = 'left';
  ctx.fillText('HOME', cx + 8, cy + 4);

  if (!tieneUbicacion()) return;

  dibujarLeyenda();

  // Posición estimada de cada avión en este fotograma
  const pantalla = new Map(estado.aviones.map(a => {
    const pos = posicion(a, ahora);
    return [a.icao24, aPixel(pos.lat, pos.lon)];
  }));

  // Estelas: puntos reales recibidos + tramo hasta la posición actual
  for (const a of estado.aviones) {
    const t = estado.estelas[a.icao24];
    if (!t || !t.length) continue;
    const sel = a.icao24 === estado.seleccionado;
    ctx.beginPath();
    t.forEach((pt, i) => {
      const p = aPixel(pt.lat, pt.lon);
      i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
    });
    const actual = pantalla.get(a.icao24);
    ctx.lineTo(actual.x, actual.y);
    ctx.strokeStyle = colorAltitud(a.altitud_m, sel ? 0.8 : 0.4);
    ctx.lineWidth = sel ? 2 : 1;
    ctx.setLineDash([3, 4]); ctx.stroke(); ctx.setLineDash([]);
  }

  // Aviones (efecto fósforo: brillan al pasar el barrido y se van apagando)
  for (const a of estado.aviones) {
    const p = pantalla.get(a.icao24);
    const sel = a.icao24 === estado.seleccionado;

    const rumbo = (Math.atan2(p.x - cx, -(p.y - cy)) + DOS_PI) % DOS_PI;
    const tras = (barrido - rumbo + DOS_PI) % DOS_PI;  // cuánto hace que pasó el barrido (rad)
    const brillo = sel ? 1 : BRILLO_MIN + (1 - BRILLO_MIN) * Math.exp(-tras * DESVANECIMIENTO);

    // Destello al ser "detectado"
    if (tras < 0.5) {
      const f = 1 - tras / 0.5;
      ctx.beginPath(); ctx.arc(p.x, p.y, 6 + (1 - f) * 14, 0, DOS_PI);
      ctx.strokeStyle = colorAltitud(a.altitud_m, 0.8 * f); ctx.lineWidth = 2; ctx.stroke();
    }

    const color = colorAltitud(a.altitud_m, brillo);
    const { escala, helicoptero } = formaAvion(a.tipo);
    ctx.save(); ctx.translate(p.x, p.y);
    ctx.shadowColor = colorAltitud(a.altitud_m, brillo);
    ctx.shadowBlur = 6 + 8 * brillo;
    if (helicoptero) {
      ctx.beginPath(); ctx.arc(0, 0, 4, 0, DOS_PI); ctx.fillStyle = color; ctx.fill();
      ctx.rotate(ahora / 80);
      ctx.strokeStyle = color; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(-9, 0); ctx.lineTo(9, 0); ctx.moveTo(0, -9); ctx.lineTo(0, 9); ctx.stroke();
    } else {
      ctx.rotate((a.heading || 0) * Math.PI / 180); ctx.scale(escala, escala);
      ctx.beginPath();
      ctx.moveTo(0, -9); ctx.lineTo(-5, 6); ctx.lineTo(0, 3); ctx.lineTo(5, 6); ctx.closePath();
      ctx.fillStyle = color; ctx.fill();
      if (sel) { ctx.strokeStyle = '#ffffffcc'; ctx.lineWidth = 1.2 / escala; ctx.stroke(); }
    }
    ctx.restore();

    if (sel) {
      ctx.beginPath(); ctx.arc(p.x, p.y, 15 * Math.max(1, escala), 0, DOS_PI);
      ctx.strokeStyle = '#ffffff55'; ctx.lineWidth = 1; ctx.stroke();
    }

    const lx = p.x + 10 + 4 * escala;
    ctx.textAlign = 'left';
    ctx.globalAlpha = Math.min(1, brillo + 0.2);
    ctx.fillStyle = sel ? '#ffe066' : '#f0c040';
    ctx.font = sel ? '700 11px Orbitron, monospace' : '10px Orbitron, monospace';
    ctx.fillText(a.callsign, lx, p.y - 5);
    ctx.fillStyle = '#7ff0ff'; ctx.font = '9px "Share Tech Mono"';
    ctx.fillText(fmtVelocidad(a), lx, p.y + 6);
    ctx.fillStyle = '#ffffffb0';
    ctx.fillText(fmtAltitud(a.altitud_m) + (a.tipo ? ' · ' + a.tipo : ''), lx, p.y + 16);
    ctx.globalAlpha = 1;
  }
}

function dibujarLeyenda() {
  // Barra de color por altitud, abajo a la izquierda
  const x = 12, y = alto - 22, w = Math.min(160, ancho * 0.35), h = 4;
  const grad = ctx.createLinearGradient(x, 0, x + w, 0);
  const max = LEYENDA_ALTITUD[LEYENDA_ALTITUD.length - 1];
  LEYENDA_ALTITUD.forEach(m => grad.addColorStop(m / max, colorAltitud(m)));
  ctx.fillStyle = grad; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#00e5ff66'; ctx.font = '9px "Share Tech Mono"';
  ctx.textAlign = 'left'; ctx.fillText('ALTITUD', x, y - 5);
  ctx.textAlign = 'left'; ctx.fillText(fmtAltitud(0), x, y + 14);
  ctx.textAlign = 'right'; ctx.fillText(fmtAltitud(max) + '+', x + w, y + 14);
}
