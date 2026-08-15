/**
 * Capa de reservas sobre los recursos del clan. Los recursos "de verdad"
 * viven repartidos en los inventarios de cada bot (no hay un cofre mágico
 * compartido) — team.clanTotals() ya suma cuánto juntó el clan en total.
 * Esto agrega, ENCIMA de esa suma, un libro de reservas para que dos tareas
 * no cuenten con el mismo hierro al mismo tiempo (ej: "portal" y "armadura"
 * peleando por los mismos 10 lingotes).
 *
 * Es un acuerdo contable entre tareas, no una verdad física del inventario
 * — sirve para coordinar decisiones, no reemplaza que el bot igual tenga que
 * ir físicamente a buscar/depositar el item.
 */
const path = require('path');
const { readJson, updateJsonAtomic } = require('./lib/safeFile');
const team = require('./team');

const ECONOMY_DIR = path.join(__dirname, '..', 'data', 'economy');

function file(clan) {
  return path.join(ECONOMY_DIR, `${clan}.json`);
}

function empty() {
  return { reserved: {} };
}

/** Cuánto hay disponible de un recurso: lo juntado por el clan menos lo ya reservado por otras tareas. */
function available(clan, item) {
  const totals = team.clanTotals(clan);
  const data = readJson(file(clan), empty());
  const total = totals[item] || 0;
  const reserved = data.reserved?.[item] || 0;
  return Math.max(0, total - reserved);
}

/** Reserva una cantidad para una tarea/dueño específico. Devuelve false si no alcanza. */
function reserveResource(clan, item, amount, holder) {
  let ok = false;
  updateJsonAtomic(file(clan), empty(), (data) => {
    data.reserved = data.reserved || {};
    const totals = team.clanTotals(clan);
    const currentlyReserved = data.reserved[item] || 0;
    if ((totals[item] || 0) - currentlyReserved < amount) { ok = false; return data; }

    data.reservations = data.reservations || {};
    data.reservations[holder] = data.reservations[holder] || {};
    data.reservations[holder][item] = (data.reservations[holder][item] || 0) + amount;
    data.reserved[item] = currentlyReserved + amount;
    ok = true;
    return data;
  });
  return ok;
}

function releaseResource(clan, item, amount, holder) {
  updateJsonAtomic(file(clan), empty(), (data) => {
    data.reserved = data.reserved || {};
    data.reservations = data.reservations || {};
    const held = data.reservations[holder]?.[item] || 0;
    const releaseAmount = Math.min(held, amount);
    if (releaseAmount <= 0) return data;

    data.reservations[holder][item] = held - releaseAmount;
    data.reserved[item] = Math.max(0, (data.reserved[item] || 0) - releaseAmount);
    return data;
  });
}

/** Consume (gasta) una reserva ya hecha, ej. al terminar de usarla en una construcción. */
function consumeResource(clan, item, amount, holder) {
  releaseResource(clan, item, amount, holder); // ya no está "reservado", simplemente se gastó
}

function releaseAllFor(clan, holder) {
  updateJsonAtomic(file(clan), empty(), (data) => {
    data.reservations = data.reservations || {};
    const held = data.reservations[holder] || {};
    data.reserved = data.reserved || {};
    for (const [item, amount] of Object.entries(held)) {
      data.reserved[item] = Math.max(0, (data.reserved[item] || 0) - amount);
    }
    data.reservations[holder] = {};
    return data;
  });
}

module.exports = { available, reserveResource, releaseResource, consumeResource, releaseAllFor };
