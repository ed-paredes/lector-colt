import assert from "node:assert/strict";
import { test } from "node:test";
import { Detector, ORDEN, PEDAL } from "../movil/avisos.js";
import { FuenteElm } from "../movil/elm.js";
import { Grabacion } from "../movil/grabacion.js";
import { Lector } from "../movil/lector.js";
import { Simulador } from "../movil/simulador.js";
import { PuertoFalso } from "./coche_falso.js";

const memoria = () => {
  const archivos = [];
  return { archivos, crear: async (nombre) => archivos.push({ nombre, texto: "" }) - 1, anadir: async (id, texto) => { archivos[id].texto += texto; } };
};
const esperar = async (condicion) => {
  for (let i = 0; i < 300; i++) {
    if (condicion()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail("no se ha cumplido a tiempo");
};

test("el simulador solo provoca avisos durante el fallo", () => {
  let ahora = 0;
  const simulador = new Simulador({ reloj: () => ahora }), detector = new Detector(), vistos = {};
  for (let paso = 0; paso < 1200; paso++) {
    ahora = paso / 10;
    const aviso = detector.revisar(ahora, simulador.valores());
    if (aviso) (vistos[aviso] ??= []).push(ahora % 60);
  }
  assert.deepEqual(Object.keys(vistos).sort(), [PEDAL, ORDEN].sort());
  const momentos = Object.values(vistos).flat();
  assert.ok(Math.min(...momentos) >= 30 && Math.max(...momentos) <= 47);
});

test("no avisa con el motor parado ni cuenta un corte como duración", () => {
  const parado = new Detector(), corte = new Detector();
  parado.revisar(0, { pedal: 15, mariposa: 13, rpm: 0 });
  for (let t = 1; t < 5; t += 0.2) assert.equal(parado.revisar(t, { pedal: 90, mariposa: 13, rpm: 0 }), null);
  corte.revisar(0, { pedal: 15, mariposa: 13 });
  corte.revisar(0.5, { pedal: 70, mariposa: 13 });
  assert.equal(corte.revisar(20, { pedal: 70, mariposa: 13 }), null);
});

test("reconecta y sigue grabando en otro archivo", async () => {
  const almacen = memoria(), puerto = new PuertoFalso();
  const lector = new Lector(new FuenteElm(puerto, { orden: 500 }), {
    reintento: 20, crearGrabacion: (f) => new Grabacion(almacen, f.disponibles, f.simulada),
  });
  await lector.grabar(true);
  lector.arrancar();
  await esperar(() => lector.estado.grabacion?.filas > 3);
  puerto.cortar();
  await esperar(() => almacen.archivos.length === 2 && lector.estado.grabacion?.filas > 9);
  await lector.parar();
  assert.equal(puerto.abierto, false);
  assert.equal(lector.estado.grabacion, null);
  const filas = almacen.archivos[1].texto.trimEnd().split("\r\n").map((f) => f.split(";"));
  assert.equal(filas[0][2], "Pedal (%)");
  assert.equal(filas[1][1], "0,00");
  assert.equal(filas[1][2], "14,90");
  assert.ok(filas.every((f) => f.length === filas[0].length));
  assert.match(almacen.archivos[1].nombre, /^trayecto-\d{8}-\d{6}\.csv$/);
});

test("si no puede guardar, lo dice y sigue leyendo", async () => {
  const almacen = memoria();
  const lector = new Lector(new Simulador({ espera: 1 }), { crearGrabacion: (f) => new Grabacion(almacen, f.disponibles, f.simulada) });
  lector.arrancar();
  await esperar(() => lector.estado.conectado);
  await lector.grabar(true);
  almacen.anadir = async () => { throw new Error("memoria llena"); };
  await esperar(() => lector.estado.error);
  assert.match(lector.estado.error, /memoria llena/);
  const antes = lector.estado.muestras.at(-1).n;
  await esperar(() => lector.estado.muestras.at(-1).n > antes + 2);
  await lector.parar();
});
