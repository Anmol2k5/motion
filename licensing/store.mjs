import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { transaction } from './db.mjs';
import { createSigner, DEVICE_RE, UUID_RE, MAX_LEASE_SECONDS } from './lease.mjs';

const SECRET_RE = /^[A-Za-z0-9_-]{43}$/;
const LICENSE_RE = /^SM1-[A-Za-z0-9_-]{43}$/;
const ACTIVATION_RE = /^SMA1-[A-Za-z0-9_-]{43}$/;
const ORDER_RE = /^[1-9][0-9]{0,17}$/;
const unix = () => Math.floor(Date.now() / 1000);
const hash = value => createHash('sha256').update(value).digest('hex');
const equal = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
const newSecret = () => randomBytes(32).toString('base64url');

export class LicenseError extends Error {
  constructor(code, message, status) { super(message); this.code = code; this.status = status; }
}
const fail = (code, message, status) => { throw new LicenseError(code, message, status); };
const invalid = () => fail('INVALID_REQUEST', 'Invalid request fields.', 400);

function validated(value, re) {
  if (typeof value !== 'string' || !re.test(value)) invalid();
  return value;
}
function bounded(value, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) invalid();
  return value;
}
function publicLicense(license) {
  return { licenseId: license.id, kind: license.kind, status: license.status,
    deviceLimit: license.device_limit, createdAt: license.created_at, expiresAt: license.expires_at,
  };
}

