import pytest
from elm_falso import ElmFalso

from lector_colt.__main__ import main
from lector_colt.fuentes import FuenteObd, SinConexion


@pytest.fixture(scope="module")
def coche():
    elm = ElmFalso()
    fuente = FuenteObd(elm.puerto, baudios=38400)
    fuente.conectar()
    yield elm, fuente
    fuente.cerrar()
    elm.cerrar()


def test_lee_los_sensores_que_ofrece_el_coche(coche):
    _, fuente = coche
    leidos = {clave: fuente.leer(clave) for clave in fuente.disponibles}
    assert leidos == pytest.approx({
        "pedal": 14.90, "mariposa_pedida": 12.94, "mariposa": 12.94, "rpm": 828.5,
        "velocidad": 54, "carga": 20, "lambda_antes": 0.45, "lambda_despues": 0.65,
        "ajuste_corto": 0, "ajuste_largo": 3.125, "refrigerante": 88, "voltaje": 14.1,
    }, abs=0.01)


def test_lee_averias_y_los_datos_del_momento_del_fallo(coche):
    _, fuente = coche
    averias = fuente.averias()
    assert averias.guardadas == ["P0638", "P0420"]
    assert averias.pendientes == []
    assert averias.codigo_congelado == "P0638"
    assert averias.congelados == pytest.approx({"rpm": 2100, "velocidad": 54, "mariposa": 16.08})


def test_no_contestar_no_es_lo_mismo_que_no_tener_averias(coche):
    elm, fuente = coche
    respuesta = elm.respuestas.pop("03")
    try:
        assert fuente.averias().guardadas is None
    finally:
        elm.respuestas["03"] = respuesta


def test_solo_manda_ordenes_de_lectura(coche):
    elm, fuente = coche
    fuente.averias()
    al_coche = {orden[:2] for orden in elm.recibidos if orden and not orden.startswith("AT")}
    assert al_coche <= {"01", "02", "03", "07", "09", "06"}


def test_avisa_si_el_contacto_esta_quitado():
    elm = ElmFalso(contacto=False)
    with pytest.raises(SinConexion, match="contacto"):
        FuenteObd(elm.puerto, baudios=38400).conectar()
    elm.cerrar()


def test_avisa_si_se_corta_la_conexion():
    elm = ElmFalso()
    fuente = FuenteObd(elm.puerto, baudios=38400)
    fuente.conectar()
    elm.cortar()
    with pytest.raises(SinConexion, match="perdido"):
        fuente.leer("rpm")


def test_la_orden_averias_funciona_de_principio_a_fin(capsys):
    elm = ElmFalso()
    assert main(["averias", "--puerto", elm.puerto, "--baudios", "38400"]) == 0
    salida = capsys.readouterr().out
    assert "P0638  Control de la mariposa: fuera de rango" in salida
    assert "Pendientes: ninguna" in salida
    elm.cerrar()


def test_puerto_que_no_existe(capsys):
    assert main(["averias", "--puerto", "COM250", "--baudios", "38400"]) == 1
    assert "No encuentro el adaptador" in capsys.readouterr().err
