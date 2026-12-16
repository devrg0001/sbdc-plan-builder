/** Small image and color helpers shared by the renderers (no native dependencies). */

/** Pixel size of a PNG or JPEG from its header. */
export function imageSize(b: Buffer): { width: number; height: number } {
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i < b.length - 9) {
      if (b[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = b[i + 1];
      const len = b.readUInt16BE(i + 2);
      // SOF0–SOF15 except DHT (C4), JPG (C8) and DAC (CC) carry the frame size.
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
      i += 2 + len;
    }
  }
  return { width: 300, height: 150 };
}

function rgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}
function hex(c: number[]) {
  return c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("").toUpperCase();
}

/** Mixes a color with white: amount 0 = the color, 1 = white. */
export function tint(color: string, amount: number) {
  return hex(rgb(color).map((v) => v + (255 - v) * amount));
}

/** Mixes a color with black. */
export function shade(color: string, amount: number) {
  return hex(rgb(color).map((v) => v * (1 - amount)));
}

/** WCAG relative luminance. */
export function luminance(color: string) {
  const [r, g, b] = rgb(color).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

/**
 * Makes a logo color usable as a heading and table-header color on white: darkened until white
 * text on it and it on white both reach 4.5:1.
 */
export function usableAccent(color: string) {
  let c = color.replace("#", "").toUpperCase();
  for (let i = 0; i < 20 && contrast(c, "FFFFFF") < 4.5; i++) c = shade(c, 0.08);
  return c;
}
