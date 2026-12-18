/**
 * French-suited playing cards as plain numbers so hands are cheap to copy,
 * compare and check for conservation. With several decks, id 52 is the
 * second ace of spades and so on: `id % 52` is the face.
 */
export type CardId = number;
export const SUITS = ['S', 'H', 'D', 'C'] as const;
export type Suit = (typeof SUITS)[number];

/** 2..14, ace high. */
export const rankOf = (card: CardId): number => ((card % 52) % 13) + 2;
export const suitOf = (card: CardId): Suit => SUITS[Math.floor((card % 52) / 13)] ?? 'S';
export const cardId = (rank: number, suit: Suit, deck = 0): CardId =>
  deck * 52 + SUITS.indexOf(suit) * 13 + (rank - 2);

/** Every card id of `decks` full decks, in order. */
export const fullDeck = (decks = 1): CardId[] => Array.from({ length: 52 * decks }, (_, i) => i);

export interface PlayingCard {
  id: CardId;
  rank: number;
  suit: Suit;
}
export const face = (id: CardId): PlayingCard => ({ id, rank: rankOf(id), suit: suitOf(id) });

const RANK_LABELS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
export const rankLabel = (rank: number): string => RANK_LABELS[rank - 2] ?? '?';
