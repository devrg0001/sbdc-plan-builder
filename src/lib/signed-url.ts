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

// Export files use their own key (separate HKDF info), so a document link can't be replayed as an export link.
function exportMac(secret: string, exportId: string, userId: string, exp: number) {
  const k = Buffer.from(hkdfSync("sha256", secret, "sbdc-plan-builder", "export-link-v1", 32));
  return createHmac("sha256", k).update(`${exportId}\n${userId}\n${exp}`).digest("base64url");
}

export function signExportLink(secret: string, exportId: string, userId: string, now = Date.now(), ttl = LINK_TTL_SECONDS) {
  const exp = Math.floor(now / 1000) + ttl;
  return `/api/exports/${exportId}/file?exp=${exp}&sig=${exportMac(secret, exportId, userId, exp)}`;
}

/** Slide preview image n of a deck export: same MAC, bound to "<exportId>.p<n>". */
export function signPreviewLink(secret: string, exportId: string, n: number, userId: string, now = Date.now(), ttl = LINK_TTL_SECONDS) {
  const exp = Math.floor(now / 1000) + ttl;
  return `/api/exports/${exportId}/preview/${n}?exp=${exp}&sig=${exportMac(secret, `${exportId}.p${n}`, userId, exp)}`;
}

export function verifyExportLink(secret: string, exportId: string, userId: string, exp: string | null, sig: string | null, now = Date.now()) {
  if (!exp || !sig || !/^\d+$/.test(exp)) return false;
  if (Number(exp) < Math.floor(now / 1000)) return false;
  const expected = Buffer.from(exportMac(secret, exportId, userId, Number(exp)));
  const got = Buffer.from(sig);
  return expected.length === got.length && timingSafeEqual(expected, got);
}
