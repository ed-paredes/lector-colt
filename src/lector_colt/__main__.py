import argparse
import logging
import sys
import webbrowser
from pathlib import Path

from .averias import describir
from .fuentes import FuenteObd, Simulador, SinConexion, puertos
from .lector import Lector
from .sensores import POR_CLAVE
from .servidor import crear_servidor


def _fuente(args):
    if args.simulador:
        return Simulador()
    return FuenteObd(args.puerto, args.baudios, args.rapido)


def ver_puertos(_args) -> int:
    encontrados = puertos()
    for puerto, descripcion in encontrados:
        print(f"{puerto}  {descripcion}")
    if not encontrados:
        print("No hay puertos serie. Empareja antes el adaptador en los ajustes de Bluetooth.")
    return 0


def ver_averias(args) -> int:
    fuente = Simulador(averiado=True) if args.simulador else _fuente(args)
    try:
        fuente.conectar()
        averias = fuente.averias()
    except SinConexion as error:
        print(error, file=sys.stderr)
        return 1
    finally:
        fuente.cerrar()
    if fuente.simulada:
        print("Datos simulados, no son de tu coche.")
    for titulo, codigos in (("Guardadas", averias.guardadas), ("Pendientes", averias.pendientes)):
        if codigos is None:
            print(f"{titulo}: el coche no ha contestado")
        elif not codigos:
            print(f"{titulo}: ninguna")
        else:
            print(f"{titulo}:")
            for codigo in codigos:
                print(f"  {codigo}  {describir(codigo)}")
    if averias.congelados:
        print(f"Al saltar {averias.codigo_congelado}:")
        for clave, valor in averias.congelados.items():
            sensor = POR_CLAVE[clave]
            print(f"  {sensor.etiqueta}: {valor:g} {sensor.unidad}")
    return 0


def ver_panel(args) -> int:
    lector = Lector(_fuente(args), args.carpeta.resolve())
    try:
        servidor = crear_servidor(lector, args.web)
    except OSError as error:
        print(f"No puedo abrir la web en el puerto {args.web}: {error}. Prueba con --web 8770.", file=sys.stderr)
        return 1
    if args.grabar:
        lector.grabar(True)
    lector.arrancar()
    direccion = f"http://127.0.0.1:{servidor.server_address[1]}/"
    print(f"Panel en {direccion}  (Ctrl+C para salir)", flush=True)
    if not args.sin_navegador:
        webbrowser.open(direccion)
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        servidor.server_close()
        lector.parar()
    return 0


def main(argumentos: list[str] | None = None) -> int:
    for salida in (sys.stdout, sys.stderr):
        salida.reconfigure(encoding="utf-8")
    logging.getLogger("obd").setLevel(logging.CRITICAL)

    conexion = argparse.ArgumentParser(add_help=False)
    conexion.add_argument("--simulador", action="store_true", help="usa datos inventados, sin coche")
    conexion.add_argument("--puerto", help="puerto del adaptador, por ejemplo COM5; si falta, lo busca")
    conexion.add_argument("--baudios", type=int, help="velocidad del puerto; si falta, la detecta")
    conexion.add_argument("--rapido", action="store_true", help="lee más deprisa; algunos clones fallan")

    parser = argparse.ArgumentParser(prog="lector-colt", description="Lee averías y sensores del coche.")
    ordenes = parser.add_subparsers(dest="orden", required=True)
    ordenes.add_parser("puertos", help="lista los puertos disponibles").set_defaults(hacer=ver_puertos)
    ordenes.add_parser("averias", parents=[conexion], help="muestra las averías").set_defaults(hacer=ver_averias)
    panel = ordenes.add_parser("panel", parents=[conexion], help="abre la gráfica en el navegador")
    panel.add_argument("--grabar", action="store_true", help="empieza a grabar al conectar")
    panel.add_argument("--carpeta", type=Path, default=Path("grabaciones"), help="dónde guardar los CSV")
    panel.add_argument("--web", type=int, default=8765, help="puerto de la página web")
    panel.add_argument("--sin-navegador", action="store_true", help="no abre el navegador")
    panel.set_defaults(hacer=ver_panel)

    args = parser.parse_args(argumentos)
    return args.hacer(args)


if __name__ == "__main__":
    sys.exit(main())
