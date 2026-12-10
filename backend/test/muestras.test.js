'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { levantarSistema, llamar, login, muestraEjemplo } = require('./helpers');

let sys, admin, op, analista;
test.before(async () => {
  sys = await levantarSistema();
  admin = await login(sys.url, '111111111', 'admin123');
  op = await login(sys.url, '222222222', 'oper123');
  analista = await login(sys.url, '333333333', 'analista123');
});
test.after(() => sys.cerrar());

const M = '/api/muestras';

test('sin token -> 401', async () => {
  assert.equal((await llamar(sys.url, M)).status, 401);
});

test('crear muestra: el operador sale del token, no del cuerpo', async () => {
  const r = await llamar(sys.url, M, { metodo: 'POST', token: op, cuerpo: muestraEjemplo({ operadorRut: '111111111' }) });
  assert.equal(r.status, 201);
  assert.equal(r.json.operadorRut, '222222222');
  assert.equal(r.json.operador, 'Operario Demo');
  assert.equal(r.json.cantidadIndividuos, 300);
});

test('el analista no puede crear muestras', async () => {
  const r = await llamar(sys.url, M, { metodo: 'POST', token: analista, cuerpo: muestraEjemplo({ idLocal: 50 }) });
  assert.equal(r.status, 403);
});

test('validaciones: datos inválidos -> 400', async () => {
  const malos = [{ cantidadIndividuos: -1 }, { cantidadIndividuos: 'x' }, { fechaHora: 0 }, { estado: 'RARO' }, { centro: '' }, { profundidadM: -3 }];
  for (const malo of malos) {
    const r = await llamar(sys.url, M, { metodo: 'POST', token: op, cuerpo: muestraEjemplo({ idLocal: 99, ...malo }) });
    assert.equal(r.status, 400, JSON.stringify(malo));
  }
});

test('sync es idempotente: crea la primera vez y actualiza la segunda', async () => {
  const lote = [muestraEjemplo({ idLocal: 10, cantidadIndividuos: 100 }), muestraEjemplo({ idLocal: 11, cantidadIndividuos: 200 })];
  const a = await llamar(sys.url, `${M}/sync`, { metodo: 'POST', token: op, cuerpo: lote });
  assert.equal(a.status, 200);
  assert.deepEqual(a.json.map((x) => x.accion), ['creada', 'creada']);
  lote[0].cantidadIndividuos = 111;
  lote[1].estado = 'APROBADA';
  const b = await llamar(sys.url, `${M}/sync`, { metodo: 'POST', token: op, cuerpo: lote });
  assert.deepEqual(b.json.map((x) => x.accion), ['actualizada', 'actualizada']);
  assert.equal(b.json[0].id, a.json[0].id);
  const leida = await llamar(sys.url, `${M}/${a.json[0].id}`, { token: op });
  assert.equal(leida.json.cantidadIndividuos, 111);
});

test('sync rechaza lotes inválidos y no guarda nada (transacción)', async () => {
  const antes = (await llamar(sys.url, M, { token: op })).json.length;
  const r = await llamar(sys.url, `${M}/sync`, { metodo: 'POST', token: op, cuerpo: [muestraEjemplo({ idLocal: 20 }), muestraEjemplo({ idLocal: 21, cantidadIndividuos: -5 })] });
  assert.equal(r.status, 400);
  assert.equal((await llamar(sys.url, M, { token: op })).json.length, antes);
  assert.equal((await llamar(sys.url, `${M}/sync`, { metodo: 'POST', token: op, cuerpo: { no: 'arreglo' } })).status, 400);
  assert.equal((await llamar(sys.url, `${M}/sync`, { metodo: 'POST', token: op, cuerpo: [muestraEjemplo({ idLocal: undefined })] })).status, 400);
});

test('actualizar (PUT) y permisos sobre muestras ajenas', async () => {
  const c = await llamar(sys.url, M, { metodo: 'POST', token: admin, cuerpo: muestraEjemplo({ idLocal: 30 }) });
  // el operador no puede tocar la muestra del administrador
  const ajeno = await llamar(sys.url, `${M}/${c.json.id}`, { metodo: 'PUT', token: op, cuerpo: muestraEjemplo({ cantidadIndividuos: 1 }) });
  assert.equal(ajeno.status, 403);
  const ok = await llamar(sys.url, `${M}/${c.json.id}`, { metodo: 'PUT', token: admin, cuerpo: muestraEjemplo({ idLocal: 30, cantidadIndividuos: 350, observaciones: 'recontada' }) });
  assert.equal(ok.json.cantidadIndividuos, 350);
  assert.equal(ok.json.observaciones, 'recontada');
  assert.equal((await llamar(sys.url, `${M}/9999`, { metodo: 'PUT', token: admin, cuerpo: muestraEjemplo() })).status, 404);
});

test('PATCH estado: el analista revisa muestras', async () => {
  const c = await llamar(sys.url, M, { metodo: 'POST', token: op, cuerpo: muestraEjemplo({ idLocal: 40 }) });
  const r = await llamar(sys.url, `${M}/${c.json.id}/estado`, { metodo: 'PATCH', token: analista, cuerpo: { estado: 'OBSERVADA' } });
  assert.equal(r.json.estado, 'OBSERVADA');
  assert.equal((await llamar(sys.url, `${M}/${c.json.id}/estado`, { metodo: 'PATCH', token: analista, cuerpo: { estado: 'XX' } })).status, 400);
});

test('filtros por estado y sincronización incremental', async () => {
  const aprobadas = await llamar(sys.url, `${M}?estado=APROBADA`, { token: op });
  assert.ok(aprobadas.json.length >= 1);
  assert.ok(aprobadas.json.every((m) => m.estado === 'APROBADA'));
  assert.equal((await llamar(sys.url, `${M}?estado=RARO`, { token: op })).status, 400);
  const futuro = await llamar(sys.url, `${M}?modificadasDesde=${Date.now() + 100000}`, { token: op });
  assert.equal(futuro.json.length, 0);
  const todo = await llamar(sys.url, `${M}?modificadasDesde=0`, { token: op });
  assert.ok(todo.json.length > 0);
});

test('resumen agrega totales por estado', async () => {
  const r = await llamar(sys.url, `${M}/resumen`, { token: op });
  assert.equal(r.status, 200);
  const suma = Object.values(r.json.porEstado).reduce((a, b) => a + b, 0);
  assert.equal(suma, r.json.total);
  assert.ok(r.json.individuosHoy > 0);
});

test('solo el administrador elimina', async () => {
  const c = await llamar(sys.url, M, { metodo: 'POST', token: op, cuerpo: muestraEjemplo({ idLocal: 60 }) });
  assert.equal((await llamar(sys.url, `${M}/${c.json.id}`, { metodo: 'DELETE', token: op })).status, 403);
  assert.equal((await llamar(sys.url, `${M}/${c.json.id}`, { metodo: 'DELETE', token: admin })).status, 204);
  assert.equal((await llamar(sys.url, `${M}/${c.json.id}`, { token: admin })).status, 404);
});
