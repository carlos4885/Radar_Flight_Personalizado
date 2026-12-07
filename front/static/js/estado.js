// Configuración del usuario (guardada en SU navegador) y estado compartido de la app.

const CLAVE = 'radar.config.v1';
const POR_DEFECTO = {
  lat: 0, lon: 0, nombre: '', radio_km: 30, vmin_kt: 150,
  unidad_altitud: 'm',      // 'm' | 'ft'
  unidad_velocidad: 'kmh',  // 'kmh' | 'kt'
  umbral_aviso_km: 3,       // aviso de «pasa sobre ti» (0 = desactivado)
  sonido_aviso: 'no',       // 'si' | 'no'
  altitud_casa: null,       // metros sobre el mar (se obtiene sola al guardar la ubicación)
};

function cargar() {
  try {
    const guardado = JSON.parse(localStorage.getItem(CLAVE));
    return { ...POR_DEFECTO, ...(guardado || {}) };
  } catch {
    return { ...POR_DEFECTO };
  }
}

export const config = cargar();

export function guardarConfig(cambios) {
  Object.assign(config, cambios);
  try { localStorage.setItem(CLAVE, JSON.stringify(config)); } catch { /* modo privado, etc. */ }
}

export const tieneUbicacion = () => !(config.lat === 0 && config.lon === 0);

// Estado en memoria
export const estado = {
  aviones: [],
  estelas: {},          // icao24 -> [{lat, lon}]
  seleccionado: null,   // icao24
};

export function limpiarEstelas() { estado.estelas = {}; }
