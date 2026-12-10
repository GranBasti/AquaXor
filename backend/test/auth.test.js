'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { levantarSistema, llamar, login } = require('./helpers');

let sys;
test.before(async () => { sys = await levantarSistema(); });
test.after(() => sys.cerrar());

test('login correcto devuelve token y usuario sin hash', async () => {
  const r = await llamar(sys.url, '/api/auth/login', { metodo: 'POST', cuerpo: { rut: '111111111', password: 'admin123' } });
  assert.equal(r.status, 200);
  assert.ok(r.json.token);
  assert.equal(r.json.usuario.rol, 'ADMINISTRADOR');
  assert.equal(r.json.usuario.passwordHash, undefined);
  assert.equal(r.json.usuario.password_hash, undefined);
});
test('login acepta el RUT con puntos y guion', async () => {
  const r = await llamar(sys.url, '/api/auth/login', { metodo: 'POST', cuerpo: { rut: '22.222.222-2', password: 'oper123' } });
  assert.equal(r.status, 200);
});
test('login con contraseña incorrecta -> 401', async () => {
  const r = await llamar(sys.url, '/api/auth/login', { metodo: 'POST', cuerpo: { rut: '111111111', password: 'mala' } });
  assert.equal(r.status, 401);
});
test('login sin datos -> 400', async () => {
  const r = await llamar(sys.url, '/api/auth/login', { metodo: 'POST', cuerpo: {} });
  assert.equal(r.status, 400);
});
test('/auth/me exige token y devuelve el usuario', async () => {
  assert.equal((await llamar(sys.url, '/api/auth/me')).status, 401);
  const token = await login(sys.url, '222222222', 'oper123');
  const r = await llamar(sys.url, '/api/auth/me', { token });
  assert.equal(r.json.nombre, 'Operario Demo');
});
test('solo el administrador gestiona usuarios', async () => {
  const op = await login(sys.url, '222222222', 'oper123');
  assert.equal((await llamar(sys.url, '/api/usuarios', { token: op })).status, 403);
  const admin = await login(sys.url, '111111111', 'admin123');
  const lista = await llamar(sys.url, '/api/usuarios', { token: admin });
  assert.equal(lista.json.length, 3);
});
test('crear, editar y eliminar un usuario', async () => {
  const admin = await login(sys.url, '111111111', 'admin123');
  const nuevo = await llamar(sys.url, '/api/usuarios', { metodo: 'POST', token: admin, cuerpo: { rut: '12345678-5', nombre: 'Nuevo', password: 'clave123', rol: 'OPERADOR' } });
  assert.equal(nuevo.status, 201);
  const dup = await llamar(sys.url, '/api/usuarios', { metodo: 'POST', token: admin, cuerpo: { rut: '123456785', nombre: 'Otro', password: 'clave123', rol: 'OPERADOR' } });
  assert.equal(dup.status, 409);
  const mod = await llamar(sys.url, `/api/usuarios/${nuevo.json.id}`, { metodo: 'PUT', token: admin, cuerpo: { rol: 'ANALISTA', activo: false } });
  assert.equal(mod.json.rol, 'ANALISTA');
  assert.equal(mod.json.activo, false);
  // un usuario inactivo ya no puede entrar
  assert.equal((await llamar(sys.url, '/api/auth/login', { metodo: 'POST', cuerpo: { rut: '123456785', password: 'clave123' } })).status, 401);
  assert.equal((await llamar(sys.url, `/api/usuarios/${nuevo.json.id}`, { metodo: 'DELETE', token: admin })).status, 204);
});
test('validaciones al crear usuario', async () => {
  const admin = await login(sys.url, '111111111', 'admin123');
  const base = { rut: '123456785', nombre: 'X', password: 'clave123', rol: 'OPERADOR' };
  for (const malo of [{ rut: '1' }, { nombre: '' }, { rol: 'REY' }, { password: '123' }]) {
    const r = await llamar(sys.url, '/api/usuarios', { metodo: 'POST', token: admin, cuerpo: { ...base, ...malo } });
    assert.equal(r.status, 400, JSON.stringify(malo));
  }
});
