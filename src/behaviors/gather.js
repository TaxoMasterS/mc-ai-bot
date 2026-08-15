async function findNearestBlock(bot, names, maxDistance = 32) {
  return bot.findBlock({
    matching: (block) => names.includes(block.name),
    maxDistance,
  });
}

async function gatherBlocks(bot, names, count = 4, maxDistance = 32) {
  const targets = [];
  let search = { position: null };
  for (let i = 0; i < count; i++) {
    const block = await findNearestBlock(bot, names, maxDistance);
    if (!block) break;
    targets.push(block);
  }
  if (targets.length === 0) return 0;

  try {
    await bot.collectBlock.collect(targets, { ignoreNoPath: true });
    return targets.length;
  } catch (err) {
    bot.log?.(`gather error: ${err.message}`);
    return 0;
  }
}

module.exports = { findNearestBlock, gatherBlocks };
