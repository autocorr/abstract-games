// Build the word lists the word games share (common/words/*.dawg.gz):
//
//   node .tools/scripts/build_words.mjs [sources dir]
//
// words.dawg.gz   SCOWL size 70 (english + american): every word a player may make
// common.dawg.gz  SCOWL size 35: familiar words, for words the game picks itself
//
// Both keep lowercase a-z words of 3-16 letters (which drops proper nouns,
// abbreviations, contractions and accented words) and leave out slurs,
// profanity and sexual terms, as well as clinical and mild words unsuited
// to children. The blocklists are SCOWL's own taboo lists (misc/), LDNOOBW
// (CC-BY 4.0) and dsojevic/profanity-list (MIT); they are used here only and
// not shipped. Raw blocklists catch innocent words (butter, spices, rapier),
// so ALLOW and ALLOW_PREFIX keep those; review the removed words (printed
// with --removed) after changing anything.
//
// The sources are downloaded once into the sources dir (default: a folder in
// the system temp dir).
//
// The format is a minimal DAWG (directed acyclic word graph) packed as one
// little-endian Uint32 per edge, read straight from the decompressed bytes
// by common/words/dawg.js:
//   word 0      index of the root's edge list
//   each edge   child << 7 | last << 6 | end << 5 | letter (0-25)
// child is the index of the child's edge list (0: no children), last marks
// the last edge of a list, and end marks a word ending at this edge.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2);
const showRemoved = args.includes("--removed");
const src = path.resolve(args.find((a) => !a.startsWith("--")) ?? path.join(os.tmpdir(), "abstract-games-words"));
const OUT = path.join(root, "common/words");

const SCOWL = "scowl-2020.12.07";
const SOURCES = {
  [`${SCOWL}.tar.gz`]: `https://downloads.sourceforge.net/wordlist/${SCOWL}.tar.gz`,
  "ldnoobw-en.txt": "https://raw.githubusercontent.com/LDNOOBW/List-of-Dirty-Naughty-Obscene-and-Otherwise-Bad-Words/master/en",
  "dsojevic-en.json": "https://raw.githubusercontent.com/dsojevic/profanity-list/main/en.json",
};

