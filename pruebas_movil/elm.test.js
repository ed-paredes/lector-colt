import assert from "node:assert/strict";
import { test } from "node:test";
import { FuenteElm, interpretar } from "../movil/elm.js";
import { CAN, PuertoFalso } from "./coche_falso.js";

const conectar = async (opciones) => {
  const puerto = new PuertoFalso(opciones), fuente = new FuenteElm(puerto, { orden: 150, saludo: 150, busqueda: 150 });
  await fuente.conectar();
  return { puerto, fuente };
};

test("lee los mismos valores que la versión de ordenador", async () => {
  const { fuente } = await conectar();
  const leidos = {};
  for (const c of fuente.disponibles) leidos[c] = await fuente.leer(c);
  assert.deepEqual(leidos, {
    pedal: 14.9, mariposa_pedida: 12.94, mariposa: 12.94, rpm: 828.5, velocidad: 54, carga: 20, lambda_antes: 0.45,
    lambda_despues: 0.65, ajuste_corto: 0, ajuste_largo: 3.13, refrigerante: 88, voltaje: 14.1,
  });
  await fuente.cerrar();
});

test("lee averías y los datos del momento del fallo", async () => {
  const { fuente } = await conectar({ trozo: 1 });
  assert.deepEqual(await fuente.averias(), {
    guardadas: ["P0638", "P0420"], pendientes: [], codigo_congelado: "P0638",
    congelados: { rpm: 2100, velocidad: 54, mariposa: 16.08 },
  });
});

test("no contestar no es lo mismo que no tener averías", async () => {
  const { puerto, fuente } = await conectar();
  delete puerto.respuestas["03"];
  assert.equal((await fuente.averias()).guardadas, null);
});

test("junta las averías que llegan en varios trozos y de varias centralitas", async () => {
  const { puerto, fuente } = await conectar();
  puerto.respuestas["03"] = "7E8 10 0A 43 04 06 38 21 35\r7E9 04 43 01 C1 00\r7E8 21 01 71 41 23 AA AA AA";
  assert.deepEqual((await fuente.averias()).guardadas, ["U0100", "P0638", "P2135", "P0171", "C0123"]);
});

test("descarta un mensaje al que le falta un trozo", () => {
  assert.deepEqual(interpretar("7E8 10 14 43 09 06 38 21 35\r7E8 22 01 71 41 23 AA AA AA", "6"), []);
});

test("entiende coches con protocolo antiguo", async () => {
  const respuestas = {
    "0100": "48 6B 10 41 00 08 18 80 00 55", "010C": "48 6B 10 41 0C 0C F2 55", "0111": "48 6B 10 41 11 21 55",
    "03": "48 6B 10 43 06 38 04 20 01 71 55\r48 6B 10 43 01 72 00 00 00 00 55", "07": "48 6B 10 47 00 00 00 00 00 00 55",
  };
  const { fuente } = await conectar({ respuestas, protocolo: "A3" });
  assert.deepEqual(fuente.disponibles, ["mariposa", "rpm", "velocidad", "refrigerante"]);
  assert.equal(await fuente.leer("rpm"), 828.5);
  const a = await fuente.averias();
  assert.deepEqual([a.guardadas, a.pendientes, a.codigo_congelado], [["P0638", "P0420", "P0171", "P0172"], [], null]);
});

test("entiende CAN de 29 bits", async () => {
  const respuestas = Object.fromEntries(Object.entries(CAN).map(([k, v]) => [k, v.replaceAll("7E8", "18 DA F1 10").replaceAll("7E9", "18 DA F1 18")]));
  const { fuente } = await conectar({ respuestas, protocolo: "A7" });
  assert.equal(fuente.disponibles.length, 12);
  assert.equal(await fuente.leer("velocidad"), 54);
});

test("solo manda órdenes de lectura", async () => {
  const { puerto, fuente } = await conectar();
  for (const c of fuente.disponibles) await fuente.leer(c);
  await fuente.averias();
  const modos = new Set(puerto.recibidas.filter((o) => !o.startsWith("AT")).map((o) => o.slice(0, 2)));
  assert.deepEqual([...modos].sort(), ["01", "02", "03", "07"]);
});

test("explica por qué no conecta", async () => {
  await assert.rejects(conectar({ contacto: false }), /Da el contacto/);
  await assert.rejects(conectar({ mudo: true }), /no responde/);
  const roto = new PuertoFalso();
  roto.roto = true;
  await assert.rejects(new FuenteElm(roto).conectar(), /No puedo abrir/);
});

test("avisa si se corta y puede volver a conectar", async () => {
  const { puerto, fuente } = await conectar();
  puerto.cortar();
  await assert.rejects(fuente.leer("rpm"), /perdido/);
  await fuente.conectar();
  assert.equal(await fuente.leer("rpm"), 828.5);
});

test("si el adaptador se cuelga, cierra en vez de mezclar respuestas", async () => {
  const { puerto, fuente } = await conectar();
  puerto.mudo = true;
  await assert.rejects(fuente.leer("rpm"), /perdido/);
  assert.equal(puerto.abierto, false);
});

test("sigue si el adaptador se traga el primer saludo", async () => {
  const puerto = new PuertoFalso(), fuente = new FuenteElm(puerto, { saludo: 60 });
  puerto.mudo = true;
  setTimeout(() => { puerto.mudo = false; }, 80);
  await fuente.conectar();
  assert.equal(await fuente.leer("rpm"), 828.5);
});
