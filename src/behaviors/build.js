const { Vec3 } = require('vec3');

function pickBuildMaterial(bot) {
  const item = bot.inventory.items().find((i) => /log|planks|cobblestone|dirt|stone/.test(i.name));
  return item || null;
}

async function placeBlockAt(bot, referenceBlock, faceVector, item) {
  if (item) await bot.equip(item, 'hand');
  await bot.placeBlock(referenceBlock, faceVector);
}

/**
 * Construye un refugio 3x3 muy simple alrededor de la posición actual del bot:
 * paredes de 1 bloque de alto usando el material disponible en el inventario.
 */
async function buildSimpleShelter(bot) {
  const material = pickBuildMaterial(bot);
  if (!material) return { built: false, reason: 'no-material' };

  const base = bot.entity.position.floored();
  const offsets = [
    [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1],
    [1, 0, 1], [1, 0, -1], [-1, 0, 1], [-1, 0, -1],
  ];

  let placed = 0;
  for (const [dx, dy, dz] of offsets) {
    const target = base.offset(dx, dy, dz);
    const below = bot.blockAt(target.offset(0, -1, 0));
    const at = bot.blockAt(target);
    if (!below || !at || at.name !== 'air' || below.boundingBox !== 'block') continue;

    try {
      await placeBlockAt(bot, below, new Vec3(0, 1, 0), material);
      placed++;
    } catch (err) {
      // sitio bloqueado o sin alcance, seguimos con el siguiente
    }
  }

  return { built: placed > 0, placed };
}

/**
 * Coloca UN bloque entre el bot y una amenaza para cortar línea de vista —
 * útil contra enemigos a distancia (esqueletos) mientras se reposiciona o
 * espera a que se acerquen para pelear cuerpo a cuerpo en mejores términos.
 */
async function buildCoverWall(bot, threat) {
  const material = pickBuildMaterial(bot);
  if (!material || !threat?.position) return false;

  const dir = threat.position.minus(bot.entity.position);
  const dx = Math.sign(dir.x);
  const dz = Math.sign(dir.z);
  if (dx === 0 && dz === 0) return false;

  const base = bot.entity.position.floored();
  const target = base.offset(dx, 0, dz);
  const below = bot.blockAt(target.offset(0, -1, 0));
  const at = bot.blockAt(target);
  if (!below || !at || at.name !== 'air' || below.boundingBox !== 'block') return false;

  try {
    await placeBlockAt(bot, below, new Vec3(0, 1, 0), material);
    return true;
  } catch (err) {
    return false;
  }
}

/**
 * Escapada de emergencia "en pilar": salta y coloca bloques bajo sus propios
 * pies para ganar altura rápido. Sirve para librarse de mobs terrestres o de
 * un grupo que lo tiene rodeado cuando huir corriendo no es opción (bloqueado,
 * en desventaja de velocidad, etc.).
 */
async function pillarUp(bot, height = 4) {
  const material = pickBuildMaterial(bot);
  if (!material) return 0;

  let placed = 0;
  for (let i = 0; i < height; i++) {
    const below = bot.blockAt(bot.entity.position.offset(0, -1, 0));
    if (!below || below.boundingBox !== 'block') break;

    bot.setControlState('jump', true);
    await new Promise((resolve) => setTimeout(resolve, 280));
    try {
      await placeBlockAt(bot, below, new Vec3(0, 1, 0), material);
      placed++;
    } catch (err) {
      // no hubo espacio o alcance para colocar este bloque, se sigue igual
    }
    bot.setControlState('jump', false);
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return placed;
}

module.exports = { buildSimpleShelter, buildCoverWall, pillarUp };
