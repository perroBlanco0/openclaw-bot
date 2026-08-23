# Pulso OpenClaw Telegram bot

Bot de Telegram `@ia_proactiva_bot` con OpenClaw + Groq, desplegado en Render.

## Variables de entorno (en Render)

- `TELEGRAM_BOT_TOKEN` — token del bot de Telegram.
- `GROQ_API_KEY` — API key de Groq.
- `TELEGRAM_DM_POLICY` — `open` (responde a cualquiera), `pairing` (pide código) o `allowlist`. Por defecto `open`.
- `TELEGRAM_ALLOWED_CHAT_ID` — si se define, fuerza `dmPolicy` a `allowlist` y solo permite este chat ID.
- `PORT` — lo asigna Render automáticamente.
- `OPENCLAW_PORT` — puerto interno del gateway; por defecto `18789`.

## Despliegue en Render

1. Conectar este repositorio a Render como **Web Service** con Docker.
2. Configurar las variables de entorno anteriores.
3. Render free se duerme tras 15 min sin tráfico; usa un ping externo gratis (cron-job.org / UptimeRobot) a `/` para mantenerlo despierto.

## Pairing / allowlist

- `pairing`: cuando alguien escriba por DM, el bot responde con un código que debe aprobarse manualmente (`openclaw pairing approve telegram <CODIGO>`).
- `allowlist`: solo responde a los chat IDs listados en `TELEGRAM_ALLOWED_CHAT_ID`.
- `open`: responde a quien le escriba (menos seguro, útil para pruebas).

## Notas

- El plan Free de Render da 512 MB de RAM; por eso la configuración usa `tools.profile: minimal` y `contextInjection: never` para caber en la cuota de Groq.
- No subas secretos al repositorio; todas las claves van en variables de entorno de Render.
