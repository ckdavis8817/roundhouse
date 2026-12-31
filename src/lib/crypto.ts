import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCb) as (p: string, s: Buffer, n: number) => Promise<Buffer>;

function key(): Buffer {
  const k = Buffer.from(process.env.PHI_ENCRYPTION_KEY ?? "", "base64");
  if (k.length !== 32) throw new Error("PHI_ENCRYPTION_KEY must be 32 bytes, base64 encoded");
  return k;
}

/** Layout: iv(12) | tag(16) | ciphertext. `aad` ties the bytes to the row they belong to. */
export function encrypt(data: Uint8Array, aad: string): Uint8Array<ArrayBuffer> {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv).setAAD(Buffer.from(aad));
  const body = Buffer.concat([c.update(data), c.final()]);
  return new Uint8Array(Buffer.concat([iv, c.getAuthTag(), body]));
}

export function decrypt(blob: Uint8Array, aad: string): Buffer {
  const b = Buffer.from(blob);
  const d = createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12)).setAAD(Buffer.from(aad)).setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]);
}

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const newToken = () => randomBytes(32).toString("base64url");

export async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  return `${salt.toString("base64")}.${(await scrypt(pw, salt, 64)).toString("base64")}`;
}

export async function checkPassword(pw: string, stored: string) {
  const [salt, hash] = stored.split(".").map((x) => Buffer.from(x, "base64"));
  return timingSafeEqual(await scrypt(pw, salt, 64), hash);
}
