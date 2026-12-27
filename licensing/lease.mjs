import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';

export const LEASE_DOMAIN = 'statemotion-lease-v1';
export const MAX_LEASE_SECONDS = 30 * 86400;
export const DEVICE_RE = /^[a-f0-9]{64}$/;
export const UUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const KID_RE = /^[A-Za-z0-9_-]{1,32}$/;
const INTEGER_RE = /^(0|[1-9][0-9]{0,11})$/;

function checkClaims(c) {
  return !!(c && typeof c.kid==='string' && typeof c.licenseId==='string' &&
    typeof c.activationId==='string' && typeof c.deviceId==='string' &&
    KID_RE.test(c.kid) && UUID_RE.test(c.licenseId) &&
    UUID_RE.test(c.activationId) && DEVICE_RE.test(c.deviceId) &&
    ['paid', 'trial'].includes(c.kind) && Number.isSafeInteger(c.issuedAt) &&
    c.issuedAt > 0 && c.issuedAt < 253402300799 && Number.isSafeInteger(c.expiresAt) &&
    c.expiresAt <= 253402300799 && c.expiresAt > c.issuedAt &&
    c.expiresAt - c.issuedAt <= MAX_LEASE_SECONDS);
}

export function payloadFor(claims) {
  if (!checkClaims(claims)) throw new Error('Invalid lease claims');
  return Buffer.from([LEASE_DOMAIN, claims.kid, claims.licenseId, claims.activationId,
    claims.deviceId, claims.kind, claims.issuedAt, claims.expiresAt, ''].join('\n'), 'ascii');
}

function b64urlStrict(s, max) {
  if (typeof s !== 'string' || !s.length || s.length > max ||
    !/^[A-Za-z0-9_-]+$/.test(s) || s.length % 4 === 1) throw new Error('Invalid base64url');
  const bytes = Buffer.from(s, 'base64url');
  if (bytes.toString('base64url') !== s) throw new Error('Noncanonical base64url');
  return bytes;
}

function claimsFrom(bytes) {
  if (!bytes.length || bytes.length > 512 || bytes.some(v => v > 127)) throw new Error('Invalid lease payload');
  const fields = bytes.toString('ascii').split('\n');
  if (fields.length !== 9 || fields[0] !== LEASE_DOMAIN || fields[8] !== '' ||
    !INTEGER_RE.test(fields[6]) || !INTEGER_RE.test(fields[7])) throw new Error('Invalid lease payload');
  const c = { kid: fields[1], licenseId: fields[2], activationId: fields[3], deviceId: fields[4],
    kind: fields[5], issuedAt: Number(fields[6]), expiresAt: Number(fields[7]) };
  if (!checkClaims(c) || !payloadFor(c).equals(bytes)) throw new Error('Invalid claims');
  return c;
}

export function createSigner({ privateKey, kid }) {
  if (typeof kid !== 'string' || !KID_RE.test(kid)) throw new Error('Invalid signing key ID');
  const key = privateKey?.type === 'private' ? privateKey : createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('Ed25519 private key required');
  const rawPublicKey = createPublicKey(key).export({ format: 'jwk' }).x;
  return {
    kid, publicKey: rawPublicKey,
    issue(claims) {
      const payload = payloadFor({ ...claims, kid });
      return ['SM1', payload.toString('base64url'), sign(null, payload, key).toString('base64url')].join('.');
    },
  };
}

// An independent JS reference verifier for tooling/tests. UXP UI must not be
// treated as a trusted render gate; the native verifier applies the same wire contract.
export function verifyLease(token, { publicKeys, deviceId, now, highWater = 0 }) {
  try {
    if (typeof token !== 'string' || token.length > 1200 ||
      !DEVICE_RE.test(deviceId) || !Number.isSafeInteger(now) || now < 0 ||
      !Number.isSafeInteger(highWater) || highWater < 0) throw new Error('Invalid verification input');
    const parts = token.split('.');
    if (parts.length !== 3 || parts[0] !== 'SM1') throw new Error('Invalid lease version');
    const payload = b64urlStrict(parts[1], 684);
    const signature = b64urlStrict(parts[2], 86);
    if (signature.length !== 64) throw new Error('Invalid signature length');
    const c = claimsFrom(payload);
    const rawKey = publicKeys instanceof Map ? publicKeys.get(c.kid) : Object.hasOwn(publicKeys, c.kid) ? publicKeys[c.kid] : undefined;
    if (b64urlStrict(rawKey, 43).length !== 32) throw new Error('Invalid public key');
    const key = createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x: rawKey } });
    if (!verify(null, payload, key, signature)) throw new Error('Invalid lease signature');
    if (c.deviceId !== deviceId) return { valid: false, reason: 'wrong-device' };
    const effectiveNow = Math.max(now, highWater);
    if (c.issuedAt > effectiveNow + 300) return { valid: false, reason: 'not-yet-valid' };
    if (effectiveNow >= c.expiresAt) return { valid: false, reason: 'expired' };
    return { valid: true, ...c };
  } catch {
    return { valid: false, reason: 'invalid-lease' };
  }
}
