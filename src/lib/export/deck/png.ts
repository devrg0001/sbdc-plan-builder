import sharp from "sharp";
import type { Deck } from "./build";
import { slideSvg } from "./svg";

/** PNG previews (1280 × 720) of every slide, rendered from the deck's SVGs. Server only. */
export async function deckPngs(deck: Deck, width = 1280): Promise<Buffer[]> {
  return Promise.all(deck.slides.map((s) => sharp(Buffer.from(slideSvg(s)), { density: 96 }).resize({ width }).png({ compressionLevel: 9 }).toBuffer()));
}
