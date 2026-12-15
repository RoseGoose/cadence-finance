'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { CadenceDB } = require('./db');
const { createApiHandler } = require('./api');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.csv': 'text/csv; charset=utf-8'
};

function parseCliArgs(argv) {
  const args = {
    port: 4173,
    host: '127.0.0.1',
    dbPath: null,
    preview: false
  };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--preview') {
      args.preview = true;
      args.host = '0.0.0.0';
    } else if (token === '--port' && argv[i + 1]) {
      args.port = Number.parseInt(argv[i + 1], 10);
      i += 1;
    } else if (token === '--host' && argv[i + 1]) {
      args.host = argv[i + 1];
      i += 1;
    } else if (token === '--db' && argv[i + 1]) {
      args.dbPath = argv[i + 1];
      i += 1;
    }
  }
  return args;
}

function createCadenceServer({
  host = '127.0.0.1',
  port = 4173,
  dbPath = null,
  rendererDir = path.resolve(__dirname, '../renderer'),
  samplesDir = path.resolve(__dirname, '../../samples')
} = {}) {
  const resolvedDbPath =
    dbPath || path.resolve(__dirname, '../../data/cadence.sqlite');
  const resolvedRendererDir = path.resolve(rendererDir);
  const resolvedSamplesDir = path.resolve(samplesDir);

  const db = new CadenceDB(resolvedDbPath);
  const apiHandler = createApiHandler(db, { samplesDir: resolvedSamplesDir });

  const server = http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
      if (urlObj.pathname.startsWith('/api/')) {
        await apiHandler(req, res, urlObj);
        return;
      }

      let reqPath = decodeURIComponent(urlObj.pathname);
      if (reqPath === '/' || reqPath === '') {
        reqPath = '/index.html';
      }

      const relPath = reqPath.replace(/^\/+/, '');
      const fullPath = path.resolve(resolvedRendererDir, relPath);

      // Strict path traversal protection
      if (
        fullPath !== resolvedRendererDir &&
        !fullPath.startsWith(resolvedRendererDir + path.sep)
      ) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }

      if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
        // Fallback to index.html for unknown client paths without extensions
        if (!path.extname(fullPath)) {
          const idxPath = path.join(resolvedRendererDir, 'index.html');
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          fs.createReadStream(idxPath).pipe(res);
          return;
        }
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }

      const ext = path.extname(fullPath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'no-cache'
      });
      fs.createReadStream(fullPath).pipe(res);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(err.message || 'Internal Server Error');
    }
  });

  function start() {
    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        const addr = server.address();
        resolve({
          port: addr.port,
          host: addr.address,
          url: `http://127.0.0.1:${addr.port}`,
          dbPath: resolvedDbPath
        });
      });
    });
  }

  function close() {
    return new Promise((resolve) => {
      server.close(() => {
        try {
          db.close();
        } catch {
          // ignore already closed
        }
        resolve();
      });
    });
  }

  return { server, db, start, close };
}

if (require.main === module) {
  const opts = parseCliArgs(process.argv.slice(2));
  const instance = createCadenceServer(opts);
  instance
    .start()
    .then((info) => {
      console.log(`Cadence Finance server listening at http://${opts.host}:${info.port} (DB: ${info.dbPath})`);
    })
    .catch((err) => {
      console.error('Failed to start Cadence server:', err);
      process.exit(1);
    });

  const shutdown = () => {
    instance.close().then(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

module.exports = {
  createCadenceServer
};
