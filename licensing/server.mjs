import { fileURLToPath } from 'node:url';
import { readFileSync, mkdirSync, statSync, lstatSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createStore } from './store.mjs';
import { openDatabase } from './db.mjs';
import { createLicenseServer } from './http.mjs';

function required(env, key) {
  const value = env[key];
  if (!value) throw new Error('Missing ' + key);
  return value;
}
function integer(env, key, fallback) {
  const raw = env[key];
  if (raw === undefined) return fallback;
  if (!/^[0-9]+$/.test(raw)) throw new Error('Invalid ' + key);
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) throw new Error('Invalid ' + key);
  return value;
}
function sensitiveFile(path) {
  const stat=lstatSync(path);
  if (!stat.isFile()) throw new Error('Secret path must be a regular file');
  if (process.platform !== 'win32' && ((stat.mode & 0o077) !== 0 || stat.uid !== process.getuid())) throw new Error('Restrict secret-file permissions to the service owner');
  return readFileSync(path);
}
function requiredSecret(env, key) {
  return sensitiveFile(required(env, key)).toString('utf8').trim();
}
export function configFromEnvironment(env) {
  const production = env.NODE_ENV === 'production';
  const host = env.SM_LICENSE_HOST ?? '127.0.0.1';
  const loopback = ['127.0.0.1', '::1'].includes(host);
  const port = integer(env, 'SM_LICENSE_PORT', 8280);
  const enableLocalPages=env.SM_LICENSE_LOCAL_PAGES==='true';
  if (env.SM_LICENSE_LOCAL_PAGES!==undefined&&!['true','false'].includes(env.SM_LICENSE_LOCAL_PAGES)) throw new Error('Invalid local pages setting');
  if (port < 1 || port > 65535) throw new Error('Invalid port');
  let tls = null;
  if (env.SM_LICENSE_TLS_KEY || env.SM_LICENSE_TLS_CERT) {
    tls = { key: sensitiveFile(required(env, 'SM_LICENSE_TLS_KEY')), cert: readFileSync(required(env, 'SM_LICENSE_TLS_CERT')) };
  }
  const trustedProxy = env.SM_LICENSE_TRUSTED_PROXY_IP || null;
  if(enableLocalPages&&(production||!loopback||tls||trustedProxy))throw new Error('Local development pages require direct loopback HTTP with no proxy');
  // Plain HTTP is development-only or behind an explicitly configured loopback reverse proxy.
  if (!tls && (!loopback || (production && (!trustedProxy || !['127.0.0.1','::1'].includes(trustedProxy))))) {
    throw new Error('Use HTTPS or a trusted loopback TLS reverse proxy in production');
  }
  const seed = requiredSecret(env, 'SM_LICENSE_SEED_FILE');
  if (!/^[a-f0-9]{64}$/.test(seed)) throw new Error('Seed file must contain 32 random bytes encoded as lowercase hex');
  const adminToken = requiredSecret(env, 'SM_LICENSE_ADMIN_TOKEN_FILE');
  const signing = { kid: required(env, 'SM_LICENSE_SIGNING_KID'), privateKey: sensitiveFile(required(env, 'SM_LICENSE_SIGNING_KEY')) };
  const config = {
    deviceLimit: integer(env, 'SM_LICENSE_DEVICE_LIMIT', 2),
    offlineSeconds: integer(env, 'SM_LICENSE_OFFLINE_SECONDS', 604800),
    trialSeconds: integer(env, 'SM_LICENSE_TRIAL_SECONDS', 604800),
  };
  if (env.SM_LICENSE_CHECKOUT_URL || env.SM_LICENSE_WEBHOOK_SECRET_FILE) {
    const testMode = env.SM_LICENSE_LEMON_TEST_MODE;
    if (!['true','false'].includes(testMode)) throw new Error('Select explicit Lemon Squeezy test/live mode');
    if (production && testMode === 'true') throw new Error('Do not enable Lemon Squeezy test mode in production');
    if (enableLocalPages && testMode!=='true') throw new Error('Local pages only support test-mode payments');
    config.payments = {
      storeId: integer(env, 'SM_LICENSE_LEMON_STORE_ID', undefined),
      variantId: integer(env, 'SM_LICENSE_LEMON_VARIANT_ID', undefined),
      checkoutUrl: required(env, 'SM_LICENSE_CHECKOUT_URL'),
      secret: requiredSecret(env, 'SM_LICENSE_WEBHOOK_SECRET_FILE'),
      testMode: testMode === 'true',
    };
  }
  const dbFile = resolve(required(env, 'SM_LICENSE_DB'));
  return { host, port, tls, trustedProxy, enableLocalPages, dbFile, signing, keySeed: Buffer.from(seed, 'hex'), adminToken, config };
}

function start() {
  process.umask(0o077);
  const c = configFromEnvironment(process.env);
  mkdirSync(dirname(c.dbFile), { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32' && (statSync(dirname(c.dbFile)).mode & 0o077) !== 0) throw new Error('Restrict licensing database directory to service owner');
  if(existsSync(c.dbFile)) {
    const file=lstatSync(c.dbFile);
    if(!file.isFile() || (process.platform !== 'win32' && ((file.mode & 0o077)!==0 || file.uid!==process.getuid()))) {
      throw new Error('Restrict database-file permissions to service owner');
    }
  }
  const db = openDatabase(c.dbFile);
  const store = createStore({ db, signing: c.signing, keySeed: c.keySeed, config: c.config });
  const server = createLicenseServer({ store, adminToken: c.adminToken, tls: c.tls,
    trustedProxy: c.trustedProxy, enableLocalPages:c.enableLocalPages, onInternalError: code => console.error(code) });
  server.once('error',()=>{ console.error('StateMotion licensing listener failed'); db.close(); process.exitCode=1; });
  server.listen(c.port, c.host, () => console.log('StateMotion licensing server ready'));
  const shutdown = () => server.close(() => { db.close(); process.exit(0); });
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { start(); } catch { console.error('StateMotion licensing startup failed; verify configuration, file permissions, and database'); process.exitCode = 1; }
}
