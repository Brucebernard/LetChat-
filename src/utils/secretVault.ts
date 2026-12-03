export interface VaultCredentials {
  username: string;
  email: string;
  password: string;
  updatedAt: string;
}

interface EncryptedVaultRecord {
  version: 1;
  salt: string;
  iv: string;
  ciphertext: string;
  updatedAt: string;
}

const VAULT_STORAGE_PREFIX = 'letchat_secret_vault_v1_';
const PBKDF2_ITERATIONS = 120_000;

function getStorageKey(userId: string): string {
  return `${VAULT_STORAGE_PREFIX}${userId.trim()}`;
}

export function isValidFourDigitCode(code: string): boolean {
  return /^\d{4}$/.test(code.trim());
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function assertWebCrypto(): SubtleCrypto {
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    throw new Error('Secure browser encryption (Web Crypto) is unavailable in this environment.');
  }
  return window.crypto.subtle;
}

async function deriveAesKey(pin: string, salt: Uint8Array, userId: string): Promise<CryptoKey> {
  const subtle = assertWebCrypto();
  const encoder = new TextEncoder();
  // Bind PIN to userId so identical 4-digit codes on different accounts produce distinct keys
  const keyMaterialBytes = encoder.encode(`${pin.trim()}::${userId.trim()}`);
  const keyMaterial = await subtle.importKey(
    'raw',
    keyMaterialBytes,
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt.buffer as ArrayBuffer,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export function hasSecretVault(userId?: string | null): boolean {
  if (!userId) return false;
  try {
    const raw = localStorage.getItem(getStorageKey(userId));
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<EncryptedVaultRecord>;
    return (
      parsed.version === 1 &&
      typeof parsed.salt === 'string' &&
      typeof parsed.iv === 'string' &&
      typeof parsed.ciphertext === 'string'
    );
  } catch {
    return false;
  }
}

export async function saveSecretVault(
  userId: string,
  pin: string,
  credentials: Omit<VaultCredentials, 'updatedAt'>
): Promise<VaultCredentials> {
  if (!userId.trim()) {
    throw new Error('You must be signed in to use the Secret Vault.');
  }
  if (!isValidFourDigitCode(pin)) {
    throw new Error('Code must be exactly 4 digits.');
  }

  const subtle = assertWebCrypto();
  const salt = window.crypto.getRandomValues(new Uint8Array(16));
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(pin, salt, userId);

  const payload: VaultCredentials = {
    username: credentials.username.trim(),
    email: credentials.email.trim(),
    password: credentials.password,
    updatedAt: new Date().toISOString(),
  };

  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const cipherBuffer = await subtle.encrypt(
    { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
    key,
    encoded
  );

  const record: EncryptedVaultRecord = {
    version: 1,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuffer)),
    updatedAt: payload.updatedAt,
  };

  localStorage.setItem(getStorageKey(userId), JSON.stringify(record));
  return payload;
}

export async function unlockSecretVault(
  userId: string,
  pin: string
): Promise<VaultCredentials> {
  if (!userId.trim()) {
    throw new Error('You must be signed in to unlock the Secret Vault.');
  }
  if (!isValidFourDigitCode(pin)) {
    throw new Error('Enter your 4-digit numeric code.');
  }

  const raw = localStorage.getItem(getStorageKey(userId));
  if (!raw) {
    throw new Error('Secret Vault has not been set up yet.');
  }

  let record: EncryptedVaultRecord;
  try {
    record = JSON.parse(raw) as EncryptedVaultRecord;
  } catch {
    throw new Error('Secret Vault data is corrupted. Reset the vault to create a new code.');
  }

  if (record.version !== 1 || !record.salt || !record.iv || !record.ciphertext) {
    throw new Error('Secret Vault format is invalid.');
  }

  const subtle = assertWebCrypto();
  const salt = base64ToBytes(record.salt);
  const iv = base64ToBytes(record.iv);
  const ciphertext = base64ToBytes(record.ciphertext);
  const key = await deriveAesKey(pin, salt, userId);

  try {
    const plainBuffer = await subtle.decrypt(
      { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
      key,
      ciphertext.buffer as ArrayBuffer
    );
    const decoded = new TextDecoder().decode(plainBuffer);
    const parsed = JSON.parse(decoded) as VaultCredentials;
    return {
      username: String(parsed.username || ''),
      email: String(parsed.email || ''),
      password: String(parsed.password || ''),
      updatedAt: String(parsed.updatedAt || record.updatedAt || ''),
    };
  } catch {
    throw new Error('Incorrect 4-digit code.');
  }
}

export function clearSecretVault(userId?: string | null): void {
  if (!userId) return;
  try {
    localStorage.removeItem(getStorageKey(userId));
  } catch {
    // ignore storage errors cleanly
  }
}