async function fetchSources() {
  fs.mkdirSync(src, { recursive: true });
  for (const [name, url] of Object.entries(SOURCES)) {
    const file = path.join(src, name);
    if (fs.existsSync(file)) continue;
    console.log(`downloading ${url}`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  if (!fs.existsSync(path.join(src, SCOWL))) execFileSync("tar", ["xzf", `${SCOWL}.tar.gz`], { cwd: src });
}

const WORD = /^[a-z]{3,16}$/;
const words = (text) => text.split(/\r?\n/).filter(Boolean);

// ---- the blocklist ----

function blocklist() {
  const block = new Set();
  for (const f of ["profane.1", "profane.3", "offensive.1", "offensive.2"]) {
    for (const w of words(fs.readFileSync(path.join(src, SCOWL, "misc", f), "latin1"))) block.add(w.split("'")[0].toLowerCase());
  }
  for (const w of words(fs.readFileSync(path.join(src, "ldnoobw-en.txt"), "utf8"))) if (!w.includes(" ")) block.add(w.toLowerCase());
  for (const entry of JSON.parse(fs.readFileSync(path.join(src, "dsojevic-en.json"), "utf8"))) {
    for (const alt of entry.match.split("|")) if (!alt.includes(" ")) block.add(alt.replace(/[*-]/g, "").toLowerCase());
  }
  return block;
}

// Words whose innocent sense outweighs the other, kept although a list names them.
const ALLOW = new Set(`butt butts butted butting butter butters buttes clung collared collaring
spice spiced spicer spicers spices spicier spiciest spicily spiciness spicing spicy
scat scats scatt scatted scatter scatters scatting rap raps rapier snatch snatched snatcher
snatchers snatches snatching snatchy suck sucked sucker suckers sucking sucks escort escorted
escorting escorts fingered fingering fingerings goats monger mongers jape japed japer japers
japes japing dickens dickenses dicker dickered dickering dickers dicky dickey dickeys dickies
cocker cockers cocked cocking cocky cockier cockiest cockily cockiness cockish cocks crape craped
crapes craping heller hellers skeet skeets skeeter skeeters swinger swingers bastinado bastinadoed
bastinadoes bastinadoing beanery beaneries hadji hadjis haji hajis hajji hajjis eunuch eunuchs
eunuchism eunuchisms domination dominations bondage bondages undressing shrimping snowballing
scissoring throating rimming fisted pegging figging retarder retarders retarding strappado
strappadoes strappados pansy pansies playboy playboys topless toplessness spunk spunks spunky
spunkier spunkiest spunkily spunkiness spunked spunking hardcore goat humping grope groped groper
gropers gropes groping hooker hookers voyeur voyeurs cummer cummers ass asses balls ball sex nuts
screw gay homo god jesus christ wiggery wiggeries mishit mishits mishitting`.split(/\s+/));
const ALLOW_PREFIX = ["farth", "crappie", "crapul", "crapshoot", "rapeseed", "booboo", "fagaceous",
  "fagin", "smutch", "nympholep", "twattl"];
// Clinical or mildly rude words: fine for adults, left out for children.
const KIDS_BLOCK = new Set(`anal anally anus anuses breasts bustier bustiers busty clitoris clitorises
ejaculate ejaculated ejaculates ejaculating ejaculation ejaculations erotic eroticism eroticisms
eroticist eroticists erotics erotism erotisms genitals incest incests intercourse intercourses
nipple nippled nipples nude nudeness nuder nudes nudies nudism nudisms nudist nudists nudities
nudity orgasm orgasmic orgasms orgies orgy penis penises pubes rectum rectums semen semens
sexier sexiness sexual sexualities sexuality sexually sexy vagina vaginas vulva vulvas vibrator
vibrators sadism sadisms horny hornier horniness kinky kinkier kinkiness lovemaking lovemakings
threesome threesomes homoerotic autoerotic damn damns damned damning hell hells hellish hellhole
hellholes crap craps crapped crapping crappy crappier crappiest crapper crappers fart farts farted
farting piss pissed pisser pissers pisses pissing bloody bugger buggers buggered buggering buggery
buggeries sissy sissies sissier sissyish cissy cissies boob boobs boobed boobing boobish booby
boobies tits titties titty pussy pussies pussier retard retards retarded spastic spastics
tushy tushies fetish fetishes fetishism fetishisms fetishist fetishists fetishistic`.split(/\s+/));
// Stems whose every inflection and compound is left out.
const STEMS = `bitch bastard boob bollock boner dildo dyke fag fagot faggot fuck shit cunt twat whore slut
smut porn rape rapist masturbat sodom pedophil necrophil zoophil nympho orgasm wank jigaboo kike
nigger golliwog gollywog wetback greaseball darkie darky darkey honky honkey cocksuck motherfuck
gangbang blowjob piss crap fart`.split(/\s+/);
const ANYWHERE = ["fuck", "shit", "cunt"];

function blockedBy(block) {
  return (w) => {
    if (KIDS_BLOCK.has(w)) return true;
    if (ALLOW.has(w) || ALLOW_PREFIX.some((p) => w.startsWith(p))) return false;
    return block.has(w) || ANYWHERE.some((s) => w.includes(s)) || STEMS.some((s) => w.startsWith(s));
  };
}

// SCOWL's english and american word lists up to a size.
function scowl(size) {
  const dir = path.join(src, SCOWL, "final");
  const out = new Set();
  for (const f of fs.readdirSync(dir)) {
    const m = /^(english|american)-words\.(\d+)$/.exec(f);
    if (m && Number(m[2]) <= size) for (const w of words(fs.readFileSync(path.join(dir, f), "latin1"))) out.add(w);
  }
  return out;
}

// ---- the DAWG ----

export function buildDawg(list) {
  const trie = {};
  for (const w of list) {
    let n = trie;
    for (const c of w) n = n[c] ??= {};
    n.$ = true;
  }
  // Merge equal subtrees bottom-up: nodes[id] lists [letter, end, child id].
  const ids = new Map();
  const nodes = [];
  const canon = (n) => {
    const edges = Object.keys(n).filter((c) => c !== "$").sort()
      .map((c) => [c.charCodeAt(0) - 97, n[c].$ ? 1 : 0, canon(n[c])]);
    const key = edges.join(";");
    let id = ids.get(key);
    if (id === undefined) { id = nodes.length; nodes.push(edges); ids.set(key, id); }
    return id;
  };
  const rootId = canon(trie);
  const start = [];
  let n = 1;   // word 0 is the header
  for (const edges of nodes) { start.push(edges.length ? n : 0); n += edges.length; }
  const d = new Uint32Array(n);
  d[0] = start[rootId];
  nodes.forEach((edges, id) => edges.forEach(([letter, end, child], k) => {
    d[start[id] + k] = (start[child] << 7 | (k === edges.length - 1 ? 64 : 0) | end << 5 | letter) >>> 0;
  }));
  return d;
}

function write(name, list) {
  const d = buildDawg(list);
  const bytes = Buffer.from(d.buffer);
  if (os.endianness() !== "LE") throw new Error("write the DAWG little-endian");
  const gz = zlib.gzipSync(bytes, { level: 9 });
  fs.writeFileSync(path.join(OUT, name), gz);
  console.log(`${name}: ${list.length} words, ${d.length - 1} edges, ${bytes.length} bytes, ${gz.length} gzipped`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await fetchSources();
  const blocked = blockedBy(blocklist());
  const keep = (set) => [...set].filter((w) => WORD.test(w)).sort();
  const all = keep(scowl(70));
  const removed = all.filter(blocked);
  const kept = all.filter((w) => !blocked(w));
  const familiar = new Set(keep(scowl(35)));
  fs.mkdirSync(OUT, { recursive: true });
  write("words.dawg.gz", kept);
  write("common.dawg.gz", kept.filter((w) => familiar.has(w)));
  // SCOWL's license asks for its notice in every copy.
  fs.copyFileSync(path.join(src, SCOWL, "Copyright"), path.join(OUT, "SCOWL-COPYRIGHT.txt"));
  console.log(`left out ${removed.length} words`);
  if (showRemoved) console.log(removed.join(" "));
}
