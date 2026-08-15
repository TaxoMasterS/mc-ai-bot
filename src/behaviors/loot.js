const { goals } = require('mineflayer-pathfinder');

function nearestDrop(bot, range = 16) {
  return bot.nearestEntity((entity) => {
    // entity.objectType está deprecado (imprime un warning con stack trace
    // completo CADA VEZ que se llama) — entity.name alcanza y sobra acá.
    if (entity.name !== 'item') return false;
    if (!entity.position) return false;
    return entity.position.distanceTo(bot.entity.position) <= range;
  });
}

/**
 * Va a buscar el item tirado más cercano en el piso (drops de mobs, de
 * peleas contra otros bots, o materiales que se quedaron atrás). El "pickup"
 * en sí lo hace el propio juego al acercarse, solo hace falta caminar hasta ahí.
 */
async function collectNearbyDrops(bot, range = 12) {
  const drop = nearestDrop(bot, range);
  if (!drop) return false;

  const pos = drop.position;
  bot.pathfinder.setGoal(new goals.GoalNear(pos.x, pos.y, pos.z, 1));

  const start = Date.now();
  while (Date.now() - start < 8000) {
    if (!bot.entities[drop.id]) return true; // desapareció: lo recogió
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  return !bot.entities[drop.id];
}

module.exports = { nearestDrop, collectNearbyDrops };
