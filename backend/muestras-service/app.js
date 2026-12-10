'use strict';
// Microservicio de muestras (conteo de choritos). Puerto por defecto: 4003.
const { crearApp, cerrarApp, requiereAuth, requiereRol, asincrono, HttpError } = require('../shared/http');

const ESTADOS = ['PENDIENTE', 'EN_REVISION', 'APROBADA', 'OBSERVADA'];

function migrar(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS muestras (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      id_local INTEGER,
      operador_rut TEXT NOT NULL,
      operador TEXT NOT NULL,
      fecha_hora INTEGER NOT NULL,
      centro TEXT NOT NULL,
      tren TEXT NOT NULL,
      linea TEXT NOT NULL,
      tramo TEXT NOT NULL DEFAULT '',
      profundidad_m REAL,
      talla_mm REAL,
      cantidad_individuos INTEGER NOT NULL CHECK (cantidad_individuos >= 0),
      estado TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE','EN_REVISION','APROBADA','OBSERVADA')),
      observaciones TEXT NOT NULL DEFAULT '',
      actualizado_en INTEGER NOT NULL,
      UNIQUE (operador_rut, id_local)
    );
    CREATE INDEX IF NOT EXISTS idx_muestras_fecha ON muestras (fecha_hora);
    CREATE INDEX IF NOT EXISTS idx_muestras_actualizado ON muestras (actualizado_en);
  `);
}

const salida = (m) => ({
  id: Number(m.id),
  idLocal: m.id_local === null ? null : Number(m.id_local),
  operadorRut: m.operador_rut,
  operador: m.operador,
  fechaHora: Number(m.fecha_hora),
  centro: m.centro,
  tren: m.tren,
  linea: m.linea,
  tramo: m.tramo,
  profundidadM: m.profundidad_m,
  tallaMm: m.talla_mm,
  cantidadIndividuos: Number(m.cantidad_individuos),
  estado: m.estado,
  observaciones: m.observaciones,
  actualizadoEn: Number(m.actualizado_en)
});

const texto = (v, campo, { obligatorio = true } = {}) => {
  if (v === undefined || v === null || v === '') {
    if (obligatorio) throw new HttpError(400, `${campo} es obligatorio`);
    return '';
  }
  if (typeof v !== 'string') throw new HttpError(400, `${campo} debe ser texto`);
  return v.trim();
};
const numeroOpcional = (v, campo) => {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw new HttpError(400, `${campo} debe ser un número mayor o igual a 0`);
  return v;
};

/** Valida el cuerpo de una muestra y lo deja en el formato de la tabla. */
function validar(b, usuario) {
  if (!b || typeof b !== 'object') throw new HttpError(400, 'Cuerpo inválido');
  if (!Number.isInteger(b.cantidadIndividuos) || b.cantidadIndividuos < 0) throw new HttpError(400, 'cantidadIndividuos debe ser un entero mayor o igual a 0');
  if (!Number.isFinite(b.fechaHora) || b.fechaHora <= 0) throw new HttpError(400, 'fechaHora debe ser un epoch en milisegundos');
  const estado = b.estado ?? 'PENDIENTE';
  if (!ESTADOS.includes(estado)) throw new HttpError(400, `estado inválido (${ESTADOS.join(', ')})`);
  return {
    id_local: Number.isInteger(b.idLocal) ? b.idLocal : null,
    operador_rut: usuario.rut,
    operador: usuario.nombre,
    fecha_hora: b.fechaHora,
    centro: texto(b.centro, 'centro'),
    tren: texto(b.tren, 'tren'),
    linea: texto(b.linea, 'linea'),
    tramo: texto(b.tramo, 'tramo', { obligatorio: false }),
    profundidad_m: numeroOpcional(b.profundidadM, 'profundidadM'),
    talla_mm: numeroOpcional(b.tallaMm, 'tallaMm'),
    cantidad_individuos: b.cantidadIndividuos,
    estado,
    observaciones: texto(b.observaciones, 'observaciones', { obligatorio: false })
  };
}

function crearMuestrasApp(db, opciones, espejo = null) {
  migrar(db);
  const app = crearApp('muestras', opciones);
  const porId = (id) => db.prepare('SELECT * FROM muestras WHERE id = ?').get(id);
  const COLS = 'id_local, operador_rut, operador, fecha_hora, centro, tren, linea, tramo, profundidad_m, talla_mm, cantidad_individuos, estado, observaciones, actualizado_en';
  const PARAMS = '@id_local, @operador_rut, @operador, @fecha_hora, @centro, @tren, @linea, @tramo, @profundidad_m, @talla_mm, @cantidad_individuos, @estado, @observaciones, @actualizado_en';

  // Un operador solo modifica sus propias muestras; administrador y analista pueden modificar cualquiera.
  const puedeModificar = (u, m) => u.rol !== 'OPERADOR' || m.operador_rut === u.rut;

  // ---------- LEER ----------
  app.get('/muestras', requiereAuth, (req, res) => {
    const filtros = [];
    const p = {};
    if (req.query.estado) {
      if (!ESTADOS.includes(req.query.estado)) throw new HttpError(400, 'estado inválido');
      filtros.push('estado = @estado'); p.estado = req.query.estado;
    }
    if (req.query.centro) { filtros.push('centro = @centro'); p.centro = req.query.centro; }
    if (req.query.desde) { filtros.push('fecha_hora >= @desde'); p.desde = Number(req.query.desde); }
    // Para sincronización incremental: solo lo modificado después de este instante.
    if (req.query.modificadasDesde) { filtros.push('actualizado_en > @mod'); p.mod = Number(req.query.modificadasDesde); }
    const limite = Math.min(Number(req.query.limit) || 200, 1000);
    const where = filtros.length ? `WHERE ${filtros.join(' AND ')}` : '';
    const filas = db.prepare(`SELECT * FROM muestras ${where} ORDER BY fecha_hora DESC LIMIT ${limite}`).all(p);
    res.json(filas.map(salida));
  });

  app.get('/muestras/resumen', requiereAuth, (_req, res) => {
    const inicioDia = new Date(); inicioDia.setHours(0, 0, 0, 0);
    const porEstado = Object.fromEntries(ESTADOS.map((e) => [e, 0]));
    for (const r of db.prepare('SELECT estado, COUNT(*) AS n FROM muestras GROUP BY estado').all()) porEstado[r.estado] = Number(r.n);
    const total = Number(db.prepare('SELECT COUNT(*) AS n FROM muestras').get().n);
    const hoy = db.prepare('SELECT COALESCE(SUM(cantidad_individuos), 0) AS n FROM muestras WHERE fecha_hora >= ?').get(inicioDia.getTime());
    const prom = db.prepare('SELECT AVG(cantidad_individuos) AS p FROM muestras').get();
    res.json({ total, porEstado, individuosHoy: Number(hoy.n), promedioIndividuos: prom.p === null ? 0 : Math.round(prom.p * 10) / 10 });
  });

  app.get('/muestras/:id', requiereAuth, (req, res) => {
    const m = porId(Number(req.params.id));
    if (!m) throw new HttpError(404, 'Muestra no encontrada');
    res.json(salida(m));
  });

  // ---------- CREAR ----------
  app.post('/muestras', requiereAuth, requiereRol('ADMINISTRADOR', 'OPERADOR'), asincrono(async (req, res) => {
    const fila = { ...validar(req.body, req.usuario), actualizado_en: Date.now() };
    try {
      const info = db.prepare(`INSERT INTO muestras (${COLS}) VALUES (${PARAMS})`).run(fila);
      const creada = salida(porId(info.lastInsertRowid));
      if (espejo) await espejo([creada]);
      res.status(201).json(creada);
    } catch (e) {
      if (/UNIQUE/.test(e.message)) throw new HttpError(409, 'Ya existe una muestra con ese idLocal para este operador');
      throw e;
    }
}));

  // ---------- SINCRONIZAR (lote idempotente: crea o actualiza según (operador, idLocal)) ----------
  app.post('/muestras/sync', requiereAuth, requiereRol('ADMINISTRADOR', 'OPERADOR'), asincrono(async (req, res) => {
    if (!Array.isArray(req.body)) throw new HttpError(400, 'Se esperaba un arreglo JSON de muestras');
    if (req.body.length > 500) throw new HttpError(413, 'Máximo 500 muestras por lote');
    const filas = req.body.map((b, i) => {
      if (!Number.isInteger(b?.idLocal)) throw new HttpError(400, `Elemento ${i}: idLocal es obligatorio para sincronizar`);
      return validar(b, req.usuario);
    });
    const ahora = Date.now();
    const resultado = [];
    db.exec('BEGIN');
    try {
      for (const f of filas) {
        const existente = db.prepare('SELECT id FROM muestras WHERE operador_rut = ? AND id_local = ?').get(f.operador_rut, f.id_local);
        if (existente) {
          db.prepare(`UPDATE muestras SET fecha_hora=@fecha_hora, centro=@centro, tren=@tren, linea=@linea, tramo=@tramo,
            profundidad_m=@profundidad_m, talla_mm=@talla_mm, cantidad_individuos=@cantidad_individuos, estado=@estado,
            observaciones=@observaciones, actualizado_en=@actualizado_en WHERE id=@id`).run({ ...f, actualizado_en: ahora, id: existente.id });
          resultado.push({ idLocal: f.id_local, id: Number(existente.id), accion: 'actualizada' });
        } else {
          const info = db.prepare(`INSERT INTO muestras (${COLS}) VALUES (${PARAMS})`).run({ ...f, actualizado_en: ahora });
          resultado.push({ idLocal: f.id_local, id: Number(info.lastInsertRowid), accion: 'creada' });
        }
      }
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    if (espejo) await espejo(resultado.filter((x) => x.accion === 'creada').map((x) => salida(porId(x.id))));
    res.json(resultado);
  }));

  // ---------- ACTUALIZAR ----------
  app.put('/muestras/:id', requiereAuth, requiereRol('ADMINISTRADOR', 'OPERADOR'), (req, res) => {
    const id = Number(req.params.id);
    const actual = porId(id);
    if (!actual) throw new HttpError(404, 'Muestra no encontrada');
    if (!puedeModificar(req.usuario, actual)) throw new HttpError(403, 'Solo puedes modificar tus propias muestras');
    const f = validar(req.body, { rut: actual.operador_rut, nombre: actual.operador });
    db.prepare(`UPDATE muestras SET fecha_hora=@fecha_hora, centro=@centro, tren=@tren, linea=@linea, tramo=@tramo,
      profundidad_m=@profundidad_m, talla_mm=@talla_mm, cantidad_individuos=@cantidad_individuos, estado=@estado,
      observaciones=@observaciones, actualizado_en=@actualizado_en WHERE id=@id`).run({ ...f, actualizado_en: Date.now(), id });
    res.json(salida(porId(id)));
  });

  app.patch('/muestras/:id/estado', requiereAuth, (req, res) => {
    const id = Number(req.params.id);
    if (!ESTADOS.includes(req.body?.estado)) throw new HttpError(400, `estado inválido (${ESTADOS.join(', ')})`);
    const info = db.prepare('UPDATE muestras SET estado = ?, actualizado_en = ? WHERE id = ?').run(req.body.estado, Date.now(), id);
    if (info.changes === 0) throw new HttpError(404, 'Muestra no encontrada');
    res.json(salida(porId(id)));
  });

  // ---------- ELIMINAR ----------
  app.delete('/muestras/:id', requiereAuth, requiereRol('ADMINISTRADOR'), (req, res) => {
    const info = db.prepare('DELETE FROM muestras WHERE id = ?').run(Number(req.params.id));
    if (info.changes === 0) throw new HttpError(404, 'Muestra no encontrada');
    res.status(204).end();
  });

  return cerrarApp(app);
}

module.exports = { crearMuestrasApp, ESTADOS };
