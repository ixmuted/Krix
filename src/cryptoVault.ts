/**
 * Krix Enterprise Cryptographic Vault
 *
 * Provides defense-in-depth cryptography using Node.js native OpenSSL primitives:
 *  - AES-256-GCM with HKDF-SHA-512 key derivation and Associated Authenticated Data (AAD)
 *  - RSA-2048-OAEP (SHA-512) hybrid envelope encryption & RSA-PSS-SHA512 digital signatures
 *  - SHA-512 and HMAC-SHA512 for digests, key derivation, and pre-signed upload tokens
 *  - Backward-compatible decryption for legacy v1 (SHA-256 + AES-256-GCM) envelopes
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { dataPath } from "./dataDir.js";

const RSA_KEY_FILE = dataPath(".krix_rsa_2048.json");

interface RsaKeyPairStore {
  publicKeyPem: string;
  privateKeyPem: string;
  fingerprintSha512: string;
  createdAt: number;
}

let cachedRsaKeys: RsaKeyPairStore | null = null;

/** Compute a hex-encoded SHA-512 digest. */
export function sha512Hex(input: string | Buffer): string {
  return crypto.createHash("sha512").update(input).digest("hex");
}

/** Compute a base64url-encoded HMAC-SHA512 digest. */
export function hmacSha512Base64Url(
  secret: string | Buffer,
  input: string | Buffer,
): string {
  return crypto.createHmac("sha512", secret).update(input).digest("base64url");
}

/** Compute a hex-encoded HMAC-SHA512 digest. */
export function hmacSha512Hex(
  secret: string | Buffer,
  input: string | Buffer,
): string {
  return crypto.createHmac("sha512", secret).update(input).digest("hex");
}

/** Constant-time string comparison (hashes both inputs with SHA-512 so lengths never leak). */
export function timingSafeEqualSha512(a: string, b: string): boolean {
  const ha = crypto.createHash("sha512").update(a, "utf8").digest();
  const hb = crypto.createHash("sha512").update(b, "utf8").digest();
  return crypto.timingSafeEqual(ha, hb);
}

/** Resolve master encryption secret (minimum 32 bytes). */
function getMasterSecret(): Buffer {
  const secret =
    process.env.KEY_ENCRYPTION_SECRET ||
    process.env.KRIX_VAULT_MASTER_SECRET ||
    "";
  if (Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error(
      "KEY_ENCRYPTION_SECRET must contain at least 32 bytes to store credentials securely.",
    );
  }
  return Buffer.from(secret, "utf8");
}

/** Derive a purpose-bound 256-bit key using HKDF-SHA-512. */
export function deriveAes256KeyHkdfSha512(
  purpose: string,
  salt: Buffer = Buffer.from("krix-vault-hkdf-sha512-v2", "utf8"),
): Buffer {
  const ikm = getMasterSecret();
  const derived = crypto.hkdfSync(
    "sha512",
    ikm,
    salt,
    Buffer.from(`krix:${purpose}`, "utf8"),
    32,
  );
  return Buffer.from(derived);
}

/** Legacy v1 SHA-256 key derivation (kept strictly for decrypting pre-upgrade envelopes). */
function legacyV1CipherKey(): Buffer {
  return crypto.createHash("sha256").update(getMasterSecret()).digest();
}

/**
 * Encrypt a secret using AES-256-GCM with HKDF-SHA-512 key derivation and AAD binding.
 * Envelope format: `v2.<salt_b64u>.<iv_b64u>.<tag_b64u>.<ciphertext_b64u>`
 */
export function encryptSecretAes256Gcm(
  plaintext: string | undefined,
  purpose: string = "credentials",
): string | undefined {
  if (!plaintext) return undefined;
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = deriveAes256KeyHkdfSha512(purpose, salt);
  const aad = Buffer.from(`krix:v2:${purpose}`, "utf8");
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aad);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    "v2",
    salt.toString("base64url"),
    iv.toString("base64url"),
    tag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(".");
}

