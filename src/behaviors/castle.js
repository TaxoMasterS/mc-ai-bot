const fs = require('fs');
const path = require('path');
const { Vec3 } = require('vec3');
const { analyzeSite } = require('./scout');
const { generateKeepBlueprint, hashSeed } = require('./blueprints');

const CASTLE_DIR = path.join(__dirname, '..', '..', 'data', 'castles');
const BLOCKS_PER_TICK = 6; // cuántos bloques intenta colocar por llamada, para no trabar el bot

function ensureDir() {
  if (!fs.existsSync(CASTLE_DIR)) fs.mkdirSync(CASTLE_DIR, { recursive: true });
}

function castleFile(clan) {
  return path.join(CASTLE_DIR, `${clan}.json`);
}

/** Lee el castillo del clan si ya existe, o null si el clan todavía no fundó uno. */
function getClanCastle(clan) {
  ensureDir();
  const file = castleFile(clan);
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Si el clan no tiene castillo todavía, evalúa el terreno donde está parado
 * el bot y, si sirve, lo funda ahí — así el PRIMER bot que llega a esta
 * etapa decide la ubicación, y el resto del clan construye en el mismo sitio
 * en vez de que cada uno levante el suyo.
 */
function foundCastleIfNeeded(bot) {
  ensureDir();
  const existing = getClanCastle(bot.myClan);
  if (existing) return existing;

  const site = analyzeSite(bot, 6);
  if (!site.buildable) return null;

  const origin = bot.entity.position.floored();
  origin.y = site.groundY + 1;
  // La seed y el terreno se guardan UNA vez al fundar, para que todos los
  // bots del clan (procesos distintos) generen exactamente el mismo plano —
  // si cada uno recalculara su propia seed, cada bloque podría terminar
  // en un plano diferente.
  const seed = hashSeed(`${bot.myClan}-${origin.x}-${origin.z}-${Date.now()}`);
  const data = {
    origin: { x: origin.x, y: origin.y, z: origin.z },
    seed,
    terrain: { flat: site.flat, hazardRatio: site.hazardRatio },
    foundedBy: bot.username,
    foundedAt: Date.now(),
  };
  fs.writeFileSync(castleFile(bot.myClan), JSON.stringify(data, null, 2));
  bot.log(`Fundé el castillo del clan ${bot.myClan} aquí.`);
  require('../clanMemory').recordPlace(bot.myClan, 'castillo', origin);
  require('../events').publish(bot.myClan, 'FORTRESS_FOUND', { place: 'castillo', position: origin }, bot.username);
  return data;
}

function pickMaterial(bot) {
  return bot.inventory.items().find((i) => /planks|cobblestone|stone\b|bricks/.test(i.name)) || null;
}

/**
 * Coloca hasta BLOCKS_PER_TICK bloques del plano que todavía falten. Se
 * asume llamado repetidas veces (una tanda por decisión del cerebro), igual
 * que el resto de las tareas de recolección — así no bloquea al bot por
 * minutos de una sola vez ni se traba si le falta material a mitad de obra.
 */
async function buildCastle(bot) {
  const castle = foundCastleIfNeeded(bot);
  if (!castle) return { progressed: false, reason: 'sin-sitio' };

  const material = pickMaterial(bot);
  if (!material) return { progressed: false, reason: 'sin-material' };

  const origin = new Vec3(castle.origin.x, castle.origin.y, castle.origin.z);

  // Si el bot está lejos del sitio del castillo, primero camina hacia ahí
  // (con puente/cavado activados solo para este tramo, por si hay que
  // cruzar un hueco) en vez de intentar construir a distancia.
  if (origin.distanceTo(bot.entity.position) > 10) {
    const { goals } = require('mineflayer-pathfinder');
    if (bot.movements) bot.pathfinder.setMovements(bot.movements.heavy);
    bot.pathfinder.setGoal(new goals.GoalNear(origin.x, origin.y, origin.z, 4));
    return { progressed: false, reason: 'yendo-al-sitio' };
  }
  if (bot.movements) bot.pathfinder.setMovements(bot.movements.light); // ya llegó, vuelve al modo liviano

  const { blocks: blueprint } = generateKeepBlueprint(castle.seed ?? 1, castle.terrain || {});

  let placed = 0;
  for (const spec of blueprint) {
    if (placed >= BLOCKS_PER_TICK) break;
    const target = origin.offset(spec.dx, spec.dy, spec.dz);
    const existing = bot.blockAt(target);
    if (!existing || existing.boundingBox === 'block') continue; // ya está puesto o es aire inválido

    const below = bot.blockAt(target.offset(0, -1, 0));
    if (!below || below.boundingBox !== 'block') continue; // todavía no hay base para apoyarse (se completa en otra pasada)

    if (target.distanceTo(bot.entity.position) > 4.5) continue; // fuera de alcance esta vuelta

    try {
      const item = bot.inventory.items().find((i) => /planks|cobblestone|stone\b|bricks/.test(i.name));
      if (!item) break;
      await bot.equip(item, 'hand');
      await bot.placeBlock(below, new Vec3(0, 1, 0));
      placed++;
    } catch {
      // este bloque no se pudo (obstruido, fuera de alcance real), sigue con el próximo
    }
  }

  if (placed > 0) return { progressed: true, placed };
  return { progressed: false, reason: 'fuera-de-alcance-o-completo' };
}

module.exports = { buildCastle, getClanCastle, foundCastleIfNeeded };
