import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import {
  parseDurationToSeconds,
  hashPassword,
  verifyPassword,
  signJwt,
  verifyJwt
} from './auth.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function loadLocalEnv() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

loadLocalEnv();

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const DIST_DIR = path.join(__dirname, 'dist');
const INDEX_FILE = path.join(DIST_DIR, 'index.html');

const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim();
const SUPABASE_SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const JWT_SECRET = (process.env.JWT_SECRET || '').trim();
const JWT_EXPIRES_IN = (process.env.JWT_EXPIRES_IN || '7d').trim();
const JWT_EXPIRES_SECONDS = parseDurationToSeconds(JWT_EXPIRES_IN);
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '*').trim();

const supabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY);
const authConfigured = Boolean(supabaseConfigured && JWT_SECRET);

const supabase = supabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false }
    })
  : null;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8'
};

function getCorsHeaders(req) {
  const origin = req.headers.origin;
  let allowOrigin = '*';
  if (ALLOWED_ORIGINS !== '*') {
    const list = ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
    if (origin && (list.includes(origin) || origin.startsWith('chrome-extension://'))) {
      allowOrigin = origin;
    } else if (list.length > 0) {
      allowOrigin = list[0];
    }
  }
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization'
  };
}

function sendJson(req, res, statusCode, payload, headOnly = false) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    ...getCorsHeaders(req),
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(headOnly ? undefined : body);
}

function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function mapCardRowToClient(row) {
  return {
    id: row.id,
    url: row.url,
    name: row.name,
    platform: row.platform || 'web',
    summary: row.summary || '',
    emotion: row.emotion || 'Saved 🔖',
    keywords: Array.isArray(row.keywords) ? row.keywords : [],
    timestamps: Array.isArray(row.timestamps) ? row.timestamps : [],
    userNote: row.user_note || '',
    isStarred: Boolean(row.is_starred),
    isQueued: Boolean(row.is_queued),
    createdAt: row.created_at || new Date().toISOString()
  };
}

function mapClientToCardRow(card, userId) {
  return {
    id: String(card.id || `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`),
    user_id: userId,
    url: String(card.url || '').trim(),
    name: String(card.name || card.url || 'Untitled').trim(),
    platform: String(card.platform || 'web').trim().toLowerCase(),
    summary: String(card.summary || ''),
    emotion: String(card.emotion || 'Saved 🔖'),
    keywords: Array.isArray(card.keywords) ? card.keywords : [],
    timestamps: Array.isArray(card.timestamps) ? card.timestamps : [],
    user_note: String(card.userNote || ''),
    is_starred: Boolean(card.isStarred),
    is_queued: Boolean(card.isQueued),
    created_at: card.createdAt || new Date().toISOString(),
    updated_at: new Date().toISOString()
  };
}

function ensureConfigured(req, res) {
  if (!authConfigured || !supabase) {
    sendJson(req, res, 503, {
      error:
        'Supabase/JWT is not configured on the server. Set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and JWT_SECRET in .env or Render Environment.'
    });
    return false;
  }
  return true;
}

function authenticate(req, res) {
  if (!ensureConfigured(req, res)) return null;
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    sendJson(req, res, 401, { error: 'Missing Authorization Bearer token.' });
    return null;
  }
  const token = authHeader.slice(7).trim();
  try {
    return verifyJwt(token, JWT_SECRET);
  } catch (err) {
    sendJson(req, res, 401, { error: err.message || 'Invalid or expired token.' });
    return null;
  }
}

function serveFile(res, filePath, headOnly = false) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const cacheControl =
    ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable';

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(headOnly ? undefined : 'Not Found');
      return;
    }

    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': cacheControl,
      'Content-Length': stats.size
    });

    if (headOnly) {
      res.end();
      return;
    }

    const stream = fs.createReadStream(filePath);
    stream.on('error', () => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      res.end('Internal Server Error');
    });
    stream.pipe(res);
  });
}

