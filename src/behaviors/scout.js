/**
 * Analiza el terreno alrededor del bot para decidir si es un buen lugar para
 * construir: bastante plano, sin agua/lava en medio, y con espacio libre
 * arriba. No es visión por computadora, es un muestreo de bloques con la
 * API de mineflayer (rápido y suficiente para decidir "sí/no sirve").
 */
function analyzeSite(bot, radius = 6) {
  const origin = bot.entity.position.floored();
  let solidCount = 0;
  let sampleCount = 0;
  let waterOrLava = 0;
  let heights = [];

  for (let dx = -radius; dx <= radius; dx += 2) {
    for (let dz = -radius; dz <= radius; dz += 2) {
      const x = origin.x + dx;
      const z = origin.z + dz;
      let groundY = null;
      for (let dy = 4; dy >= -4; dy--) {
        const block = bot.blockAt(origin.offset(dx, dy, dz));
        if (!block) continue;
        if (block.name === 'water' || block.name === 'lava') waterOrLava++;
        if (groundY === null && block.boundingBox === 'block') groundY = origin.y + dy;
      }
      sampleCount++;
      if (groundY !== null) {
        solidCount++;
        heights.push(groundY);
      }
    }
  }

  if (heights.length === 0) {
    return { buildable: false, reason: 'sin-suelo-firme' };
  }

  const avgHeight = heights.reduce((a, b) => a + b, 0) / heights.length;
  const variance = heights.reduce((a, h) => a + Math.abs(h - avgHeight), 0) / heights.length;
  const flat = variance < 1.5;
  const groundedRatio = solidCount / sampleCount;
  const hazardRatio = waterOrLava / (sampleCount * 9); // 9 = muestras verticales por columna

  const buildable = flat && groundedRatio > 0.7 && hazardRatio < 0.15;

  return {
    buildable,
    flat,
    groundedRatio: +groundedRatio.toFixed(2),
    hazardRatio: +hazardRatio.toFixed(2),
    groundY: Math.round(avgHeight),
    reason: buildable ? 'apto' : (!flat ? 'terreno-irregular' : hazardRatio >= 0.15 ? 'agua-o-lava-cerca' : 'terreno-poco-solido'),
  };
}

/**
 * Nombre legible del bioma actual (para decisiones simples como "no
 * construyas el castillo en pleno desierto de cactus" en el futuro, o para
 * anunciar por chat dónde está fundando el clan su base).
 */
function currentBiome(bot) {
  const block = bot.blockAt(bot.entity.position);
  if (!block || block.biome == null) return 'desconocido';
  return bot.registry.biomes[block.biome]?.name || 'desconocido';
}

module.exports = { analyzeSite, currentBiome };
