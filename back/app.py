"""Radar de aviones personalizado — backend Flask.

No guarda estado: la ubicación, el radio y la velocidad mínima los guarda cada
navegador y los manda en cada petición. Así nadie puede cambiarle la config
a otro usuario y el servidor se puede reiniciar sin perder nada.

Arranque:
    local:      python back/app.py
    servidor:   gunicorn --chdir back -w 1 --threads 4 -b 0.0.0.0:5000 app:app
"""
import json
import os
import re

from dotenv import load_dotenv
from flask import Flask, jsonify, request, send_from_directory

load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".env"))

import detalles  # noqa: E402  (después de load_dotenv)
import hangar  # noqa: E402
import opensky  # noqa: E402
from aerolineas import obtener_aerolinea  # noqa: E402

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
FRONT_DIR = os.path.normpath(os.path.join(BASE_DIR, "..", "front"))

app = Flask(__name__, static_folder=os.path.join(FRONT_DIR, "static"), static_url_path="/static")

RADIO_MIN, RADIO_MAX = 1, 200
VEL_MIN, VEL_MAX = 0, 600
RE_ICAO24 = re.compile(r"^[0-9a-f]{6}$")
RE_CALLSIGN = re.compile(r"^[A-Z0-9]{2,8}$")


def _param_float(nombre, minimo, maximo):
    valor = request.args.get(nombre, type=float)
    if valor is None or not (minimo <= valor <= maximo):
        raise ValueError(f"'{nombre}' debe ser un número entre {minimo} y {maximo}")
    return valor


@app.get("/api/aviones")
def api_aviones():
    try:
        lat = _param_float("lat", -90, 90)
        lon = _param_float("lon", -180, 180)
        radio = _param_float("radio", RADIO_MIN, RADIO_MAX)
        vmin = _param_float("vmin", VEL_MIN, VEL_MAX)
    except ValueError as e:
        return jsonify({"error": str(e)}), 400

    try:
        aviones = opensky.aviones_cerca(lat, lon, radio, vmin)
    except opensky.OpenSkyError as e:
        if e.reintentar_en is not None:
            return jsonify({"error": str(e), "reintentar_en": e.reintentar_en, "creditos": 0}), 503
        return jsonify({"error": str(e)}), 502

    for a in aviones:
        a["aerolinea"] = obtener_aerolinea(a["callsign"])
        m = detalles.modelo_si_cacheado(a["icao24"])
        # Tipo OACI (A320, B738...) y nombre del modelo, si ya se conocen
        a["tipo"] = m.get("codigo_tipo") if m else None
        a["modelo"] = " ".join(filter(None, [m.get("fabricante"), m.get("modelo")])) if m else None
    detalles.precargar([a["icao24"] for a in aviones if not a["tipo"]])
    return jsonify({
        "aviones": aviones,
        "total": len(aviones),
        "creditos": opensky.creditos_restantes(),
    })


@app.get("/api/avion/<icao24>")
def api_avion(icao24):
    """Modelo y ruta de un avión concreto (se pide al seleccionarlo)."""
    icao24 = icao24.lower()
    callsign = (request.args.get("callsign") or "").strip().upper()
    if not RE_ICAO24.match(icao24):
        return jsonify({"error": "icao24 no válido"}), 400
    m = detalles.modelo(icao24)
    # Sin foto de este avión: la de otro del mismo modelo, si se conoce
    especie = detalles.foto_especie(m.get("codigo_tipo")) if m and not m.get("foto") else None
    return jsonify({
        "icao24": icao24,
        "modelo": m,
        "foto_especie": especie,
        "ruta": detalles.ruta(callsign) if RE_CALLSIGN.match(callsign) else None,
    })


PERSONALIZACION = os.path.normpath(os.path.join(BASE_DIR, "..", "personalizacion.json"))
TITULO_GENERICO = "AIR RADAR"


def leer_personalizacion():
    """personalizacion.json (ignorado por git). Se lee cada vez: los cambios se ven sin reiniciar."""
    try:
        with open(PERSONALIZACION, encoding="utf-8") as f:
            datos = json.load(f)
    except FileNotFoundError:
        datos = {}
    except (OSError, ValueError) as e:
        print(f"[personalizacion] {PERSONALIZACION} no es válido: {e}")
        datos = {}
    return datos if isinstance(datos, dict) else {}


def hangar_activo():
    """El hangar (colección de avistamientos) se activa con "hangar": true en personalizacion.json."""
    return leer_personalizacion().get("hangar") is True


