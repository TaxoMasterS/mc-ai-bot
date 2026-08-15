# Proyecto: flota de bots autónomos para Minecraft (guerra de clanes)

## Stack técnico
- Node.js + [Mineflayer](https://github.com/PrismarineJS/mineflayer) (cada bot es una conexión real por protocolo al server, no un plugin del lado del servidor)
- Plugins: mineflayer-pathfinder (movimiento/A*, con construcción de puentes y cavado activados), mineflayer-collectblock, mineflayer-auto-eat, mineflayer-pvp
- Server: Paper 1.21.1, corriendo dentro de WSL2/Ubuntu (en Windows nativo el server no lograba aceptar conexiones por un bug de Java/NIO)
- Red neuronal: `brain.js` (paquete npm), una sola red chica (7 entradas, 1 capa oculta de 6, 2 salidas) que decide SOLO "pelear vs huir" ante una amenaza — no gobierna nada más
- 10 a 40 bots corriendo en paralelo (2 clanes: Roja y Azul), cada uno un proceso Node independiente

## Cómo aprende la red neuronal
- Cada bot registra tuplas (estado, acción, resultado) en un archivo JSONL compartido cuando pelea o huye de un mob
- Un proceso aparte (`train-brain.js --watch`) reentrena cada 30s con toda la experiencia acumulada de TODOS los bots
- Además hay un pre-entrenamiento "sintético": un simulador heurístico (`simulate-brain.js`) genera 100,000 combates falsos con una fórmula de probabilidad de victoria basada en vida/armadura/espada/cantidad de enemigos, para darle a la red una base amplia antes de que ocurran combates reales
- El resto de las decisiones (minar, construir, huir, colocar bloques, etc.) es lógica de reglas escrita a mano en JS, NO redes neuronales — decisión de diseño consciente para mantener la red "enfocada" en vez de intentar aprenderlo todo con datos que no tenemos forma de generar rápido

## Qué hace un bot solo (sin comandos)
- Progresión automática de herramientas: madera → pico de madera → piedra → hierro → fundido → diamante, según lo que puede minar con cada tier
- Supervivencia: nunca pelea en vida crítica, evita peleas en desventaja numérica, detecta lava/fuego/ahogo como peligro real, come solo cuando hace falta
- Combate táctico: se equipa lo mejor que tiene (y lo actualiza si consigue algo mejor, no se queda con lo primero que craftea), construye cobertura contra enemigos a distancia (esqueletos), usa el pathfinder (con cavado/bridging) para llegar al objetivo cruzando huecos o paredes, escapa "en pilar" (construye hacia arriba) cuando está rodeado
- Recolecta objetos tirados del piso (drops de peleas o mobs)
- Roles DINÁMICOS por necesidad del clan (no fijos): si el clan en promedio tiene poca comida, algunos bots se ponen a plantar/cosechar trigo; si les falta espada/armadura, priorizan minar hierro — esto se decide comparando el estado reportado por todos los bots del clan, no por bot individual
- Construcción de un castillo compartido por clan: un plano generado por código (paredes, torres en las esquinas, almenas), todos los bots del mismo clan construyen sobre el MISMO origen guardado en disco

## Sistema de clanes
- Cada bot pertenece a un clan (variable de entorno al lanzarlo)
- Comando de chat "guerra ClanA ClanB" activa guerra: bots de clanes rivales en guerra se atacan automáticamente al verse
- "dominio" en el chat muestra el marcador: recursos juntados + bajas en combate (las bajas valen más) por clan
- Coordinación intra-clan vía archivos JSON por bot (evita que dos bots dupliquen el mismo trabajo)

## Objetivo final (en construcción, recién empezado)
- Nether: portal (necesita 10 obsidiana + encendedor — solo alcanzable con pico de diamante), pelear blazes/ghasts/piglins (reutiliza el mismo sistema de amenazas del Overworld), reclamar zonas cerca de fortalezas, extender un camino de vuelta al portal
- End: heurística simple (NO óptima) — destruir cristales primero, atacar al dragón cuerpo a cuerpo cuando está cerca, saquear cofres
- Condición de victoria: el primer clan en conseguir un élitro gana (se anuncia por chat)
- Pendiente/sin definir aún: fusión de clanes al final para construir una "super ciudad" conjunta

## Dónde el proyecto necesita más reglas / ayuda
Esto es honesto sobre las partes más débiles hoy:
1. **La pelea contra el Ender Dragon es torpe a propósito** — no hay coordinación real entre bots (quién dispara a qué cristal, cuándo esquivar el aliento). Sería útil pensar reglas de coordinación multi-bot para un boss fight, no solo comportamiento individual.
2. **Conseguir flint (pedernal) para el encendedor del portal no está resuelto** — en Minecraft real sale de romper grava con probabilidad baja, y el bot no busca grava activamente todavía.
3. **La construcción de castillos es un plano fijo generado por código** (paredes + torres + almenas), no se adapta al terreno real ni tiene interior. Ideas de cómo hacer planos más variados o que se adapten a la altura del terreno serían valiosas.
4. **No hay memoria de largo plazo real** — el clan no "planifica" en el sentido de tener una estrategia; son reglas reactivas (si falta X, hacé Y). Si hay una forma razonable de simular algo más parecido a planificación sin necesitar investigación de IA de punta, es un área abierta.
5. **La condición de "encontrar la ciudad del End" se resuelve con intervención del admin** (`/locate` + teletransporte), no la buscan solos — si hay ideas de cómo hacerlo más autónomo sin que tome horas, son bienvenidas.

## Restricción real a tener en cuenta
No hay forma de simular Minecraft más rápido que tiempo real ni resetear instantáneamente (a diferencia de, por ejemplo, bots de Trackmania que usan una interfaz de simulación acelerada). Cualquier sugerencia de "que aprendan solos por prueba y error" tiene que asumir que cada intento cuesta minutos reales de juego, no milisegundos de simulación.
