/**
 * Escuadrones temporales de combate (data/squads/<clan>.json). Cuando varios
 * bots del mismo clan detectan al mismo rival, en vez de que cada uno vaya
 * directo al choque por su cuenta, se agrupan bajo UN escuadrón por
 * objetivo y se reparten roles: el primero en llegar es líder y ATACANTE;
 * los siguientes se reparten flancos, soporte, y reserva. Si el líder muere
 * o se desconecta, el siguiente miembro asume el liderazgo solo.
 */
const path = require('path');
const { updateJsonAtomic } = require('./lib/safeFile');

const SQUADS_DIR = path.join(__dirname, '..', 'data', 'squads');
const SQUAD_TIMEOUT_MS = 30 * 1000; // si nadie lo toca en 30s, se da por disuelto (bots muertos/dispersos)
const ROLE_ORDER = ['ATTACKER', 'FLANK_LEFT', 'FLANK_RIGHT', 'SUPPORT', 'RESERVE'];

function file(clan) {
  return path.join(SQUADS_DIR, `${clan}.json`);
}

function empty() {
  return { squads: [] };
}

function pruneStale(data) {
  const now = Date.now();
  data.squads = data.squads.filter((s) => now - s.touchedAt <= SQUAD_TIMEOUT_MS);
  return data;
}

/**
 * Se une (o crea) el escuadrón contra este enemigo y devuelve el rol
 * asignado. Idempotente: si el bot ya estaba en el escuadrón, devuelve el
 * mismo rol que ya tenía en vez de reasignar.
 */
function joinSquad(clan, enemyKey, botUsername, botPosition) {
  let result = null;
  updateJsonAtomic(file(clan), empty(), (data) => {
    pruneStale(data);
    let squad = data.squads.find((s) => s.target === enemyKey);
    if (!squad) {
      squad = {
        id: `${enemyKey}-${Date.now()}`,
        target: enemyKey,
        leader: botUsername,
        members: [],
        createdAt: Date.now(),
        touchedAt: Date.now(),
        rallyPoint: botPosition ? { x: botPosition.x, y: botPosition.y, z: botPosition.z } : null,
      };
      data.squads.push(squad);
    }

    const existing = squad.members.find((m) => m.username === botUsername);
    if (existing) {
      result = { role: existing.role, squad };
    } else {
      const role = ROLE_ORDER[Math.min(squad.members.length, ROLE_ORDER.length - 1)];
      squad.members.push({ username: botUsername, role, joinedAt: Date.now() });
      result = { role, squad };
    }
    squad.touchedAt = Date.now();
    return data;
  });
  return result;
}

function touchSquad(clan, enemyKey) {
  updateJsonAtomic(file(clan), empty(), (data) => {
    const squad = data.squads.find((s) => s.target === enemyKey);
    if (squad) squad.touchedAt = Date.now();
    return data;
  });
}

/** El bot se retira del escuadrón (huyó, se rindió). Si era el líder, elige otro solo. */
function leaveSquad(clan, enemyKey, botUsername) {
  updateJsonAtomic(file(clan), empty(), (data) => {
    const squad = data.squads.find((s) => s.target === enemyKey);
    if (!squad) return data;

    squad.members = squad.members.filter((m) => m.username !== botUsername);
    if (squad.leader === botUsername && squad.members.length > 0) {
      squad.leader = squad.members[0].username;
      squad.members[0].role = 'ATTACKER'; // elección de líder: el más antiguo pasa a atacante
    }
    if (squad.members.length === 0) {
      data.squads = data.squads.filter((s) => s.id !== squad.id);
    }
    return data;
  });
}

/** El objetivo cayó/desapareció: se disuelve el escuadrón entero. */
function disbandSquad(clan, enemyKey) {
  updateJsonAtomic(file(clan), empty(), (data) => {
    data.squads = data.squads.filter((s) => s.target !== enemyKey);
    return data;
  });
}

module.exports = { joinSquad, touchSquad, leaveSquad, disbandSquad };
