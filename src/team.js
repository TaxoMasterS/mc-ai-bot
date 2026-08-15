const fs = require('fs');
const path = require('path');

// Cada bot escribe su propio archivo (evita que dos procesos se pisen al
// escribir al mismo tiempo el mismo JSON compartido, que era un bug real).
const TEAM_DIR = path.join(__dirname, '..', 'data', 'team');
const STALE_MS = 30000; // un bot que no reporta en 30s se considera desconectado

function ensureDir() {
  if (!fs.existsSync(TEAM_DIR)) fs.mkdirSync(TEAM_DIR, { recursive: true });
}

function botFilePath(username) {
  return path.join(TEAM_DIR, `${username}.json`);
}

function loadBot(username) {
  ensureDir();
  const file = botFilePath(username);
  if (!fs.existsSync(file)) return { totals: {} };
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return { totals: {} };
  }
}

function saveBot(username, data) {
  ensureDir();
  fs.writeFileSync(botFilePath(username), JSON.stringify(data, null, 2));
}

function loadAllBots() {
  ensureDir();
  const result = {};
  for (const file of fs.readdirSync(TEAM_DIR)) {
    if (!file.endsWith('.json')) continue;
    const username = file.slice(0, -5);
    try {
      result[username] = JSON.parse(fs.readFileSync(path.join(TEAM_DIR, file), 'utf8'));
    } catch {
      // archivo corrupto/a medio escribir, se ignora esta vuelta
    }
  }
  return result;
}

/** Marca que el bot sigue vivo, su enfoque actual, su clan, y su estado (comida/equipo). */
function touch(username, focus, clan, status) {
  const data = loadBot(username);
  data.lastSeen = Date.now();
  data.focus = focus || null;
  if (clan) data.clan = clan;
  if (status) data.status = status;
  data.totals = data.totals || {};
  saveBot(username, data);
}

/** Suma al total acumulado de este bot lo que acaba de recolectar. */
function recordGathered(username, itemName, count) {
  if (!count) return;
  const data = loadBot(username);
  data.totals = data.totals || {};
  data.totals[itemName] = (data.totals[itemName] || 0) + count;
  data.lastSeen = Date.now();
  saveBot(username, data);
}

// Solo coordina (evita duplicar recurso) con bots del MISMO clan — clanes
// rivales compiten por recursos, no colaboran entre sí.
function activeFocuses(excludeUsername, clan) {
  const all = loadAllBots();
  const now = Date.now();
  const focuses = [];
  for (const [name, info] of Object.entries(all)) {
    if (name === excludeUsername) continue;
    if (now - (info.lastSeen || 0) > STALE_MS) continue;
    if (clan && info.clan && info.clan !== clan) continue;
    if (info.focus) focuses.push(info.focus);
  }
  return focuses;
}

/**
 * Dada una lista de recursos candidatos (en orden de preferencia), devuelve el
 * primero que ningún otro bot activo de tu mismo clan esté trabajando ahora
 * mismo. Si todos están ocupados, se queda con el preferido igual (mejor
 * duplicar que quedarse parado).
 */
function chooseFocus(username, candidates, clan) {
  const taken = activeFocuses(username, clan);
  const free = candidates.find((c) => !taken.includes(c));
  return free || candidates[0];
}

function clanTotals(clanName) {
  const all = loadAllBots();
  const totals = {};
  for (const info of Object.values(all)) {
    if (info.clan !== clanName) continue;
    for (const [item, count] of Object.entries(info.totals || {})) {
      totals[item] = (totals[item] || 0) + count;
    }
  }
  return totals;
}

/**
 * Puntaje simple de "dominio" para comparar clanes: recursos juntados +
 * bajas en combate valen bastante más que un solo bloque (matar a un rival
 * pesa más para "quién domina" que juntar un tronco más).
 */
function clanScore(clanName) {
  const totals = clanTotals(clanName);
  const resourceCount = Object.entries(totals)
    .filter(([item]) => item !== 'kills')
    .reduce((sum, [, count]) => sum + count, 0);
  const kills = totals.kills || 0;
  return resourceCount + kills * 15;
}

function allClanNames() {
  const all = loadAllBots();
  return [...new Set(Object.values(all).map((info) => info.clan).filter(Boolean))];
}

function teamTotals() {
  const all = loadAllBots();
  const totals = {};
  for (const info of Object.values(all)) {
    for (const [item, count] of Object.entries(info.totals || {})) {
      totals[item] = (totals[item] || 0) + count;
    }
  }
  return totals;
}

function teamSummary() {
  const all = loadAllBots();
  const now = Date.now();
  const active = Object.entries(all)
    .filter(([, info]) => now - (info.lastSeen || 0) <= STALE_MS)
    .map(([name, info]) => `${name}(${info.focus || '?'})`);
  return { active, totals: teamTotals() };
}

/**
 * Evalúa qué le falta al CLAN como conjunto ahora mismo (no a este bot en
 * particular) para decidir en qué conviene enfocarse: si en promedio están
 * con poca comida, prioriza granjas; si les falta equipo (espada/armadura o
 * pico bueno), prioriza minería. Esto es lo que hace que los bots roten de
 * tarea solos según la necesidad real, en vez de tener un rol fijo.
 */
function assessClanNeed(clanName) {
  const all = loadAllBots();
  const now = Date.now();
  const mates = Object.values(all).filter(
    (info) => info.clan === clanName && now - (info.lastSeen || 0) <= STALE_MS && info.status,
  );
  if (mates.length < 2) return null; // muy pocos datos todavía, no fuerces nada

  const avgFood = mates.reduce((sum, m) => sum + (m.status.food ?? 20), 0) / mates.length;
  const withSword = mates.filter((m) => m.status.hasSword).length / mates.length;
  const withArmor = mates.filter((m) => (m.status.armorPieces ?? 0) >= 2).length / mates.length;

  if (avgFood < 12) return 'comida';
  if (withSword < 0.5 || withArmor < 0.5) return 'equipo';
  return null;
}

module.exports = {
  touch, recordGathered, chooseFocus, teamTotals, teamSummary, assessClanNeed,
  clanTotals, clanScore, allClanNames,
};
