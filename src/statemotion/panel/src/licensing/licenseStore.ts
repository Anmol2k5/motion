// Encrypted UXP cache of activation credentials. No raw purchase key, no localStorage.
import {isDeviceId,parseGrant,type LicenseGrant,LicenseClientError, type GrantKind} from './licenseClient.ts';

export interface StoredActivation {
  deviceId: string;
  kind: GrantKind;
  phase: 'active' | 'releasing' | 'invalidating';
  grant: LicenseGrant;
}
export interface LicenseStore {
  read(): Promise<StoredActivation | null>;
  write(value: StoredActivation): Promise<void>;
  remove(): Promise<void>;
}
export interface UxpSecureStorage {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): Promise<Uint8Array | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}
const CACHE_KEY = 'statemotion.license.activation.v1';
const serialize = (a: StoredActivation): string => JSON.stringify({
  deviceId: a.deviceId, kind: a.kind, phase: a.phase,
  grant: {activationToken:a.grant.activationToken,lease:a.grant.lease,expiresAt:a.grant.expiresAt},
});
function parse(data: string): StoredActivation {
  if (!data || data.length > 8192 || /[^\x20-\x7e]/.test(data)) throw new LicenseClientError('Storage');
  try {
    const a = JSON.parse(data);
    if (!a || !isDeviceId(a.deviceId) || (a.kind !== 'paid' && a.kind !== 'trial') ||
        !['active','releasing','invalidating'].includes(a.phase)) throw new Error();
    return {deviceId:a.deviceId,kind:a.kind,phase:a.phase,grant:parseGrant(a.grant)};
  } catch { throw new LicenseClientError('Storage'); }
}
export class UxpLicenseStore implements LicenseStore {
  constructor(private storage: UxpSecureStorage) {}
  static fromHost(): UxpLicenseStore {
    // require is the documented UXP host API, not available in browser smoke tests.
    const r = (globalThis as {require?: (name:string) => unknown}).require;
    const uxp = r?.('uxp') as {storage?:{secureStorage?:UxpSecureStorage}}|undefined;
    if (!uxp?.storage?.secureStorage) throw new LicenseClientError('Storage');
    return new UxpLicenseStore(uxp.storage.secureStorage);
  }
  private exists(): boolean {
    const length = this.storage.length;
    if (!Number.isSafeInteger(length) || length < 0 || length > 10000) throw new LicenseClientError('Storage');
    for (let i=0; i<length; i++) {
      const k = this.storage.key(i);
      if (typeof k !== 'string') throw new LicenseClientError('Storage');
      if (k === CACHE_KEY) return true;
    }
    return false;
  }
  async read(): Promise<StoredActivation|null> {
    try {
      if (!this.exists()) return null;
      const value = await this.storage.getItem(CACHE_KEY);
      if (!value || value.length > 8192 || value.length < 1) throw new Error();
      // Every credential field is ASCII. Adobe documents no TextDecoder for UXP.
      let text = '';
      for (const byte of value) {
        if (byte < 32 || byte > 126) throw new Error();
        text += String.fromCharCode(byte);
      }
      return parse(text);
    } catch { throw new LicenseClientError('Storage'); }
  }
  async write(value: StoredActivation): Promise<void> {
    const text = serialize(value); parse(text);
    try {
      await this.storage.setItem(CACHE_KEY,text);
      const actual = await this.read();
      if (!actual || serialize(actual)!==text) throw new Error();
    } catch { throw new LicenseClientError('Storage'); }
  }
  async remove(): Promise<void> {
    try {
      if (this.exists()) await this.storage.removeItem(CACHE_KEY);
      if (this.exists()) throw new Error();
    } catch { throw new LicenseClientError('Storage'); }
  }
}
