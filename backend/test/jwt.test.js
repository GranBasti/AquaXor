'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { firmar, verificar } = require('../shared/jwt');
const { rutValido, normalizarRut } = require('../shared/rut');

test('un token firmado se verifica y conserva el payload', () => {
  const t = firmar({ sub: 7, rol: 'OPERADOR' }, 'secreto');
  assert.equal(verificar(t, 'secreto').sub, 7);
});
test('un token con otra clave es rechazado', () => {
  assert.equal(verificar(firmar({ sub: 1 }, 'a'), 'b'), null);
});
test('un token expirado es rechazado', () => {
  assert.equal(verificar(firmar({ sub: 1 }, 'a', -10), 'a'), null);
});
test('un token manipulado es rechazado', () => {
  const [h, p, s] = firmar({ sub: 1, rol: 'OPERADOR' }, 'a').split('.');
  const falso = Buffer.from(JSON.stringify({ sub: 1, rol: 'ADMINISTRADOR', exp: 9999999999 })).toString('base64url');
  assert.equal(verificar(`${h}.${falso}.${s}`, 'a'), null);
  assert.equal(verificar('basura', 'a'), null);
  assert.equal(verificar(undefined, 'a'), null);
});
test('RUT: válidos, inválidos y normalización', () => {
  assert.ok(rutValido('111111111'));
  assert.ok(!rutValido('111111112'));
  assert.ok(!rutValido('abc'));
  assert.equal(normalizarRut('11.111.111-1'), '111111111');
});
