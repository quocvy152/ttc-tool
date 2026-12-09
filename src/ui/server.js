const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const PUBLIC_DIR = path.join(__dirname, 'public');
const DEFAULT_PORT = 3847;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

/**
 * @param {object} opts
 * @param {{ subscribe: Function, emit: Function }} opts.bus
 * @param {ReturnType<import('../run/runController').createRunController>} opts.controller
 * @param {ReturnType<import('../stats/sessionStats').createSessionStats>} opts.stats
 * @param {number} [opts.port]
 * @param {string} [opts.host]
 */
function createUiServer({
  bus,
  controller,
  stats,
  getNicks = () => ({ nicks: [], activeId: null, fetchedAt: null }),
  refreshNicks = null,
  selectNick = null,
  port = Number(process.env.TTC_UI_PORT) || DEFAULT_PORT,
  host = '127.0.0.1',
}) {
  /** @type {Set<import('http').ServerResponse>} */
  const sseClients = new Set();

  function sendSse(res, event, data) {
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  }

  function broadcast(event, data) {
    for (const res of [...sseClients]) {
      try {
        sendSse(res, event, data);
      } catch {
        sseClients.delete(res);
      }
    }
  }

  const unsubs = [
    bus.subscribe('log', (payload) => broadcast('log', payload)),
    bus.subscribe('stats', (payload) => broadcast('stats', payload)),
    bus.subscribe('run', (payload) => broadcast('run', payload)),
    bus.subscribe('nicks', (payload) => broadcast('nicks', payload)),
  ];

  function readBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        if (!raw) return resolve({});
        try {
          resolve(JSON.parse(raw));
        } catch (err) {
          reject(err);
        }
      });
      req.on('error', reject);
    });
  }

  function json(res, status, body) {
    const payload = JSON.stringify(body);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(payload),
    });
    res.end(payload);
  }

  function serveStatic(reqPath, res) {
    let rel = reqPath === '/' ? '/index.html' : reqPath;
    rel = path.normalize(rel).replace(/^(\.\.[/\\])+/, '');
    const filePath = path.join(PUBLIC_DIR, rel);
    if (!filePath.startsWith(PUBLIC_DIR)) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    fs.readFile(filePath, (err, data) => {
      if (err) {
        res.writeHead(404).end('Not found');
        return;
      }
      const ext = path.extname(filePath);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      res.end(data);
    });
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${host}:${port}`);
    const { pathname } = url;

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      });
      res.end();
      return;
    }

    if (pathname === '/api/events' && req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      res.write(': connected\n\n');
      sendSse(res, 'run', { state: controller.getState(), ts: Date.now() });
      sendSse(res, 'stats', stats.snapshot());
      sendSse(res, 'nicks', getNicks());
      sseClients.add(res);
      req.on('close', () => sseClients.delete(res));
      return;
    }

    if (pathname === '/api/run/state' && req.method === 'GET') {
      json(res, 200, {
        state: controller.getState(),
        stats: stats.snapshot(),
        nicks: getNicks(),
      });
      return;
    }

    if (pathname === '/api/nicks' && req.method === 'GET') {
      json(res, 200, getNicks());
      return;
    }

    if (pathname === '/api/nicks/refresh' && req.method === 'POST') {
      try {
        await readBody(req);
        if (typeof refreshNicks !== 'function') {
          json(res, 503, { ok: false, error: 'Refresh nick chưa sẵn sàng' });
          return;
        }
        const data = await refreshNicks();
        json(res, 200, { ok: true, ...data });
      } catch (err) {
        json(res, 500, { ok: false, error: err.message || String(err) });
      }
      return;
    }

    if (pathname === '/api/nicks/select' && req.method === 'POST') {
      try {
        const body = await readBody(req);
        if (typeof selectNick !== 'function') {
          json(res, 503, { ok: false, error: 'Chọn nick chưa sẵn sàng' });
          return;
        }
        const result = await selectNick(body && body.id);
        if (!result || result.ok === false) {
          json(res, (result && result.status) || 500, {
            ok: false,
            error: (result && result.error) || 'Chọn nick thất bại',
            nicks: getNicks(),
          });
          return;
        }
        json(res, 200, { ok: true, ...result });
      } catch (err) {
        json(res, Number(err.status) || 500, {
          ok: false,
          error: err.message || String(err),
          nicks: getNicks(),
        });
      }
      return;
    }

    if (pathname === '/api/run/start' && req.method === 'POST') {
      try {
        await readBody(req);
        const ok = await controller.start();
        json(res, 200, { ok, state: controller.getState() });
      } catch (err) {
        json(res, 500, { ok: false, error: err.message || String(err) });
      }
      return;
    }

    if (pathname === '/api/run/pause' && req.method === 'POST') {
      try {
        await readBody(req);
        const ok = controller.pause();
        json(res, 200, { ok, state: controller.getState() });
      } catch (err) {
        json(res, 500, { ok: false, error: err.message || String(err) });
      }
      return;
    }

    if (pathname === '/api/run/continue' && req.method === 'POST') {
      try {
        await readBody(req);
        const ok = await controller.resume();
        json(res, 200, { ok, state: controller.getState() });
      } catch (err) {
        json(res, 500, { ok: false, error: err.message || String(err) });
      }
      return;
    }

    if (req.method === 'GET') {
      serveStatic(pathname, res);
      return;
    }

    res.writeHead(404).end('Not found');
  });

  function listen() {
    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        resolve({ host, port, url: `http://${host}:${port}/` });
      });
    });
  }

  function close() {
    for (const u of unsubs) u();
    for (const res of sseClients) {
      try {
        res.end();
      } catch {
        // ignore
      }
    }
    sseClients.clear();
    return new Promise((resolve) => server.close(() => resolve()));
  }

  return { listen, close, broadcast };
}

module.exports = { createUiServer, DEFAULT_PORT };
