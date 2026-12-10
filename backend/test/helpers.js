'use strict';
const { abrirDb } = require('../shared/db');
const { crearAuthApp } = require('../auth-service/app');
const { crearCatalogoApp } = require('../catalogo-service/app');
const { crearMuestrasApp } = require('../muestras-service/app');
const { crearGateway } = require('../gateway/app');

const escuchar = (app) => new Promise((resolve) => {
  const server = app.listen(0, () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }));
});

/** Levanta los 4 servicios en puertos libres con bases SQLite en memoria. */
async function levantarSistema() {
  const auth = await escuchar(crearAuthApp(abrirDb(':memory:'), { silencioso: true }));
  const catalogo = await escuchar(crearCatalogoApp(abrirDb(':memory:'), { silencioso: true }));
  const muestras = await escuchar(crearMuestrasApp(abrirDb(':memory:'), { silencioso: true }));
  const gateway = await escuchar(crearGateway({ auth: auth.url, catalogo: catalogo.url, muestras: muestras.url }, { silencioso: true }));
  return {
    url: gateway.url,
    urls: { auth: auth.url, catalogo: catalogo.url, muestras: muestras.url },
    cerrar: () => Promise.all([auth, catalogo, muestras, gateway].map((s) => new Promise((r) => s.server.close(r))))
  };
}

async function llamar(base, ruta, { metodo = 'GET', token, cuerpo } = {}) {
  const r = await fetch(`${base}${ruta}`, {
    method: metodo,
    headers: { ...(cuerpo !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined
  });
  const texto = await r.text();
  return { status: r.status, json: texto ? JSON.parse(texto) : null };
}

async function login(base, rut, password) {
  const r = await llamar(base, '/api/auth/login', { metodo: 'POST', cuerpo: { rut, password } });
  return r.json.token;
}

const muestraEjemplo = (extra = {}) => ({
  idLocal: 1, fechaHora: Date.now(), centro: 'Centro Bahía Azul', tren: 'Tren A', linea: 'Línea 1',
  tramo: 'T1 (0-5 m)', profundidadM: 4, tallaMm: 44, cantidadIndividuos: 300, estado: 'PENDIENTE', observaciones: 'ok', ...extra
});

module.exports = { levantarSistema, llamar, login, muestraEjemplo };
