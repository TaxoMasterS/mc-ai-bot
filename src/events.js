/**
 * Bus de eventos del clan. Como cada bot es un proceso Node separado, no hay
 * memoria compartida real — el "bus" es un archivo JSONL append-only
 * (data/events/<clan>.jsonl) que todos los bots pueden escribir (publish) y
 * leer desde el último punto que vieron (poll). fs.appendFileSync es
 * atómico para líneas cortas en POSIX, así que no hace falta lock para
 * publicar.
 *
 * Tipos de evento usados en el proyecto (ver sección 29 del spec):
 * ENEMY_DETECTED, BOT_DIED, RESOURCE_FOUND, RESOURCE_DEPLETED,
 * TASK_COMPLETED, TASK_FAILED, BASE_ATTACKED, FORTRESS_FOUND,
 * PORTAL_CREATED, END_CITY_FOUND, ELYTRA_FOUND
 */
const fs = require('fs');
const path = require('path');
const { appendLine, ensureDir } = require('./lib/safeFile');

const EVENTS_DIR = path.join(__dirname, '..', 'data', 'events');
const MAX_LINES = 500; // si el log crece más que esto, se recorta (no hace falta historial infinito)

function file(clan) {
  return path.join(EVENTS_DIR, `${clan}.jsonl`);
}

function publish(clan, type, payload = {}, by = null) {
  appendLine(file(clan), { type, payload, by, at: Date.now() });
  maybeTrim(clan);
}

/**
 * Recorta el log de eventos si se puso muy largo. Cualquier bot que lo note
 * lo hace — no hace falta un proceso dedicado, es barato comparado con lo
 * poco frecuente que pasa.
 */
function maybeTrim(clan) {
  const f = file(clan);
  if (!fs.existsSync(f)) return;
  const lines = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean);
  if (lines.length <= MAX_LINES) return;
  const kept = lines.slice(lines.length - MAX_LINES);
  fs.writeFileSync(f, `${kept.join('\n')}\n`);
}

function readAll(clan) {
  const f = file(clan);
  if (!fs.existsSync(f)) return [];
  return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((line) => {
    try { return JSON.parse(line); } catch { return null; }
  }).filter(Boolean);
}

/**
 * Crea un "lector" con memoria propia (en el proceso del bot, no en disco):
 * cada llamada a poll() devuelve solo los eventos nuevos desde la última vez
 * que ESE bot los leyó. Un bot que se conecta después no ve historia vieja,
 * lo cual está bien — no necesita reaccionar a algo que ya pasó hace rato.
 */
function createReader(clan) {
  let seen = readAll(clan).length; // arranca al final: solo eventos futuros
  return {
    poll(filterTypes = null) {
      const all = readAll(clan);
      const fresh = all.slice(seen);
      seen = all.length;
      if (!filterTypes) return fresh;
      return fresh.filter((e) => filterTypes.includes(e.type));
    },
  };
}

module.exports = { publish, readAll, createReader };
