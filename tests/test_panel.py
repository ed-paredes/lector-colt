import csv
import http.client
import json
import threading
import time

import pytest

from lector_colt.fuentes import Simulador, SinConexion
from lector_colt.lector import Lector
from lector_colt.servidor import crear_servidor


def esperar(condicion, limite=5):
    fin = time.monotonic() + limite
    while time.monotonic() < fin:
        if condicion():
            return
        time.sleep(0.02)
    raise AssertionError("no se ha cumplido a tiempo")


@pytest.fixture
def panel(tmp_path):
    lector = Lector(Simulador(espera=0.002), tmp_path / "grabaciones")
    servidor = crear_servidor(lector, 0)
    threading.Thread(target=servidor.serve_forever, daemon=True).start()
    lector.arrancar()

    def pedir(metodo, ruta, **cabeceras):
        con = http.client.HTTPConnection("127.0.0.1", servidor.server_address[1], timeout=5)
        con.request(metodo, ruta, headers=cabeceras)
        respuesta = con.getresponse()
        return respuesta.status, respuesta.read().decode()

    yield lector, pedir
    lector.parar()
    servidor.shutdown()
    servidor.server_close()


def test_sirve_la_pagina_y_las_lecturas(panel):
    lector, pedir = panel
    codigo, pagina = pedir("GET", "/")
    assert codigo == 200 and "__SENSORES__" not in pagina
    esperar(lambda: lector.estado()["muestras"] and lector.estado()["averias"])
    estado = json.loads(pedir("GET", "/api/estado")[1])
    assert estado["simulada"] and "pedal" in estado["muestras"][0]["v"]
    ultima = estado["muestras"][-1]["n"]
    nuevas = json.loads(pedir("GET", f"/api/estado?desde={ultima}")[1])["muestras"]
    assert all(m["n"] > ultima for m in nuevas)


def test_rechaza_peticiones_de_otras_webs(panel):
    _, pedir = panel
    assert pedir("GET", "/api/estado", Host="otra.web")[0] == 403
    assert pedir("POST", "/api/grabar")[0] == 403


def test_graba_un_csv_que_abre_excel_en_espanol(panel):
    lector, pedir = panel
    esperar(lambda: lector.estado()["conectado"])
    assert pedir("POST", "/api/grabar", **{"X-Lector": "1"})[0] == 200
    esperar(lambda: lector.estado()["grabacion"]["filas"] >= 12)
    assert pedir("POST", "/api/parar", **{"X-Lector": "1"})[0] == 200
    ruta = lector.estado()["grabacion"]["ruta"]
    assert "simulado-" in ruta
    with open(ruta, encoding="utf-8-sig", newline="") as archivo:
        filas = list(csv.DictReader(archivo, delimiter=";"))
    assert len(filas) >= 12
    assert filas[0]["segundo"] == "0,00"
    assert float(filas[0]["Pedal (%)"].replace(",", ".")) == pytest.approx(15, abs=1)
    assert any(f["Refrigerante (°C)"] for f in filas)


def test_reconecta_y_sigue_grabando_en_otro_archivo(tmp_path):
    class Inestable(Simulador):
        fallar = False

        def leer(self, clave):
            if self.fallar:
                self.fallar = False
                raise SinConexion("corte")
            return super().leer(clave)

    fuente = Inestable(espera=0.002)
    lector = Lector(fuente, tmp_path, reintento=0.05)
    lector.grabar(True)
    lector.arrancar()
    esperar(lambda: lector.estado()["grabacion"]["filas"] > 3)
    fuente.fallar = True
    esperar(lambda: len(list(tmp_path.glob("*.csv"))) == 2)
    esperar(lambda: lector.estado()["grabacion"]["filas"] > 3)
    lector.parar()
    assert not lector.estado()["grabacion"]["activa"]
