const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { handleDonate } = require('./donate');

const CONFIG_DIR = '/app/.openclaw';
const TEMPLATE_PATH = '/app/.openclaw/openclaw.json.template';
const CONFIG_PATH = '/app/.openclaw/openclaw.json';
const TOKEN_FILE = '/app/.openclaw/telegram-bot-token';
const GATEWAY_AUTH_FILE = '/app/.openclaw/gateway-auth.env';

function ensureDir() {
  if (!fs.existsSync(CONFIG_DIR)) fs.mkdirSync(CONFIG_DIR, { recursive: true });
  fs.chmodSync(CONFIG_DIR, 0o700);
}

function generateGatewayToken() {
  return crypto.randomBytes(32).toString('hex');
}

function writeConfig() {
  const template = fs.readFileSync(TEMPLATE_PATH, 'utf8');
  const groqKey = process.env.GROQ_API_KEY || '';
  if (!groqKey) {
    console.error('Missing GROQ_API_KEY environment variable');
    process.exit(1);
  }
  const token = process.env.TELEGRAM_BOT_TOKEN || '';
  if (!token) {
    console.error('Missing TELEGRAM_BOT_TOKEN environment variable');
    process.exit(1);
  }

  // Minimal env-style substitution for ${GROQ_API_KEY}
  let config = template.replace(/\$\{GROQ_API_KEY\}/g, groqKey);

  const dmPolicy = process.env.TELEGRAM_DM_POLICY || 'open';
  config = config.replace('@@DM_POLICY@@', dmPolicy);

  // Render-free RAM guard: force minimal profile and one agent
  const cfg = JSON.parse(config);

  // Telegram DM access policy
  const allowedChatId = process.env.TELEGRAM_ALLOWED_CHAT_ID;
  if (allowedChatId) {
    cfg.channels.telegram.dmPolicy = 'allowlist';
    cfg.channels.telegram.allowFrom = [Number(allowedChatId) || allowedChatId];
  } else if (cfg.channels.telegram.dmPolicy === 'open') {
    // open requires an explicit wildcard allowFrom or DMs are dropped
    cfg.channels.telegram.allowFrom = ['*'];
  }

  // Model provider (Groq) does not need a plugin; remove the plugin config to avoid warnings
  delete cfg.plugins;

  cfg.tools = { profile: 'minimal' };

  // Groq free tier counts max_tokens against the 8000 TPM cap, so keep it small
  try {
    if (cfg.models?.providers?.groq?.models?.[0]) {
      cfg.models.providers.groq.models[0].maxTokens = 1200;
    }
  } catch (_) {}

  // System prompt for all Telegram DMs (wildcard key under direct)
  const systemPrompt = process.env.BOT_SYSTEM_PROMPT || 'Eres un asistente útil. Responde de forma breve y clara. Si el usuario solo saluda, responde "OK, estoy listo. ¿En qué puedo ayudarte?".';
  cfg.channels.telegram.direct = { '*': { systemPrompt } };

  cfg.agents = {
    defaults: {
      model: { primary: 'groq/openai/gpt-oss-20b' },
      models: { 'groq/openai/gpt-oss-20b': {} },
      contextInjection: 'never',
      skipBootstrap: true,
      skills: []
    },
    list: [{
      id: 'main',
      default: true,
      contextInjection: 'never',
      skills: [],
      tools: { profile: 'minimal' }
    }]
  };

  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), { mode: 0o600 });

  fs.writeFileSync(TOKEN_FILE, token, { mode: 0o600 });

  const gatewayToken = generateGatewayToken();
  fs.writeFileSync(GATEWAY_AUTH_FILE, `OPENCLAW_GATEWAY_TOKEN=${gatewayToken}\n`, { mode: 0o600 });
  process.env.OPENCLAW_GATEWAY_TOKEN = gatewayToken;

  console.log('OpenClaw config generated at', CONFIG_PATH);
}

function startGateway() {
  const port = process.env.OPENCLAW_PORT || '18789';
  const child = spawn('openclaw', ['gateway', '--port', port], {
    cwd: '/app',
    env: {
      ...process.env,
      HOME: '/app',
      OPENCLAW_CONFIG_DIR: CONFIG_DIR,
      OPENCLAW_GATEWAY_TOKEN_FILE: GATEWAY_AUTH_FILE
    },
    stdio: 'inherit'
  });

  child.on('exit', (code) => {
    console.log('OpenClaw gateway exited with code', code);
    process.exit(code || 0);
  });

  return child;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      try {
        const data = Buffer.concat(chunks).toString('utf8');
        resolve(data ? JSON.parse(data) : {});
      } catch (err) {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', (err) => reject(err));
  });
}

function startHealthServer() {
  const port = process.env.PORT || '10000';
  const server = http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.url === '/' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', service: 'openclaw-telegram' }));
      return;
    }

    if (req.url === '/donate' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const result = await handleDonate(body);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(result));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'not found' }));
  });

  server.listen(port, '0.0.0.0', () => {
    console.log('Health/keepalive/donate server listening on port', port);
  });

  return server;
}

ensureDir();
writeConfig();
startHealthServer();
startGateway();
