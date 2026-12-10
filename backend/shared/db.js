'use strict';
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

/** Abre (o crea) una base SQLite. Usa ':memory:' en las pruebas. */
function abrirDb(archivo) {
  if (archivo !== ':memory:') fs.mkdirSync(path.dirname(archivo), { recursive: true });
  const db = new DatabaseSync(archivo);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  // Permite pasar objetos con más claves que parámetros nombrados en la consulta.
  const prepararOriginal = db.prepare.bind(db);
  db.prepare = (sql) => {
    const st = prepararOriginal(sql);
    if (typeof st.setAllowUnknownNamedParameters === 'function') st.setAllowUnknownNamedParameters(true);
    return st;
  };
  return db;
}

const rutaDb = (nombre) => process.env.DB_DIR
  ? path.join(process.env.DB_DIR, `${nombre}.db`)
  : path.join(__dirname, '..', 'data', `${nombre}.db`);

module.exports = { abrirDb, rutaDb };