/**
 * Decrypt a secret envelope. Transparently supports:
 *  - `v3rsa.` (RSA-2048-OAEP-SHA512 + AES-256-GCM hybrid envelope)
 *  - `v2.` (HKDF-SHA-512 + AES-256-GCM with AAD)
 *  - `v1.` (legacy SHA-256 + AES-256-GCM)
 */
export function decryptSecretEnvelope(
  envelope: string | undefined,
  purpose: string = "credentials",
): string | undefined {
  if (!envelope) return undefined;

  if (envelope.startsWith("v3rsa.")) {
    return rsaHybridDecrypt(envelope, purpose);
  }

  if (envelope.startsWith("v2.")) {
    const parts = envelope.split(".");
    if (parts.length !== 5) return undefined;
    try {
      const salt = Buffer.from(parts[1], "base64url");
      const iv = Buffer.from(parts[2], "base64url");
      const tag = Buffer.from(parts[3], "base64url");
      const ciphertext = Buffer.from(parts[4], "base64url");
      const key = deriveAes256KeyHkdfSha512(purpose, salt);
      const aad = Buffer.from(`krix:v2:${purpose}`, "utf8");
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAAD(aad);
      decipher.setAuthTag(tag);
      return Buffer.concat([
        decipher.update(ciphertext),
        decipher.final(),
      ]).toString("utf8");
    } catch {
      return undefined;
    }
  }

  if (envelope.startsWith("v1.")) {
    const parts = envelope.split(".");
    if (parts.length !== 4) return undefined;
    try {
      const iv = Buffer.from(parts[1], "base64url");
      const tag = Buffer.from(parts[2], "base64url");
      const ciphertext = Buffer.from(parts[3], "base64url");
      const decipher = crypto.createDecipheriv(
        "aes-256-gcm",
        legacyV1CipherKey(),
        iv,
      );
      decipher.setAuthTag(tag);
      return Buffer.concat([
        decipher.update(ciphertext),
        decipher.final(),
      ]).toString("utf8");
    } catch {
      return undefined;
    }
  }

  return undefined;
}

/**
 * Load or lazily generate an RSA-2048 keypair for hybrid envelope encryption and
 * RSA-PSS-SHA512 signatures.
 */
export function ensureRsa2048KeyPair(): RsaKeyPairStore {
  if (cachedRsaKeys) return cachedRsaKeys;

  const envPriv = process.env.KRIX_RSA_PRIVATE_KEY?.replace(/\\n/g, "\n").trim();
  const envPub = process.env.KRIX_RSA_PUBLIC_KEY?.replace(/\\n/g, "\n").trim();
  if (envPriv && envPub) {
    cachedRsaKeys = {
      publicKeyPem: envPub,
      privateKeyPem: envPriv,
      fingerprintSha512: sha512Hex(envPub).slice(0, 32),
      createdAt: Date.now(),
    };
    return cachedRsaKeys;
  }

  try {
    if (fs.existsSync(RSA_KEY_FILE)) {
      const raw = JSON.parse(fs.readFileSync(RSA_KEY_FILE, "utf8"));
      if (raw?.publicKeyPem && raw?.privateKeyPem) {
        cachedRsaKeys = {
          publicKeyPem: String(raw.publicKeyPem),
          privateKeyPem: String(raw.privateKeyPem),
          fingerprintSha512:
            String(raw.fingerprintSha512 || "") ||
            sha512Hex(String(raw.publicKeyPem)).slice(0, 32),
          createdAt: Number(raw.createdAt) || Date.now(),
        };
        return cachedRsaKeys;
      }
    }
  } catch {
    // Fall through to fresh key generation
  }

  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

  const store: RsaKeyPairStore = {
    publicKeyPem: publicKey,
    privateKeyPem: privateKey,
    fingerprintSha512: sha512Hex(publicKey).slice(0, 32),
    createdAt: Date.now(),
  };

  try {
    fs.mkdirSync(path.dirname(RSA_KEY_FILE), { recursive: true, mode: 0o700 });
    fs.writeFileSync(RSA_KEY_FILE, JSON.stringify(store), {
      encoding: "utf8",
      mode: 0o600,
    });
  } catch {
    // Ephemeral in-memory keypair if filesystem is read-only
  }

  cachedRsaKeys = store;
  return store;
}

