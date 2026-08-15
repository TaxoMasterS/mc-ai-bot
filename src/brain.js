const { wander } = require('./behaviors/explore');
const { gatherBlocks } = require('./behaviors/gather');
const { buildSimpleShelter, pillarUp } = require('./behaviors/build');
const { collectNearbyDrops, nearestDrop } = require('./behaviors/loot');
const { tendFarm } = require('./behaviors/farm');
const { buildCastle } = require('./behaviors/castle');
const { checkElytraVictory } = require('./behaviors/victory');
const nether = require('./behaviors/nether');
const theEnd = require('./behaviors/theEnd');
const { fillBucketIfNearWater } = require('./behaviors/waterdrop');
const {
  nearestHostile, countNearbyHostiles, fleeFrom, shouldFight,
  isCriticalHealth, inHazard, escapeHazard,
} = require('./behaviors/survive');
const {
  ensurePickaxe, upgradePickaxe, currentPickaxeTier,
  ensureSword, ensureArmor, upgradeSword, upgradeArmor, smeltOre, countItem,
} = require('./behaviors/craft');
const combat = require('./behaviors/combat');
const { RESOURCE_ALIASES, MIN_PICKAXE_TIER, SMELT_ALIASES } = require('./resources');
const team = require('./team');
const clan = require('./clan');
const learning = require('./learning');
const config = require('./config');
const utilityAI = require('./utilityAI');
const taskManager = require('./taskManager');
const events = require('./events');
const clanMemory = require('./clanMemory');
const globalKnowledge = require('./globalKnowledge');
const squads = require('./squads');
const squadTactics = require('./behaviors/squadTactics');
const telemetry = require('./telemetry');
const panelCommands = require('./panelCommands');

/**
 * Ante peligro cuando huir corriendo no es buena opción (rodeado o casi sin
 * vida), intenta escapar en pilar si tiene con qué construir; si no, corre
 * como siempre. Devuelve true si logró escapar en pilar.
 */
/**
 * Craftea un balde vacío si tiene hierro de sobra y todavía no tiene ninguno
 * (ni vacío ni lleno) — sin esto, el waterdrop nunca podía activarse: la
 * función que amortigua la caída ya existía, pero ningún bot llegaba a
 * tener el balde que necesita para usarla.
 */
async function ensureBucket(bot) {
  const hasAny = bot.inventory.items().some((i) => i.name === 'bucket' || i.name === 'water_bucket');
  if (hasAny) return false;
  if (countItem(bot, 'iron_ingot') < 3) return false;

  const item = bot.registry.itemsByName.bucket;
  const recipes = bot.recipesFor(item.id, null, 1, null);
  if (!recipes || recipes.length === 0) return false;

  try {
    await bot.craft(recipes[0], 1, null);
    bot.log('Balde craftado (para poder hacer waterdrop).');
    return true;
  } catch {
    return false;
  }
}

async function tryEscape(bot, threat, outnumbered) {
  const hasBuildMaterial = bot.inventory.items().some((i) => /log|planks|cobblestone|dirt|stone/.test(i.name));
  if (hasBuildMaterial && outnumbered) {
    const placed = await pillarUp(bot, 4);
    if (placed > 0) {
      bot.log(`[amarillo] Escapando en pilar (${placed} bloques).`);
      return true;
    }
  }
  await fleeFrom(bot, threat, config.fleeDistance);
  return false;
}

/**
 * Decide qué recursos priorizar según qué tan avanzado está el pico del bot.
 * Esto refleja los niveles reales de minado de Minecraft:
 *   sin pico       -> necesita madera para craftear uno
 *   pico madera    -> puede minar piedra (para subir a pico de piedra)
 *   pico piedra    -> puede minar hierro/carbón
 *   pico hierro+   -> puede minar oro/diamante/cobre además
 */
