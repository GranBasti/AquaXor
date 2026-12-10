'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { levantarSistema, llamar, login } = require('./helpers');

let sys, admin, op;
test.before(async () => {
  sys = await levantarSistema();
  admin = await login(sys.url, '111111111', 'admin123');
  op = await login(sys.url, '222222222', 'oper123');
});
test.after(() => sys.cerrar());

test('el catálogo requiere autenticación', async () => {
  assert.equal((await llamar(sys.url, '/api/catalogo')).status, 401);
});
test('devuelve el árbol centro → tren → línea sembrado', async () => {
  const r = await llamar(sys.url, '/api/catalogo', { token: op });
  assert.equal(r.status, 200);
  assert.equal(r.json.centros.length, 2);
  assert.equal(r.json.centros[0].trenes.length, 2);
  assert.equal(r.json.centros[0].trenes[0].lineas.length, 3);
});
test('un operador no puede modificar el catálogo', async () => {
  const r = await llamar(sys.url, '/api/catalogo/centros', { metodo: 'POST', token: op, cuerpo: { nombre: 'X' } });
  assert.equal(r.status, 403);
});
test('crear, renombrar y eliminar un centro', async () => {
  const c = await llamar(sys.url, '/api/catalogo/centros', { metodo: 'POST', token: admin, cuerpo: { nombre: 'Centro Nuevo' } });
  assert.equal(c.status, 201);
  const dup = await llamar(sys.url, '/api/catalogo/centros', { metodo: 'POST', token: admin, cuerpo: { nombre: 'Centro Nuevo' } });
  assert.equal(dup.status, 409);
  const mod = await llamar(sys.url, `/api/catalogo/centros/${c.json.id}`, { metodo: 'PUT', token: admin, cuerpo: { nombre: 'Centro Renombrado' } });
  assert.equal(mod.json.nombre, 'Centro Renombrado');
  assert.equal((await llamar(sys.url, `/api/catalogo/centros/${c.json.id}`, { metodo: 'DELETE', token: admin })).status, 204);
});
test('no se elimina un centro con trenes asociados', async () => {
  const r = await llamar(sys.url, '/api/catalogo/centros/1', { metodo: 'DELETE', token: admin });
  assert.equal(r.status, 409);
});
test('crear tren y línea validando el padre', async () => {
  assert.equal((await llamar(sys.url, '/api/catalogo/trenes', { metodo: 'POST', token: admin, cuerpo: { nombre: 'Tren C', centroId: 999 } })).status, 400);
  const t = await llamar(sys.url, '/api/catalogo/trenes', { metodo: 'POST', token: admin, cuerpo: { nombre: 'Tren C', centroId: 1 } });
  assert.equal(t.status, 201);
  const l = await llamar(sys.url, '/api/catalogo/lineas', { metodo: 'POST', token: admin, cuerpo: { nombre: 'Línea 9', trenId: t.json.id } });
  assert.equal(l.status, 201);
  assert.equal(l.json.trenId, t.json.id);
});
