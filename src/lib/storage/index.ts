import "server-only";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { decryptBlob, encryptBlob, parseMasterKey } from "./crypto";

/**
 * Private file storage. Objects are addressed by random keys (never filenames) and are only
 * ever read server-side; owners and counselors reach a file through a short-lived signed URL
 * that a scoped route checks again (src/app/api/documents/[docId]/file).
 */
export interface BlobStore {
  put(key: string, bytes: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
}

/** Dev/default driver: AES-256-GCM envelope-encrypted files under .data/files. */
class LocalEncryptedStore implements BlobStore {
  constructor(
    private dir: string,
    private masterKey: Buffer,
  ) {}
  private path(key: string) {
    if (!/^[a-z0-9]{32}$/.test(key)) throw new Error("Bad storage key");
    return join(this.dir, key.slice(0, 2), key);
  }
  async put(key: string, bytes: Buffer) {
    const p = this.path(key);
    await mkdir(join(this.dir, key.slice(0, 2)), { recursive: true, mode: 0o700 });
    await writeFile(p, encryptBlob(bytes, this.masterKey), { mode: 0o600 });
  }
  async get(key: string) {
    return decryptBlob(await readFile(this.path(key)), this.masterKey);
  }
  async delete(key: string) {
    await rm(this.path(key), { force: true });
  }
}

let store: BlobStore | null = null;

export function blobStore(): BlobStore {
  if (store) return store;
  const driver = process.env.STORAGE_DRIVER ?? "local";
  if (driver !== "local") {
    // Production: S3 (private bucket, SSE-KMS) behind this same interface, chosen with hosting.
    throw new Error(`STORAGE_DRIVER "${driver}" is not implemented yet`);
  }
  store = new LocalEncryptedStore(process.env.FILE_STORAGE_DIR ?? join(process.cwd(), ".data", "files"), parseMasterKey(process.env.FILE_ENCRYPTION_KEY));
  return store;
}

export function newStorageKey() {
  return randomBytes(16).toString("hex");
}
