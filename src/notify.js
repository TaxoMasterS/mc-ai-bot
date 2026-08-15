const config = require('./config');

/**
 * Envía una notificación a Discord vía webhook, si está configurado
 * (variable de entorno DISCORD_WEBHOOK_URL). Si no está configurado, no hace nada.
 */
async function notify(message) {
  if (!config.discordWebhookUrl) return;
  try {
    await fetch(config.discordWebhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: message }),
    });
  } catch (err) {
    console.error('No se pudo enviar la notificación a Discord:', err.message);
  }
}

module.exports = { notify };
