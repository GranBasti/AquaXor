'use strict';
/** Valida un RUT chileno sin puntos ni guion (ej. 111111111). */
function rutValido(rut) {
  if (!/^\d{7,8}[\dK]$/.test(rut)) return false;
  const cuerpo = rut.slice(0, -1);
  const dv = rut.slice(-1);
  let suma = 0;
  let factor = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += Number(cuerpo[i]) * factor;
    factor = factor === 7 ? 2 : factor + 1;
  }
  const r = 11 - (suma % 11);
  const esperado = r === 11 ? '0' : r === 10 ? 'K' : String(r);
  return dv === esperado;
}
const normalizarRut = (s) => String(s ?? '').replace(/[.\-\s]/g, '').toUpperCase();
module.exports = { rutValido, normalizarRut };
