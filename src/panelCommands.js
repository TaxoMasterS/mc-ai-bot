/**
 * Cola de comandos del panel de control (data/panel/queue.json). El
 * navegador manda un comando dirigido a "todos", un clan, o un bot
 * específico; cada bot revisa en su propio tick si hay algo nuevo para él
 * y lo ejecuta con el MISMO parser/ejecutor de comandos que ya usa para el
 * chat del juego (commands.js) — no se duplica lógica, el panel es
 * simplemente otra fuente de comandos además del chat.
 */
const path = require('path');
const { readJson, updateJsonAtomic } = require('./lib/safeFile');

const FILE = path.join(__dirname, '..', 'data', 'panel', 'queue.json');
const MAX_ENTRIES = 100;

function empty() {
  return { commands: [] };
}

/** El panel llama esto para encolar un comando nuevo. */
function enqueue(target, text, by = 'panel') {
  return updateJsonAtomic(FILE, empty(), (data) => {
    data.commands = data.commands || [];
    if (data.commands.length > MAX_ENTRIES) data.commands = data.commands.slice(-MAX_ENTRIES);
    data.commands.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      target, text, by, createdAt: Date.now(), consumedBy: [],
    });
    return data;
  });
}

/**
 * Cada bot llama esto en su propio tick: devuelve los comandos nuevos que
 * le tocan (target = su nombre, su clan, o "todos") y todavía no consumió,
 * y los marca como consumidos POR ÉL (otros bots que también matcheen ese
 * mismo comando lo siguen viendo como pendiente hasta que les toque).
 */
function pollFor(botUsername, botClan) {
  let matched = [];
  updateJsonAtomic(FILE, empty(), (data) => {
    data.commands = data.commands || [];
    for (const cmd of data.commands) {
      const targets = String(cmd.target || 'todos').toLowerCase();
      const appliesToMe = targets === 'todos' || targets === botClan?.toLowerCase() || targets === botUsername?.toLowerCase();
      if (!appliesToMe) continue;
      if ((cmd.consumedBy || []).includes(botUsername)) continue;
      cmd.consumedBy = cmd.consumedBy || [];
      cmd.consumedBy.push(botUsername);
      matched.push(cmd);
    }
    return data;
  });
  return matched;
}

module.exports = { enqueue, pollFor };
