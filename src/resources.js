// Alias en español -> nombres reales de bloques en Minecraft 1.21.
// Incluye las variantes de deepslate (aparecen a partir de Y=0 hacia abajo,
// desde 1.18) además de las versiones de piedra normal, porque un bot que
// cava profundo se encuentra con las dos.
const RESOURCE_ALIASES = {
  madera: [
    'oak_log', 'birch_log', 'spruce_log', 'jungle_log', 'acacia_log', 'dark_oak_log',
    'mangrove_log', 'cherry_log',
  ],
  arboles: [
    'oak_log', 'birch_log', 'spruce_log', 'jungle_log', 'acacia_log', 'dark_oak_log',
    'mangrove_log', 'cherry_log',
  ],
  piedra: ['stone', 'cobblestone', 'deepslate', 'cobbled_deepslate'],
  carbon: ['coal_ore', 'deepslate_coal_ore'],
  hierro: ['iron_ore', 'deepslate_iron_ore'],
  cobre: ['copper_ore', 'deepslate_copper_ore'],
  oro: ['gold_ore', 'deepslate_gold_ore', 'nether_gold_ore'],
  diamante: ['diamond_ore', 'deepslate_diamond_ore'],
  redstone: ['redstone_ore', 'deepslate_redstone_ore'],
  lapislazuli: ['lapis_ore', 'deepslate_lapis_ore'],
  esmeralda: ['emerald_ore', 'deepslate_emerald_ore'],
  cuarzo: ['nether_quartz_ore'],
  obsidiana: ['obsidian', 'crying_obsidian'],
  netherita: ['ancient_debris'],
  tierra: ['dirt', 'grass_block', 'coarse_dirt'],
  arena: ['sand', 'red_sand'],
  grava: ['gravel'], // fuente de pedernal (flint), necesario para el encendedor de portal
  arcilla: ['clay'],
};

// Alias para "fundir <recurso>" -> nombre del item crudo que se pone en el horno
const SMELT_ALIASES = {
  hierro: 'raw_iron',
  oro: 'raw_gold',
  cobre: 'raw_copper',
  arena: 'sand', // arena fundida da vidrio
};

// Alias para "dame <item>" -> nombre real del item en el inventario
const GIVE_ALIASES = {
  piedra: 'cobblestone',
  madera: 'oak_log',
  palos: 'stick',
  tablones: 'oak_planks',
  carbon: 'coal',
  hierro: 'iron_ingot',
  oro: 'gold_ingot',
  diamante: 'diamond',
  redstone: 'redstone',
  lapislazuli: 'lapis_lazuli',
  esmeralda: 'emerald',
  cuarzo: 'quartz',
  pedernal: 'flint',
};

// Recursos que necesitan un pico para romperse de forma razonable (usado
// para el comando manual "mina X": decide si hace falta craftear un pico
// antes de intentarlo). No refleja el nivel de pico exacto necesario — eso
// lo maneja candidatesForTier() en brain.js con la progresión automática.
const NEEDS_PICKAXE = new Set([
  'piedra', 'carbon', 'hierro', 'cobre', 'oro', 'diamante',
  'redstone', 'lapislazuli', 'esmeralda', 'cuarzo', 'obsidiana', 'netherita',
]);

// Nivel de pico REAL necesario para cada recurso (índices de PICKAXE_TIERS
// en craft.js: 0=madera/oro, 1=piedra, 2=hierro, 3=diamante, 4=netherite).
// Esto es lo que hace que la progresión automática no intente minar algo
// que todavía no puede: un pico de piedra JAMÁS rompe diamante en el juego
// real, por más que el bot "quiera".
const MIN_PICKAXE_TIER = {
  piedra: 0,
  carbon: 0,
  cuarzo: 0, // nether quartz se mina con cualquier pico, incluso de madera
  hierro: 1,
  cobre: 1,
  lapislazuli: 1,
  oro: 2, // ojo: oro necesita pico de HIERRO, no alcanza con piedra
  diamante: 2,
  redstone: 2,
  esmeralda: 2,
  obsidiana: 3, // solo pico de diamante o mejor
  netherita: 3,
};

module.exports = { RESOURCE_ALIASES, SMELT_ALIASES, GIVE_ALIASES, NEEDS_PICKAXE, MIN_PICKAXE_TIER };
