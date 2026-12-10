'use strict';
// Microservicio de catálogo: centros → trenes → líneas. Puerto por defecto: 4002.
const { crearApp, cerrarApp, requiereAuth, requiereRol, HttpError } = require('../shared/http');

function migrar(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS centros (id INTEGER PRIMARY KEY AUTOINCREMENT, nombre TEXT NOT NULL UNIQUE);
    CREATE TABLE IF NOT EXISTS trenes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      centro_id INTEGER NOT NULL REFERENCES centros(id) ON DELETE RESTRICT,
      nombre TEXT NOT NULL, UNIQUE (centro_id, nombre));
    CREATE TABLE IF NOT EXISTS lineas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tren_id INTEGER NOT NULL REFERENCES trenes(id) ON DELETE RESTRICT,
      nombre TEXT NOT NULL, UNIQUE (tren_id, nombre));
  `);
  if (db.prepare('SELECT COUNT(*) AS n FROM centros').get().n > 0) return;
  for (const centro of ['Centro Bahía Azul', 'Centro Canal Norte']) {
    const c = db.prepare('INSERT INTO centros (nombre) VALUES (?)').run(centro).lastInsertRowid;
    for (const tren of ['Tren A', 'Tren B']) {
      const t = db.prepare('INSERT INTO trenes (centro_id, nombre) VALUES (?, ?)').run(c, tren).lastInsertRowid;
      for (const n of [1, 2, 3]) db.prepare('INSERT INTO lineas (tren_id, nombre) VALUES (?, ?)').run(t, `Línea ${n}`);
    }
  }
}

const nombreValido = (b) => {
  if (typeof b?.nombre !== 'string' || !b.nombre.trim()) throw new HttpError(400, 'El nombre es obligatorio');
  return b.nombre.trim();
};

function arbol(db) {
  const trenes = db.prepare('SELECT * FROM trenes ORDER BY nombre').all();
  const lineas = db.prepare('SELECT * FROM lineas ORDER BY nombre').all();
  return db.prepare('SELECT * FROM centros ORDER BY nombre').all().map((c) => ({
    id: Number(c.id),
    nombre: c.nombre,
    trenes: trenes.filter((t) => t.centro_id === c.id).map((t) => ({
      id: Number(t.id),
      nombre: t.nombre,
      lineas: lineas.filter((l) => l.tren_id === t.id).map((l) => ({ id: Number(l.id), nombre: l.nombre }))
    }))
  }));
}

function crearCatalogoApp(db, opciones) {
  migrar(db);
  const app = crearApp('catalogo', opciones);
  const admin = [requiereAuth, requiereRol('ADMINISTRADOR')];

  app.get('/catalogo', requiereAuth, (_req, res) => res.json({ centros: arbol(db) }));

  // Definición uniforme de los 3 recursos: tabla, columna padre y tabla padre.
  const recursos = [
    { ruta: 'centros', tabla: 'centros', padre: null },
    { ruta: 'trenes', tabla: 'trenes', padre: { col: 'centro_id', campo: 'centroId', tabla: 'centros' } },
    { ruta: 'lineas', tabla: 'lineas', padre: { col: 'tren_id', campo: 'trenId', tabla: 'trenes' } }
  ];

  for (const r of recursos) {
    const salida = (f) => ({ id: Number(f.id), nombre: f.nombre, ...(r.padre ? { [r.padre.campo]: Number(f[r.padre.col]) } : {}) });
    const base = `/catalogo/${r.ruta}`;

    app.get(base, requiereAuth, (_req, res) => res.json(db.prepare(`SELECT * FROM ${r.tabla} ORDER BY nombre`).all().map(salida)));

    app.post(base, ...admin, (req, res) => {
      const nombre = nombreValido(req.body);
      try {
        let info;
        if (r.padre) {
          const padreId = Number(req.body[r.padre.campo]);
          if (!db.prepare(`SELECT 1 FROM ${r.padre.tabla} WHERE id = ?`).get(padreId)) throw new HttpError(400, `${r.padre.campo} no existe`);
          info = db.prepare(`INSERT INTO ${r.tabla} (${r.padre.col}, nombre) VALUES (?, ?)`).run(padreId, nombre);
        } else {
          info = db.prepare(`INSERT INTO ${r.tabla} (nombre) VALUES (?)`).run(nombre);
        }
        res.status(201).json(salida(db.prepare(`SELECT * FROM ${r.tabla} WHERE id = ?`).get(info.lastInsertRowid)));
      } catch (e) {
        if (/UNIQUE/.test(e.message)) throw new HttpError(409, 'Ya existe un elemento con ese nombre');
        throw e;
      }
    });

    app.put(`${base}/:id`, ...admin, (req, res) => {
      const nombre = nombreValido(req.body);
      const id = Number(req.params.id);
      try {
        const info = db.prepare(`UPDATE ${r.tabla} SET nombre = ? WHERE id = ?`).run(nombre, id);
        if (info.changes === 0) throw new HttpError(404, 'No encontrado');
      } catch (e) {
        if (/UNIQUE/.test(e.message)) throw new HttpError(409, 'Ya existe un elemento con ese nombre');
        throw e;
      }
      res.json(salida(db.prepare(`SELECT * FROM ${r.tabla} WHERE id = ?`).get(id)));
    });

    app.delete(`${base}/:id`, ...admin, (req, res) => {
      try {
        const info = db.prepare(`DELETE FROM ${r.tabla} WHERE id = ?`).run(Number(req.params.id));
        if (info.changes === 0) throw new HttpError(404, 'No encontrado');
      } catch (e) {
        if (/FOREIGN KEY/.test(e.message)) throw new HttpError(409, 'No se puede eliminar: tiene elementos asociados');
        throw e;
      }
      res.status(204).end();
    });
  }

  return cerrarApp(app);
}

module.exports = { crearCatalogoApp };
