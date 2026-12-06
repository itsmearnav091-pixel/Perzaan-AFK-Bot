
const mineflayer = require('mineflayer');
const express = require('express');

const config = require('./settings.json');

const app = express();
const PORT = process.env.PORT || 5000;

let bot = null;
let connected = false;
let startedAt = Date.now();
let reconnectAttempts = 0;
let lastError = 'None';
let reconnectTimer = null;
let shuttingDown = false;

function dashboard() {
  return `
  <!DOCTYPE html>
  <html>
  <head>
    <title>${config.name} Dashboard</title>
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <style>
      body {
        background:#0f172a;
        color:white;
        font-family:Arial;
        text-align:center;
        padding:25px;
      }
      .card {
        background:#1e293b;
        padding:25px;
        margin:15px auto;
        max-width:400px;
        border-radius:15px;
      }
      .value { color:#2dd4bf;font-size:22px;font-weight:bold; }
      h1 { color:#2dd4bf; }
    </style>
  </head>
  <body>
    <h1>${config.name}</h1>
    <div class="card">
      <h3>Bot Status</h3>
      <div class="value" id="status">Loading...</div>
    </div>
    <div class="card">
      <h3>Server</h3>
      <div class="value">${config.server.ip}</div>
    </div>
    <div class="card">
      <h3>Uptime</h3>
      <div class="value" id="uptime">Loading...</div>
    </div>
    <div class="card">
      <h3>Coordinates</h3>
      <div class="value" id="coords">Unknown</div>
    </div>
    <div class="card">
      <h3>Reconnect Attempts</h3>
      <div class="value" id="attempts">0</div>
    </div>
    <script>
      async function update() {
        try {
          const r = await fetch('/health');
          const d = await r.json();

          document.getElementById('status').textContent =
            d.status.toUpperCase();

          document.getElementById('uptime').textContent =
            d.uptime + ' seconds';

          document.getElementById('coords').textContent =
            d.coords || 'Unknown';

          document.getElementById('attempts').textContent =
            d.reconnectAttempts;
        } catch(e) {
          document.getElementById('status').textContent = 'OFFLINE';
        }
      }

      update();
      setInterval(update, 3000);
    </script>
  </body>
  </html>`;
}

app.get('/', (req, res) => {
  res.send(dashboard());
});

app.get('/health', (req, res) => {
  const p = bot?.entity?.position;

  res.json({
    status: connected ? 'connected' : 'disconnected',
    uptime: Math.floor((Date.now() - startedAt) / 1000),
    coords: p ? {
      x: Math.floor(p.x),
      y: Math.floor(p.y),
      z: Math.floor(p.z)
    } : null,
    reconnectAttempts,
    lastError
  });
});

app.get('/ping', (req, res) => {
  res.send('pong');
});

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log('Dashboard running on port ' + PORT);
});

function connectBot() {
  if (shuttingDown || bot) return;

  console.log('Connecting to Minecraft server...');

  const currentBot = mineflayer.createBot({
    host: config.server.ip,
    port: Number(config.server.port),
    username: config.bot.username,
    auth: config.bot.auth || 'offline',
    version: config.server.version,
    hideErrors: false
  });

  bot = currentBot;
  connected = false;

  let spawned = false;

  currentBot.once('spawn', () => {
    if (bot !== currentBot) return;

    spawned = true;
    connected = true;
    reconnectAttempts = 0;
    lastError = 'None';

    console.log('Bot successfully connected!');
  });

  currentBot.on('error', err => {
    lastError = err.message;
    console.log('Bot error:', err.message);
  });

  currentBot.on('kicked', reason => {
    lastError = String(reason);
    console.log('Bot kicked:', reason);
  });

  currentBot.on('end', reason => {
    if (bot !== currentBot) return;

    console.log('Bot disconnected:', reason);

    connected = false;
    bot = null;

    if (!shuttingDown) scheduleReconnect();
  });

  // Connection diagnostic timeout.
  const timeout = setTimeout(() => {
    if (!spawned && bot === currentBot) {
      lastError = 'No spawn received within 60 seconds';
      console.log(lastError);

      currentBot.end();
    }
  }, 60000);

  currentBot.once('spawn', () => clearTimeout(timeout));
}

function scheduleReconnect() {
  if (shuttingDown || reconnectTimer) return;

  reconnectAttempts++;

  const delay = Math.min(
    5000 * Math.pow(2, reconnectAttempts - 1),
    60000
  );

  console.log('Next connection attempt in', delay / 1000, 'seconds');

  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectBot();
  }, delay);
}

function shutdown() {
  shuttingDown = true;

  if (reconnectTimer) clearTimeout(reconnectTimer);

  if (bot) {
    bot.end();
    bot = null;
  }

  server.close();
  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

connectBot();
  
