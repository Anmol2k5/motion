// StateMotion licensing UI transport. Fixed service origin selected at build time.
// It does not make authorization decisions or validate the native effect.
export type GrantKind = 'paid' | 'trial';
export interface LicenseGrant {
  activationToken: string;
  lease: string;
  expiresAt: number; // UTC Unix seconds, server hint only
}
export type LicenseErrorCode = 'Input' | 'Network' | 'Timeout' | 'Denied' |
  'Limit' | 'RateLimit' | 'Conflict' | 'Inactive' | 'Unavailable' | 'Protocol' | 'Storage';
const messages: Record<LicenseErrorCode, string> = {
  Input: 'Enter a valid StateMotion license key.',
  Network: 'The license service could not be reached. Check your connection and retry.',
  Timeout: 'The license service did not respond. Check your connection and retry.',
  Denied: 'The license or activation was not accepted. Check your purchase or contact support.',
  Limit: 'The device limit may have been reached. Release another activation or contact support.',
  RateLimit: 'Too many requests. Wait before trying again.',
  Inactive: 'This activation is expired or no longer valid. Recheck your purchase or contact support.',
  Conflict: 'The license service could not complete this request. Contact support if it persists.',
  Unavailable: 'The license service is temporarily unavailable.',
  Protocol: 'The license service returned an unexpected response. No license was confirmed.',
  Storage: 'Secure license storage is unavailable. No license was confirmed.',
};
export class LicenseClientError extends Error {
  constructor(readonly code: LicenseErrorCode) { super(messages[code]); this.name = 'LicenseClientError'; }
}
export const isDeviceId = (s: unknown): s is string => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
export const isLicenseKey = (s: unknown): s is string => typeof s === 'string' && /^SM1-[A-Za-z0-9_-]{43}$/.test(s);
export const isActivationToken = (s: unknown): s is string => typeof s === 'string' && /^SMA1-[A-Za-z0-9_-]{43}$/.test(s);
// Ed25519 sig is 64 bytes (86 unpadded base64url chars). The shape check is NOT verification.
export const isLeaseEnvelope = (s: unknown): s is string => typeof s === 'string' &&
  /^SM1\.[A-Za-z0-9_-]{16,2048}\.[A-Za-z0-9_-]{86}$/.test(s);