@app.get("/api/personalizacion")
def api_personalizacion():
    """Título, felicitación y si hay hangar. Sin archivo -> versión genérica."""
    datos = leer_personalizacion()
    felicitacion = datos.get("felicitacion")
    return jsonify({
        "titulo": str(datos.get("titulo") or TITULO_GENERICO),
        "felicitacion": {k: str(felicitacion.get(k, "")) for k in ("encabezado", "nombre", "dedicatoria", "firma")}
        if isinstance(felicitacion, dict) else None,
        "hangar": hangar_activo(),
    })


# ========== HANGAR (solo si está activado en personalizacion.json) ==========
def _comprobar_activa():
    """None si el hangar está activado; si no, la respuesta de error a devolver."""
    if not hangar_activo():
        return jsonify({"error": "El hangar no está activado"}), 404
    return None


def _completar_fotos(especies):
    """Especies capturadas sin foto propia: la de otro avión del mismo modelo, si se conoce."""
    for f in especies:
        if f.get("capturas") and not f.get("foto"):
            fe = detalles.foto_especie(f["tipo"])
            if fe:
                f.update(foto=fe["url"], foto_credito=fe["credito"], foto_de=fe["matricula"])
    return especies


@app.get("/api/hangar")
def api_hangar():
    error = _comprobar_activa()
    if error:
        return error
    r = hangar.resumen()
    _completar_fotos(r["catalogo"])
    _completar_fotos(r["especiales"])
    return jsonify(r)


@app.get("/api/hangar/modelo/<tipo>")
def api_hangar_modelo(tipo):
    error = _comprobar_activa()
    if error:
        return error
    datos = hangar.especie(tipo.upper()[:8])
    if not datos:
        return jsonify({"error": "Modelo desconocido"}), 404
    datos["foto_especie"] = detalles.foto_especie(datos["tipo"])
    return jsonify(datos)


@app.post("/api/hangar/avistar")
def api_hangar_avistar():
    error = _comprobar_activa()
    if error:
        return error
    cuerpo = request.get_json(silent=True) or {}
    icao24 = str(cuerpo.get("icao24", "")).lower()
    callsign = str(cuerpo.get("callsign", "")).strip().upper()
    if not RE_ICAO24.match(icao24):
        return jsonify({"error": "icao24 no válido"}), 400
    try:
        distancia = float(cuerpo.get("distancia_km"))
        altitud = float(cuerpo.get("altitud_m") or 0)
        hora = int(cuerpo.get("hora_local"))
    except (TypeError, ValueError):
        return jsonify({"error": "Faltan datos del avistamiento"}), 400

    m = detalles.modelo(icao24)  # el modelo lo decide el servidor, no el navegador
    if not m or not m.get("codigo_tipo"):
        return jsonify({"error": "No se sabe qué modelo es este avión: no se puede añadir al hangar"}), 422
    r = detalles.ruta(callsign) if RE_CALLSIGN.match(callsign) else None

    def apt(a):
        return (a.get("iata") or a.get("icao")) if a else None

    resultado = hangar.capturar({
        "tipo": m["codigo_tipo"].upper(),
        "modelo": " ".join(filter(None, [m.get("fabricante"), m.get("modelo")])) or None,
        "icao24": icao24,
        "matricula": m.get("matricula"),
        "callsign": callsign or None,
        "aerolinea": (r or {}).get("aerolinea") or obtener_aerolinea(callsign),
        "operador": m.get("operador"),
        "origen": apt((r or {}).get("origen")),
        "destino": apt((r or {}).get("destino")),
        "distancia_km": round(distancia, 2),
        "altitud_m": round(altitud),
        "foto": m.get("foto"),
        "foto_credito": m.get("foto_credito"),
        "hora_local": hora if 0 <= hora <= 23 else None,
    })
    return jsonify(resultado)


@app.get("/api/limites")
def api_limites():
    return jsonify({
        "radio_km": [RADIO_MIN, RADIO_MAX],
        "velocidad_knots": [VEL_MIN, VEL_MAX],
    })


# Al arrancar, recordar las fotos de modelos ya avistados
if hangar_activo():
    try:
        for _tipo, _foto, _credito, _matricula in hangar.fotos_guardadas():
            detalles.recordar_foto_especie(_tipo, _foto, _credito, _matricula)
    except Exception as e:  # noqa: BLE001
        print(f"[hangar] No se pudieron cargar las fotos guardadas: {e}")


@app.get("/")
def index():
    return send_from_directory(FRONT_DIR, "index.html")


if __name__ == "__main__":
    puerto = int(os.environ.get("PORT", 5000))
    debug = os.environ.get("FLASK_DEBUG") == "1"
    print(f"\n✈️  Radar en http://localhost:{puerto}/\n")
    app.run(host="0.0.0.0", port=puerto, debug=debug)
