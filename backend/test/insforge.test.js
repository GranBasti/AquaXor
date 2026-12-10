'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { abrirDb } = require('../shared/db');
const { crearAuthApp } = require('../auth-service/app');
const { crearMuestrasApp } = require('../muestras-service/app');
const { crearEspejoInsForge } = require('../muestras-service/insforge');
const { llamar, muestraEjemplo } = require('./helpers');

const escuchar = (app) => new Promise((r) => { const s = app.listen(0, () => r({ s, url: `http://127.0.0.1:${s.address().port}` })); });

/** InsForge falso: guarda lo que le llega. */
function insforgeFalso(codigo = 201) {
  const recibidos = [];
  const server = http.createServer((req, res) => {
    let cuerpo = '';
    req.on('data', (c) => (cuerpo += c));
    req.on('end', () => { recibidos.push({ url: req.url, auth: req.headers.authorization, filas: JSON.parse(cuerpo) }); res.statusCode = codigo; res.end('[]'); });
  });
  return new Promise((r) => server.listen(0, () => r({ server, recibidos, url: `http://127.0.0.1:${server.address().port}` })));
}

async function montar(codigoInsforge) {
  const ins = await insforgeFalso(codigoInsforge);
  const silencio = { error() {} };
  const espejo = crearEspejoInsForge({ url: ins.url, key: 'clave-anon', log: silencio });
  const auth = await escuchar(crearAuthApp(abrirDb(':memory:'), { silencioso: true }));
  const muestras = await escuchar(crearMuestrasApp(abrirDb(':memory:'), { silencioso: true }, espejo));
  return { ins, muestras, auth, cerrar: () => Promise.all([ins.server, auth.s, muestras.s].map((x) => new Promise((r) => x.close(r)))) };
}


test('sin INSFORGE_URL/KEY el espejo queda desactivado', () => {
  assert.equal(crearEspejoInsForge({}), null);
});

test('las muestras nuevas se copian a InsForge con Bearer y el formato de la tabla', async () => {
  const sys = await montar(201);
  const r0 = await llamar(sys.auth.url, '/auth/login', { metodo: 'POST', cuerpo: { rut: '222222222', password: 'oper123' } });
  const token = r0.json.token;
  const r = await llamar(sys.muestras.url, '/muestras/sync', { metodo: 'POST', token, cuerpo: [muestraEjemplo({ idLocal: 1 })] });
  assert.equal(r.status, 200);
  assert.equal(sys.ins.recibidos.length, 1);
  const rec = sys.ins.recibidos[0];
  assert.equal(rec.url, '/api/database/records/muestras');
  assert.equal(rec.auth, 'Bearer clave-anon');
  assert.equal(rec.filas[0].id_local, r.json[0].id);
  assert.equal(rec.filas[0].cantidad_individuos, 300);
  assert.equal(rec.filas[0].operador, 'Operario Demo');
  // reenviar la misma muestra la actualiza y NO la duplica en InsForge
  await llamar(sys.muestras.url, '/muestras/sync', { metodo: 'POST', token, cuerpo: [muestraEjemplo({ idLocal: 1, cantidadIndividuos: 310 })] });
  assert.equal(sys.ins.recibidos.length, 1);
  await sys.cerrar();
});

test('si InsForge falla, la muestra igual se guarda en el microservicio', async () => {
  const sys = await montar(500);
  const token = (await llamar(sys.auth.url, '/auth/login', { metodo: 'POST', cuerpo: { rut: '222222222', password: 'oper123' } })).json.token;
  const r = await llamar(sys.muestras.url, '/muestras', { metodo: 'POST', token, cuerpo: muestraEjemplo({ idLocal: 5 }) });
  assert.equal(r.status, 201);
  assert.equal((await llamar(sys.muestras.url, '/muestras', { token })).json.length, 1);
  await sys.cerrar();
});