// Orden de preferencia general (de más a menos deseable) cuando hay varias
// opciones ya desbloqueadas por el tier del pico — filtrado según
// MIN_PICKAXE_TIER en vez de listas separadas a mano por cada tier, así que
// agregar un recurso nuevo a resources.js alcanza para que la progresión
// automática lo empiece a usar solo.
const PREFERENCE_ORDER = [
  'diamante', 'esmeralda', 'obsidiana', 'redstone', 'hierro', 'oro',
  'lapislazuli', 'cobre', 'cuarzo', 'carbon', 'piedra',
];

function candidatesForTier(tier) {
  if (tier < 0) return ['madera'];
  const unlocked = PREFERENCE_ORDER.filter((r) => (MIN_PICKAXE_TIER[r] ?? 0) <= tier);
  return unlocked.length > 0 ? unlocked : ['piedra'];
}

/** Busca un jugador (bot o humano) de un clan rival en guerra, cerca del bot. */
function findEnemyClanPlayer(bot, range = 16) {
  for (const [name, player] of Object.entries(bot.players)) {
    if (name === bot.username || !player.entity) continue;
    const theirClan = clan.getClanOf(name);
    if (!theirClan || theirClan === bot.myClan) continue;
    if (!clan.isAtWar(bot.myClan, theirClan)) continue;
    if (player.entity.position.distanceTo(bot.entity.position) <= range) return player.entity;
  }
  return null;
}

/**
 * Bucle de decisión del bot: en cada "tick" mira su estado (salud, hambre,
 * amenazas, inventario, equipo) y elige una acción. Es una máquina de estados
 * simple, no un modelo de IA — pero cubre toda la progresión de recursos sola,
 * sin necesidad de comandos manuales, coordina con otros bots de su clan por
 * medio de un archivo de estado compartido (team.js), y puede pelear contra
 * clanes rivales en guerra (clan.js).
 */
