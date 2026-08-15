/**
 * Memoria persistente COMPARTIDA por clan: recursos vistos, zonas
 * peligrosas, lugares importantes, y experiencias pasadas. Sobrevive al
 * reinicio del proceso porque vive en disco (data/memory/<clan>.json), igual
 * que el resto de la coordinación del proyecto (team.js, clan.js).
 *
 * Esto es DISTINTO de memory.js (que son waypoints nombrados a mano por el
 * jugador, tipo "recuerda base"). Esta memoria es la que los bots escriben y
 * leen solos, con confianza y expiración, para no repetir descubrimientos.
 */
const path = require('path');
const { readJson, updateJsonAtomic } = require('./lib/safeFile');

const MEMORY_DIR = path.join(__dirname, '..', 'data', 'memory');

// Cuánto dura cada tipo de recuerdo antes de considerarse obsoleto. Las
// amenazas caducan rápido (una zona puede dejar de ser peligrosa en minutos),
// los recursos y lugares importantes duran mucho más (una veta de hierro no
// se mueve, un portal tampoco).
const TTL_MS = {
  threats: 10 * 60 * 1000,      // 10 min
  resources: 60 * 60 * 1000,    // 1 hora
  experiences: 6 * 60 * 60 * 1000, // 6 horas
};

const MAX_ENTRIES = { resources: 200, threats: 100, experiences: 300 };

function file(clan) {
  return path.join(MEMORY_DIR, `${clan}.json`);
}

function empty() {
  return { resources: [], threats: [], places: {}, experiences: [] };
}

function distance(a, b) {
  return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2);
}

function prune(list, ttlMs, max) {
  const now = Date.now();
  const fresh = list.filter((e) => now - (e.timestamp || 0) <= ttlMs);
  return fresh.length > max ? fresh.slice(fresh.length - max) : fresh;
}

function pos(p) {
  return { x: Math.floor(p.x), y: Math.floor(p.y), z: Math.floor(p.z) };
}

/** Registra un recurso visto (ej: una veta que no dio tiempo a minar del todo). */
function recordResource(clan, { type, position, quantity = 1, confidence = 0.7 }) {
  return updateJsonAtomic(file(clan), empty(), (data) => {
    data.resources = prune(data.resources || [], TTL_MS.resources, MAX_ENTRIES.resources);
    data.resources.push({ type, position: pos(position), quantity, confidence, timestamp: Date.now() });
    return data;
  });
}

/** Registra una amenaza (mob peligroso, clan rival visto) en una posición. */
function recordThreat(clan, { type, position, sourceClan = null, estimatedCount = 1, danger = 0.5 }) {
  return updateJsonAtomic(file(clan), empty(), (data) => {
    data.threats = prune(data.threats || [], TTL_MS.threats, MAX_ENTRIES.threats);
    const existing = (data.threats || []).find(
      (t) => t.type === type && distance(t.position, pos(position)) < 16,
    );
    if (existing) {
      existing.lastSeen = Date.now();
      existing.estimatedCount = Math.max(existing.estimatedCount, estimatedCount);
    } else {
      data.threats.push({
        type, position: pos(position), sourceClan, estimatedCount, danger,
        timestamp: Date.now(), lastSeen: Date.now(),
      });
    }
    return data;
  });
}

/** Guarda un lugar importante con nombre fijo (base, castillo, portalNether, etc.). */
function recordPlace(clan, name, position) {
  return updateJsonAtomic(file(clan), empty(), (data) => {
    data.places = data.places || {};
    data.places[name] = { ...pos(position), recordedAt: Date.now() };
    return data;
  });
}

function getPlace(clan, name) {
  const data = readJson(file(clan), empty());
  return data.places?.[name] || null;
}

/** Registra qué pasó, dónde, quiénes participaron y si salió bien — para ajustar heurísticas futuras. */
function recordExperience(clan, { what, position, bots = [], result, cost = 0, success }) {
  return updateJsonAtomic(file(clan), empty(), (data) => {
    data.experiences = prune(data.experiences || [], TTL_MS.experiences, MAX_ENTRIES.experiences);
    data.experiences.push({
      what, position: position ? pos(position) : null, bots, result, cost, success, timestamp: Date.now(),
    });
    return data;
  });
}

function nearbyThreats(clan, position, range = 32) {
  const data = readJson(file(clan), empty());
  const now = Date.now();
  return (data.threats || []).filter(
    (t) => now - t.lastSeen <= TTL_MS.threats && distance(t.position, pos(position)) <= range,
  );
}

function nearbyResources(clan, type, position, range = 48) {
  const data = readJson(file(clan), empty());
  const now = Date.now();
  return (data.resources || []).filter(
    (r) => (!type || r.type === type)
      && now - r.timestamp <= TTL_MS.resources
      && distance(r.position, pos(position)) <= range,
  );
}

/** Historial de éxito/fracaso reciente para un tipo de experiencia (ej: "pelea contra clan rival"). */
function recentOutcomes(clan, what, limit = 20) {
  const data = readJson(file(clan), empty());
  return (data.experiences || []).filter((e) => e.what === what).slice(-limit);
}

module.exports = {
  recordResource, recordThreat, recordPlace, getPlace, recordExperience,
  nearbyThreats, nearbyResources, recentOutcomes,
};
