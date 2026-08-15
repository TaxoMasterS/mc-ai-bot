const fs = require('fs');
const path = require('path');

const TEAM_DIR = path.join(__dirname, '..', 'data', 'team');
const WAR_FILE = path.join(__dirname, '..', 'data', 'war.json');

function ensureDataDir() {
  const dir = path.dirname(WAR_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function loadWars() {
  ensureDataDir();
  if (!fs.existsSync(WAR_FILE)) return [];
  try {
    return JSON.parse(fs.readFileSync(WAR_FILE, 'utf8'));
  } catch {
    return [];
  }
}

function saveWars(wars) {
  ensureDataDir();
  fs.writeFileSync(WAR_FILE, JSON.stringify(wars, null, 2));
}

function pairKey(a, b) {
  return [a, b].sort().join('::');
}

function declareWar(clanA, clanB) {
  if (!clanA || !clanB || clanA === clanB) return;
  const wars = loadWars();
  const key = pairKey(clanA, clanB);
  if (!wars.includes(key)) wars.push(key);
  saveWars(wars);
}

function endWar(clanA, clanB) {
  const key = pairKey(clanA, clanB);
  saveWars(loadWars().filter((w) => w !== key));
}

function isAtWar(clanA, clanB) {
  if (!clanA || !clanB || clanA === clanB) return false;
  return loadWars().includes(pairKey(clanA, clanB));
}

/** Averigua el clan de un jugador leyendo su propio archivo de estado (si es un bot). */
function getClanOf(username) {
  const file = path.join(TEAM_DIR, `${username}.json`);
  if (!fs.existsSync(file)) return null;
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return data.clan || null;
  } catch {
    return null;
  }
}

function listClans() {
  if (!fs.existsSync(TEAM_DIR)) return {};
  const now = Date.now();
  const result = {};
  for (const file of fs.readdirSync(TEAM_DIR)) {
    if (!file.endsWith('.json')) continue;
    const username = file.slice(0, -5);
    try {
      const data = JSON.parse(fs.readFileSync(path.join(TEAM_DIR, file), 'utf8'));
      const clan = data.clan || 'sinclan';
      const alive = now - (data.lastSeen || 0) <= 30000;
      result[clan] = result[clan] || [];
      result[clan].push(alive ? username : `${username}(desconectado)`);
    } catch {
      // ignorar archivo corrupto
    }
  }
  return result;
}

module.exports = { declareWar, endWar, isAtWar, getClanOf, listClans, loadWars };
