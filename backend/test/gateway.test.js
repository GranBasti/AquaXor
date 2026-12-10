'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { levantarSistema, llamar } = require('./helpers');
const { crearGateway } = require('../gateway/app');

test('el gateway reporta el estado de todos los servicios', async () => {
  const sys = await levantarSistema();
  const r = await llamar(sys.url, '/health');
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.servicios, { auth: 'ok', catalogo: 'ok', muestras: 'ok' });
  await sys.cerrar();
});

test('ruta desconocida -> 404 y JSON inválido -> 400', async () => {
  const sys = await levantarSistema();
  assert.equal((await llamar(sys.url, '/api/otra')).status, 404);
  const r = await fetch(`${sys.url}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{malo' });
  assert.equal(r.status, 400);
  await sys.cerrar();
});

test('si un servicio está caído el gateway responde 502 y /health 503', async () => {
  const sys = await levantarSistema();
  const app = crearGateway({ auth: 'http://127.0.0.1:1', catalogo: sys.urls.catalogo, muestras: sys.urls.muestras }, { silencioso: true });
  const server = await new Promise((res) => { const s = app.listen(0, () => res(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await llamar(base, '/api/auth/me')).status, 502);
  const h = await llamar(base, '/health');
  assert.equal(h.status, 503);
  assert.equal(h.json.servicios.auth, 'caído');
  await new Promise((r) => server.close(r));
  await sys.cerrar();
});

test('flujo completo: login → crear muestra → listar, todo vía gateway', async () => {
  const sys = await levantarSistema();
  const l = await llamar(sys.url, '/api/auth/login', { metodo: 'POST', cuerpo: { rut: '222222222', password: 'oper123' } });
  const token = l.json.token;
  const c = await llamar(sys.url, '/api/muestras', { metodo: 'POST', token, cuerpo: { idLocal: 1, fechaHora: Date.now(), centro: 'C', tren: 'T', linea: 'L', cantidadIndividuos: 5 } });
  assert.equal(c.status, 201);
  const lista = await llamar(sys.url, '/api/muestras', { token });
  assert.equal(lista.json.length, 1);
  await sys.cerrar();
});
