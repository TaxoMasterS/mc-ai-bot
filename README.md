# mc-ai-bot

Flota de bots autónomos para Minecraft que sobreviven, progresan y se
coordinan en guerra de clanes sin comandos manuales. Arquitectura híbrida:
reglas duras de seguridad + planificación automática (GOAP) + Utility AI +
una red neuronal real, pero de alcance deliberadamente acotado.

## Idea central

En vez de intentar que una sola IA "lo haga todo", cada tipo de decisión se
resuelve con el sistema que mejor le queda:

| Tipo de decisión | Sistema |
|---|---|
| Seguridad (vida crítica, lava, desventaja numérica) | Reglas fijas, nunca se saltan |
| Qué hacer ahora (minar, comer, defender el castillo...) | Utility AI (puntúa opciones por necesidad × urgencia × viabilidad × seguridad) |
| Cómo conseguir un ítem cualquiera | GOAP (arma la cadena de pasos automáticamente) |
| Pelear o huir ante una amenaza puntual | Red neuronal (7 entradas → 6 ocultas → 2 salidas) |

La red neuronal decide **solo** esa última pregunta. Todo lo demás es lógica
de reglas escrita a mano — decisión de diseño consciente, no una limitación
técnica (ver [PROYECTO.md](PROYECTO.md) para el razonamiento completo).

## Qué hace un bot solo

- Progresión automática de herramientas: madera → piedra → hierro → diamante
- Supervivencia: nunca pelea en vida crítica, evita desventaja numérica,
  detecta lava/fuego/ahogo como peligro real
- Combate táctico: se re-equipa con lo mejor disponible, construye cobertura
  contra enemigos a distancia, escapa "en pilar" si está rodeado
- Roles dinámicos por necesidad del clan (no fijos): si al clan le falta
  comida, algunos bots pasan a cultivar; si falta hierro, priorizan minar
- Construcción colaborativa de un castillo compartido por clan

## Coordinación multiagente

- Los bots de un mismo clan comparten memoria de amenazas, lugares y tareas
  vía archivos JSON, con reintento atómico ante colisiones
- Comando de chat `guerra ClanA ClanB` activa combate automático entre
  clanes rivales; `dominio` muestra el marcador (recursos + bajas)
- Escuadrones con roles (atacante, flancos, soporte, reserva) que eligen
  líder automáticamente si el actual muere o se desconecta

## Cómo aprende la red neuronal

- Pre-entrenamiento sintético: ~100.000 combates simulados con una fórmula
  heurística de probabilidad de victoria (vida, armadura, arma, cantidad de
  enemigos), para darle una base amplia antes de jugar en serio
- Reentrenamiento continuo cada 30s con experiencia real de TODOS los bots
  del servidor, acumulada en un JSONL compartido

## Observabilidad

Servidor WebSocket + panel web (`public/brain.html`) que muestra en vivo,
por bot: su estado, qué reglas se activaron, los puntajes reales de la red
neuronal, y la decisión final — pensado para poder explicar (no solo ver)
por qué un bot hizo lo que hizo.

## Stack técnico

- **Node.js + [Mineflayer](https://github.com/PrismarineJS/mineflayer)** —
  cada bot es un proceso independiente que se conecta como cliente real por
  protocolo, no un mod ni un plugin de servidor
- **mineflayer-pathfinder / collectblock / auto-eat / pvp** — movimiento,
  recolección, alimentación y combate de bajo nivel
- **brain.js** — la red neuronal (`src/brain.js`)
- **Paper 1.21.1** — el servidor, corriendo en WSL2/Ubuntu (en Windows
  nativo el servidor no lograba aceptar conexiones, por un bug de Java/NIO)
- **rcon-client** — control administrativo del servidor
- **ws** — el canal de telemetría del panel de control

## Estructura del proyecto

```
src/
  index.js            punto de entrada de un bot
  launch-multi.js      lanza una flota completa
  brain.js              red neuronal (pelear/huir)
  train-brain.js         reentrenamiento continuo (--watch)
  simulate-brain.js       generador de combates sintéticos
  goap.js                planificador de dependencias de ítems
  utilityAI.js            puntuación de opciones
  taskManager.js           tareas compartidas por clan, con recuperación automática
  clanMemory.js             memoria de amenazas/lugares por clan
  globalKnowledge.js         conocimiento compartido entre clanes
  squads.js                   escuadrones y roles de combate
  team.js                       coordinación intra-clan
  economy.js                     recursos y reservas del clan
  events.js                       bus de eventos entre bots
  serverConsole.js                 RCON hacia el servidor
  visualServer.js                   servidor WebSocket del panel
  panelCommands.js                   comandos disparados desde el panel
  behaviors/                          supervivencia, combate, construcción, granja, Nether, End...
  lib/safeFile.js                      lectura/escritura atómica de JSON compartido
public/
  brain.html      panel de control visual
```

## Requisitos y ejecución

```bash
npm install
```

Necesita un servidor Paper 1.21.1 corriendo (no incluido en este repo) y
variables de entorno para el clan/servidor al lanzar cada bot — ver
`src/config.js` y `src/launch-multi.js`.

## Desafíos de ingeniería resueltos

- **WSL2 inestable bajo carga sostenida** con muchos bots simultáneos
- **Fugas de memoria**: bots corriendo muchas horas acumulaban caché de
  mundo explorado hasta agotar memoria — resuelto con un guardia que
  reinicia el proceso limpio antes de llegar al límite
- **La consola del servidor se apagaba sola**: la entrada estándar llegaba a
  EOF cuando el proceso que la sostenía terminaba — resuelto haciendo que el
  propio proceso del servidor mantenga el canal abierto

## Estado y limitaciones honestas

Ver la sección "Dónde el proyecto necesita más reglas / ayuda" en
[PROYECTO.md](PROYECTO.md) — incluye, entre otras cosas, que la pelea contra
el Ender Dragon no tiene coordinación real entre bots todavía, y que no hay
memoria de largo plazo real (las decisiones son reactivas, no planificación
estratégica).

## Licencia

ISC
