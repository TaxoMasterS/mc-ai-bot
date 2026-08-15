const { isCriticalHealth, fleeFrom } = require('./survive');
const config = require('../config');

/**
 * Comportamiento dentro del End. Aviso honesto: esto es una heurística
 * simple (destruir cristales primero, pegarle al dragón cuando está cerca,
 * saquear cofres si no hay nada más), NO una estrategia óptima de pelea
 * contra el dragón — eso es difícil incluso para jugadores humanos
 * coordinados. Va a ser torpe, pero es un punto de partida real.
 */
async function act(bot) {
  if (isCriticalHealth(bot)) {
    const dragon = bot.nearestEntity((e) => e.name === 'ender_dragon');
    if (dragon) {
      await fleeFrom(bot, dragon, config.fleeDistance);
      return;
    }
  }

  const crystal = bot.nearestEntity((e) => e.name === 'end_crystal');
  if (crystal) {
    await attackEntity(bot, crystal);
    return;
  }

  const dragon = bot.nearestEntity((e) => e.name === 'ender_dragon');
  if (dragon) {
    const distance = dragon.position.distanceTo(bot.entity.position);
    if (distance <= 6) {
      await attackEntity(bot, dragon);
      return;
    }
    // Se acerca, pero sin lanzarse a ciegas si está muy lejos (probablemente volando)
    const { goals } = require('mineflayer-pathfinder');
    bot.pathfinder.setGoal(new goals.GoalNear(dragon.position.x, dragon.position.y, dragon.position.z, 4));
    return;
  }

  const looted = await lootNearbyChest(bot);
  if (looted) return;

  const { wander } = require('./explore');
  await wander(bot, 10);
}

async function attackEntity(bot, entity) {
  try {
    bot.pvp?.attack(entity);
  } catch {
    // sin mineflayer-pvp target válido, no es crítico
  }
}

/**
 * Busca un cofre cerca (ej. en una nave del End) y se lleva lo que
 * encuentre — la forma de conseguir élitros en la práctica.
 */
async function lootNearbyChest(bot) {
  const chestBlock = bot.findBlock({ matching: (b) => b.name === 'chest' || b.name === 'ender_chest', maxDistance: 16 });
  if (!chestBlock) return false;

  const { goals } = require('mineflayer-pathfinder');
  bot.pathfinder.setGoal(new goals.GoalNear(chestBlock.position.x, chestBlock.position.y, chestBlock.position.z, 2));

  const start = Date.now();
  while (Date.now() - start < 6000) {
    if (chestBlock.position.distanceTo(bot.entity.position) <= 3) break;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }

  try {
    const chest = await bot.openContainer(chestBlock);
    const items = chest.containerItems();
    for (const item of items) {
      await chest.withdraw(item.type, null, item.count).catch(() => {});
    }
    chest.close();
    bot.log('Saqueé un cofre en el End.');
    return true;
  } catch {
    return false;
  }
}

module.exports = { act };