async function handleApi(req, res, pathname, method, headOnly) {
  if (method === 'OPTIONS') {
    res.writeHead(204, getCorsHeaders(req));
    res.end();
    return;
  }

  if (pathname === '/health' || pathname === '/api/health') {
    let dbStatus = 'not_configured';
    let dbLatencyMs = null;
    let dbError = null;

    if (supabase) {
      const start = Date.now();
      try {
        const { error } = await supabase
          .from('snapbook_users')
          .select('id', { head: true, count: 'exact' })
          .limit(1);
        dbLatencyMs = Date.now() - start;
        if (error) {
          dbStatus = 'error';
          dbError = error.message || 'Database ping failed';
        } else {
          dbStatus = 'ok';
        }
      } catch (err) {
        dbLatencyMs = Date.now() - start;
        dbStatus = 'error';
        dbError = err?.message || 'Database ping failed';
      }
    }

    const healthy = dbStatus !== 'error';
    const payload = {
      status: healthy ? 'ok' : 'degraded',
      service: 'snapbook-web',
      supabaseConfigured,
      authConfigured,
      dbStatus,
      dbLatencyMs,
      ...(dbError ? { dbError } : {}),
      jwtExpiresIn: JWT_EXPIRES_IN,
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString()
    };

    sendJson(req, res, healthy ? 200 : 503, payload, headOnly);
    return;
  }

  if (pathname === '/api/auth/register' && method === 'POST') {
    if (!ensureConfigured(req, res)) return;
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(req, res, 400, { error: err.message });
      return;
    }

    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const name = String(body.name || '').trim();

    if (!email || !email.includes('@')) {
      sendJson(req, res, 400, { error: 'Please provide a valid email address.' });
      return;
    }
    if (password.length < 6) {
      sendJson(req, res, 400, { error: 'Password must be at least 6 characters.' });
      return;
    }

    const { data: existing } = await supabase
      .from('snapbook_users')
      .select('id')
      .eq('email', email)
      .maybeSingle();

    if (existing) {
      sendJson(req, res, 409, { error: 'An account with this email already exists.' });
      return;
    }

    const passwordHash = hashPassword(password);
    const { data: created, error } = await supabase
      .from('snapbook_users')
      .insert({ email, name: name || email.split('@')[0], password_hash: passwordHash })
      .select('id, email, name, created_at')
      .single();

    if (error) {
      console.error('Register error:', error);
      sendJson(req, res, 500, { error: 'Failed to create account.' });
      return;
    }

    const { token, expiresAt } = signJwt(
      { sub: created.id, email: created.email, name: created.name },
      JWT_SECRET,
      JWT_EXPIRES_SECONDS
    );

    sendJson(req, res, 201, {
      token,
      expiresAt,
      expiresIn: JWT_EXPIRES_IN,
      user: { id: created.id, email: created.email, name: created.name }
    });
    return;
  }

  if (pathname === '/api/auth/login' && method === 'POST') {
    if (!ensureConfigured(req, res)) return;
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(req, res, 400, { error: err.message });
      return;
    }

    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    if (!email || !password) {
      sendJson(req, res, 400, { error: 'Email and password are required.' });
      return;
    }

    const { data: user, error } = await supabase
      .from('snapbook_users')
      .select('id, email, name, password_hash')
      .eq('email', email)
      .maybeSingle();

    if (error || !user || !verifyPassword(password, user.password_hash)) {
      sendJson(req, res, 401, { error: 'Invalid email or password.' });
      return;
    }

    const { token, expiresAt } = signJwt(
      { sub: user.id, email: user.email, name: user.name },
      JWT_SECRET,
      JWT_EXPIRES_SECONDS
    );

    sendJson(req, res, 200, {
      token,
      expiresAt,
      expiresIn: JWT_EXPIRES_IN,
      user: { id: user.id, email: user.email, name: user.name }
    });
    return;
  }

  if (pathname === '/api/auth/me' && method === 'GET') {
    const claims = authenticate(req, res);
    if (!claims) return;
    sendJson(req, res, 200, {
      user: { id: claims.sub, email: claims.email, name: claims.name || '' },
      expiresAt: claims.exp ? new Date(claims.exp * 1000).toISOString() : null
    });
    return;
  }

  if (pathname === '/api/cards' && method === 'GET') {
    const claims = authenticate(req, res);
    if (!claims) return;

    const { data, error } = await supabase
      .from('snapbook_cards')
      .select('*')
      .eq('user_id', claims.sub)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('GET /api/cards error:', error);
      sendJson(req, res, 500, { error: 'Failed to load cards.' });
      return;
    }

    sendJson(req, res, 200, { cards: (data || []).map(mapCardRowToClient) });
    return;
  }

  if (pathname === '/api/cards' && method === 'POST') {
    const claims = authenticate(req, res);
    if (!claims) return;

    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(req, res, 400, { error: err.message });
      return;
    }

    const card = body.card || body;
    if (!card || !card.url) {
      sendJson(req, res, 400, { error: 'Card url is required.' });
      return;
    }

    const row = mapClientToCardRow(card, claims.sub);

    const { data: existingCard } = await supabase
      .from('snapbook_cards')
      .select('id, user_id')
      .eq('id', row.id)
      .maybeSingle();

    if (existingCard && existingCard.user_id !== claims.sub) {
      row.id = `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
    }

    const { data, error } = await supabase
      .from('snapbook_cards')
      .upsert(row, { onConflict: 'id' })
      .select('*')
      .single();

    if (error) {
      console.error('POST /api/cards error:', error);
      sendJson(req, res, 500, { error: 'Failed to save card.' });
      return;
    }

    sendJson(req, res, 201, { card: mapCardRowToClient(data) });
    return;
  }

  if (pathname === '/api/cards/sync' && method === 'POST') {
    const claims = authenticate(req, res);
    if (!claims) return;

    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(req, res, 400, { error: err.message });
      return;
    }

    const incoming = Array.isArray(body.cards) ? body.cards : [];
    const candidateRows = incoming
      .filter((c) => c && c.id && c.url)
      .map((c) => mapClientToCardRow(c, claims.sub));

    let rows = candidateRows;
    if (candidateRows.length > 0) {
      const ids = candidateRows.map((r) => r.id);
      const { data: existingRows } = await supabase
        .from('snapbook_cards')
        .select('id, user_id')
        .in('id', ids);

      const foreignIds = new Set(
        (existingRows || [])
          .filter((r) => r.user_id !== claims.sub)
          .map((r) => r.id)
      );
      rows = candidateRows.filter((r) => !foreignIds.has(r.id));
    }

    if (rows.length > 0) {
      const { error: upsertErr } = await supabase
        .from('snapbook_cards')
        .upsert(rows, { onConflict: 'id' });

      if (upsertErr) {
        console.error('POST /api/cards/sync error:', upsertErr);
        sendJson(req, res, 500, { error: 'Failed to sync cards.' });
        return;
      }
    }

    const { data, error } = await supabase
      .from('snapbook_cards')
      .select('*')
      .eq('user_id', claims.sub)
      .order('created_at', { ascending: false });

    if (error) {
      sendJson(req, res, 500, { error: 'Failed to fetch synced cards.' });
      return;
    }

    sendJson(req, res, 200, {
      synced: rows.length,
      cards: (data || []).map(mapCardRowToClient)
    });
    return;
  }

  const cardMatch = pathname.match(/^\/api\/cards\/([^/]+)$/);
  if (cardMatch) {
    const cardId = decodeURIComponent(cardMatch[1]);
    const claims = authenticate(req, res);
    if (!claims) return;

    if (method === 'PUT') {
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        sendJson(req, res, 400, { error: err.message });
        return;
      }

      const patch = {};
      if (body.name !== undefined) patch.name = String(body.name);
      if (body.summary !== undefined) patch.summary = String(body.summary);
      if (body.userNote !== undefined) patch.user_note = String(body.userNote);
      if (body.platform !== undefined) patch.platform = String(body.platform);
      if (body.emotion !== undefined) patch.emotion = String(body.emotion);
      if (Array.isArray(body.keywords)) patch.keywords = body.keywords;
      if (Array.isArray(body.timestamps)) patch.timestamps = body.timestamps;
      if (body.isStarred !== undefined) patch.is_starred = Boolean(body.isStarred);
      if (body.isQueued !== undefined) patch.is_queued = Boolean(body.isQueued);
      patch.updated_at = new Date().toISOString();

      const { data, error } = await supabase
        .from('snapbook_cards')
        .update(patch)
        .eq('id', cardId)
        .eq('user_id', claims.sub)
        .select('*')
        .maybeSingle();

      if (error) {
        console.error('PUT /api/cards/:id error:', error);
        sendJson(req, res, 500, { error: 'Failed to update card.' });
        return;
      }
      if (!data) {
        sendJson(req, res, 404, { error: 'Card not found.' });
        return;
      }

      sendJson(req, res, 200, { card: mapCardRowToClient(data) });
      return;
    }

    if (method === 'DELETE') {
      const { error } = await supabase
        .from('snapbook_cards')
        .delete()
        .eq('id', cardId)
        .eq('user_id', claims.sub);

      if (error) {
        console.error('DELETE /api/cards/:id error:', error);
        sendJson(req, res, 500, { error: 'Failed to delete card.' });
        return;
      }

      sendJson(req, res, 200, { ok: true, id: cardId });
      return;
    }
  }

  sendJson(req, res, 404, { error: 'API route not found.' });
}

const server = http.createServer(async (req, res) => {
  const method = (req.method || 'GET').toUpperCase();
  const headOnly = method === 'HEAD';

  let pathname = '/';
  try {
    const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    pathname = decodeURIComponent(parsedUrl.pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  if (pathname === '/health' || pathname.startsWith('/api/')) {
    try {
      await handleApi(req, res, pathname, method, headOnly);
    } catch (err) {
      console.error('Unhandled API error:', err);
      if (!res.headersSent) {
        sendJson(req, res, 500, { error: 'Internal Server Error' });
      }
    }
    return;
  }

  if (method !== 'GET' && !headOnly) {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }

  if (!fs.existsSync(DIST_DIR)) {
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(headOnly ? undefined : 'Build missing. Run "npm run build" first.');
    return;
  }

  const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  const candidate = path.join(DIST_DIR, safePath);

  if (!candidate.startsWith(DIST_DIR)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    serveFile(res, candidate, headOnly);
  } else {
    serveFile(res, INDEX_FILE, headOnly);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Snapbook Web & API running on http://${HOST}:${PORT}`);
  console.log(`Health endpoint: http://${HOST}:${PORT}/health`);
  console.log(
    `Supabase + JWT status: ${authConfigured ? 'configured' : 'NOT configured (set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, JWT_SECRET)'}`
  );
});
