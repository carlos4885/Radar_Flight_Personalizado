"""Hangar: colección de aviones avistados, guardada en SQLite (DATOS_DIR/hangar.db).

Cada «modelo» es un código OACI de tipo (A320, B738...). Dentro de cada modelo
se guardan los aviones concretos avistados (uno por icao24).
"""
import json
import os
import sqlite3
import time
from collections import Counter

DATOS_DIR = os.environ.get("DATOS_DIR") or os.path.normpath(
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data"))
RUTA_DB = os.path.join(DATOS_DIR, "hangar.db")
_RUTA_ANTIGUA = os.path.join(DATOS_DIR, "pokedex.db")  # nombre anterior (se migra solo)

COMUN, POCO_COMUN, RARA, LEGENDARIA = "comun", "poco_comun", "rara", "legendaria"

# (código OACI de tipo, nombre, rareza). El orden es el número en el hangar.
CATALOGO = [
    # --- Corto y medio radio ---
    ("A320", "Airbus A320", COMUN),
    ("A20N", "Airbus A320neo", COMUN),
    ("A321", "Airbus A321", COMUN),
    ("A21N", "Airbus A321neo", COMUN),
    ("A319", "Airbus A319", COMUN),
    ("A318", "Airbus A318", RARA),
    ("B738", "Boeing 737-800", COMUN),
    ("B38M", "Boeing 737 MAX 8", COMUN),
    ("B737", "Boeing 737-700", POCO_COMUN),
    ("B739", "Boeing 737-900", POCO_COMUN),
    ("B39M", "Boeing 737 MAX 9", POCO_COMUN),
    ("BCS1", "Airbus A220-100", POCO_COMUN),
    ("BCS3", "Airbus A220-300", POCO_COMUN),
    ("E190", "Embraer E190", COMUN),
    ("E195", "Embraer E195", COMUN),
    ("E290", "Embraer E190-E2", POCO_COMUN),
    ("E295", "Embraer E195-E2", POCO_COMUN),
    ("E75L", "Embraer E175", POCO_COMUN),
    ("CRJ9", "Bombardier CRJ-900", COMUN),
    ("CRJX", "Bombardier CRJ-1000", COMUN),
    ("AT76", "ATR 72-600", COMUN),
    ("AT75", "ATR 72-500", POCO_COMUN),
    ("DH8D", "De Havilland Dash 8 Q400", POCO_COMUN),
    ("B752", "Boeing 757-200", RARA),
    # --- Largo radio ---
    ("A332", "Airbus A330-200", POCO_COMUN),
    ("A333", "Airbus A330-300", POCO_COMUN),
    ("A339", "Airbus A330-900neo", POCO_COMUN),
    ("A359", "Airbus A350-900", POCO_COMUN),
    ("A35K", "Airbus A350-1000", RARA),
    ("B788", "Boeing 787-8", POCO_COMUN),
    ("B789", "Boeing 787-9", POCO_COMUN),
    ("B78X", "Boeing 787-10", RARA),
    ("B763", "Boeing 767-300", POCO_COMUN),
    ("B772", "Boeing 777-200", RARA),
    ("B77W", "Boeing 777-300ER", RARA),
    ("B77L", "Boeing 777-200LR / 777F", RARA),
    ("A343", "Airbus A340-300", RARA),
    ("A346", "Airbus A340-600", RARA),
    ("B744", "Boeing 747-400", RARA),
    ("B748", "Boeing 747-8", LEGENDARIA),
    ("A388", "Airbus A380", LEGENDARIA),
    # --- Carga y gigantes ---
    ("A306", "Airbus A300-600", RARA),
    ("MD11", "McDonnell Douglas MD-11", LEGENDARIA),
    ("A3ST", "Airbus Beluga", LEGENDARIA),
    ("A337", "Airbus BelugaXL", LEGENDARIA),
    ("BLCF", "Boeing 747 Dreamlifter", LEGENDARIA),
    ("A124", "Antonov An-124", LEGENDARIA),
    # --- Militares ---
    ("A400", "Airbus A400M Atlas", RARA),
    ("C30J", "Lockheed C-130J Hercules", RARA),
    ("C17", "Boeing C-17 Globemaster", LEGENDARIA),
    # --- Aviación privada ---
    ("C56X", "Cessna Citation Excel", POCO_COMUN),
    ("C68A", "Cessna Citation Latitude", POCO_COMUN),
    ("E55P", "Embraer Phenom 300", POCO_COMUN),
    ("CL35", "Bombardier Challenger 350", POCO_COMUN),
    ("F2TH", "Dassault Falcon 2000", POCO_COMUN),
    ("FA7X", "Dassault Falcon 7X", RARA),
    ("GLEX", "Bombardier Global Express", RARA),
    ("GLF6", "Gulfstream G650", RARA),
    ("PC12", "Pilatus PC-12", POCO_COMUN),
    ("PC24", "Pilatus PC-24", RARA),
    # --- Helicópteros ---
    ("EC35", "Airbus H135", POCO_COMUN),
    ("EC45", "Airbus H145", POCO_COMUN),
    ("A139", "Leonardo AW139", RARA),
]
assert len({c[0] for c in CATALOGO}) == len(CATALOGO), "especie repetida en CATALOGO"
NUMERO = {c[0]: i + 1 for i, c in enumerate(CATALOGO)}
INFO = {c[0]: {"nombre": c[1], "rareza": c[2]} for c in CATALOGO}

GIGANTES = {"A388", "B748", "B744", "A124", "BLCF", "A3ST", "A337"}

# (id, nombre, descripción, función(capturas) -> bool)
LOGROS = [
    ("primera", "Primer avistamiento", "Avista tu primer avión",
     lambda c: len(c) >= 1),
    ("especies5", "Observador", "5 modelos distintos",
     lambda c: len({x["tipo"] for x in c}) >= 5),
    ("especies15", "Spotter", "15 modelos distintos",
     lambda c: len({x["tipo"] for x in c}) >= 15),
    ("especies30", "Maestro del cielo", "30 modelos distintos",
     lambda c: len({x["tipo"] for x in c}) >= 30),
    ("capturas50", "Incansable", "50 avistamientos en total",
     lambda c: len(c) >= 50),
    ("aerolineas5", "Trotamundos", "Aviones de 5 aerolíneas distintas",
     lambda c: len({x["aerolinea"] for x in c if x["aerolinea"]}) >= 5),
    ("aerolineas15", "Embajador", "Aviones de 15 aerolíneas distintas",
     lambda c: len({x["aerolinea"] for x in c if x["aerolinea"]}) >= 15),
    ("gigante", "Cazador de gigantes", "Avista un A380, un 747 o un carguero gigante",
     lambda c: any(x["tipo"] in GIGANTES for x in c)),
    ("legendaria", "Joya de la corona", "Avista un modelo «joya»",
     lambda c: any(INFO.get(x["tipo"], {}).get("rareza") == LEGENDARIA for x in c)),
    ("especial", "Fuera de catálogo", "Avista un modelo que no está en el catálogo",
     lambda c: any(x["tipo"] not in INFO for x in c)),
    ("buho", "Búho nocturno", "Avista un avión entre las 0:00 y las 5:00",
     lambda c: any(x["hora_local"] is not None and 0 <= x["hora_local"] < 5 for x in c)),
    ("tejado", "Rozando el tejado", "Avista un avión a menos de 1 km de casa",
     lambda c: any((x["distancia_km"] or 99) < 1 for x in c)),
    ("helice", "Aspas", "Avista un helicóptero",
     lambda c: any(x["tipo"] in {"EC35", "EC45", "A139"} for x in c)),
    ("fiel", "Fan número uno", "10 avistamientos del mismo modelo",
     lambda c: any(n >= 10 for n in Counter(x["tipo"] for x in c).values())),
]


def _conexion():
    os.makedirs(DATOS_DIR, exist_ok=True)
    if not os.path.exists(RUTA_DB) and os.path.exists(_RUTA_ANTIGUA):
        os.replace(_RUTA_ANTIGUA, RUTA_DB)
        print(f"[hangar] Migrada la colección antigua a {RUTA_DB}")
    con = sqlite3.connect(RUTA_DB, timeout=10)
    con.row_factory = sqlite3.Row
    con.execute("""
        CREATE TABLE IF NOT EXISTS capturas (
            id INTEGER PRIMARY KEY,
            tipo TEXT NOT NULL,
            modelo TEXT,
            icao24 TEXT NOT NULL UNIQUE,
            matricula TEXT,
            callsign TEXT,
            aerolinea TEXT,
            operador TEXT,
            origen TEXT,
            destino TEXT,
            distancia_km REAL,
            altitud_m REAL,
            foto TEXT,
            foto_credito TEXT,
            momento INTEGER NOT NULL,
            hora_local INTEGER
        )""")
    # Bases de datos creadas antes de guardar el crédito de la foto
    columnas = {r[1] for r in con.execute("PRAGMA table_info(capturas)")}
    if "foto_credito" not in columnas:
        con.execute("ALTER TABLE capturas ADD COLUMN foto_credito TEXT")
    con.execute("CREATE INDEX IF NOT EXISTS idx_tipo ON capturas(tipo)")
    return con


def _fila(r):
    d = dict(r)
    try:
        d["foto_credito"] = json.loads(d["foto_credito"]) if d.get("foto_credito") else None
    except ValueError:
        d["foto_credito"] = None
    return d


def _todas(con):
    return [_fila(r) for r in con.execute("SELECT * FROM capturas ORDER BY momento")]


def fotos_guardadas():
    """[(tipo, foto, credito, matricula)] de la última captura con foto de cada especie."""
    with _conexion() as con:
        filas = [_fila(r) for r in con.execute(
            "SELECT * FROM capturas WHERE foto IS NOT NULL ORDER BY momento")]
    ultimas = {f["tipo"]: f for f in filas}
    return [(t, f["foto"], f["foto_credito"], f["matricula"]) for t, f in ultimas.items()]


def _logros(capturas):
    return {lid for lid, _, _, f in LOGROS if f(capturas)}


def _info_especie(tipo, modelo=None):
    i = INFO.get(tipo)
    return {
        "tipo": tipo,
        "numero": NUMERO.get(tipo),
        "nombre": i["nombre"] if i else (modelo or tipo),
        "rareza": i["rareza"] if i else RARA,
        "especial": i is None,
    }


def capturar(datos):
    """datos: tipo, modelo, icao24, matricula, callsign, aerolinea, operador, origen,
    destino, distancia_km, altitud_m, foto, hora_local. Devuelve el resultado."""
    with _conexion() as con:
        antes = _todas(con)
        ya = next((c for c in antes if c["icao24"] == datos["icao24"]), None)
        if ya:
            return {"resultado": "repetido", "especie": _info_especie(ya["tipo"], ya["modelo"]),
                    "capturado_el": ya["momento"]}
        nueva_especie = all(c["tipo"] != datos["tipo"] for c in antes)
        fila = {**datos, "momento": int(time.time())}
        if isinstance(fila.get("foto_credito"), dict):
            fila["foto_credito"] = json.dumps(fila["foto_credito"], ensure_ascii=False)
        columnas = ",".join(fila)
        con.execute(f"INSERT INTO capturas ({columnas}) VALUES ({','.join('?' * len(fila))})",
                    list(fila.values()))
        despues = antes + [fila]
    nuevos = _logros(despues) - _logros(antes)
    return {
        "resultado": "nueva_especie" if nueva_especie else "nueva_captura",
        "especie": _info_especie(datos["tipo"], datos["modelo"]),
        "capturas_especie": sum(1 for c in despues if c["tipo"] == datos["tipo"]),
        "logros_nuevos": [{"id": l, "nombre": n, "descripcion": d} for l, n, d, _ in LOGROS if l in nuevos],
    }


def resumen():
    with _conexion() as con:
        capturas = _todas(con)
    por_tipo = {}
    for c in capturas:
        por_tipo.setdefault(c["tipo"], []).append(c)

    def ficha(tipo, lista, modelo=None):
        f = _info_especie(tipo, modelo)
        if lista:
            con_foto = next((c for c in reversed(lista) if c["foto"]), None)
            f.update({
                "capturas": len(lista),
                "primera": lista[0]["momento"],
                "foto": con_foto["foto"] if con_foto else None,
                "foto_credito": con_foto["foto_credito"] if con_foto else None,
            })
        else:
            f["capturas"] = 0
        return f

    catalogo = [ficha(t, por_tipo.get(t, [])) for t, _, _ in CATALOGO]
    especiales = [ficha(t, l, l[0]["modelo"]) for t, l in por_tipo.items() if t not in INFO]
    conseguidos = _logros(capturas)
    return {
        "catalogo": catalogo,
        "especiales": especiales,
        "logros": [{"id": l, "nombre": n, "descripcion": d, "conseguido": l in conseguidos}
                   for l, n, d, _ in LOGROS],
        "totales": {
            "especies": sum(1 for f in catalogo if f["capturas"]),
            "catalogo": len(catalogo),
            "especiales": len(especiales),
            "capturas": len(capturas),
            "aerolineas": len({c["aerolinea"] for c in capturas if c["aerolinea"]}),
        },
        "icao24_capturados": [c["icao24"] for c in capturas],
    }


def especie(tipo):
    with _conexion() as con:
        filas = [_fila(r) for r in con.execute(
            "SELECT * FROM capturas WHERE tipo = ? ORDER BY momento DESC", (tipo,))]
    if not filas and tipo not in INFO:
        return None
    info = _info_especie(tipo, filas[0]["modelo"] if filas else None)
    return {**info, "capturas": filas}
