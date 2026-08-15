/**
 * Snapshot en vivo del "cerebro" de cada bot (data/telemetry/<username>.json)
 * — un archivo por bot, reescrito una vez por tick de decisión. Es la
 * fuente de datos REAL que después lee el servidor de WebSocket
 * (visualServer.js) para mostrarla en el navegador. No se inventa nada acá:
 * todo lo que se escribe es exactamente lo que el bot calculó ese tick.
 */
const path = require('path');
const { writeJsonAtomic } = require('./lib/safeFile');

const DIR = path.join(__dirname, '..', 'data', 'telemetry');

function write(username, snapshot) {
  try {
    writeJsonAtomic(path.join(DIR, `${username}.json`), { ...snapshot, updatedAt: Date.now() });
  } catch {
    // la telemetría es informativa — si falla escribirla no debe tumbar al bot
  }
}

module.exports = { write };
