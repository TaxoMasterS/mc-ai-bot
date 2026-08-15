const config = require('../config');

const HOSTILE_NAMES = [
  'zombie', 'skeleton', 'spider', 'creeper', 'enderman', 'witch', 'drowned', 'husk',
  // Nether: solo los que son hostiles DE VERDAD por defecto. piglin y
  // zombified_piglin son NEUTRALES en Minecraft real (solo atacan si los
  // atacás primero, o si no llevás nada de oro puesto cerca de piglins) —
  // meterlos acá haría que el bot los provocara sin necesidad. Si en algún
  // momento un piglin/zombified_piglin YA está atacando al bot, el propio
  // juego lo hace visible como daño recibido, así que la vida crítica lo
  // sigue cubriendo igual.
  'blaze', 'ghast', 'hoglin', 'wither_skeleton', 'magma_cube',
];

function isHostileEntity(entity) {
  if (entity.type !== 'mob' && entity.type !== 'hostile') return false;
  const name = (entity.name || entity.mobType || '').toLowerCase();
  return HOSTILE_NAMES.some((h) => name.includes(h));
}

function nearestHostile(bot, range = 16) {
  return bot.nearestEntity((entity) => {
    if (!isHostileEntity(entity)) return false;
    return entity.position.distanceTo(bot.entity.position) <= range;
  });
}

/** Cuenta cuántos hostiles hay cerca — útil para decidir si conviene huir aunque cada uno sea débil. */
function countNearbyHostiles(bot, range = 16) {
  let count = 0;
  for (const id in bot.entities) {
    const entity = bot.entities[id];
    if (!entity || !entity.position || !isHostileEntity(entity)) continue;
    if (entity.position.distanceTo(bot.entity.position) <= range) count++;
  }
  return count;
}

async function fleeFrom(bot, entity, distance) {
  const away = bot.entity.position.minus(entity.position).normalize().scale(distance);
  const target = bot.entity.position.plus(away);
  const { goals } = require('mineflayer-pathfinder');
  bot.pathfinder.setGoal(new goals.GoalNear(target.x, target.y, target.z, 1));
}

function isCriticalHealth(bot) {
  return bot.health <= config.criticalHealth;
}

/**
 * Decide si conviene pelear en vez de huir. Instinto de supervivencia
 * avanzado: nunca pelea en salud crítica, evita peleas contra varios
 * enemigos a la vez (se deja rodear), y exige tener buena vida de sobra.
 */
function shouldFight(bot, entity) {
  if (isCriticalHealth(bot)) return false;
  if (bot.health <= 12) return false;
  const nearbyCount = countNearbyHostiles(bot, 10);
  if (nearbyCount >= 2) return false; // superado en número, mejor huir
  return entity.position.distanceTo(bot.entity.position) < 10;
}

const LETHAL_HAZARD_BLOCKS = new Set(['lava', 'flowing_lava', 'fire']);
const WATER_BLOCKS = new Set(['water', 'flowing_water']);

/**
 * Devuelve true solo ante peligro REAL: lava/fuego siempre, o agua cuando de
 * verdad hay riesgo de ahogo. Esta versión de mineflayer no expone el nivel
 * de aire del bot, así que en su lugar contamos cuántos ciclos seguidos
 * lleva completamente sumergido (cabeza y pies bajo el agua) — nadar un
 * momento o vadear agua poco profunda no cuenta, pero llevar varios ciclos
 * sumergido sí (el ahogo real empieza recién a los ~15s bajo el agua).
 */
function inHazard(bot) {
  const feet = bot.blockAt(bot.entity.position);
  const head = bot.blockAt(bot.entity.position.offset(0, 1, 0));

  if (bot.entity.onFire) return true;
  if ((feet && LETHAL_HAZARD_BLOCKS.has(feet.name)) || (head && LETHAL_HAZARD_BLOCKS.has(head.name))) return true;

  const fullySubmerged = (feet && WATER_BLOCKS.has(feet.name)) && (head && WATER_BLOCKS.has(head.name));
  bot._submergedTicks = fullySubmerged ? (bot._submergedTicks || 0) + 1 : 0;

  // 2 ciclos del cerebro (~6s con el intervalo por defecto) sumergido de
  // verdad, con margen de sobra antes de que empiece el daño por ahogo.
  return bot._submergedTicks >= 2;
}

/**
 * Reacción de emergencia ante lava/fuego/ahogo: deja de minar y se mueve
 * lejos, saltando, durante un instante corto. No es perfecto pero evita
 * que el bot se quede parado quemándose o ahogándose.
 */
async function escapeHazard(bot) {
  bot.pathfinder.setGoal(null);
  bot.setControlState('jump', true);
  bot.setControlState('back', true);
  await new Promise((resolve) => setTimeout(resolve, 900));
  bot.clearControlStates();
}

module.exports = {
  nearestHostile, countNearbyHostiles, fleeFrom, shouldFight,
  isCriticalHealth, inHazard, escapeHazard,
};