export function createStore({ db, signing, keySeed, clock = unix, config = {} }) {
  if (!(Buffer.isBuffer(keySeed) && keySeed.length === 32)) throw new Error('32-byte key seed required');
  const signer = createSigner(signing);
  const offlineSeconds = config.offlineSeconds ?? 7 * 86400;
  const trialSeconds = config.trialSeconds ?? 7 * 86400;
  const defaultDeviceLimit = config.deviceLimit ?? 2;
  bounded(offlineSeconds, 300, MAX_LEASE_SECONDS);
  bounded(trialSeconds, 300, MAX_LEASE_SECONDS);
  bounded(defaultDeviceLimit, 1, 20);
  let payments;
  if (config.payments) {
    const { secret, storeId, variantId, checkoutUrl, testMode } = config.payments;
    if (typeof secret !== 'string' || secret.length < 16 || secret.length > 200 ||
      !Number.isSafeInteger(storeId) || storeId < 1 || !Number.isSafeInteger(variantId) || variantId < 1 ||
      typeof testMode !== 'boolean') throw new Error('Invalid payment configuration');
    const url = new URL(checkoutUrl);
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !url.hostname.endsWith('.lemonsqueezy.com') || !/^\/checkout\/buy\/[a-f0-9-]+$/.test(url.pathname) ||
      url.search || url.hash) throw new Error('Use a dedicated Lemon Squeezy HTTPS checkout link');
    payments = { secret, storeId, variantId, url: url.href, testMode };
  }

  const sql = (statement, ...params) => db.prepare(statement).run(...params);
  const one = (statement, ...params) => db.prepare(statement).get(...params);
  const all = (statement, ...params) => db.prepare(statement).all(...params);
  const now = () => bounded(clock(), 1, 253402300799 - MAX_LEASE_SECONDS);
  const derive = (prefix, domain, ...ids) => prefix + createHmac('sha256', keySeed)
    .update([domain, ...ids].join('\n')).digest('base64url');
  const licenseKey = l => derive('SM1-', 'statemotion-license-key-v1', l.id, l.key_version);
  const activationToken = a => derive('SMA1-', 'statemotion-device-token-v1', a.id, a.license_id, a.device_id);
  const audit = (action, { licenseId = null, activationId = null, orderId = null, detail = null } = {}) =>
    sql('INSERT INTO audit_log(at,action,license_id,activation_id,order_id,detail) VALUES (?,?,?,?,?,?)',
      now(), action, licenseId, activationId, orderId, detail);

  const licenseById = id => one('SELECT * FROM licenses WHERE id=?', id);
  const lookupLicense = key => {
    validated(key, LICENSE_RE);
    const l = one('SELECT * FROM licenses WHERE key_hash=?', hash(key));
    if (!l || l.kind !== 'paid') fail('INVALID_LICENSE', 'Invalid license key.', 401);
    return l;
  };
  const checkActive = l => {
    if (l.status !== 'active') fail('LICENSE_INACTIVE', 'This license is not active.', 403);
    if (l.expires_at !== null && now() >= l.expires_at) fail('EXPIRED', 'This license has expired.', 410);
  };
  const mintLicense = ({ kind = 'paid', expiresAt = null, deviceLimit = defaultDeviceLimit } = {}) => {
    const l = { id: randomUUID(), kind, key_version: 1 };
    const key = kind === 'paid' ? licenseKey(l) : null;
    sql('INSERT INTO licenses(id,key_hash,kind,status,device_limit,created_at,expires_at) VALUES (?,?,?,?,?,?,?)',
      l.id, key === null ? null : hash(key), kind, 'active', deviceLimit, now(), expiresAt);
    audit('license.created', { licenseId: l.id, detail: kind });
    return licenseById(l.id);
  };
  const grant = (l, a) => {
    checkActive(l);
    const issuedAt = now();
    const expiresAt = Math.min(l.expires_at ?? Number.MAX_SAFE_INTEGER, issuedAt + offlineSeconds);
    if (expiresAt <= issuedAt) fail('EXPIRED', 'This license has expired.', 410);
    sql('UPDATE activations SET last_seen=? WHERE id=?', issuedAt, a.id);
    return { activationToken: activationToken(a), expiresAt,
      lease: signer.issue({ licenseId: l.id, activationId: a.id, deviceId: a.device_id,
        kind: l.kind, issuedAt, expiresAt }) };
  };
  const activateDevice = (l, deviceId) => {
    checkActive(l);
    const existing = one('SELECT * FROM activations WHERE license_id=? AND device_id=? AND active=1', l.id, deviceId);
    if (existing) return grant(l, existing);
    const { count } = one('SELECT count(*) AS count FROM activations WHERE license_id=? AND active=1', l.id);
    if (count >= l.device_limit) fail('DEVICE_LIMIT', 'Device limit reached. Deactivate an old installation or contact support.', 409);
    const a = { id: randomUUID(), license_id: l.id, device_id: deviceId };
    sql('INSERT INTO activations(id,license_id,device_id,token_hash,active,created_at,last_seen) VALUES (?,?,?,?,1,?,?)',
      a.id, l.id, deviceId, hash(activationToken(a)), now(), now());
    audit('device.activated', { licenseId: l.id, activationId: a.id });
    return grant(l, a);
  };
  const lookupActivation = (token, deviceId) => {
    validated(token, ACTIVATION_RE);
    validated(deviceId, DEVICE_RE);
    const a = one('SELECT * FROM activations WHERE token_hash=? AND device_id=?', hash(token), deviceId);
    if (!a) fail('ACTIVATION_INACTIVE', 'Activation is invalid or inactive.', 401);
    return a;
  };

  function checkout() {
    if (!payments) fail('PAYMENTS_UNAVAILABLE', 'Checkout is not configured.', 503);
    return transaction(db, () => {
      const claimId = randomUUID();
      const claimSecret = newSecret();
      sql('INSERT INTO purchase_claims(id,secret_hash,created_at,expires_at) VALUES (?,?,?,?)',
        claimId, hash(claimSecret), now(), now() + 86400);
      const url = new URL(payments.url);
      url.searchParams.set('checkout[custom][statemotion_claim_id]', claimId);
      return { claimId, claimSecret, checkoutUrl: url.href };
    });
  }
  function claim({ claimId, claimSecret }) {
    validated(claimId, UUID_RE); validated(claimSecret, SECRET_RE);
    return transaction(db, () => {
      const c = one('SELECT * FROM purchase_claims WHERE id=?', claimId);
      if (!c || !equal(c.secret_hash, hash(claimSecret))) fail('INVALID_CLAIM', 'Invalid purchase claim.', 401);
      if (now() >= c.expires_at) fail('EXPIRED', 'Purchase claim expired. Contact support with your order receipt.', 410);
      if (!c.license_id) {
        fail('PAYMENT_PENDING', 'Payment has not been verified yet.', 409);
      }
      const l = licenseById(c.license_id);
      checkActive(l);
      return { licenseKey: licenseKey(l) };
    });
  }

  function webhook({ raw, signature, eventHeader }) {
    if (!payments) fail('PAYMENTS_UNAVAILABLE', 'Checkout is not configured.', 503);
    if (!Buffer.isBuffer(raw) || raw.length > 64 * 1024 ||
      typeof signature !== 'string' || !/^[a-f0-9]{64}$/i.test(signature) ||
      !equal(createHmac('sha256', payments.secret).update(raw).digest('hex'), signature.toLowerCase())) {
      fail('INVALID_WEBHOOK_SIGNATURE', 'Webhook authentication failed.', 401);
    }
    let body;
    try { body = JSON.parse(raw.toString('utf8')); } catch { invalid(); }
    if (typeof body !== 'object' || body === null || Array.isArray(body)) invalid();
    const event = body.meta?.event_name;
    if (eventHeader !== event || !['order_created', 'order_refunded'].includes(event)) invalid();
    const data = body.data;
    const a = data?.attributes;
    const orderId = validated(data?.id, ORDER_RE);
    if (data?.type !== 'orders' || !a || a.store_id !== payments.storeId ||
      typeof a.test_mode !== 'boolean' || a.test_mode !== payments.testMode ||
      a.first_order_item?.variant_id !== payments.variantId ||
      a.first_order_item?.test_mode !== payments.testMode ||
      !Number.isSafeInteger(a.customer_id) || a.customer_id < 1 ||
      typeof a.refunded !== 'boolean') invalid();
    // Match verify-paid-order's paid entitlement rule, without blocking refund notifications.
    if (event === 'order_created' && (a.status !== 'paid' || a.refunded || a.refunded_amount !== 0 ||
      !Number.isSafeInteger(a.total) || a.total <= 0)) invalid();
    if (event === 'order_refunded' && !((a.status === 'refunded' && a.refunded) ||
      (a.status === 'partial_refund' && !a.refunded && Number.isSafeInteger(a.refunded_amount) && a.refunded_amount > 0))) invalid();

    const digest = hash(raw);
    return transaction(db, () => {
      if (one('SELECT 1 FROM webhook_events WHERE digest=?', digest)) return { accepted: true, duplicate: true };
      const old = one('SELECT * FROM orders WHERE order_id=?', orderId);
      if (old && (old.customer_id !== String(a.customer_id) || old.store_id !== payments.storeId ||
        old.variant_id !== payments.variantId || old.mode !== Number(payments.testMode))) invalid();
      if (event === 'order_created') {
        if (!old) {
          const rawClaim = body.meta?.custom_data?.statemotion_claim_id;
          const c = typeof rawClaim === 'string' && UUID_RE.test(rawClaim) ?
            one('SELECT * FROM purchase_claims WHERE id=?', rawClaim) : null;
          // A paid order still gets recorded even without a valid claim. Support can
          // fulfill it after verifying receipt and buyer identity; never trust email/custom IDs.
          const claimId = c && !c.order_id && now() < c.expires_at ? c.id : null;
          const l = mintLicense();
          sql('INSERT INTO orders(order_id,store_id,variant_id,mode,status,customer_id,claim_id,license_id,updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
            orderId, payments.storeId, payments.variantId, Number(payments.testMode), 'paid',
            String(a.customer_id), claimId, l.id, now());
          if (claimId) sql('UPDATE purchase_claims SET order_id=?,license_id=? WHERE id=?', orderId, l.id, claimId);
          audit('purchase.verified', { licenseId: l.id, orderId, detail: claimId ? 'claimed-checkout' : 'support-fulfillment' });
        }
        // Existing refund tombstone is never undone by an old/replayed order_created.
      } else {
        const status = a.refunded || old?.status === 'refunded' ? 'refunded' : 'review';
        if (!old) {
          sql('INSERT INTO orders(order_id,store_id,variant_id,mode,status,customer_id,updated_at) VALUES (?,?,?,?,?,?,?)',
            orderId, payments.storeId, payments.variantId, Number(payments.testMode), status, String(a.customer_id), now());
        } else {
          sql('UPDATE orders SET status=?,updated_at=? WHERE order_id=?', status, now(), orderId);
          if (old.license_id) {
            sql("UPDATE licenses SET status=? WHERE id=? AND status != 'revoked'",
              status === 'refunded' ? 'revoked' : 'review', old.license_id);
          }
        }
        audit('purchase.refund', { orderId, licenseId: old?.license_id ?? null, detail: status });
      }
      sql('INSERT INTO webhook_events(digest,order_id,event_name,processed_at) VALUES (?,?,?,?)', digest, orderId, event, now());
      return { accepted: true, duplicate: false };
    });
  }

  return {
    // This is for admin tooling. Shipping the native verifier requires a pinned
    // key bundled at compile/install time, never dynamic trust of this value.
    publicSigningKey: { kid: signer.kid, rawPublicKey: signer.publicKey },
    activate({ licenseKey: key, deviceId }) {
      validated(deviceId, DEVICE_RE);
      return transaction(db, () => activateDevice(lookupLicense(key), deviceId));
    },
    renew({ activationToken: token, deviceId }) {
      return transaction(db, () => {
        const a = lookupActivation(token, deviceId);
        if (!a.active) fail('ACTIVATION_INACTIVE', 'Activation has been deactivated.', 403);
        return grant(licenseById(a.license_id), a);
      });
    },
    deactivate({ activationToken: token, deviceId }) {
      return transaction(db, () => {
        const a = lookupActivation(token, deviceId);
        if (a.active) {
          sql('UPDATE activations SET active=0,deactivated_at=? WHERE id=?', now(), a.id);
          audit('device.deactivated', { licenseId: a.license_id, activationId: a.id });
        }
        return { deactivated: true };
      });
    },
    trial({ deviceId }) {
      validated(deviceId, DEVICE_RE);
      return transaction(db, () => {
        let trial = one('SELECT * FROM trials WHERE device_id=?', deviceId);
        if (!trial) {
          const l = mintLicense({ kind: 'trial', expiresAt: now() + trialSeconds, deviceLimit: 1 });
          sql('INSERT INTO trials(device_id,license_id) VALUES (?,?)', deviceId, l.id);
          trial = { license_id: l.id };
        }
        return activateDevice(licenseById(trial.license_id), deviceId);
      });
    },
    checkout, claim, webhook,
    adminIssue({ deviceLimit = defaultDeviceLimit, expiresAt = null }) {
      bounded(deviceLimit, 1, 20);
      if (expiresAt !== null) bounded(expiresAt, now() + 1, 253402300799);
      return transaction(db, () => {
        const l = mintLicense({ deviceLimit, expiresAt });
        return { ...publicLicense(l), licenseKey: licenseKey(l) };
      });
    },
    adminInspect({ licenseId }) {
      validated(licenseId, UUID_RE);
      const l = licenseById(licenseId);
      if (!l) fail('NOT_FOUND', 'License not found.', 404);
      return { ...publicLicense(l), activations: all('SELECT id,device_id,active,created_at,last_seen,deactivated_at FROM activations WHERE license_id=? ORDER BY active DESC,created_at DESC,id DESC LIMIT 100', l.id) };
    },
    adminOrder({ orderId }) {
      validated(orderId, ORDER_RE);
      const o = one('SELECT order_id,status,store_id,variant_id,mode,license_id,updated_at FROM orders WHERE order_id=?', orderId);
      if (!o) fail('NOT_FOUND', 'Order not found.', 404);
      return o;
    },
    adminUpdate({ licenseId, status, deviceLimit, expiresAt }) {
      validated(licenseId, UUID_RE);
      if (status !== undefined && !['active','review','revoked'].includes(status)) invalid();
      if (deviceLimit !== undefined) bounded(deviceLimit, 1, 20);
      if (expiresAt !== undefined && expiresAt !== null) bounded(expiresAt, 1, 253402300799);
      if (status === undefined && deviceLimit === undefined && expiresAt === undefined) invalid();
      return transaction(db, () => {
        const l = licenseById(licenseId);
        if (!l) fail('NOT_FOUND', 'License not found.', 404);
        if (l.kind !== 'paid') fail('INVALID_REQUEST', 'Trial duration/device policy cannot be extended here.', 400);
        const order = one('SELECT status FROM orders WHERE license_id=?', l.id);
        if (status === 'active' && order?.status === 'refunded') fail('LICENSE_INACTIVE', 'A fully refunded order cannot be reactivated.', 403);
        const count = one('SELECT count(*) AS count FROM activations WHERE license_id=? AND active=1', l.id).count;
        if (deviceLimit !== undefined && deviceLimit < count) fail('DEVICE_LIMIT', 'Deactivate seats before reducing the limit.', 409);
        const next = { status: status ?? l.status, limit: deviceLimit ?? l.device_limit,
          expires: expiresAt === undefined ? l.expires_at : expiresAt };
        sql('UPDATE licenses SET status=?,device_limit=?,expires_at=? WHERE id=?', next.status, next.limit, next.expires, l.id);
        audit('license.updated', { licenseId, detail: next.status });
        return publicLicense(licenseById(l.id));
      });
    },
    adminDeactivate({ licenseId, activationId }) {
      validated(licenseId, UUID_RE); validated(activationId, UUID_RE);
      return transaction(db, () => {
        const a = one('SELECT * FROM activations WHERE id=? AND license_id=?', activationId, licenseId);
        if (!a) fail('NOT_FOUND', 'Activation not found.', 404);
        if (a.active) {
          sql('UPDATE activations SET active=0,deactivated_at=? WHERE id=?', now(), a.id);
          audit('admin.deactivated', { licenseId, activationId });
        }
        return { deactivated: true };
      });
    },
    adminRecover({ licenseId }) {
      validated(licenseId, UUID_RE);
      return transaction(db, () => {
        const l = licenseById(licenseId);
        if (!l || l.kind !== 'paid') fail('NOT_FOUND', 'License not found.', 404);
        checkActive(l);
        l.key_version += 1;
        const key = licenseKey(l);
        sql('UPDATE licenses SET key_hash=?,key_version=? WHERE id=?', hash(key), l.key_version, l.id);
        sql('UPDATE activations SET active=0,deactivated_at=? WHERE license_id=? AND active=1', now(), l.id);
        // Invalidate the pre-recovery claim path; whoever has the old claim
        // secret must not be able to recover the newly rotated key.
        sql('UPDATE purchase_claims SET secret_hash=? WHERE license_id=?', hash(newSecret()), l.id);
        audit('license.recovered', { licenseId });
        return { licenseId, licenseKey: key };
      });
    },
    adminAudit({ beforeId = Number.MAX_SAFE_INTEGER, limit = 50 } = {}) {
      bounded(beforeId, 1, Number.MAX_SAFE_INTEGER); bounded(limit, 1, 200);
      return { events: all('SELECT * FROM audit_log WHERE id < ? ORDER BY id DESC LIMIT ?', beforeId, limit) };
    },
    rateLimit(scope, source, { limit, windowSeconds = 60 }) {
      if (typeof scope !== 'string' || typeof source !== 'string') invalid();
      bounded(limit, 1, 10000); bounded(windowSeconds, 1, 3600);
      const bucket = createHmac('sha256', keySeed).update('statemotion-rate-limit-v1\n' + source).digest('hex');
      const window = Math.floor(now() / windowSeconds) * windowSeconds;
      const count = transaction(db, () => {
        sql('DELETE FROM rate_limits WHERE window < ?', now() - 86400);
        sql('INSERT INTO rate_limits(scope,bucket,window,count) VALUES (?,?,?,1) ON CONFLICT(scope,bucket,window) DO UPDATE SET count=count+1',
          scope, bucket, window);
        return one('SELECT count FROM rate_limits WHERE scope=? AND bucket=? AND window=?', scope, bucket, window).count;
      });
      if (count > limit) fail('RATE_LIMITED', 'Too many requests. Try again later.', 429);
    },
  };
}
