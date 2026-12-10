'use strict';
const express = require('express');
const { verificar } = require('./jwt');

class HttpError extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

const SECRETO = () => process.env.JWT_SECRET || 'aquaxor-dev-secret-cambiar-en-produccion';

/** App Express base: JSON, log de peticiones, /health y manejo de errores uniforme. */
function crearApp(nombre, { silencioso = false } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));
  if (!silencioso) {
    app.use((req, res, next) => {
      const t0 = Date.now();
      res.on('finish', () => console.log(`[${nombre}] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - t0} ms)`));
      next();
    });
  }
  app.get('/health', (_req, res) => res.json({ servicio: nombre, estado: 'ok' }));
  return app;
}

function cerrarApp(app) {
  app.use((_req, _res, next) => next(new HttpError(404, 'Ruta no encontrada')));
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido' });
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Error interno del servidor' : err.message });
  });
  return app;
}

/** Middleware: exige "Authorization: Bearer <jwt>" y deja el payload en req.usuario. */
function requiereAuth(req, _res, next) {
  const cab = req.get('authorization') || '';
  const token = cab.startsWith('Bearer ') ? cab.slice(7) : '';
  const payload = verificar(token, SECRETO());
  if (!payload) return next(new HttpError(401, 'Token ausente, inválido o expirado'));
  req.usuario = payload;
  next();
}

const requiereRol = (...roles) => (req, _res, next) =>
  roles.includes(req.usuario?.rol) ? next() : next(new HttpError(403, 'No tienes permisos para esta acción'));

const asincrono = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function arrancar(app, puerto, nombre) {
  return new Promise((resolve) => {
    const server = app.listen(puerto, () => {
      console.log(`[${nombre}] escuchando en el puerto ${server.address().port}`);
      resolve(server);
    });
  });
}

module.exports = { HttpError, SECRETO, crearApp, cerrarApp, requiereAuth, requiereRol, asincrono, arrancar };
