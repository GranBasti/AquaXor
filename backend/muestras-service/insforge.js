'use strict';
// Espejo opcional: copia a InsForge las muestras NUEVAS que recibe el microservicio.
// Se activa con las variables INSFORGE_URL e INSFORGE_KEY (ver README).

const aFilaInsForge = (m) => ({
  id_local: m.id, // id del servidor: único entre todos los operadores
  fecha_hora: m.fechaHora,
  centro: m.centro,
  tren: m.tren,
  linea: m.linea,
  tramo: m.tramo,
  profundidad_m: m.profundidadM,
  talla_mm: m.tallaMm,
  cantidad_individuos: m.cantidadIndividuos,
  estado: m.estado,
  operador: m.operador,
  observaciones: m.observaciones
});

/** Devuelve una función async (muestras[]) → void, o null si InsForge no está configurado. */
function crearEspejoInsForge({ url, key, tabla = 'muestras', log = console } = {}) {
  if (!url || !key) return null;
  const base = url.replace(/\/+$/, '');
  return async (muestras) => {
    if (!muestras.length) return;
    try {
      const r = await fetch(`${base}/api/database/records/${tabla}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}`, prefer: 'return=minimal' },
        body: JSON.stringify(muestras.map(aFilaInsForge)),
        signal: AbortSignal.timeout(5000)
      });
      if (!r.ok) log.error(`[muestras] InsForge respondió ${r.status}: ${(await r.text()).slice(0, 200)}`);
    } catch (e) {
      log.error(`[muestras] No se pudo copiar a InsForge: ${e.message}`);
    }
  };
}

module.exports = { crearEspejoInsForge, aFilaInsForge };
