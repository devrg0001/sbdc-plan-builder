/**
 * Masks personal identifiers. A business plan never needs an SSN, and an EIN is not needed in
 * the narrative, so both are masked before owner text is stored, shown, or sent anywhere.
 */
const SSN_RE = /\b(?!000|666|9\d\d)(\d{3})[- ]?(?!00)(\d{2})[- ]?(?!0000)(\d{4})\b/g;
const EIN_RE = /\b(\d{2})-(\d{7})\b/g;

export function maskIdentifiers(text: string): { text: string; masked: number } {
  let masked = 0;
  const out = text
    .replace(EIN_RE, (_m, _a, b: string) => {
      masked++;
      return `XX-XXX${b.slice(-4)}`;
    })
    .replace(SSN_RE, (m, _a, _b, c: string) => {
      // Phone numbers (3-3-4) don't match the 3-2-4 SSN shape; 9-digit runs do.
      masked++;
      return m.includes("-") || m.includes(" ") ? `XXX-XX-${c}` : `XXXXX${c}`;
    });
  return { text: out, masked };
}
