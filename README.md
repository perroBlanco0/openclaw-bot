# Pulso OpenClaw Telegram bot

Bot de Telegram `@ia_proactiva_bot` con OpenClaw + Groq, desplegado en Render.

## Variables de entorno (en Render)

- `TELEGRAM_BOT_TOKEN` — token del bot de Telegram.
- `GROQ_API_KEY` — API key de Groq.
- `PORT` — lo asigna Render automáticamente.

## Despliegue en Render

1. Conectar este repositorio a Render como **Web Service** con Docker.
2. Configurar las variables de entorno anteriores.
3. Render free se duerme tras 15 min sin tráfico; usa un ping externo gratis (cron-job.org / UptimeRobot) a `/` para mantenerlo despierto.

## Pairing del bot

Cuando alguien escriba por DM al bot, se genera un código. Para aprobarlo:

```bash
openclaw pairing approve telegram <CODIGO>
```

En Render se puede ejecutar con `ssh` o con el panel de shell del servicio si lo soporta.

## Notas

- El plan Free de Render da 512 MB de RAM; por eso la configuración usa `tools.profile: minimal` y `contextInjection: never` para caber en la cuota de Groq.
- No subas secretos al repositorio; todas las claves van en variables de entorno de Render.