/**
 * Hybrid RSA-2048-OAEP (SHA-512) + AES-256-GCM encryption.
 * Generates an ephemeral 256-bit DEK, wraps it with RSA-2048-OAEP-SHA512,
 * and encrypts the payload with AES-256-GCM + AAD.
 */
export function rsaHybridEncrypt(
  plaintext: string,
  purpose: string = "vault",
): string {
  const keys = ensureRsa2048KeyPair();
  const dek = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const aad = Buffer.from(`krix:v3rsa:${purpose}`, "utf8");

  const wrappedDek = crypto.publicEncrypt(
    {
      key: keys.publicKeyPem,
      padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: "sha512",
    },
    dek,
  );

  const cipher = crypto.createCipheriv("aes-256-gcm", dek, iv);
  cipher.setAAD(aad);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return [
    "v3rsa",
    wrappedDek.toString("base64url"),
    iv.toString("base64url"),
    tag.toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
}

/** Decrypt a `v3rsa.` hybrid RSA-2048-OAEP (SHA-512) + AES-256-GCM envelope. */
export function rsaHybridDecrypt(
  envelope: string,
  purpose: string = "vault",
): string | undefined {
  if (!envelope.startsWith("v3rsa.")) return undefined;
  const parts = envelope.split(".");
  if (parts.length !== 5) return undefined;
  try {
    const keys = ensureRsa2048KeyPair();
    const wrappedDek = Buffer.from(parts[1], "base64url");
    const iv = Buffer.from(parts[2], "base64url");
    const tag = Buffer.from(parts[3], "base64url");
    const ciphertext = Buffer.from(parts[4], "base64url");

    const dek = crypto.privateDecrypt(
      {
        key: keys.privateKeyPem,
        padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
        oaepHash: "sha512",
      },
      wrappedDek,
    );

    const aad = Buffer.from(`krix:v3rsa:${purpose}`, "utf8");
    const decipher = crypto.createDecipheriv("aes-256-gcm", dek, iv);
    decipher.setAAD(aad);
    decipher.setAuthTag(tag);
    return Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return undefined;
  }
}

/** Sign arbitrary data with RSA-2048 + SHA-512 (RSA-PSS padding). */
export function rsaSignSha512(payload: string | Buffer): string {
  const keys = ensureRsa2048KeyPair();
  const sig = crypto.sign("sha512", Buffer.from(payload), {
    key: keys.privateKeyPem,
    padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
    saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST,
  });
  return sig.toString("base64url");
}

/** Verify an RSA-2048 + SHA-512 (RSA-PSS) signature. */
export function rsaVerifySha512(
  payload: string | Buffer,
  signatureBase64Url: string,
): boolean {
  try {
    const keys = ensureRsa2048KeyPair();
    return crypto.verify(
      "sha512",
      Buffer.from(payload),
      {
        key: keys.publicKeyPem,
        padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
        saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST,
      },
      Buffer.from(signatureBase64Url, "base64url"),
    );
  } catch {
    return false;
  }
}

/** Summary of active cryptographic primitives for Settings / Security UI and diagnostics. */
export function getCryptoVaultStatus() {
  let rsaFingerprint = "initializing";
  try {
    rsaFingerprint = ensureRsa2048KeyPair().fingerprintSha512;
  } catch {
    rsaFingerprint = "unavailable";
  }
  const hasMasterKey =
    Buffer.byteLength(
      process.env.KEY_ENCRYPTION_SECRET ||
        process.env.KRIX_VAULT_MASTER_SECRET ||
        "",
      "utf8",
    ) >= 32;
  return {
    symmetricCipher: "AES-256-GCM (HKDF-SHA-512 + AAD)",
    asymmetricCipher: "RSA-2048-OAEP (SHA-512) + RSA-PSS-SHA512",
    hashAlgorithm: "SHA-512 / HMAC-SHA512",
    masterKeyConfigured: hasMasterKey,
    rsaKeyFingerprint: rsaFingerprint,
  };
}
