'use strict';
// API Gateway: único punto de entrada para la app móvil (puerto 4000).
//   /api/auth/*      -> auth-service      (/auth/*)
//   /api/usuarios/*  -> auth-service      (/usuarios/*)
//   /api/catalogo/*  -> catalogo-service  (/catalogo/*)
//   /api/muestras/*  -> muestras-service  (/muestras/*)
const express = require('express');

function crearGateway(destinos, { silencioso = false } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.raw({ type: () => true, limit: '2mb' }));

  if (!silencioso) {
    app.use((req, res, next) => {
      const t0 = Date.now();
      res.on('finish', () => console.log(`[gateway] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - t0} ms)`));
      next();
    });
  }

  const rutas = [
    ['/api/auth', destinos.auth, '/auth'],
    ['/api/usuarios', destinos.auth, '/usuarios'],
    ['/api/catalogo', destinos.catalogo, '/catalogo'],
    ['/api/muestras', destinos.muestras, '/muestras']
  ];

  app.get('/health', async (_req, res) => {
    const estado = {};
    await Promise.all(Object.entries(destinos).map(async ([nombre, base]) => {
      try {
        const r = await fetch(`${base}/health`, { signal: AbortSignal.timeout(2000) });
        estado[nombre] = r.ok ? 'ok' : `error ${r.status}`;
      } catch {
        estado[nombre] = 'caído';
      }
    }));
    const todosOk = Object.values(estado).every((v) => v === 'ok');
    res.status(todosOk ? 200 : 503).json({ servicio: 'gateway', estado: todosOk ? 'ok' : 'degradado', servicios: estado });
  });

  app.use(async (req, res) => {
    const ruta = rutas.find(([prefijo]) => req.path === prefijo || req.path.startsWith(`${prefijo}/`));
    if (!ruta) return res.status(404).json({ error: 'Ruta no encontrada' });
    const [prefijo, base, destino] = ruta;
    const url = `${base}${destino}${req.originalUrl.slice(prefijo.length)}`;
    const cabeceras = {};
    for (const h of ['authorization', 'content-type', 'accept']) if (req.headers[h]) cabeceras[h] = req.headers[h];
    try {
      const tieneCuerpo = !['GET', 'HEAD'].includes(req.method) && req.body?.length;
      const r = await fetch(url, {
        method: req.method,
        headers: cabeceras,
        body: tieneCuerpo ? req.body : undefined,
        signal: AbortSignal.timeout(10000)
      });
      res.status(r.status);
      const tipo = r.headers.get('content-type');
      if (tipo) res.set('content-type', tipo);
      res.send(Buffer.from(await r.arrayBuffer()));
    } catch {
      res.status(502).json({ error: 'El servicio no está disponible' });
    }
  });

  return app;
}

module.exports = { crearGateway };
