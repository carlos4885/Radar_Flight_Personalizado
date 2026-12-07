"""Cliente de OpenSky Network: token OAuth cacheado + consulta de aviones por zona.

Créditos (doc oficial): cuenta normal = 4.000/día; cada consulta de una zona
< 25 grados² cuesta 1. Para no agotarlos:
  - las respuestas se reutilizan CACHE_SEGUNDOS (varias pantallas o REFRESH no gastan de más)
  - si OpenSky responde 429, no se le vuelve a llamar hasta que diga
  - se apunta cuántos créditos quedan (cabecera X-Rate-Limit-Remaining)
"""
import os
import threading
import time
from math import radians, sin, cos, sqrt, atan2

import requests

TOKEN_URL = "https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token"
STATES_URL = "https://opensky-network.org/api/states/all"

# El frontend refresca cada 25 s; con 15 s de caché, un REFRESH manual o una
# segunda pantalla con la misma ubicación reutilizan la última respuesta.
CACHE_SEGUNDOS = 15

_lock = threading.Lock()
_token = {"valor": None, "expira": 0}
_cache = {}
_limite = {"bloqueado_hasta": 0, "creditos": None}


class OpenSkyError(Exception):
    def __init__(self, mensaje, reintentar_en=None):
        super().__init__(mensaje)
        self.reintentar_en = reintentar_en  # segundos, si se sabe


def haversine(lat1, lon1, lat2, lon2):
    R = 6371
    dlat = radians(lat2 - lat1)
    dlon = radians(lon2 - lon1)
    a = sin(dlat / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(dlon / 2) ** 2
    return R * 2 * atan2(sqrt(a), sqrt(1 - a))


def creditos_restantes():
    return _limite["creditos"]


def _obtener_token(forzar=False):
    """Token OAuth de OpenSky, reutilizado hasta que caduca (30 min)."""
    client_id = os.getenv("Client_ID_Open_Sky")
    client_secret = os.getenv("API_KEY_Open_Sky")
    if not client_id or not client_secret:
        return None  # modo anónimo: funciona, pero solo 400 créditos/día

    with _lock:
        if not forzar and _token["valor"] and time.time() < _token["expira"]:
            return _token["valor"]
    try:
        resp = requests.post(
            TOKEN_URL,
            data={
                "grant_type": "client_credentials",
                "client_id": client_id,
                "client_secret": client_secret,
            },
            timeout=10,
        )
        resp.raise_for_status()
        data = resp.json()
    except (requests.RequestException, ValueError) as e:
        print(f"[opensky] No se pudo obtener token: {e}")
        return None

    with _lock:
        _token["valor"] = data.get("access_token")
        _token["expira"] = time.time() + int(data.get("expires_in", 1800)) - 60
        return _token["valor"]


def _pedir(params, token):
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    return requests.get(STATES_URL, params=params, headers=headers, timeout=10)


def _estados_en_caja(lamin, lamax, lomin, lomax):
    """Devuelve (momento_consulta, estados). Usa caché y respeta el bloqueo por 429."""
    clave = (round(lamin, 3), round(lamax, 3), round(lomin, 3), round(lomax, 3))
    ahora = time.time()
    with _lock:
        hit = _cache.get(clave)
        if hit and ahora - hit[0] < CACHE_SEGUNDOS:
            return hit
        espera = _limite["bloqueado_hasta"] - ahora
    if espera > 0:
        raise OpenSkyError("Sin créditos de OpenSky", reintentar_en=int(espera))

    params = {"lamin": lamin, "lamax": lamax, "lomin": lomin, "lomax": lomax}
    try:
        token = _obtener_token()
        resp = _pedir(params, token)
        if resp.status_code == 401 and token:
            # Token caducado/revocado antes de tiempo: uno nuevo y reintento (lo recomienda la doc)
            resp = _pedir(params, _obtener_token(forzar=True))

        restantes = resp.headers.get("X-Rate-Limit-Remaining")
        if restantes is not None and restantes.lstrip("-").isdigit():
            _limite["creditos"] = int(restantes)

        if resp.status_code == 429:
            try:
                espera = int(resp.headers.get("X-Rate-Limit-Retry-After-Seconds", 3600))
            except ValueError:
                espera = 3600
            with _lock:
                _limite["bloqueado_hasta"] = time.time() + espera
                _limite["creditos"] = 0
            print(f"[opensky] Sin créditos. Reintento en {espera} s")
            raise OpenSkyError("Sin créditos de OpenSky", reintentar_en=espera)

        resp.raise_for_status()
        momento = time.time()
        estados = resp.json().get("states") or []
    except requests.RequestException as e:
        raise OpenSkyError(f"Error consultando OpenSky: {e}") from e

    with _lock:
        # Limpieza simple para que la caché no crezca sin límite
        for k in [k for k, v in _cache.items() if momento - v[0] > 60]:
            del _cache[k]
        _cache[clave] = (momento, estados)
    return momento, estados


def aviones_cerca(lat, lon, radio_km, velocidad_min_knots):
    """Lista de aviones en vuelo dentro de radio_km alrededor de (lat, lon) y más rápidos que velocidad_min_knots."""
    delta_lat = radio_km / 111.0
    delta_lon = radio_km / (111.0 * max(cos(radians(lat)), 0.01))
    momento, estados = _estados_en_caja(
        max(lat - delta_lat, -90), min(lat + delta_lat, 90),
        max(lon - delta_lon, -180), min(lon + delta_lon, 180),
    )

    ahora = time.time()
    velocidad_min_kmh = velocidad_min_knots * 1.852
    resultado = []
    for s in estados:
        icao24, callsign = s[0], (s[1] or "").strip()
        lon_a, lat_a = s[5], s[6]
        if lat_a is None or lon_a is None or not callsign:
            continue
        if s[8]:  # on_ground
            continue
        velocidad_ms = s[9] or 0
        velocidad_kmh = velocidad_ms * 3.6
        dist = haversine(lat, lon, lat_a, lon_a)
        if dist > radio_km or velocidad_kmh < velocidad_min_kmh:
            continue
        altitud = s[13] if s[13] is not None else s[7]  # geométrica, si no barométrica
        # Antigüedad de la posición (incluye lo que lleva en caché). El frontend la usa
        # para estimar dónde está el avión ahora sin depender del reloj del navegador.
        t_pos = s[3] or s[4]
        edad = max(0.0, ahora - t_pos) if t_pos else ahora - momento
        resultado.append({
            "icao24": icao24,
            "callsign": callsign,
            "pais": s[2],
            "latitud": lat_a,
            "longitud": lon_a,
            "distancia_km": round(dist, 1),
            "altitud_m": round(altitud) if altitud else 0,
            "velocidad_ms": velocidad_ms,
            "velocidad_kmh": round(velocidad_kmh),
            "velocidad_knots": round(velocidad_kmh / 1.852),
            "heading": s[10] or 0,
            "vertical_ms": s[11] or 0,
            "edad_s": round(min(edad, 120), 1),
        })
    resultado.sort(key=lambda a: a["distancia_km"])
    return resultado
