const { goals } = require('mineflayer-pathfinder');

function randomNearbyGoal(bot, radius) {
  const pos = bot.entity.position;
  const dx = Math.floor((Math.random() * 2 - 1) * radius);
  const dz = Math.floor((Math.random() * 2 - 1) * radius);
  const x = Math.floor(pos.x) + dx;
  const z = Math.floor(pos.z) + dz;
  return new goals.GoalNearXZ(x, z, 2);
}

async function wander(bot, radius) {
  const goal = randomNearbyGoal(bot, radius);
  bot.pathfinder.setGoal(goal);
  return new Promise((resolve) => {
    const onDone = () => {
      bot.removeListener('goal_reached', onDone);
      bot.removeListener('path_update', onStuck);
      resolve();
    };
    const onStuck = (r) => {
      if (r.status === 'noPath' || r.status === 'timeout') {
        bot.removeListener('goal_reached', onDone);
        bot.removeListener('path_update', onStuck);
        resolve();
      }
    };
    bot.once('goal_reached', onDone);
    bot.on('path_update', onStuck);
  });
}

module.exports = { wander };
