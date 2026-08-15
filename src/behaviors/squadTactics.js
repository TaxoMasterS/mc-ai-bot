const { Vec3 } = require('vec3');
const combat = require('./combat');

/**
 * Se mueve a una posición lateral respecto a la línea bot→objetivo antes de
 * entrar a pelear, para no converger todos desde el mismo ángulo (lo que
 * hace más fácil que el enemigo golpee a varios a la vez).
 */
async function flankTo(bot, target, side) {
  if (!target?.position) return;
  const { goals } = require('mineflayer-pathfinder');
  const toTarget = target.position.minus(bot.entity.position);
  const length = Math.hypot(toTarget.x, toTarget.z) || 1;
  const perpendicular = new Vec3(-toTarget.z / length, 0, toTarget.x / length).scale(side * 4);
  const flankPoint = target.position.plus(perpendicular);

  bot.pathfinder.setGoal(new goals.GoalNear(flankPoint.x, flankPoint.y, flankPoint.z, 2));
  await new Promise((resolve) => setTimeout(resolve, 1800)); // le da un instante para reposicionarse antes de trabar combate
}

/** Se mantiene cerca del objetivo sin entrar a pelear todavía (reserva lista para entrar si hace falta). */
async function holdNear(bot, target, distance) {
  if (!target?.position) return;
  const { goals } = require('mineflayer-pathfinder');
  const d = target.position.distanceTo(bot.entity.position);
  if (d > distance + 3) {
    bot.pathfinder.setGoal(new goals.GoalNear(target.position.x, target.position.y, target.position.z, distance));
  }
  await new Promise((resolve) => setTimeout(resolve, 1500));
}

/**
 * Ejecuta la táctica correspondiente al rol asignado por el escuadrón.
 * Devuelve lo mismo que combat.engage: true si terminó con vida.
 */
async function executeRole(bot, role, target) {
  switch (role) {
    case 'FLANK_LEFT':
      await flankTo(bot, target, -1);
      return combat.engage(bot, target);
    case 'FLANK_RIGHT':
      await flankTo(bot, target, 1);
      return combat.engage(bot, target);
    case 'SUPPORT':
      // deja que el atacante trabe combate primero, después entra a reforzar
      await new Promise((resolve) => setTimeout(resolve, 800));
      return combat.engage(bot, target);
    case 'RESERVE':
      // se mantiene cerca, listo, pero no se lanza a pelear todavía —
      // si el escuadrón lo necesita, la próxima vuelta de decide() lo
      // vuelve a evaluar y puede terminar peleando si la situación cambió
      await holdNear(bot, target, 8);
      return true;
    case 'ATTACKER':
    default:
      return combat.engage(bot, target);
  }
}

module.exports = { executeRole, flankTo, holdNear };