export const isExpiry = (s: unknown): s is number => typeof s === 'number' && Number.isSafeInteger(s) && s > 0 && s <= 253402300799;
export function parseGrant(input: unknown): LicenseGrant {
  if (!input || typeof input !== 'object') throw new LicenseClientError('Protocol');
  const raw = input as Record<string, unknown>;
  if (!isActivationToken(raw.activationToken) || !isLeaseEnvelope(raw.lease) || !isExpiry(raw.expiresAt)) {
    throw new LicenseClientError('Protocol');
  }
  return { activationToken: raw.activationToken, lease: raw.lease, expiresAt: raw.expiresAt };
}
export interface LicenseRequests {
  activate(deviceId: string, licenseKey: string): Promise<LicenseGrant>;
  trial(deviceId: string): Promise<LicenseGrant>;
  renew(deviceId: string, activationToken: string): Promise<LicenseGrant>;
  deactivate(deviceId: string, activationToken: string): Promise<void>;
}
function fixedOrigin(candidate: string, allowLoopback: boolean): string {
  let url: URL;
  try { url = new URL(candidate); } catch { throw new LicenseClientError('Protocol'); }
  const loopback = allowLoopback && url.protocol === 'http:' && (url.hostname === '127.0.0.1' || url.hostname === '[::1]');
  if ((url.protocol !== 'https:' && !loopback) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash || !url.hostname ||
      !/^https?:\/\/[^/]+\/?$/i.test(candidate)) throw new LicenseClientError('Protocol');
  return url.origin;
}
function httpCode(status: number): LicenseErrorCode {
  if (status === 400 || status === 401 || status === 403 || status === 404 || status === 410 || status === 422) return 'Denied';
  if (status === 409) return 'Conflict';
  if (status === 429) return 'RateLimit';
  return status >= 500 && status < 600 ? 'Unavailable' : 'Protocol';
}
export class HttpLicenseRequests implements LicenseRequests {
  readonly origin: string;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;
  constructor(serviceOrigin: string, options: {fetcher?: typeof fetch; timeoutMs?: number; allowDevelopmentHttpLoopback?: boolean} = {}) {
    this.origin = fixedOrigin(serviceOrigin, options.allowDevelopmentHttpLoopback === true);
    this.fetcher = options.fetcher ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = options.timeoutMs ?? 12_000;
    if (!Number.isFinite(this.timeoutMs) || this.timeoutMs < 5 || this.timeoutMs > 60_000) throw new LicenseClientError('Protocol');
  }
  private async request(path: '/v1/activate'|'/v1/trial'|'/v1/renew'|'/v1/deactivate', fields: Record<string,string>): Promise<unknown> {
    if (!isDeviceId(fields.deviceId) ||
        ('licenseKey' in fields && !isLicenseKey(fields.licenseKey)) ||
        ('activationToken' in fields && !isActivationToken(fields.activationToken))) throw new LicenseClientError('Input');
    const url = this.origin + path;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;
    // No retries: only a reviewed user action may retry a possibly committed activation.
    const perform = async (): Promise<unknown> => {
      const res = await this.fetcher(url, {
        method: 'POST', headers: {'Content-Type':'application/json', Accept:'application/json'},
        body: JSON.stringify(fields), credentials: 'omit', redirect: 'error', signal: abort.signal,
      });
      // UXP redirect behavior needs native host testing. This also detects any followed redirect
      // when the runtime exposes the Response.url metadata.
      if (res.redirected || (res.url && res.url !== url)) throw new LicenseClientError('Protocol');
      const length = Number(res.headers?.get('content-length') ?? 0);
      if (Number.isFinite(length) && length > 8192) throw new LicenseClientError('Protocol');
      if (!res.ok) {
        // Only recognize closed machine codes; never echo raw server messages.
        const data = await res.text();
        if (data.length > 8192) throw new LicenseClientError('Protocol');
        let code: unknown;
        try { code = JSON.parse(data)?.error?.code; } catch { /* generic HTTP class */ }
        if (res.status === 409 && code === 'DEVICE_LIMIT') throw new LicenseClientError('Limit');
        if ((res.status === 401 || res.status === 403 || res.status === 410 || res.status === 409) &&
            (code === 'LICENSE_INACTIVE' || code === 'ACTIVATION_INACTIVE' || code === 'EXPIRED'))
          throw new LicenseClientError('Inactive');
        throw new LicenseClientError(httpCode(res.status));
      }
      const data = await res.text();
      if (data.length > 8192) throw new LicenseClientError('Protocol');
      try { return JSON.parse(data); } catch { throw new LicenseClientError('Protocol'); }
    };
    try {
      return await Promise.race([perform(), new Promise<never>((_, reject) => {
        timer = setTimeout(() => { timedOut=true; reject(new LicenseClientError('Timeout')); abort.abort(); }, this.timeoutMs);
      })]);
    } catch (error) {
      if (timedOut) throw new LicenseClientError('Timeout');
      if (error instanceof LicenseClientError) throw error;
      throw new LicenseClientError('Network');
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
  async activate(deviceId: string, licenseKey: string) { return parseGrant(await this.request('/v1/activate',{deviceId,licenseKey})); }
  async trial(deviceId: string) { return parseGrant(await this.request('/v1/trial',{deviceId})); }
  async renew(deviceId: string, activationToken: string) { return parseGrant(await this.request('/v1/renew',{deviceId,activationToken})); }
  async deactivate(deviceId: string, activationToken: string): Promise<void> {
    const response = await this.request('/v1/deactivate',{deviceId,activationToken});
    if (!response || typeof response !== 'object' || (response as Record<string,unknown>).deactivated !== true) throw new LicenseClientError('Protocol');
  }
}
