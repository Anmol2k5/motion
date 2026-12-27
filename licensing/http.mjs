import { createServer as httpServer } from 'node:http';
import { createServer as httpsServer } from 'node:https';
import { timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { LicenseError } from './store.mjs';
import { localPage } from './pages.mjs';

const MAX_BODY = 64 * 1024;
const USER_ROUTES = new Map([
  ['/v1/activate', ['activate', ['licenseKey','deviceId'], ['licenseKey','deviceId']]],
  ['/v1/renew', ['renew', ['activationToken','deviceId'], ['activationToken','deviceId']]],
  ['/v1/deactivate', ['deactivate', ['activationToken','deviceId'], ['activationToken','deviceId']]],
  ['/v1/trial', ['trial', ['deviceId'], ['deviceId']]],
  ['/v1/checkout', ['checkout', [], []]],
  ['/v1/claim', ['claim', ['claimId','claimSecret'], ['claimId','claimSecret']]],
]);
const ADMIN_ROUTES = new Map([
  ['/v1/admin/issue', ['adminIssue', [], ['deviceLimit','expiresAt']]],
  ['/v1/admin/inspect', ['adminInspect', ['licenseId'], ['licenseId']]],
  ['/v1/admin/order', ['adminOrder', ['orderId'], ['orderId']]],
  ['/v1/admin/update', ['adminUpdate', ['licenseId'], ['licenseId','status','deviceLimit','expiresAt']]],
  ['/v1/admin/deactivate', ['adminDeactivate', ['licenseId','activationId'], ['licenseId','activationId']]],
  ['/v1/admin/recover', ['adminRecover', ['licenseId'], ['licenseId']]],
  ['/v1/admin/audit', ['adminAudit', [], ['beforeId','limit']]],
]);
function problem(code, message, status) { return new LicenseError(code, message, status); }
const invalid = () => problem('INVALID_REQUEST', 'Invalid request fields.', 400);
const normalizeIp = ip => typeof ip === 'string' && ip.startsWith('::ffff:') && isIP(ip.slice(7)) === 4 ? ip.slice(7) : ip;
function sourceAddress(req, trustedProxy) {
  const peer = normalizeIp(req.socket.remoteAddress);
  if (trustedProxy && peer === trustedProxy) {
    // Require a proxy configured to overwrite, not append, X-Forwarded-For.
    const ip = normalizeIp(req.headers['x-forwarded-for']);
    if (typeof ip !== 'string' || !isIP(ip)) throw invalid();
    return ip;
  }
  if (typeof peer !== 'string' || !isIP(peer)) throw invalid();
  return peer;
}
function sameSecret(actual, expected) {
  if (typeof actual !== 'string') return false;
  const a = Buffer.from(actual, 'utf8'), b = Buffer.from(expected, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}
async function readBody(req) {
  const ct = req.headers['content-type'];
  if (typeof ct !== 'string' || !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(ct)) {
    throw problem('INVALID_CONTENT_TYPE', 'Expected application/json.', 415);
  }
  if (req.headers['content-encoding'] && req.headers['content-encoding'] !== 'identity') {
    throw problem('INVALID_CONTENT_TYPE', 'Compressed requests are not supported.', 415);
  }
  const declared = req.headers['content-length'];
  if (declared !== undefined && (!/^(0|[1-9][0-9]{0,9})$/.test(declared) || Number(declared) > MAX_BODY)) {
    throw problem('PAYLOAD_TOO_LARGE', 'Request too large.', 413);
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > MAX_BODY) throw problem('PAYLOAD_TOO_LARGE', 'Request too large.', 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
function jsonFields(raw, required, allowed) {
  let obj;
  try {
    const input = new TextDecoder('utf-8', { fatal: true }).decode(raw);
    obj = JSON.parse(input);
  } catch { throw invalid(); }
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj) ||
    required.some(k => !Object.hasOwn(obj, k)) ||
    Object.keys(obj).some(k => !allowed.includes(k))) throw invalid();
  return obj;
}
function send(res, status, body) {
  if (res.destroyed) return;
  const bytes = Buffer.from(JSON.stringify(body));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8', 'Content-Length': bytes.length,
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
    ...(status === 429 ? { 'Retry-After': '60' } : {}),
    ...(res.socket?.encrypted ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
  });
  res.end(bytes);
}

export function createLicenseServer({ store, adminToken, tls = null, trustedProxy = null,
  limits = {}, onInternalError = () => {}, enableLocalPages = false }) {
  if (typeof adminToken !== 'string' || !/^[A-Za-z0-9_-]{43,128}$/.test(adminToken)) {
    throw new Error('High-entropy admin token required');
  }
  if (trustedProxy && !isIP(trustedProxy)) throw new Error('Trusted proxy must be an exact IP address');
  if (enableLocalPages && (trustedProxy || tls)) throw new Error('Local development pages cannot run through a proxy or TLS production origin');
  const userLimit = limits.user ?? 45;
  const adminLimit = limits.admin ?? 60;
  const webhookLimit = limits.webhook ?? 300;
  const trialLimit = limits.trial ?? 8;
  const handler = async (req, res) => {
    try {
      const url = req.url;
      if (enableLocalPages && req.method === 'GET' && ['/operator','/purchase'].includes(url)) {
        const peer=normalizeIp(req.socket.remoteAddress);
        const local=normalizeIp(req.socket.localAddress);
        const authority=(local==='::1'?'[::1]':'127.0.0.1')+':'+req.socket.localPort;
        // Require direct loopback listener and literal host to defeat DNS
        // rebinding; no reverse-proxy exposure of the development operator UI.
        if(!['127.0.0.1','::1'].includes(peer)||peer!==local||
           req.headers.host!==authority||req.headers.forwarded||
           Object.keys(req.headers).some(k=>k.startsWith('x-forwarded-')))
          throw problem('NOT_FOUND','Endpoint not found.',404);
        const page=localPage(url.slice(1));const bytes=Buffer.from(page.html);
        res.writeHead(200,{...page.headers,'Content-Length':bytes.length});
        return res.end(bytes);
      }
      if (req.method === 'GET' && url === '/healthz') return send(res, 200, { ok: true });
      if (req.method !== 'POST') throw problem('NOT_FOUND', 'Endpoint not found.', 404);
      const adminRoute = ADMIN_ROUTES.get(url);
      const userRoute = USER_ROUTES.get(url);
      const isWebhook = url === '/v1/webhooks/lemonsqueezy';
      if (!adminRoute && !userRoute && !isWebhook) throw problem('NOT_FOUND', 'Endpoint not found.', 404);
      const source = sourceAddress(req, trustedProxy);
      store.rateLimit(adminRoute ? 'admin' : isWebhook ? 'webhook' : 'client', source,
        { limit: adminRoute ? adminLimit : isWebhook ? webhookLimit : userLimit });
      if (adminRoute && !sameSecret(req.headers.authorization, 'Bearer ' + adminToken)) {
        throw problem('UNAUTHORIZED', 'Admin authentication required.', 401);
      }
      if (url === '/v1/trial') store.rateLimit('trial', source, { limit: trialLimit });
      const raw = await readBody(req);
      let result;
      if (isWebhook) {
        result = store.webhook({ raw, signature: req.headers['x-signature'], eventHeader: req.headers['x-event-name'] });
      } else {
        const [fn, required, allowed] = adminRoute ?? userRoute;
        result = store[fn](jsonFields(raw, required, allowed));
      }
      send(res, 200, result);
    } catch (e) {
      if (e instanceof LicenseError) return send(res, e.status, { error: { code: e.code, message: e.message } });
      // Never log request/headers/raw body, SQL values, or error stack containing secrets.
      onInternalError('license_request_failed');
      send(res, 500, { error: { code: 'INTERNAL_ERROR', message: 'Unable to complete the request.' } });
    }
  };
  const options = { requestTimeout: 15000, headersTimeout: 10000, maxHeaderSize: 8192 };
  const server = tls ? httpsServer({ ...options, ...tls, minVersion: 'TLSv1.2' }, handler) : httpServer(options, handler);
  server.maxHeadersCount = 50;
  server.keepAliveTimeout = 3000;
  server.maxRequestsPerSocket = 100;
  return server;
}
