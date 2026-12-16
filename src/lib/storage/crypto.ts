/**
 * Envelope encryption for stored files (AES-256-GCM).
 *
 * Each file gets a fresh random data key. The file is encrypted with the data key, and the
 * data key is encrypted ("wrapped") with the master key (FILE_ENCRYPTION_KEY, or a KMS key in
 * production). Rotating the master key then means rewrapping small headers, not re-encrypting
 * every file. GCM tags authenticate both layers, so tampering fails loudly on read.
 *
 * Layout: "SBDC1" | uint32 header length | header JSON | ciphertext
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const MAGIC = Buffer.from("SBDC1");

interface Header {
  v: 1;
  /** Wrapped data key + its IV and tag (base64). */
  wk: string;
  wiv: string;
  wtag: string;
  /** File IV and tag (base64). */
  iv: string;
  tag: string;
}

export function parseMasterKey(b64: string | undefined): Buffer {
  const key = b64 ? Buffer.from(b64, "base64") : Buffer.alloc(0);
  if (key.length !== 32) throw new Error("FILE_ENCRYPTION_KEY must be 32 bytes, base64-encoded (openssl rand -base64 32).");
  return key;
}

function gcm(key: Buffer, data: Buffer) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const out = Buffer.concat([c.update(data), c.final()]);
  return { iv, out, tag: c.getAuthTag() };
}

export function encryptBlob(plain: Buffer, masterKey: Buffer): Buffer {
  const dataKey = randomBytes(32);
  const file = gcm(dataKey, plain);
  const wrap = gcm(masterKey, dataKey);
  const header: Header = {
    v: 1,
    wk: wrap.out.toString("base64"),
    wiv: wrap.iv.toString("base64"),
    wtag: wrap.tag.toString("base64"),
    iv: file.iv.toString("base64"),
    tag: file.tag.toString("base64"),
  };
  const h = Buffer.from(JSON.stringify(header));
  const len = Buffer.alloc(4);
  len.writeUInt32BE(h.length);
  return Buffer.concat([MAGIC, len, h, file.out]);
}

export function decryptBlob(blob: Buffer, masterKey: Buffer): Buffer {
  if (blob.length < 9 || !blob.subarray(0, 5).equals(MAGIC)) throw new Error("Not an encrypted file");
  const hlen = blob.readUInt32BE(5);
  const header = JSON.parse(blob.subarray(9, 9 + hlen).toString()) as Header;
  if (header.v !== 1) throw new Error(`Unknown encryption version ${header.v}`);
  const unwrap = createDecipheriv("aes-256-gcm", masterKey, Buffer.from(header.wiv, "base64"));
  unwrap.setAuthTag(Buffer.from(header.wtag, "base64"));
  const dataKey = Buffer.concat([unwrap.update(Buffer.from(header.wk, "base64")), unwrap.final()]);
  const d = createDecipheriv("aes-256-gcm", dataKey, Buffer.from(header.iv, "base64"));
  d.setAuthTag(Buffer.from(header.tag, "base64"));
  return Buffer.concat([d.update(blob.subarray(9 + hlen)), d.final()]);
}
