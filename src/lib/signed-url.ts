/**
 * Short-lived signed links for document files. The signature binds the document, the viewer
 * and an expiry, so a copied link is useless to anyone else and stops working within minutes.
 * The file route still re-checks the session and tenant scope; the signature is an extra layer.
 */
import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";

export const LINK_TTL_SECONDS = 5 * 60;

function key(secret: string) {
  return Buffer.from(hkdfSync("sha256", secret, "sbdc-plan-builder", "document-link-v1", 32));
}

function mac(secret: string, docId: string, userId: string, exp: number) {
  return createHmac("sha256", key(secret)).update(`${docId}\n${userId}\n${exp}`).digest("base64url");
}

export function signDocumentLink(secret: string, docId: string, userId: string, now = Date.now(), ttl = LINK_TTL_SECONDS) {
  const exp = Math.floor(now / 1000) + ttl;
  return `/api/documents/${docId}/file?exp=${exp}&sig=${mac(secret, docId, userId, exp)}`;
}

export function verifyDocumentLink(secret: string, docId: string, userId: string, exp: string | null, sig: string | null, now = Date.now()) {
  if (!exp || !sig || !/^\d+$/.test(exp)) return false;
  if (Number(exp) < Math.floor(now / 1000)) return false;
  const expected = Buffer.from(mac(secret, docId, userId, Number(exp)));
  const got = Buffer.from(sig);
  return expected.length === got.length && timingSafeEqual(expected, got);
}
