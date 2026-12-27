from lector_colt.avisos import ORDEN, PEDAL, Detector
from lector_colt.fuentes import Simulador


def recorrer(muestras):
    detector = Detector()
    return [detector.revisar(t, m) for t, m in muestras]


def test_no_avisa_si_la_mariposa_sigue_al_pedal():
    muestras = [(t / 5, {"pedal": 15 + t, "mariposa": 13 + t * 0.6, "rpm": 2000}) for t in range(60)]
    assert set(recorrer(muestras)) == {None}


def test_avisa_si_el_pedal_sube_y_la_mariposa_no():
    muestras = [(0, {"pedal": 15, "mariposa": 13, "rpm": 800})]
    muestras += [(1 + t / 5, {"pedal": 70, "mariposa": 15, "rpm": 1000}) for t in range(10)]
    avisos = recorrer(muestras)
    assert avisos[1] is None
    assert avisos[-1] == PEDAL


def test_un_retraso_corto_no_es_un_fallo():
    muestras = [(0, {"pedal": 15, "mariposa": 13}), (0.2, {"pedal": 70, "mariposa": 13}),
                (0.6, {"pedal": 70, "mariposa": 13}), (0.9, {"pedal": 70, "mariposa": 50}),
                (2.5, {"pedal": 70, "mariposa": 50})]
    assert set(recorrer(muestras)) == {None}


def test_no_avisa_con_el_motor_parado():
    muestras = [(0, {"pedal": 15, "mariposa": 13, "rpm": 0})]
    muestras += [(1 + t / 5, {"pedal": 90, "mariposa": 13, "rpm": 0}) for t in range(20)]
    assert set(recorrer(muestras)) == {None}


def test_un_corte_de_lectura_no_cuenta_como_duracion():
    muestras = [(0, {"pedal": 15, "mariposa": 13}), (0.5, {"pedal": 70, "mariposa": 13}),
                (20, {"pedal": 70, "mariposa": 13})]
    assert set(recorrer(muestras)) == {None}


def test_el_simulador_solo_provoca_avisos_durante_el_fallo():
    ahora = [0.0]
    simulador = Simulador(reloj=lambda: ahora[0], espera=0)
    detector, vistos = Detector(), {}
    for paso in range(1200):
        ahora[0] = paso / 10
        muestra = {c: simulador.leer(c) for c in ("pedal", "mariposa_pedida", "mariposa", "rpm")}
        aviso = detector.revisar(ahora[0], muestra)
        if aviso:
            vistos.setdefault(aviso, []).append(ahora[0] % Simulador.CICLO)
    assert set(vistos) == {ORDEN, PEDAL}
    momentos = [t for lista in vistos.values() for t in lista]
    assert min(momentos) >= Simulador.FALLO and max(momentos) <= Simulador.FIN + 1
