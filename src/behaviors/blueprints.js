/**
 * Generador de planos. En vez de tipear cada coordenada a mano, arma la
 * fortaleza con loops: perímetro cuadrado, torres en las esquinas, y
 * almenas alternadas arriba. Cada entrada es {dx,dy,dz} relativo al punto
 * de origen (el centro del piso 0).
 *
 * Acepta una seed numérica para que dos clanes no construyan siempre
 * exactamente la misma estructura (tamaño, altura de torres, grosor,
 * de qué lado queda la entrada), y datos de terreno para adaptarse un
 * poco a dónde se está construyendo — no es arquitectura procedimental de
 * verdad, pero ya no ignora completamente el terreno.
 */

/** PRNG determinístico simple (mulberry32) — misma seed, mismo resultado siempre. */
function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(text) {
  let hash = 0;
  for (const ch of text) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return hash;
}

/**
 * `terrain` (opcional, de scout.analyzeSite): si el terreno es irregular
 * (poco plano), se compensa con un plano más chico y compacto en vez de uno
 * grande que quede mal apoyado; si hay bastante peligro cerca (agua/lava),
 * las paredes se hacen más altas, como defensa extra.
 */
function generateKeepBlueprint(seedInput, terrain = {}) {
  const rand = seededRandom(typeof seedInput === 'number' ? seedInput : hashSeed(String(seedInput)));

  const roughnessPenalty = terrain.flat === false ? -2 : 0;
  const hazardBonus = (terrain.hazardRatio || 0) > 0.08 ? 1 : 0;

  const sizeOptions = [7, 9, 11].filter((s) => s + roughnessPenalty >= 7);
  const size = sizeOptions[Math.floor(rand() * sizeOptions.length)] + roughnessPenalty;
  const wallHeight = 4 + Math.floor(rand() * 3) + hazardBonus; // 4-6, +1 si hay peligro cerca
  const towerBonus = 1 + Math.floor(rand() * 3); // torres 1-3 bloques más altas que la pared
  const doorSide = Math.floor(rand() * 4); // 0=sur 1=norte 2=este 3=oeste

  const blocks = [];
  const half = Math.floor(size / 2);

  const isDoor = (x, z, y) => {
    if (y > 2) return false;
    if (doorSide === 0) return z === -half && x === 0;
    if (doorSide === 1) return z === half && x === 0;
    if (doorSide === 2) return x === half && z === 0;
    return x === -half && z === 0;
  };

  // Piso
  for (let x = -half; x <= half; x++) {
    for (let z = -half; z <= half; z++) {
      blocks.push({ dx: x, dy: 0, dz: z, type: 'floor' });
    }
  }

  // Paredes perimetrales, con hueco de puerta de 1x2 en el lado elegido
  for (let y = 1; y <= wallHeight; y++) {
    for (let x = -half; x <= half; x++) {
      for (const z of [-half, half]) {
        if (isDoor(x, z, y)) continue;
        blocks.push({ dx: x, dy: y, dz: z, type: 'wall' });
      }
    }
    for (let z = -half + 1; z <= half - 1; z++) {
      for (const x of [-half, half]) {
        if (isDoor(x, z, y)) continue;
        blocks.push({ dx: x, dy: y, dz: z, type: 'wall' });
      }
    }
  }

  // Torres en las 4 esquinas
  for (const [cx, cz] of [[-half, -half], [-half, half], [half, -half], [half, half]]) {
    for (let y = 1; y <= wallHeight + towerBonus; y++) {
      blocks.push({ dx: cx, dy: y, dz: cz, type: 'tower' });
    }
  }

  // Almenas alternadas en el borde del techo
  let toggle = 0;
  for (let x = -half; x <= half; x++) {
    for (const z of [-half, half]) {
      toggle++;
      if (toggle % 2 === 0) blocks.push({ dx: x, dy: wallHeight + 1, dz: z, type: 'merlon' });
    }
  }

  return { blocks, meta: { size, wallHeight, towerBonus, doorSide } };
}

module.exports = { generateKeepBlueprint, hashSeed };
