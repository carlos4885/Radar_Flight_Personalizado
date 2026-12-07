# ✈ Air Radar — Pedro

Radar en tiempo real de los aviones que pasan cerca de casa, con estética de HUD.
Datos de [OpenSky Network](https://opensky-network.org/); modelo y ruta del avión de [adsbdb](https://www.adsbdb.com/) y [hexdb.io](https://hexdb.io/); fotos de airport-data.com y [Planespotters.net](https://www.planespotters.net/) (con crédito al autor);
búsqueda de lugares con [Nominatim / OpenStreetMap](https://nominatim.org/);
altitud del terreno de [Open-Meteo](https://open-meteo.com/).

## Estructura

```
back/
  app.py          Rutas Flask (API + sirve el frontend). No guarda estado.
  opensky.py      Cliente OpenSky: token OAuth cacheado, caché de 8 s, filtrado por radio/velocidad
  detalles.py     Modelo y ruta de un avión (adsbdb), cacheado
  aerolineas.py   Código OACI -> nombre de aerolínea
  hangar.py       Hangar: catálogo de modelos, avistamientos (SQLite) e insignias
front/
  index.html
  static/css/radar.css
  static/js/
    main.js       Arranque, refresco y selección
    estado.js     Config del usuario (localStorage) y estado en memoria
    api.js        Llamadas al backend y a Nominatim
    radar.js      Dibujo del radar (canvas)
    lista.js      Lista lateral + ficha del avión seleccionado
    modales.js    Ajustes (radio/velocidad) y ubicación (ciudad, coordenadas o GPS)
    cumple.js     Felicitación de cumpleaños 🎂
    movimiento.js Movimiento suave entre actualizaciones
    formato.js    Unidades, color por altitud, tamaño por modelo
    cielo.js      «Míralo en el cielo»: rumbo, elevación y brújula del móvil
    aviso.js      Aviso de «pasa sobre ti» + sonido
    hangar.js     Avistar aviones, colección e insignias
    foto.js       Foto de un avión con el crédito de su autor
```

## Configuración

1. Copia `.env.example` como `.env` en la raíz y rellena las credenciales de OpenSky
   (opensky-network.org → Account → API Client). **El `.env` nunca se sube a git.**
   Sin credenciales también funciona, pero con muchos menos créditos diarios.
2. La **ubicación, el radio y la velocidad mínima** se configuran desde la web y se guardan
   en el navegador de cada persona (no en el servidor):
   - Pulsa en **ORIGEN** (pie de página) → busca una ciudad/dirección, escribe coordenadas o usa
     "Usar mi ubicación actual" (este último requiere HTTPS).
   - Pulsa en **RADIO** o **MÍN** (cabecera) para cambiarlos.

## Créditos de OpenSky

Cuenta normal: 4.000 créditos/día, 1 por consulta. La web consulta cada **25 s** (3.456/día, aguanta
encendida 24 h) y entre consultas mueve los aviones según su velocidad y rumbo (`movimiento.js`).
El backend reutiliza cada respuesta 15 s (REFRESH o varias pantallas con la misma ubicación no gastan
de más) y, si OpenSky responde 429, no vuelve a llamarle hasta la hora indicada. Los créditos
restantes se ven en el pie de página.

## Arrancar

```bash
python -m venv .venv
.venv/bin/pip install -r requirements.txt        # Windows: .venv\Scripts\pip ...

# Local (desarrollo)
python back/app.py                                # http://localhost:5000
```

Variables de entorno opcionales: `PORT` (por defecto 5000), `FLASK_DEBUG=1` (solo en local).

## Servidor

```bash
gunicorn --chdir back -w 1 --threads 4 -b 0.0.0.0:5000 app:app
```

Un solo proceso (con hilos) para que la caché y el token de OpenSky se compartan. Los datos que
escribe la app (el hangar) van en `data/`, o en la carpeta que indique la variable `DATOS_DIR`.

## API

| Ruta | Descripción |
|---|---|
| `GET /api/aviones?lat=&lon=&radio=&vmin=` | Aviones en vuelo dentro del radio (km) y por encima de `vmin` (nudos) |
| `GET /api/avion/<icao24>?callsign=` | Modelo, matrícula, foto y ruta origen → destino |
| `GET /api/limites` | Rangos válidos de radio y velocidad |

## Personalización (opcional)

Copia `personalizacion.example.json` como `personalizacion.json` en la raíz y edítalo:

- `titulo`: lo que sale en la cabecera.
- `felicitacion`: encabezado, nombre, dedicatoria y firma de un mensaje que se abre con el
  botón 🎂 del pie. Quita este bloque (o el archivo entero) y el botón desaparece.

- `hangar`: `true` activa el hangar: avistar aviones del radar (botón 📷 AVISTAR de la ficha) y
  coleccionarlos por modelo, con rarezas e insignias. Sin acceso restringido: cualquiera con la URL
  puede verlo y avistar. Sin esta opción, no hay hangar. Los avistamientos se guardan en
  `data/hangar.db` (o en `DATOS_DIR`): para hacer copia de seguridad basta con copiar ese archivo.

`personalizacion.json` no se sube a git. Los cambios se ven al recargar la página, sin reiniciar.
