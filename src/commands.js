const { gatherBlocks } = require('./behaviors/gather');
const { buildSimpleShelter } = require('./behaviors/build');
const { wander } = require('./behaviors/explore');
const { ensurePickaxe, upgradePickaxe, smeltOre, ensureSword, ensureArmor } = require('./behaviors/craft');
const { followPlayer, goToPlayer, depositItems, giveItem } = require('./behaviors/social');
const { saveLocation, getLocation, listLocationNames } = require('./memory');
const team = require('./team');
const clanState = require('./clan');
const { goals } = require('mineflayer-pathfinder');
const { RESOURCE_ALIASES, SMELT_ALIASES, GIVE_ALIASES, NEEDS_PICKAXE } = require('./resources');
const { spawn } = require('child_process');
const path = require('path');

function parseCommand(text, senderUsername) {
  const words = text.trim().toLowerCase().split(/\s+/);
  const verb = words[0];
  const rest = words.slice(1).join(' ');

  if (['mina', 'minar', 'recolecta', 'consigue'].includes(verb)) {
    return { type: 'gather', resource: rest || 'piedra' };
  }
  if (['tala', 'talar', 'corta'].includes(verb)) {
    return { type: 'gather', resource: 'madera' };
  }
  if (['explora', 'explorar', 'camina'].includes(verb)) {
    return { type: 'explore' };
  }
  if (['construye', 'construir', 'refugio'].includes(verb)) {
    return { type: 'build' };
  }
  if (['para', 'parar', 'detente', 'stop', 'quieto'].includes(verb)) {
    return { type: 'stop' };
  }
  if (['sigue', 'continua', 'reanuda', 'resume'].includes(verb)) {
    return { type: 'resume' };
  }
  if (['estado', 'status'].includes(verb)) {
    return { type: 'status' };
  }
  if (['mejora', 'mejorar'].includes(verb)) {
    return { type: 'upgrade' };
  }
  if (['funde', 'fundir'].includes(verb)) {
    return { type: 'smelt', resource: rest };
  }
  if (['espada'].includes(verb) || text.toLowerCase() === 'dame espada') {
    return { type: 'sword' };
  }
  if (['armadura', 'armaduras'].includes(verb) || text.toLowerCase() === 'ponte armadura') {
    return { type: 'armor' };
  }
  if (['sigueme', 'sígueme'].includes(verb)) {
    return { type: 'follow', target: senderUsername };
  }
  const isComeHere = (verb === 've' && words[1] === 'aqui')
    || (verb === 'ven' && (words[1] === 'aqui' || words[1] === undefined));
  if (isComeHere) {
    return { type: 'goto-player', target: senderUsername };
  }
  if (verb === 've' && words[1] === 'a') {
    return { type: 'goto-location', name: words.slice(2).join(' ') };
  }
  if (['deposita', 'guarda'].includes(verb)) {
    return { type: 'deposit', item: rest || null };
  }
  if (verb === 'dame') {
    return { type: 'give', item: rest };
  }
  if (verb === 'recuerda') {
    return { type: 'remember', name: rest };
  }
  if (['lugares', 'ubicaciones'].includes(verb)) {
    return { type: 'list-locations' };
  }
  if (['equipo', 'team'].includes(verb)) {
    return { type: 'team' };
  }
  if (['genera', 'invoca', 'clona'].includes(verb)) {
    return { type: 'spawn', username: words[1], clan: words[2] || null };
  }
  if (verb === 'guerra') {
    // "guerra clanA clanB" (explícito) o "guerra clanRival" (usa el clan
    // del bot que responde como el otro lado — ambiguo si hay varios clanes
    // escuchando, así que se recomienda siempre dar los dos nombres).
    const parts = rest.split(/\s+/).filter(Boolean);
    return parts.length >= 2
      ? { type: 'war-declare', clanA: parts[0], clanB: parts[1] }
      : { type: 'war-declare', clanB: parts[0] };
  }
  if (verb === 'paz') {
    const parts = rest.split(/\s+/).filter(Boolean);
    return parts.length >= 2
      ? { type: 'war-end', clanA: parts[0], clanB: parts[1] }
      : { type: 'war-end', clanB: parts[0] };
  }
  if (verb === 'clanes' && ['equipense', 'equípense', 'equipen', 'prepárense', 'preparense'].includes(words[1])) {
    return { type: 'rally' };
  }
  if (['clanes'].includes(verb)) {
    return { type: 'list-clans' };
  }
  if (verb === 'clan') {
    return { type: 'my-clan' };
  }
  if (verb === 'dominio') {
    return { type: 'dominance' };
  }
  if (verb === 'conocimiento' || verb === 'aprende') {
    return { type: 'knowledge', item: rest };
  }
  if (verb === 'plan') {
    return { type: 'plan', item: rest };
  }
  return null;
}

