const { Vec3 } = require('vec3');

const FALL_DANGER_TICKS = 12; // ~0.6s cayendo sin tocar el suelo antes de reaccionar

/**
 * Vigila caídas peligrosas en tiempo real (más rápido que el ciclo de
 * decisión normal, que solo corre cada pocos segundos) y hace un "waterdrop"
 * real: coloca un balde de agua justo antes de tocar el suelo para
 * amortiguar la caída, y lo vuelve a recoger después. Técnica real de
 * Minecraft (MLG water bucket).
 *
 * También aprovecha para llenar un balde vacío si pasa cerca de agua, así
 * eventualmente todos cargan uno para poder salvarse.
 */
function attachWaterdropWatcher(bot) {
  let fallingTicks = 0;
  let saving = false;

  bot.on('physicsTick', async () => {
    if (!bot.entity || saving) return;

    const velocityY = bot.entity.velocity.y;
    const onGround = bot.entity.onGround;

    if (!onGround && velocityY < -0.3) {
      fallingTicks++;
    } else {
      fallingTicks = 0;
    }

    if (fallingTicks < FALL_DANGER_TICKS) return;

    const bucket = bot.inventory.items().find((i) => i.name === 'water_bucket');
    if (!bucket) return; // no tiene balde, no puede hacer nada más que esperar

    // Solo vale la pena si sigue cayendo sin nada debajo en 2-3 bloques
    const below = bot.blockAt(bot.entity.position.offset(0, -2, 0));
    if (below && below.boundingBox === 'block') return; // ya casi toca el suelo, no hace falta

    saving = true;
    try {
      await bot.equip(bucket, 'hand');
      bot.lookAt(bot.entity.position.offset(0, -1, 0), true);
      await bot.activateItem(); // coloca el agua debajo
      bot.log?.('¡Waterdrop! Amortiguando la caída.');
      await new Promise((resolve) => setTimeout(resolve, 600));

      // Recoge el agua de vuelta (clic con balde vacío sobre la fuente)
      const emptyBucket = bot.inventory.items().find((i) => i.name === 'bucket');
      if (emptyBucket) {
        await bot.equip(emptyBucket, 'hand');
        bot.lookAt(bot.entity.position.offset(0, -1, 0), true);
        await bot.activateItem();
      }
    } catch (err) {
      bot.log?.(`waterdrop error: ${err.message}`);
    } finally {
      fallingTicks = 0;
      saving = false;
    }
  });
}

/** Si pasa cerca de una fuente de agua y tiene un balde vacío, lo llena (oportunista). */
async function fillBucketIfNearWater(bot) {
  const emptyBucket = bot.inventory.items().find((i) => i.name === 'bucket');
  if (!emptyBucket) return false;
  if (bot.inventory.items().some((i) => i.name === 'water_bucket')) return false; // ya tiene uno lleno

  const waterBlock = bot.findBlock({
    matching: (b) => b.name === 'water',
    maxDistance: 4,
  });
  if (!waterBlock) return false;

  try {
    await bot.equip(emptyBucket, 'hand');
    await bot.lookAt(waterBlock.position.offset(0.5, 0.5, 0.5), true);
    await bot.activateItem();
    bot.log?.('Balde de agua lleno (para futuros waterdrops).');
    return true;
  } catch {
    return false;
  }
}

module.exports = { attachWaterdropWatcher, fillBucketIfNearWater };
