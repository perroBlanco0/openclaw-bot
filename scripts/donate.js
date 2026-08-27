const http = require('http');
const https = require('https');
const { URL } = require('url');

function generateThankYou({ donorName, amount, currency = 'USD', project = 'Pulso', donorMessage = '' }) {
  const formattedAmount = Number(amount).toLocaleString('es-CL');
  let msg = `Hola ${donorName},\n\n`;
  msg += `Gracias por tu donación de ${formattedAmount} ${currency} a ${project}. `;
  msg += 'Tu apoyo nos permite seguir construyendo la plataforma.\n\n';
  if (donorMessage) {
    msg += `Tu mensaje: "${donorMessage}"\n\n`;
  }
  msg += 'Con afecto,\nEquipo Pulso';
  return msg;
}

function postJson(hostname, path, payload, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(payload);
    const options = {
      method: 'POST',
      hostname,
      path,
      port: 443,
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'Content-Length': Buffer.byteLength(data),
        ...extraHeaders,
      },
    };

    const req = https.request(options, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        resolve({ status: res.statusCode, body });
      });
    });

    req.on('error', (err) => reject(err));
    req.write(data);
    req.end();
  });
}

async function sendFormSubmit(thankYouMessage, donor) {
  const endpoint = process.env.FORMSUBMIT_ENDPOINT;
  const referer = process.env.FORMSUBMIT_REFERER || 'https://pulso-byron.atwebpages.com';

  if (!endpoint) {
    return { sent: false, provider: 'formsubmit', reason: 'FORMSUBMIT_ENDPOINT not configured' };
  }

  const payload = {
    name: donor.name,
    email: donor.email || 'no-reply@pulso.dev',
    message: thankYouMessage,
    _subject: `Nueva donación a Pulso - ${donor.name}`,
    _captcha: 'false',
  };

  const path = `/ajax/${encodeURIComponent(endpoint)}`;
  const { status, body } = await postJson('formsubmit.co', path, payload, { Referer: referer });

  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch (_) {
    parsed = { raw: body.slice(0, 500) };
  }

  const ok = status >= 200 && status < 300 && parsed && parsed.success === 'true';
  return {
    sent: ok,
    provider: 'formsubmit',
    status,
    response: parsed,
  };
}

async function getEtherealAccount() {
  if (process.env.ETHEREAL_USER && process.env.ETHEREAL_PASS) {
    return {
      user: process.env.ETHEREAL_USER,
      pass: process.env.ETHEREAL_PASS,
      smtp: { host: 'smtp.ethereal.email', port: 587, secure: false },
    };
  }

  try {
    const nodemailer = require('nodemailer');
    return await Promise.race([
      nodemailer.createTestAccount(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 8000)),
    ]);
  } catch (err) {
    console.error('[donate] ethereal account error:', err.message);
    return null;
  }
}

async function sendEthereal(thankYouMessage, donor) {
  let nodemailer;
  try {
    nodemailer = require('nodemailer');
  } catch (err) {
    return { sent: false, provider: 'ethereal', reason: 'nodemailer not installed' };
  }

  const account = await getEtherealAccount();
  if (!account) {
    return { sent: false, provider: 'ethereal', reason: 'could not create or load test account' };
  }

  const transporter = nodemailer.createTransport({
    host: account.smtp.host,
    port: account.smtp.port,
    secure: account.smtp.secure,
    auth: { user: account.user, pass: account.pass },
  });

  const info = await transporter.sendMail({
    from: 'Pulso <noreply@pulso.dev>',
    to: `${donor.name} <${donor.email || 'no-reply@pulso.dev'}>`,
    subject: 'Gracias por tu donación a Pulso',
    text: thankYouMessage,
  });

  return {
    sent: true,
    provider: 'ethereal',
    messageId: info.messageId,
    previewUrl: nodemailer.getTestMessageUrl(info),
  };
}

function sendConsole(thankYouMessage) {
  console.log('[donate] email body:\n' + thankYouMessage + '\n---');
  return { sent: true, provider: 'console', reason: 'logged to stdout' };
}

async function sendEmail(thankYouMessage, donor) {
  const provider = process.env.EMAIL_PROVIDER || (process.env.FORMSUBMIT_ENDPOINT ? 'formsubmit' : 'ethereal');

  if (provider === 'formsubmit') {
    return sendFormSubmit(thankYouMessage, donor);
  }
  if (provider === 'ethereal') {
    return sendEthereal(thankYouMessage, donor);
  }
  return sendConsole(thankYouMessage);
}

async function handleDonate(body) {
  const { donorName, email, amount, currency, project, message: donorMessage } = body || {};

  if (!donorName || amount === undefined || amount === null) {
    throw new Error('donorName and amount are required');
  }
  if (Number.isNaN(Number(amount)) || Number(amount) <= 0) {
    throw new Error('amount must be a positive number');
  }

  const thankYouMessage = generateThankYou({ donorName, amount, currency, project, donorMessage });
  const emailResult = await sendEmail(thankYouMessage, { name: donorName, email });

  return {
    success: true,
    donorName,
    amount: Number(amount),
    currency: currency || 'USD',
    thankYouMessage,
    email: emailResult,
  };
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

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

async function handleRequest(req, res) {
  setCorsHeaders(res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (url.pathname === '/health' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', service: 'pulso-donation-function' }));
    return;
  }

  if (url.pathname === '/donate' && req.method === 'POST') {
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
}

function startServer(port) {
  const server = http.createServer(handleRequest);
  server.listen(port, '0.0.0.0', () => {
    console.log('[donate] server listening on port', port);
  });
  return server;
}

if (require.main === module) {
  const port = process.env.DONATE_PORT || process.env.PORT || 3000;
  startServer(port);
}

module.exports = { handleDonate, startServer, generateThankYou };