async function runCommand(bot, brain, command) {
  const { type, resource } = command;

  if (type === 'stop') {
    brain.pause();
    bot.pathfinder.setGoal(null);
    bot.chat('Detenido. Escribe "sigue" para reanudar el modo automático.');
    return;
  }

  if (type === 'resume') {
    brain.resume();
    bot.chat('Modo automático reanudado.');
    return;
  }

  if (type === 'status') {
    const pos = bot.entity.position;
    bot.chat(`Vida: ${bot.health}/20, Comida: ${bot.food}/20, Posición: ${pos.x.toFixed(0)}, ${pos.y.toFixed(0)}, ${pos.z.toFixed(0)}`);
    return;
  }

  if (type === 'list-locations') {
    const names = listLocationNames();
    bot.chat(names.length ? `Lugares guardados: ${names.join(', ')}` : 'No tengo lugares guardados todavía.');
    return;
  }

  if (type === 'team') {
    const { active, totals } = team.teamSummary();
    const totalsText = Object.entries(totals).map(([item, count]) => `${item}: ${count}`).join(', ');
    bot.chat(`Bots activos: ${active.join(', ') || 'ninguno'}`);
    bot.chat(`Recursos del equipo: ${totalsText || 'nada todavía'}`);
    return;
  }

  if (type === 'my-clan') {
    bot.chat(`Mi clan es "${bot.myClan}".`);
    return;
  }

  if (type === 'knowledge') {
    const itemName = command.item?.replace(/\s+/g, '_');
    if (!itemName) {
      bot.chat('Decime qué item: "conocimiento diamond_sword" (o "aprende X").');
      return;
    }
    const globalKnowledge = require('./globalKnowledge');
    const already = globalKnowledge.getResourceKnowledge(itemName);
    const info = already || globalKnowledge.learnHowToObtain(bot, itemName);
    if (!info) {
      bot.chat(`No pude determinar cómo conseguir "${itemName}" (puede que solo salga de cofres/comercio).`);
      return;
    }
    if (info.method === 'mine') {
      bot.chat(`${itemName}: se consigue rompiendo "${info.block}" (herramienta mínima: ${info.minTool || 'ninguna, sirve la mano'}).`);
    } else {
      bot.chat(`${itemName}: se craftea con ${info.ingredients.map((i) => `${i.count}x ${i.item}`).join(' + ')}.`);
    }
    return;
  }

  if (type === 'plan') {
    const itemName = command.item?.replace(/\s+/g, '_');
    if (!itemName) {
      bot.chat('Decime qué querés planificar: "plan diamond_pickaxe".');
      return;
    }
    const goap = require('./goap');
    const plan = goap.planFor(bot, itemName);
    const steps = goap.flattenPlan(plan);
    if (steps.length === 0) {
      bot.chat(`Ya tengo ${itemName}, o no hace falta ningún paso.`);
      return;
    }
    bot.chat(`Plan para ${itemName} (${steps.length} pasos):`);
    bot.chat(goap.describePlan(steps).slice(0, 250));
    return;
  }

  if (type === 'dominance') {
    const names = team.allClanNames();
    if (names.length === 0) {
      bot.chat('No hay clanes registrados todavía.');
      return;
    }
    const ranked = names
      .map((name) => ({ name, score: team.clanScore(name), totals: team.clanTotals(name) }))
      .sort((a, b) => b.score - a.score);
    ranked.forEach((c, i) => {
      bot.chat(`${i + 1}. ${c.name} — dominio: ${c.score} (bajas: ${c.totals.kills || 0})`);
    });
    return;
  }

  if (type === 'list-clans') {
    const clans = clanState.listClans();
    const entries = Object.entries(clans);
    if (entries.length === 0) {
      bot.chat('No hay clanes registrados todavía.');
      return;
    }
    for (const [clanName, members] of entries) {
      bot.chat(`${clanName}: ${members.join(', ')}`);
    }
    return;
  }

  if (type === 'war-declare') {
    const clanA = command.clanA || bot.myClan;
    if (!command.clanB) {
      bot.chat('Dime los clanes: "guerra clanA clanB" (o "guerra clanRival" para usar mi clan como uno de los lados)');
      return;
    }
    clanState.declareWar(clanA, command.clanB);
    bot.chat(`¡Guerra declarada entre "${clanA}" y "${command.clanB}"!`);
    return;
  }

  if (type === 'war-end') {
    const clanA = command.clanA || bot.myClan;
    if (!command.clanB) {
      bot.chat('Dime los clanes: "paz clanA clanB"');
      return;
    }
    clanState.endWar(clanA, command.clanB);
    bot.chat(`Paz entre "${clanA}" y "${command.clanB}".`);
    return;
  }

  if (type === 'spawn') {
    if (!command.username) {
      bot.chat('Dime un nombre: "genera NuevoBot [clan]"');
      return;
    }
    const entry = path.join(__dirname, 'index.js');
    const env = { ...process.env, MC_USERNAME: command.username };
    if (command.clan) env.BOT_CLAN = command.clan;
    const child = spawn('node', [entry], { env, stdio: 'inherit', detached: true });
    child.unref();
    bot.chat(`Generando a ${command.username}${command.clan ? ` (clan: ${command.clan})` : ''}...`);
    return;
  }

  if (type === 'remember') {
    if (!command.name) {
      bot.chat('Dime un nombre: "recuerda base"');
      return;
    }
    saveLocation(command.name, bot.entity.position);
    bot.chat(`Guardé esta posición como "${command.name}".`);
    return;
  }

  if (type === 'follow') {
    if (!command.target) {
      bot.chat('No sé quién me habló, no puedo seguirte.');
      return;
    }
    brain.pause();
    const stop = followPlayer(bot, command.target);
    if (!stop) {
      bot.chat(`No veo a ${command.target} cerca.`);
      brain.resume();
      return;
    }
    bot.log(`Siguiendo a ${command.target}.`);
    bot.chat(`Te sigo, ${command.target}. Escribe "para" para detenerme.`);
    return;
  }

  if (type === 'rally') {
    // Comando global: todos los bots, sin importar el clan, se preparan
    // de inmediato (equipo + refugio) en vez de esperar a que les toque
    // en su ciclo normal de decisión.
    bot.chat('¡Entendido! Preparándome.');
    brain.pause();
    try {
      const sword = await ensureSword(bot).catch(() => false);
      const armor = await ensureArmor(bot).catch(() => false);
      const hasBuildMat = bot.inventory.items().some((i) => i.name.endsWith('_planks') || i.name.endsWith('_log'));
      let built = false;
      if (hasBuildMat) {
        const result = await buildSimpleShelter(bot);
        built = result.built;
      }
      bot.chat(`Listo: ${sword ? 'espada ✓' : 'sin espada'}, ${armor ? 'armadura ✓' : 'sin armadura'}${built ? ', refugio construido' : ''}.`);
    } finally {
      brain.resume();
    }
    return;
  }

  // Comandos de tarea: pausan el cerebro automático mientras se ejecutan
  brain.pause();
  try {
    if (type === 'gather') {
      const targets = RESOURCE_ALIASES[resource];
      if (!targets) {
        bot.chat(`No conozco el recurso "${resource}". Prueba: madera, piedra, carbon, hierro, cobre, oro, diamante, redstone, lapislazuli, esmeralda, cuarzo, obsidiana, tierra, arena, grava, arcilla.`);
        return;
      }
      if (NEEDS_PICKAXE.has(resource)) {
        bot.chat('Necesito un pico primero, voy a craftear uno...');
        const ready = await ensurePickaxe(bot);
        if (!ready) {
          bot.chat('No pude conseguir un pico (necesito madera). Prueba "tala" primero.');
          return;
        }
        bot.chat('Pico listo. Ahora sí, a minar.');
      }
      bot.chat(`Voy a recolectar ${resource}...`);
      // Si me lo pides, hago todo lo posible: reintento explorando más lejos
      // en vez de rendirme tras un solo intento sin resultado.
      let got = 0;
      const maxAttempts = 4;
      for (let attempt = 1; attempt <= maxAttempts && got === 0; attempt++) {
        got = await gatherBlocks(bot, targets, 8, 48);
        if (got === 0 && attempt < maxAttempts) {
          bot.chat(`No hay ${resource} cerca, voy a explorar más lejos (intento ${attempt}/${maxAttempts})...`);
          await wander(bot, 24 + attempt * 16);
        }
      }
      bot.chat(got > 0 ? `Recolecté ${got} bloques de ${resource}.` : `Busqué bastante pero no encontré ${resource}. Voy a seguir intentándolo en modo automático.`);
      if (got > 0) team.recordGathered(bot.username, resource, got);
      if (got > 0 && resource === 'piedra') {
        const upgraded = await upgradePickaxe(bot);
        if (upgraded) bot.chat('Mejoré mi pico con la piedra recolectada.');
      }
    } else if (type === 'upgrade') {
      bot.chat('Revisando si puedo mejorar mi pico...');
      const upgraded = await upgradePickaxe(bot);
      bot.chat(upgraded ? 'Pico mejorado.' : 'No tengo materiales para mejorar el pico ahora mismo.');
    } else if (type === 'smelt') {
      const oreName = SMELT_ALIASES[resource];
      if (!oreName) {
        bot.chat(`No sé fundir "${resource}". Prueba: hierro, oro, cobre.`);
        return;
      }
      bot.chat(`Fundiendo ${resource}, esto puede tardar un rato...`);
      const produced = await smeltOre(bot, oreName);
      bot.chat(produced > 0 ? `Obtuve ${produced} lingotes.` : 'No pude fundir (revisa que tenga mineral crudo y carbón).');
    } else if (type === 'sword') {
      bot.chat('Crafteando una espada...');
      const ok = await ensureSword(bot);
      bot.chat(ok ? 'Espada lista y equipada.' : 'No tengo materiales para una espada.');
    } else if (type === 'armor') {
      bot.chat('Poniéndome la armadura que pueda...');
      const ok = await ensureArmor(bot);
      bot.chat(ok ? 'Armadura equipada.' : 'No tengo materiales para armadura.');
    } else if (type === 'deposit') {
      const itemName = command.item ? (GIVE_ALIASES[command.item] || command.item) : null;
      bot.chat('Buscando un cofre cerca...');
      const result = await depositItems(bot, itemName);
      bot.chat(result.ok ? `Deposité ${result.deposited} items.` : 'No encontré un cofre cerca o no tenía nada que depositar.');
    } else if (type === 'give') {
      const itemName = GIVE_ALIASES[command.item] || command.item;
      const ok = await giveItem(bot, itemName, 1);
      bot.chat(ok ? `Ahí va, ${itemName}.` : `No tengo "${command.item}" para darte.`);
    } else if (type === 'goto-player') {
      if (!command.target) {
        bot.chat('No sé quién me habló.');
        return;
      }
      bot.chat('Voy hacia ti...');
      const ok = await goToPlayer(bot, command.target);
      bot.chat(ok ? 'Llegué.' : `No veo a ${command.target} cerca.`);
    } else if (type === 'goto-location') {
      const loc = getLocation(command.name);
      if (!loc) {
        bot.chat(`No tengo guardado un lugar llamado "${command.name}".`);
        return;
      }
      bot.chat(`Yendo a "${command.name}"...`);
      await bot.pathfinder.goto(new goals.GoalNear(loc.x, loc.y, loc.z, 2));
      bot.chat('Llegué.');
    } else if (type === 'explore') {
      bot.chat('Explorando...');
      await wander(bot, 32);
      bot.chat('Listo, terminé de explorar.');
    } else if (type === 'build') {
      bot.chat('Construyendo refugio...');
      const result = await buildSimpleShelter(bot);
      bot.chat(result.built ? `Refugio construido (${result.placed} bloques).` : 'No tengo material para construir.');
    }
  } catch (err) {
    bot.log(`command error: ${err.message}`);
    bot.chat(`Algo salió mal: ${err.message}`);
  } finally {
    brain.resume();
  }
}

module.exports = { parseCommand, runCommand };
