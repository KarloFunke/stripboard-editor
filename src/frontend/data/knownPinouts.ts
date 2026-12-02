// Leg orders of common TO-92 transistors, read from the flat side left to
// right, written as pin names. Each entry was read from a manufacturer
// datasheet (mostly onsemi/Fairchild; Toshiba for the 2SA/2SC parts, Jiangsu
// Changjiang for S8050 and C945). Makers differ and some parts come in more
// than one order, so this only ever backs a suggestion the user may decline.
// Left out on purpose: parts with no datasheet found (2N2222A in TO-92,
// SL100), the 2N5088, whose datasheets disagree (E-B-C or C-B-E), the
// metal-can 2N2907, and TO-126 or TO-220 parts, whose order is either the
// editor's default or a package the TO-92 options do not describe.
const EBC = ["E", "B", "C"];
const CBE = ["C", "B", "E"];
const ECB = ["E", "C", "B"];

const KNOWN: Record<string, string[]> = {
  // E-B-C
  S8050: EBC,
  S8550: EBC, // only an onsemi SS8550 sheet was found
  SS8050: EBC,
  SS8550: EBC,
  SS9014: EBC,
  "2N3904": EBC,
  "2N3906": EBC,
  PN2222A: EBC,
  KSP2222A: EBC,
  "2N4401": EBC,
  PN2907A: EBC,
  MPSA42: EBC,
  "2N5551": EBC,
  "2N5401": EBC,
  KSC945: EBC, // onsemi; its -C suffix is the centre-collector version
  // C-B-E
  BC546: CBE,
  BC547: CBE,
  BC548: CBE,
  BC549: CBE,
  BC556: CBE,
  BC557: CBE,
  BC558: CBE,
  BC327: CBE,
  BC337: CBE,
  // E-C-B
  C945: ECB, // Changjiang / UTC; onsemi's KSC945 differs
  "2SC945": ECB,
  "2SA1015": ECB,
  A1015: ECB, // Toshiba; some clones reportedly differ
  "2SC1815": ECB,
  C1815: ECB,
  // a grade letter normally just sorts gain, but "C" here means centre collector
  KSC945C: ECB,
  "2N5401C": ECB,
  // MOSFETs: the two common TO-92 parts are mirror images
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
