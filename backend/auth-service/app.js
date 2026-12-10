'use strict';
// Microservicio de autenticación y usuarios. Puerto por defecto: 4001.
const crypto = require('node:crypto');
const { crearApp, cerrarApp, requiereAuth, requiereRol, asincrono, HttpError, SECRETO } = require('../shared/http');
const { firmar } = require('../shared/jwt');
const { rutValido, normalizarRut } = require('../shared/rut');

const ROLES = ['ADMINISTRADOR', 'OPERADOR', 'ANALISTA'];

function hashPassword(password, sal = crypto.randomBytes(16).toString('hex')) {
  return `${sal}:${crypto.scryptSync(password, sal, 32).toString('hex')}`;
}
function passwordCorrecta(password, guardado) {
  const [sal, hash] = guardado.split(':');
  const calculado = crypto.scryptSync(password, sal, 32);
  const esperado = Buffer.from(hash, 'hex');
  return calculado.length === esperado.length && crypto.timingSafeEqual(calculado, esperado);
}

function migrar(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS usuarios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    rut TEXT NOT NULL UNIQUE,
    nombre TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    rol TEXT NOT NULL CHECK (rol IN ('ADMINISTRADOR','OPERADOR','ANALISTA')),
    activo INTEGER NOT NULL DEFAULT 1
  )`);
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM usuarios').get();
  if (n === 0) {
    const ins = db.prepare('INSERT INTO usuarios (rut, nombre, password_hash, rol) VALUES (?, ?, ?, ?)');
    ins.run('111111111', 'Admin AquaXor', hashPassword('admin123'), 'ADMINISTRADOR');
    ins.run('222222222', 'Operario Demo', hashPassword('oper123'), 'OPERADOR');
    ins.run('333333333', 'Analista Demo', hashPassword('analista123'), 'ANALISTA');
  }
}

const publico = (u) => ({ id: Number(u.id), rut: u.rut, nombre: u.nombre, rol: u.rol, activo: !!u.activo });

function validarUsuario(b, { parcial = false } = {}) {
  const rut = normalizarRut(b.rut);
  if (!parcial || b.rut !== undefined) if (!rutValido(rut)) throw new HttpError(400, 'RUT inválido');
  if (!parcial || b.nombre !== undefined) if (typeof b.nombre !== 'string' || !b.nombre.trim()) throw new HttpError(400, 'El nombre es obligatorio');
  if (!parcial || b.rol !== undefined) if (!ROLES.includes(b.rol)) throw new HttpError(400, `Rol inválido (${ROLES.join(', ')})`);
  if (!parcial || b.password !== undefined) if (typeof b.password !== 'string' || b.password.length < 6) throw new HttpError(400, 'La contraseña debe tener al menos 6 caracteres');
  return rut;
}

function crearAuthApp(db, opciones) {
  migrar(db);
  const app = crearApp('auth', opciones);

  app.post('/auth/login', asincrono((req, res) => {
    const rut = normalizarRut(req.body?.rut);
    const password = req.body?.password;
    if (!rut || typeof password !== 'string') throw new HttpError(400, 'Debes enviar rut y password');
    const u = db.prepare('SELECT * FROM usuarios WHERE rut = ? AND activo = 1').get(rut);
    if (!u || !passwordCorrecta(password, u.password_hash)) throw new HttpError(401, 'Credenciales inválidas');
    const usuario = publico(u);
    const token = firmar({ sub: usuario.id, rut: usuario.rut, nombre: usuario.nombre, rol: usuario.rol }, SECRETO());
    res.json({ token, usuario });
  }));

  app.get('/auth/me', requiereAuth, (req, res) => {
    const u = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(req.usuario.sub);
    if (!u) throw new HttpError(404, 'Usuario no encontrado');
    res.json(publico(u));
  });

  app.get('/usuarios', requiereAuth, requiereRol('ADMINISTRADOR'), (_req, res) => {
    res.json(db.prepare('SELECT * FROM usuarios ORDER BY nombre').all().map(publico));
  });

  app.post('/usuarios', requiereAuth, requiereRol('ADMINISTRADOR'), (req, res) => {
    const rut = validarUsuario(req.body);
    if (db.prepare('SELECT 1 FROM usuarios WHERE rut = ?').get(rut)) throw new HttpError(409, 'Ya existe un usuario con ese RUT');
    const r = db.prepare('INSERT INTO usuarios (rut, nombre, password_hash, rol) VALUES (?, ?, ?, ?)')
      .run(rut, req.body.nombre.trim(), hashPassword(req.body.password), req.body.rol);
    res.status(201).json(publico(db.prepare('SELECT * FROM usuarios WHERE id = ?').get(r.lastInsertRowid)));
  });

  app.put('/usuarios/:id', requiereAuth, requiereRol('ADMINISTRADOR'), (req, res) => {
    const id = Number(req.params.id);
    const actual = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(id);
    if (!actual) throw new HttpError(404, 'Usuario no encontrado');
    validarUsuario(req.body, { parcial: true });
    const nombre = req.body.nombre?.trim() ?? actual.nombre;
    const rol = req.body.rol ?? actual.rol;
    const activo = req.body.activo === undefined ? actual.activo : req.body.activo ? 1 : 0;
    const hash = req.body.password ? hashPassword(req.body.password) : actual.password_hash;
    db.prepare('UPDATE usuarios SET nombre = ?, rol = ?, activo = ?, password_hash = ? WHERE id = ?').run(nombre, rol, activo, hash, id);
    res.json(publico(db.prepare('SELECT * FROM usuarios WHERE id = ?').get(id)));
  });

  app.delete('/usuarios/:id', requiereAuth, requiereRol('ADMINISTRADOR'), (req, res) => {
    const id = Number(req.params.id);
    if (id === req.usuario.sub) throw new HttpError(400, 'No puedes eliminar tu propio usuario');
    const r = db.prepare('DELETE FROM usuarios WHERE id = ?').run(id);
    if (r.changes === 0) throw new HttpError(404, 'Usuario no encontrado');
    res.status(204).end();
  });

  return cerrarApp(app);
}

module.exports = { crearAuthApp, hashPassword, passwordCorrecta };
