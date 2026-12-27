const porcentaje = ([a]) => (a * 100) / 255;
const ajuste = ([a]) => ((a - 128) * 100) / 128;
const palabra = ([a, b]) => a * 256 + b;

// Pedal, mariposa pedida y mariposa van seguidos para que las tres lecturas
// que se comparan estén lo más juntas posible.
export const SENSORES = [
  { clave: "pedal", etiqueta: "Pedal", unidad: "%", pid: 0x49, bytes: 1, valor: porcentaje, rapido: true },
  { clave: "mariposa_pedida", etiqueta: "Mariposa pedida", unidad: "%", pid: 0x4c, bytes: 1, valor: porcentaje, rapido: true },
  { clave: "mariposa", etiqueta: "Mariposa", unidad: "%", pid: 0x11, bytes: 1, valor: porcentaje, rapido: true },
  { clave: "rpm", etiqueta: "Revoluciones", unidad: "rpm", pid: 0x0c, bytes: 2, valor: (d) => palabra(d) / 4, rapido: true },
  { clave: "velocidad", etiqueta: "Velocidad", unidad: "km/h", pid: 0x0d, bytes: 1, valor: ([a]) => a },
  { clave: "carga", etiqueta: "Carga del motor", unidad: "%", pid: 0x04, bytes: 1, valor: porcentaje },
  { clave: "lambda_antes", etiqueta: "Lambda antes del catalizador", unidad: "V", pid: 0x14, bytes: 2, valor: ([a]) => a / 200 },
  { clave: "lambda_despues", etiqueta: "Lambda después del catalizador", unidad: "V", pid: 0x15, bytes: 2, valor: ([a]) => a / 200 },
  { clave: "ajuste_corto", etiqueta: "Ajuste de mezcla corto", unidad: "%", pid: 0x06, bytes: 1, valor: ajuste },
  { clave: "ajuste_largo", etiqueta: "Ajuste de mezcla largo", unidad: "%", pid: 0x07, bytes: 1, valor: ajuste },
  { clave: "refrigerante", etiqueta: "Refrigerante", unidad: "°C", pid: 0x05, bytes: 1, valor: ([a]) => a - 40 },
  { clave: "voltaje", etiqueta: "Voltaje", unidad: "V", pid: 0x42, bytes: 2, valor: (d) => palabra(d) / 1000 },
];

export const POR_CLAVE = Object.fromEntries(SENSORES.map((s) => [s.clave, s]));
