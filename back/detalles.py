"""Modelo del avión, foto y ruta (origen -> destino) usando APIs públicas:
  - modelo: adsbdb.com y, si no lo conoce, hexdb.io
  - foto: la de adsbdb (airport-data.com) o, si no hay, Planespotters.net
    (obliga a mostrar autor y enlace); si tampoco, la de otro avión del mismo modelo
  - ruta: adsbdb.com

El modelo se precarga poco a poco en segundo plano para todos los aviones
visibles (tamaño del icono, hangar); la ruta solo al seleccionar uno.
Todo se cachea para no saturar la API.
"""
import queue
import threading
import time

import requests

ADSBDB = "https://api.adsbdb.com/v0"
HEXDB = "https://hexdb.io/api/v1"
PLANESPOTTERS = "https://api.planespotters.net/pub/photos"
TTL_AVION = 24 * 3600   # el modelo de un avión no cambia
TTL_RUTA = 3600          # la ruta de un callsign cambia poco en el día
_NO_ENCONTRADO = object()

_lock = threading.Lock()
_cache = {}


def _get_cacheado(clave, url, extraer, ttl):
    ahora = time.time()
    with _lock:
        hit = _cache.get(clave)
        if hit and ahora - hit[0] < ttl:
            return None if hit[1] is _NO_ENCONTRADO else hit[1]
    try:
        resp = requests.get(url, timeout=8, headers={"User-Agent": "radar-personal/1.0"})
        if resp.status_code == 404:
            valor = _NO_ENCONTRADO
        else:
            resp.raise_for_status()
            valor = extraer(resp.json()) or _NO_ENCONTRADO
    except (requests.RequestException, ValueError, AttributeError) as e:
        print(f"[detalles] {url}: {e}")
        return None  # error temporal: no se cachea
    with _lock:
        if len(_cache) > 4000:
            _cache.clear()
        _cache[clave] = (ahora, valor)
    return None if valor is _NO_ENCONTRADO else valor


def _aeropuerto(a):
    if not a:
        return None
    return {
        "iata": a.get("iata_code"),
        "icao": a.get("icao_code"),
        "nombre": a.get("name"),
        "ciudad": a.get("municipality"),
        "pais": a.get("country_name"),
    }


def _modelo_adsbdb(icao24):
    def extraer(j):
        a = (j.get("response") or {}).get("aircraft") if isinstance(j.get("response"), dict) else None
        if not a:
            return None
        return {
            "fabricante": a.get("manufacturer"),
            "modelo": a.get("type"),
            "codigo_tipo": a.get("icao_type"),
            "matricula": a.get("registration"),
            "operador": a.get("registered_owner"),
            "foto": a.get("url_photo_thumbnail"),
            "foto_credito": {"autor": None, "fuente": "airport-data.com", "enlace": a.get("url_photo")}
            if a.get("url_photo_thumbnail") else None,
        }
    return _get_cacheado(("adsbdb", icao24), f"{ADSBDB}/aircraft/{icao24}", extraer, TTL_AVION)


def _modelo_hexdb(icao24):
    def extraer(j):
        if not j.get("ICAOTypeCode"):
            return None
        return {
            "fabricante": j.get("Manufacturer") or None,
            "modelo": j.get("Type") or None,
            "codigo_tipo": j.get("ICAOTypeCode"),
            "matricula": j.get("Registration") or None,
            "operador": j.get("RegisteredOwners") or None,
            "foto": None,
            "foto_credito": None,
        }
    return _get_cacheado(("hexdb", icao24), f"{HEXDB}/aircraft/{icao24}", extraer, TTL_AVION)


def _modelo_base(icao24):
    """Modelo del avión: adsbdb y, si no lo conoce (o no da el tipo), hexdb.io."""
    a = _modelo_adsbdb(icao24)
    if a and a.get("codigo_tipo"):
        return a
    h = _modelo_hexdb(icao24)
    if h:
        # Si adsbdb sabía algo (foto, operador...), se conserva
        return {**h, **{k: v for k, v in (a or {}).items() if v and k != "codigo_tipo"}}
    return a


# ---- Fotos de Planespotters ----
def _extraer_planespotters(j):
    fotos = j.get("photos") or []
    if not fotos:
        return None
    f = fotos[0]
    src = (f.get("thumbnail_large") or f.get("thumbnail") or {}).get("src")
    if not src:
        return None
    return {"url": src, "credito": {"autor": f.get("photographer"), "fuente": "Planespotters.net",
                                     "enlace": f.get("link")}}