function createBrain(bot) {
  let running = false;
  let busy = false;
  let paused = false;
  let brainInterface = null;

  /**
   * Comandos que llegan del panel de control (data/panel/queue.json), no
   * del chat del juego — reutiliza el mismo parser/ejecutor que ya existe
   * para comandos de chat (commands.js), así el panel no duplica lógica.
   */
  function checkPanelCommands() {
    if (!bot.entity) return;
    const pending = panelCommands.pollFor(bot.username, bot.myClan);
    for (const entry of pending) {
      const parsed = require('./commands').parseCommand(entry.text);
      if (parsed) {
        bot.log(`[panel] Ejecutando: "${entry.text}"`);
        require('./commands').runCommand(bot, brainInterface, parsed).catch((err) => {
          bot.log(`[panel] error ejecutando "${entry.text}": ${err.message}`);
        });
      } else {
        bot.log(`[panel] Comando no reconocido: "${entry.text}"`);
      }
    }
  }

  async function tick() {
    if (!running || busy) return;
    checkPanelCommands(); // se revisa aunque esté en pausa, para poder "reanudar" desde el panel
    if (paused) return;
    busy = true;
    try {
      await decide();
    } catch (err) {
      bot.log(`brain error: ${err.message}`);
    } finally {
      busy = false;
      if (bot.entity) {
        telemetry.write(bot.username, {
          clan: bot.myClan,
          state: {
            health: bot.health, food: bot.food,
            position: { x: bot.entity.position.x, y: bot.entity.position.y, z: bot.entity.position.z },
            isNight: bot.time?.isDay === false,
          },
          focus: bot._telemFocus || null,
          perception: bot._telemPerception || null,
          decision: bot._telemDecision || null,
          lastAction: bot._telemAction || null,
        });
      }
    }
  }

  async function decide() {
    if (!bot.entity) return;

    // Condición de victoria: si este bot tiene un élitro, su clan ganó la
    // carrera. Se chequea siempre, es barato (solo mira el inventario).
    if (checkElytraVictory(bot)) return;

    // --- Dimensión especial: Nether o End tienen su propia lógica, muy
    // distinta a la progresión normal del Overworld. ---
    if (bot.game?.dimension === 'the_nether') {
      await nether.act(bot);
      return;
    }
    if (bot.game?.dimension === 'the_end') {
      await theEnd.act(bot);
      return;
    }

    // Registra presencia siempre, aunque termine ocupado en algo urgente
    // (pelea, huida, peligro) — así el equipo nunca lo pierde de vista.
    // También reporta su estado (comida/equipo) para que el clan pueda
    // evaluar como conjunto qué le hace falta ahora mismo.
    const status = {
      food: bot.food,
      hasSword: bot.inventory.items().some((i) => i.name.endsWith('_sword')),
      armorPieces: bot.inventory.items().filter((i) => /helmet|chestplate|leggings|boots/.test(i.name)).length,
    };
    team.touch(bot.username, null, bot.myClan, status);

    // --- Peligro inmediato (lava/fuego/ahogo): máxima prioridad, antes que nada ---
    if (inHazard(bot)) {
      bot.log('¡Peligro! Saliendo de lava/agua/fuego...');
      await escapeHazard(bot);
      return;
    }

    // --- Vida crítica: huye de TODO sin importar qué esté haciendo ---
    if (isCriticalHealth(bot)) {
      bot.pvp.stop?.();
      const threat = nearestHostile(bot, 20) || findEnemyClanPlayer(bot, 20);
      if (threat) {
        bot.log(`Vida crítica (${bot.health}), huyendo de ${threat.username || threat.name}.`);
        await tryEscape(bot, threat, true);
        return;
      }
      if (bot.autoEat?.isEating === false) {
        const ate = await bot.autoEat.eat().catch(() => null);
        if (ate) { bot.log('Comiendo de emergencia...'); return; }
      }
    }

    // --- Guerra de clanes: si hay un enemigo rival cerca, se coordina en
    // escuadrón en vez de que cada bot vaya directo al choque por su cuenta.
    // El primero en detectarlo es líder/atacante; los que se suman después
    // se reparten flancos, soporte, y reserva. ---
    const enemy = findEnemyClanPlayer(bot);
    if (enemy) {
      const enemyName = enemy.username;
      events.publish(bot.myClan, 'ENEMY_DETECTED', { enemy: enemyName, position: bot.entity.position }, bot.username);
      const { role } = squads.joinSquad(bot.myClan, enemyName, bot.username, bot.entity.position);
      squads.touchSquad(bot.myClan, enemyName);
      bot.log(`[escuadrón] ${role} contra ${enemyName}.`);

      const survived = await squadTactics.executeRole(bot, role, enemy);
      const enemyDown = !bot.players[enemyName]?.entity;
      if (enemyDown) {
        team.recordGathered(bot.username, 'kills', 1); // cuenta para el marcador de dominio del clan
        squads.disbandSquad(bot.myClan, enemyName);
        events.publish(bot.myClan, 'ENEMY_DEFEATED', { enemy: enemyName }, bot.username);
      }
      if (!survived) {
        squads.leaveSquad(bot.myClan, enemyName, bot.username);
        clanMemory.recordThreat(bot.myClan, {
          type: 'clan_enemy', position: bot.entity.position, sourceClan: clan.getClanOf(enemyName), danger: 0.8,
        });
        const threat = nearestHostile(bot, 20);
        await fleeFrom(bot, threat || enemy, config.fleeDistance * 1.5);
      }
      return;
    }

    // --- Amenazas de mobs: la red neuronal decide pelear o huir dentro de
    // los límites absolutos de seguridad (nunca en desventaja numérica o con
    // poca vida — eso lo sigue decidiendo la regla fija, no la red). ---
    const threat = nearestHostile(bot, 16);
    if (threat) {
      const distance = threat.position.distanceTo(bot.entity.position);
      const nearbyCount = countNearbyHostiles(bot, 10);
      const outnumbered = nearbyCount >= 2;
      const hardSafe = shouldFight(bot, threat) && !outnumbered; // límites duros que la red no puede saltarse

      // Solo cuenta como "experiencia real" un encuentro genuino (≤10 bloques).
      // Un mob detectado a 15-16 bloques que ni se acerca no es una decisión —
      // grabar eso solo ensuciaba el entrenamiento con puro "huir" sin sentido.
      const inDecisionRange = distance <= 10;

      const state = learning.extractState(bot, distance, nearbyCount);
      const predicted = learning.predictWithDetail(state);
      let decision = hardSafe ? predicted.action : 'flee';

      bot._telemPerception = { threat: threat.name, distance: +distance.toFixed(1), nearbyHostiles: nearbyCount, outnumbered };
      bot._telemDecision = {
        rules: { hardSafe, outnumbered, criticalHealth: false },
        neuralNetwork: predicted.usedFallback ? null : { fight: predicted.output.fight, flee: predicted.output.flee },
        usedFallback: predicted.usedFallback,
        preliminary: decision,
      };

      // Conocimiento global de combate como regla dura adicional: si contra
      // este tipo de enemigo la flota entera viene perdiendo casi siempre
      // (con suficientes muestras para confiar), se huye aunque la red y las
      // reglas normales digan que es seguro pelear. Es información que la
      // red no tiene (agregada de TODOS los bots, no solo este estado puntual).
      if (decision === 'fight') {
        const winRate = globalKnowledge.combatWinRate(threat.name);
        bot._telemDecision.combatKnowledgeWinRate = winRate;
        if (winRate !== null && winRate < 0.3) {
          bot.log(`[conocimiento] Contra ${threat.name} venimos perdiendo casi siempre (${(winRate * 100).toFixed(0)}%), huyo igual.`);
          decision = 'flee';
        }
      }

      bot._telemDecision.final = decision;
      bot._telemAction = decision === 'fight' ? `Enfrentando a ${threat.name}` : `Huyendo de ${threat.name}`;

      if (decision === 'fight') {
        bot.log(`[red] Enfrentando a ${threat.name} (${distance.toFixed(1)}m)`);
        const healthBefore = bot.health;
        const survived = await combat.engage(bot, threat);
        const healthAfter = bot.health;
        const enemyGone = !bot.entities[threat.id];
        const damageTaken = healthBefore - healthAfter;
        // recompensa: bien si sobrevivió con poco daño y/o mató al enemigo, mal si casi muere
        let outcome = (enemyGone ? 0.5 : 0) + (survived ? 0.5 : -1) - Math.min(damageTaken / 20, 1) * 0.5;
        outcome = Math.max(-1, Math.min(1, outcome));
        if (inDecisionRange) learning.recordExperience(bot.username, state, 'fight', outcome);
        // Conocimiento global de combate: no es por-clan, cualquier bot que
        // pelee contra un skeleton le suma al mismo contador que uno de otro
        // clan — así toda la flota acumula "qué tan bien nos va contra X".
        globalKnowledge.recordCombatOutcome(threat.name, survived && outcome > 0);
        return;
      }

      bot.log(outnumbered ? `[red] Superado en número, huyendo de ${threat.name}` : `[red] Huyendo de ${threat.name}`);
      if (outnumbered) {
        clanMemory.recordThreat(bot.myClan, {
          type: threat.name, position: bot.entity.position, estimatedCount: nearbyCount, danger: 0.7,
        });
      }
      const healthBefore = bot.health;
      await tryEscape(bot, threat, outnumbered);
      // recompensa de huir: bien si no perdió vida al hacerlo
      const outcome = bot.health >= healthBefore ? 0.6 : -0.3;
      if (inDecisionRange) learning.recordExperience(bot.username, state, 'flee', outcome);
      return;
    }

    // --- Botín en el piso: si hay algo cerca (drops de peleas, mobs, o
    // materiales que quedaron atrás), lo recoge antes de seguir con lo suyo.
    if (nearestDrop(bot, 10)) {
      const got = await collectNearbyDrops(bot, 10);
      if (got) {
        bot.log('Recogí un item del piso.');
        return;
      }
    }

    if (bot.food <= 10 && bot.autoEat?.isEating === false) {
      const ate = await bot.autoEat.eat().catch(() => null);
      if (ate) {
        bot.log('Comiendo...');
        return;
      }
    }

    // --- Refugio si es de noche y no tiene con qué defenderse ---
    const isNight = bot.time.isDay === false;
    const hasBuildMaterial = bot.inventory.items().some((i) => i.name.endsWith('_planks') || i.name.endsWith('_log'));
    if (isNight && hasBuildMaterial && !bot.pvp?.target) {
      const result = await buildSimpleShelter(bot);
      if (result.built) {
        bot.log(`Refugio construido (${result.placed} bloques).`);
        return;
      }
    }

    // --- Necesidad del clan vía Task Manager + Utility AI: en vez del
    // if/else fijo que había antes, se puntúa cada categoría de necesidad
    // (need*importance*urgency*feasibility*safety) y recién si el puntaje
    // supera un umbral se crea/reclama una tarea de verdad, con dueño y
    // recuperación automática si el bot que la tomó se atasca o muere.
    const clanNeed = team.assessClanNeed(bot.myClan); // 'comida' | 'equipo' | null — señal barata ya existente
    const comidaScore = utilityAI.utilityScore({
      need: clanNeed === 'comida' ? 1 : 0.1, importance: 1,
      urgency: clanNeed === 'comida' ? 1 : 0.15, feasibility: 1, safety: 1,
    }, 'comida');

    if (comidaScore > 0.3) {
      taskManager.createTask(bot.myClan, {
        type: 'GET_FOOD', priority: comidaScore, location: bot.entity.position, timeout: config.taskTimeoutMs,
      });
      const claimed = taskManager.claimTask(bot.myClan, bot.username, {
        types: ['GET_FOOD'], fromPosition: bot.entity.position, maxDistance: 64,
      });
      if (claimed) {
        const result = await tendFarm(bot);
        if (result) {
          taskManager.touchTask(bot.myClan, claimed.id, bot.username);
          if (result === 'harvest') {
            taskManager.completeTask(bot.myClan, claimed.id, bot.username);
            events.publish(bot.myClan, 'TASK_COMPLETED', { type: 'GET_FOOD', by: bot.username });
          }
          bot.log(result === 'harvest' ? 'Cosechando trigo para el clan.' : 'Expandiendo la granja del clan.');
          return;
        }
        taskManager.failTask(bot.myClan, claimed.id, bot.username, 'sin-agua-o-semillas');
      }
    }

    // --- Progresión de herramientas y recursos ---
    const tier = currentPickaxeTier(bot);

    // Si ya tiene madera suficiente pero no pico, craftea uno antes de seguir.
    if (tier < 0) {
      const hasWood = bot.inventory.items().some((i) => RESOURCE_ALIASES.madera.includes(i.name));
      if (hasWood) {
        const ready = await ensurePickaxe(bot);
        if (ready) {
          bot.log('Pico de madera craftado.');
          return;
        }
      }
    }

    // --- Nether: si ya tiene pico de diamante (índice 3) y obsidiana
    // suficiente, intenta abrir el portal. Esto solo pasa después de mucho
    // progreso real, no es algo que ocurra temprano en la partida.
    if (tier >= 3) {
      const opened = await nether.attemptPortal(bot);
      if (opened) return;
    }

    // --- Castillo del clan: con material de sobra y el pico ya en piedra o
    // mejor, en vez de seguir juntando más de lo mismo, algunos bots aportan
    // al castillo compartido (planta baja, paredes, torres). No es cada bot
    // por su cuenta: todos construyen sobre el MISMO plano y origen.
    const buildMaterialStock = countItem(bot, 'cobblestone') + countItem(bot, 'oak_planks');
    if (tier >= 0 && buildMaterialStock >= 24 && clanNeed === null && Math.random() < 0.35) {
      const castleResult = await buildCastle(bot);
      if (castleResult.progressed) {
        bot.log(`Castillo del clan: coloqué ${castleResult.placed} bloques.`);
        return;
      }
      if (castleResult.reason === 'yendo-al-sitio') {
        bot.log('Yendo hacia el sitio del castillo del clan.');
        return;
      }
    }

    // Elige en qué enfocarse, coordinando con el resto de su clan para no
    // duplicar el mismo recurso si hay otro bot activo ya trabajando en eso.
    // Si al clan le falta equipo, el hierro (para espada/armadura) pasa
    // primero en la lista de preferencia aunque el pico ya esté al día.
    let candidates = candidatesForTier(tier);
    if (clanNeed === 'equipo') {
      if (!candidates.includes('hierro')) candidates = ['hierro', ...candidates];
      // Tarea informativa (todavía no gatea el minado en sí, que sigue el
      // flujo normal de abajo) — deja rastro en el Task Manager para que
      // se pueda ver/depurar qué necesidad está persiguiendo el clan.
      taskManager.createTask(bot.myClan, {
        type: 'GET_IRON', priority: 0.6, location: bot.entity.position, timeout: config.taskTimeoutMs,
      });
    }
    const focus = team.chooseFocus(bot.username, candidates, bot.myClan);
    team.touch(bot.username, focus, bot.myClan, status);
    bot._telemFocus = focus;
    bot._telemPerception = null;
    bot._telemDecision = null;

    const targets = RESOURCE_ALIASES[focus];
    bot.log(`Enfoque: ${focus}`);
    bot._telemAction = `Recolectando ${focus}`;
    const got = await gatherBlocks(bot, targets, 4, 40);

    if (got > 0) {
      team.recordGathered(bot.username, focus, got);
      bot.log(`+${got} ${focus} (equipo)`);
      if (clanNeed === 'equipo' && focus === 'hierro') {
        events.publish(bot.myClan, 'TASK_COMPLETED', { type: 'GET_IRON', by: bot.username, amount: got });
      }

      // Mejoras oportunistas según lo que se acaba de conseguir
      if (focus === 'piedra') {
        const upgraded = await upgradePickaxe(bot);
        if (upgraded) bot.log('Pico mejorado a piedra.');
      }
      const smeltInput = SMELT_ALIASES[focus];
      if (smeltInput && countItem(bot, smeltInput) > 0 && countItem(bot, 'coal') > 0) {
        const produced = await smeltOre(bot, smeltInput);
        if (produced > 0) {
          team.recordGathered(bot.username, `lingotes_${focus}`, produced);
          if (focus === 'hierro') {
            const upgraded = await upgradePickaxe(bot);
            if (upgraded) bot.log('Pico mejorado a hierro.');
          }
        }
      }
      if (Math.random() < 0.2) {
        await ensureSword(bot);
        await ensureArmor(bot);
        await upgradeSword(bot);
        await upgradeArmor(bot);
      }
      await ensureBucket(bot);
      await fillBucketIfNearWater(bot);
      return;
    }

    // No encontró nada del recurso elegido: explora para encontrar más.
    bot.log(`No encontré ${focus} cerca, explorando...`);
    events.publish(bot.myClan, 'RESOURCE_DEPLETED', { type: focus, position: bot.entity.position }, bot.username);
    await wander(bot, config.wanderRadius);
  }

  brainInterface = {
    start() {
      if (running) return;
      running = true;
      this.interval = setInterval(tick, config.decisionIntervalMs);
      bot.log('Cerebro del bot iniciado (progresión automática + coordinación de equipo).');
    },
    stop() {
      running = false;
      clearInterval(this.interval);
    },
    pause() {
      paused = true;
      bot.log('Cerebro en pausa (tarea manual en curso).');
    },
    resume() {
      paused = false;
      bot.log('Cerebro reanudado.');
    },
    isPaused() {
      return paused;
    },
  };
  return brainInterface;
}

module.exports = { createBrain };
