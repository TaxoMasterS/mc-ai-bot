const { ensureSword, ensureArmor, ensureShield, upgradeSword, upgradeArmor } = require('./craft');
const { buildCoverWall } = require('./build');
const config = require('../config');

const RANGED_HOSTILES = ['skeleton', 'stray', 'pillager', 'witch', 'ghast', 'blaze'];

function isCriticalHealth(bot) {
  return bot.health <= config.criticalHealth;
}

/**
 * Si el enemigo está lejos o hay un hueco de por medio, usa el pathfinder
 * (que tiene la construcción de puentes activada) para cerrar distancia en
 * vez de quedarse trabado en el borde. mineflayer-pvp por sí solo no
 * construye ni salta obstáculos, solo camina en línea recta.
 */
async function closeDistance(bot, target) {
  if (!target?.position) return;
  const { goals } = require('mineflayer-pathfinder');
  bot.setControlState('sprint', true);
  // Solo durante la persecución se activa cavar/construir puentes — el
  // resto del tiempo el bot usa movimiento liviano (ver index.js) para que
  // el pathfinder no se quede pensando de más en tareas de rutina.
  if (bot.movements) bot.pathfinder.setMovements(bot.movements.heavy);
  const start = Date.now();
  try {
    while (Date.now() - start < 6000) {
      if (!target.isValid) return;
      if (target.position.distanceTo(bot.entity.position) <= 4) return;
      bot.pathfinder.setGoal(new goals.GoalNear(target.position.x, target.position.y, target.position.z, 3));
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  } finally {
    bot.setControlState('sprint', false);
    if (bot.movements) bot.pathfinder.setMovements(bot.movements.light);
  }
}

/**
 * Los creepers no se pelean como el resto: quedarse parado pegándole cuerpo
 * a cuerpo es la forma más tonta de perder media vida de golpe. En vez de
 * eso: golpe y retirada — se acerca, pega UN golpe, se aleja unos bloques,
 * espera, y repite. Nunca deja que mineflayer-pvp lo pegue solo al creeper.
 */
async function fightCreeper(bot, target) {
  const { goals } = require('mineflayer-pathfinder');
  const RETREAT_DISTANCE = 5;

  while (target.isValid && !isCriticalHealth(bot)) {
    const distance = target.position.distanceTo(bot.entity.position);
    if (distance > 3) {
      bot.pathfinder.setGoal(new goals.GoalNear(target.position.x, target.position.y, target.position.z, 2));
      await new Promise((resolve) => setTimeout(resolve, 300));
      continue;
    }

    try {
      await bot.lookAt(target.position.offset(0, target.height * 0.5, 0), true);
      await bot.attack(target);
    } catch {
      // el golpe falló (fuera de rango real, cooldown), no importa, se reintenta
    }

    // Retirada inmediata tras el golpe, sea que explote o no.
    const away = bot.entity.position.minus(target.position).normalize().scale(RETREAT_DISTANCE);
    const fleeTarget = bot.entity.position.plus(away);
    bot.pathfinder.setGoal(new goals.GoalNear(fleeTarget.x, fleeTarget.y, fleeTarget.z, 1));
    await new Promise((resolve) => setTimeout(resolve, 900));

    if (!bot.entities[target.id]) return true; // murió o desapareció (explotó)
  }
  return !isCriticalHealth(bot);
}

/**
 * Pelea contra un objetivo con tácticas básicas: se equipa lo mejor que
 * tiene (espada, armadura, escudo) y ADEMÁS revisa si tiene algo mejor que lo
 * que ya trae puesto, cierra distancia construyendo puente si hace falta,
 * se cubre de enemigos a distancia antes de acercarse, salta ocasionalmente
 * mientras ataca para intentar golpes críticos, y se retira apenas la vida
 * baja a nivel crítico en vez de pelear hasta morir.
 * Devuelve true si terminó la pelea con vida, false si tuvo que huir.
 */
async function engage(bot, target) {
  await ensureSword(bot).catch(() => {});
  await ensureArmor(bot).catch(() => {});
  await ensureShield(bot).catch(() => {});
  await upgradeSword(bot).catch(() => {});
  await upgradeArmor(bot).catch(() => {});

  if (!bot.entity || !target?.isValid) return true;

  if ((target.name || '').toLowerCase().includes('creeper')) {
    return fightCreeper(bot, target);
  }

  const isRanged = RANGED_HOSTILES.some((n) => (target.name || '').toLowerCase().includes(n));
  if (isRanged && target.position.distanceTo(bot.entity.position) > 6) {
    await buildCoverWall(bot, target).catch(() => {});
  }

  await closeDistance(bot, target).catch(() => {});
  if (!target.isValid) return true;

  bot.pathfinder.setGoal(null);
  bot.pvp.attack(target);

  return new Promise((resolve) => {
    const jumpTimer = setInterval(() => {
      if (!bot.pvp.target) return;
      if (Math.random() < 0.4) {
        bot.setControlState('jump', true);
        setTimeout(() => bot.setControlState('jump', false), 250);
      }
    }, 900);

    const watchdog = setInterval(() => {
      const stillFighting = !!bot.pvp.target;
      const critical = isCriticalHealth(bot);

      if (critical) {
        bot.pvp.stop();
        bot.log?.('Vida crítica en combate, retirándome.');
        clearInterval(jumpTimer);
        clearInterval(watchdog);
        resolve(false);
        return;
      }
      if (!stillFighting) {
        clearInterval(jumpTimer);
        clearInterval(watchdog);
        resolve(true);
      }
    }, 500);
  });
}

module.exports = { engage, isCriticalHealth };
