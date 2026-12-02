// Leg orders of common TO-92 transistors, read from the flat side left to
// right, written as pin names. Makers differ and some parts come in more than
// one order, so this only ever backs a suggestion the user may decline.
// Check an entry against the datasheet before adding it.
const KNOWN: Record<string, string[]> = {
  S8050: ["E", "B", "C"],
  S8550: ["E", "B", "C"],
  "2N3904": ["E", "B", "C"],
  "2N3906": ["E", "B", "C"],
  PN2222A: ["E", "B", "C"],
  "2N5551": ["E", "B", "C"],
  "2N5401": ["E", "B", "C"],
  BC546: ["C", "B", "E"],
  BC547: ["C", "B", "E"],
  BC548: ["C", "B", "E"],
  BC549: ["C", "B", "E"],
  BC556: ["C", "B", "E"],
  BC557: ["C", "B", "E"],
  BC558: ["C", "B", "E"],
  BC327: ["C", "B", "E"],
  BC337: ["C", "B", "E"],
  "2SC1815": ["E", "C", "B"],
  "2SA1015": ["E", "C", "B"],
  "2N7000": ["S", "G", "D"],
  BS170: ["D", "G", "S"],
};

const KEYS = Object.keys(KNOWN).sort((a, b) => b.length - a.length);

/**
 * The leg order a value names, or null. A gain-grade suffix is fine (BC547B,
 * S8050 D) but another digit is a different part (BC5470).
 */
export function knownLegOrder(value: string | undefined): string[] | null {
  const v = (value ?? "").toUpperCase().replace(/[\s-]+/g, "");
  const key = KEYS.find((k) => v.startsWith(k) && !/\d/.test(v.charAt(k.length)));
  return key ? KNOWN[key] : null;
}