def _foto_planespotters(icao24, matricula, solo_cache=False):
    claves = [(("ps_hex", icao24), f"{PLANESPOTTERS}/hex/{icao24}")]
    if matricula:
        claves.append((("ps_reg", matricula), f"{PLANESPOTTERS}/reg/{matricula}"))
    for clave, url in claves:
        if solo_cache:
            esta, valor = _en_cache(clave)
            if not esta:
                return None
        else:
            valor = _get_cacheado(clave, url, _extraer_planespotters, TTL_AVION)
        if valor:
            return valor
    return None


# ---- Foto «de la especie»: la última buena de cada modelo ----
_fotos_especie = {}   # código de tipo -> {url, credito, matricula}


def recordar_foto_especie(tipo, url, credito, matricula):
    if tipo and url:
        with _lock:
            _fotos_especie[tipo.upper()] = {"url": url, "credito": credito, "matricula": matricula}


def foto_especie(tipo):
    with _lock:
        return _fotos_especie.get((tipo or "").upper())


def modelo(icao24, buscar_foto=True):
    """Modelo + foto de este avión. buscar_foto=False no hace peticiones de fotos nuevas."""
    m = _modelo_base(icao24)
    if not m:
        return None
    m = dict(m)
    if not m.get("foto"):
        f = _foto_planespotters(icao24, m.get("matricula"), solo_cache=not buscar_foto)
        if f:
            m["foto"], m["foto_credito"] = f["url"], f["credito"]
    if m.get("foto"):
        recordar_foto_especie(m.get("codigo_tipo"), m["foto"], m.get("foto_credito"), m.get("matricula"))
    return m


def _en_cache(clave):
    """(está, valor) para una clave de caché vigente."""
    with _lock:
        hit = _cache.get(clave)
    if hit and time.time() - hit[0] < TTL_AVION:
        return True, (None if hit[1] is _NO_ENCONTRADO else hit[1])
    return False, None


def _modelo_resuelto(icao24):
    """True si ya se consultó todo lo necesario para este avión."""
    esta_a, a = _en_cache(("adsbdb", icao24))
    if not esta_a:
        return False
    return bool(a and a.get("codigo_tipo")) or _en_cache(("hexdb", icao24))[0]


def modelo_si_cacheado(icao24):
    """Modelo solo si ya está en caché (no bloquea). None si no se sabe aún."""
    return modelo(icao24, buscar_foto=False) if _modelo_resuelto(icao24) else None


# ---- Precarga en segundo plano ----
# Para dibujar cada avión con su tamaño (y para el hangar) hace falta el modelo
# de todos los que se ven, no solo del seleccionado. Se piden de uno en uno, con
# pausa, para ser educados con adsbdb (API gratuita).
PAUSA_PRECARGA = 0.5
_cola = queue.Queue()
_pendientes = set()
_hilo = None


def _trabajador():
    while True:
        icao24 = _cola.get()
        try:
            modelo(icao24, buscar_foto=False)  # las fotos se buscan solo al abrir la ficha o capturar
        finally:
            with _lock:
                _pendientes.discard(icao24)
        time.sleep(PAUSA_PRECARGA)


def precargar(icao24s):
    global _hilo
    with _lock:
        if _hilo is None:
            _hilo = threading.Thread(target=_trabajador, daemon=True, name="precarga-adsbdb")
            _hilo.start()
        candidatos = [i for i in icao24s if i not in _pendientes]
    for icao24 in candidatos:
        if _modelo_resuelto(icao24):
            continue
        with _lock:
            if icao24 in _pendientes:
                continue
            _pendientes.add(icao24)
            _cola.put(icao24)


def ruta(callsign):
    def extraer(j):
        r = j.get("response")
        f = r.get("flightroute") if isinstance(r, dict) else None
        if not f:
            return None
        return {
            "aerolinea": (f.get("airline") or {}).get("name"),
            "origen": _aeropuerto(f.get("origin")),
            "destino": _aeropuerto(f.get("destination")),
        }
    return _get_cacheado(("ruta", callsign), f"{ADSBDB}/callsign/{callsign}", extraer, TTL_RUTA)
