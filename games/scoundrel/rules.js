// Scoundrel: the rules, with no DOM. A card is { suit, rank }: suit "S",
// "C", "D" or "H", rank 2-14 (Jack 11, Queen 12, King 13, Ace 14). Clubs and
// Spades are monsters, Diamonds weapons and Hearts health potions; the deck
// leaves out the red face cards and red Aces, so it holds 44 cards.
//
// A game is the dungeon (its top first), the room (four fixed slots, so a
// card left from the last room stays put), health, the equipped weapon and
// the monsters it has slain (in order), the discard pile, and the turn: the
// cards taken from this room, whether a potion was drunk, and whether the
// last room was avoided. The page keeps everything else.

import { shuffle } from "../../common/rng.js";

export const MAX_HEALTH = 20;
export const ROOM_SIZE = 4;
export const PICKS = 3;   // cards faced per room; the fourth stays for the next

export const SUITS = ["S", "C", "D", "H"];
export const SUIT_NAMES = { S: "Spades", C: "Clubs", D: "Diamonds", H: "Hearts" };
export const SUIT_SYMBOLS = { S: "♠", C: "♣", D: "♦", H: "♥" };
const RANK_LETTERS = { 11: "J", 12: "Q", 13: "K", 14: "A" };
const RANK_NAMES = { 11: "Jack", 12: "Queen", 13: "King", 14: "Ace" };

export const rankText = (rank) => RANK_LETTERS[rank] ?? String(rank);
export const cardText = (card) => `${rankText(card.rank)}${SUIT_SYMBOLS[card.suit]}`;
export const cardName = (card) => `${RANK_NAMES[card.rank] ?? card.rank} of ${SUIT_NAMES[card.suit]}`;
export const isRed = (card) => card.suit === "D" || card.suit === "H";

// "monster", "weapon" or "potion".
export function kind(card) {
  if (card.suit === "D") return "weapon";
  if (card.suit === "H") return "potion";
  return "monster";
}

// The 44 cards: every black card, and the red cards 2-10.
export function fullDeck() {
  const deck = [];
  for (const suit of SUITS) {
    for (let rank = 2; rank <= 14; rank++) {
      if (isRed({ suit }) && rank > 10) continue;
      deck.push({ suit, rank });
    }
  }
  return deck;
}

// A new game from a shuffled deck (or the given dungeon, top first), with
// the first room dealt.
export function newGame(rng = Math.random, dungeon = null) {
  const s = {
    dungeon: dungeon ? dungeon.slice() : shuffle(fullDeck(), rng),
    room: Array(ROOM_SIZE).fill(null),
    health: MAX_HEALTH,
    weapon: null,
    slain: [],
    discard: [],
    taken: 0,
    potionUsed: false,
    avoidedLast: false,
    last: null,       // the last card taken, for the score
    over: false,
  };
  dealRoom(s);
  return s;
}

export const roomCards = (s) => s.room.filter((c) => c !== null);

// Fill the room's empty slots from the top of the dungeon, while it has cards.
function dealRoom(s) {
  for (let i = 0; i < ROOM_SIZE && s.dungeon.length; i++) {
    if (s.room[i] === null) s.room[i] = s.dungeon.shift();
  }
}

// A fresh turn: the potion limit and the count of cards taken start over.
function newTurn(s) {
  s.taken = 0;
  s.potionUsed = false;
}

// You may avoid a room before taking any of its cards, unless you avoided
// the last one, or the dungeon is empty (the same room would come back).
export const canAvoid = (s) => !s.over && s.taken === 0 && !s.avoidedLast && s.dungeon.length > 0;

// Avoid the room: its cards go to the bottom of the dungeon, in slot order,
// and a new room is dealt.
export function avoid(s) {
  if (!canAvoid(s)) throw new Error("cannot avoid this room");
  s.dungeon.push(...roomCards(s));
  s.room.fill(null);
  s.avoidedLast = true;
  newTurn(s);
  dealRoom(s);
}

// Whether the equipped weapon can fight `monster`: once it has slain a
// monster, only one of the same value or lower.
export function canUseWeapon(s, monster) {
  if (!s.weapon) return false;
  const lastSlain = s.slain[s.slain.length - 1];
  return !lastSlain || monster.rank <= lastSlain.rank;
}

// The damage a monster deals, with the weapon or barehanded.
export function damage(s, monster, withWeapon) {
  return withWeapon ? Math.max(0, monster.rank - s.weapon.rank) : monster.rank;
}

// Take the card in room slot `slot`. A monster is fought with the weapon
// when `withWeapon` is set (which must be allowed), else barehanded.
// Returns { card, kind, damage, heal, wasted, replaced, withWeapon } for display.
export function take(s, slot, { withWeapon = false } = {}) {
  const card = s.room[slot];
  if (s.over || card == null) throw new Error(`no card to take in slot ${slot}`);
  const k = kind(card);
  if (withWeapon && (k !== "monster" || !canUseWeapon(s, card))) throw new Error(`the weapon cannot fight ${cardText(card)}`);
  const info = { card, kind: k, damage: 0, heal: 0, wasted: false, replaced: null, withWeapon: false };
  s.room[slot] = null;
  if (k === "weapon") {
    if (s.weapon) {
      info.replaced = s.weapon;
      s.discard.push(s.weapon, ...s.slain);
    }
    s.weapon = card;
    s.slain = [];
  } else if (k === "potion") {
    if (s.potionUsed) {
      info.wasted = true;
    } else {
      info.heal = Math.min(MAX_HEALTH, s.health + card.rank) - s.health;
      s.health += info.heal;
      s.potionUsed = true;
    }
    s.discard.push(card);
  } else {
    info.withWeapon = withWeapon;
    info.damage = damage(s, card, withWeapon);
    s.health -= info.damage;
    if (withWeapon) s.slain.push(card);
    else s.discard.push(card);
  }
  s.last = card;
  s.taken++;
  const left = roomCards(s).length;
  if (s.health <= 0) {
    s.over = true;
  } else if (left === 0 && !s.dungeon.length) {
    s.over = true;
  } else if (s.taken >= PICKS || left === 0) {
    // The room is done: the card left stays for the next one. Once the
    // dungeon is empty, the cards left make one more room.
    s.avoidedLast = false;
    newTurn(s);
    dealRoom(s);
  }
  return info;
}

// How many more cards to take from this room.
export function toTake(s) {
  return Math.min(roomCards(s).length, PICKS - s.taken);
}

export const won = (s) => s.over && s.health > 0;

// The score once the game is over. Through the dungeon: your health, plus a
// last potion's value if your health is full. Dead: your health less every
// monster not slain or fought (in the dungeon and the room).
export function score(s) {
  if (s.health > 0) {
    const bonus = s.health === MAX_HEALTH && s.last && kind(s.last) === "potion" ? s.last.rank : 0;
    return s.health + bonus;
  }
  const left = [...s.dungeon, ...roomCards(s)].filter((c) => kind(c) === "monster");
  return s.health - left.reduce((t, c) => t + c.rank, 0);
}
