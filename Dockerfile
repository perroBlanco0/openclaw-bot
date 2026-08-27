FROM node:22.22.3-slim

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install OpenClaw globally and nodemailer for the donation function
RUN npm install -g openclaw@2026.7.1-2
RUN npm install nodemailer

ENV HOME=/app
ENV OPENCLAW_CONFIG_DIR=/app/.openclaw

RUN mkdir -p /app/.openclaw

COPY scripts/openclaw.json.template /app/.openclaw/openclaw.json.template
COPY scripts/start.js /app/scripts/start.js
COPY scripts/donate.js /app/scripts/donate.js

CMD ["node", "/app/scripts/start.js"]
