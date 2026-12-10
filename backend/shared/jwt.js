'use strict';
// JWT HS256 mínimo con node:crypto (sin dependencias externas).
const crypto = require('node:crypto');

const b64 = (buf) => Buffer.from(buf).toString('base64url');
const firma = (data, secreto) => crypto.createHmac('sha256', secreto).update(data).digest('base64url');

function firmar(payload, secreto, expiraEnSeg = 12 * 3600) {
  const ahora = Math.floor(Date.now() / 1000);
  const cuerpo = { ...payload, iat: ahora, exp: ahora + expiraEnSeg };
  const data = `${b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${b64(JSON.stringify(cuerpo))}`;
  return `${data}.${firma(data, secreto)}`;
}

/** Devuelve el payload si el token es válido y no ha expirado; si no, null. */
function verificar(token, secreto) {
  if (typeof token !== 'string') return null;
  const partes = token.split('.');
  if (partes.length !== 3) return null;
  const esperada = Buffer.from(firma(`${partes[0]}.${partes[1]}`, secreto));
  const recibida = Buffer.from(partes[2]);
  if (esperada.length !== recibida.length || !crypto.timingSafeEqual(esperada, recibida)) return null;
  try {
    const payload = JSON.parse(Buffer.from(partes[1], 'base64url').toString());
    if (typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

module.exports = { firmar, verificar };
