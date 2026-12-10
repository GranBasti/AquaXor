'use strict';
// Copia a InsForge TODAS las muestras que ya están en el microservicio (una sola vez).
//   npm run copiar-insforge
// Usa INSFORGE_URL e INSFORGE_KEY de backend/.env. Ejecutarlo dos veces duplica las filas en InsForge.
const fs = require('node:fs');
const path = require('node:path');
const env = path.join(__dirname, '..', '.env');
if (fs.existsSync(env)) process.loadEnvFile(env);
const { DatabaseSync } = require('node:sqlite');
const { rutaDb } = require('../shared/db');
const { crearEspejoInsForge } = require('../muestras-service/insforge');

(async () => {
  const espejo = crearEspejoInsForge({ url: process.env.INSFORGE_URL, key: process.env.INSFORGE_KEY });
  if (!espejo) { console.error('Faltan INSFORGE_URL / INSFORGE_KEY en backend/.env'); process.exit(1); }
  const db = new DatabaseSync(rutaDb('muestras'));
  const filas = db.prepare('SELECT * FROM muestras ORDER BY id').all().map((m) => ({
    id: Number(m.id), fechaHora: Number(m.fecha_hora), centro: m.centro, tren: m.tren, linea: m.linea, tramo: m.tramo,
    profundidadM: m.profundidad_m, tallaMm: m.talla_mm, cantidadIndividuos: Number(m.cantidad_individuos),
    estado: m.estado, operador: m.operador, observaciones: m.observaciones
  }));
  console.log(`Copiando ${filas.length} muestra(s) a InsForge...`);
  for (let i = 0; i < filas.length; i += 100) await espejo(filas.slice(i, i + 100));
  console.log('Listo. Revisa la tabla muestras en InsForge (los errores, si hubo, aparecen arriba).');
})();
