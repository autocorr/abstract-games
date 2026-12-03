// Word lists for the word games: a DAWG (directed acyclic word graph) packed
// as one Uint32 per edge, built by .tools/scripts/build_words.mjs (see its
// header for the format and the sources). Lookups read the packed array
// directly, so a list of 110,000 words takes about 400 KB of memory.
//
//   const words = await loadDawg(WORDS_URL);
//   hasWord(words, "lute");                       // true
//   let at = rootOf(words);                       // walk letter by letter:
//   const e = edgeFor(words, at, "l");            //   0 when no word goes on
//   isWordEnd(e); at = childOf(e);

export const WORDS_URL = new URL("words.dawg.gz", import.meta.url).href;    // every word allowed
export const COMMON_URL = new URL("common.dawg.gz", import.meta.url).href;  // familiar words

// Fetch a gzipped list and unpack it into its Uint32Array. The file is
// served as it is (GitHub Pages does not compress it again), but a server
// that sends it with Content-Encoding: gzip gets it unpacked by the browser,
// so the gzip magic bytes decide whether to unpack it here.
export async function loadDawg(url) {
  let bytes;
  if (url.startsWith("data:")) {
    // An inlined list (a bundled page): decode it here, as sandboxed viewers may block fetch().
    const bin = atob(url.slice(url.indexOf(",") + 1));
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  } else {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    bytes = new Uint8Array(await res.arrayBuffer());
  }
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  }
  return fromBytes(bytes);
}

// The list from its unpacked bytes (little-endian Uint32s).
export function fromBytes(bytes) {
  if (bytes.byteOffset % 4) bytes = bytes.slice();
  const d = new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 2);
  if (new Uint8Array(new Uint16Array([1]).buffer)[0] !== 1) {
    // A big-endian machine: swap each word's bytes.
    for (let i = 0; i < d.length; i++) {
      const x = d[i];
      d[i] = ((x & 255) << 24 | (x >> 8 & 255) << 16 | (x >> 16 & 255) << 8 | x >>> 24) >>> 0;
    }
  }
  return d;
}

export const rootOf = (d) => d[0];
export const childOf = (edge) => edge >>> 7;           // 0: no longer words
export const isWordEnd = (edge) => (edge & 32) !== 0;
export const letterOf = (edge) => String.fromCharCode(97 + (edge & 31));

// The edge for `letter` (a-z) out of the edge list at `at`, or 0.
export function edgeFor(d, at, letter) {
  if (!at) return 0;
  const c = letter.charCodeAt(0) - 97;
  for (let i = at; ; i++) {
    const e = d[i];
    if ((e & 31) === c) return e;
    if (e & 64) return 0;
  }
}

// The edge reached by spelling `prefix` from the root, or 0.
export function walk(d, prefix) {
  let at = d[0];
  let e = 0;
  for (const ch of prefix) {
    e = edgeFor(d, at, ch);
    if (!e) return 0;
    at = childOf(e);
  }
  return e;
}

export const hasWord = (d, word) => word.length > 0 && isWordEnd(walk(d, word));

// Every word in the list, in alphabetical order.
export function allWords(d) {
  const out = [];
  const go = (at, prefix) => {
    for (let i = at; ; i++) {
      const e = d[i];
      const w = prefix + letterOf(e);
      if (e & 32) out.push(w);
      if (e >>> 7) go(e >>> 7, w);
      if (e & 64) break;
    }
  };
  if (d[0]) go(d[0], "");
  return out;
}
