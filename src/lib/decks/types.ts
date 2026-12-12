import type { CardStyleOverride } from '$lib/cards/style';
import type { Character, CharacterId, CharacterRole, CardbackDesign } from '$lib/characters/types';
import type { CardFormat } from '$lib/renderer/geometry';
import type { Id, IsoDateTime } from '$lib/core/id';

export type DeckId = Id<'Deck'>;

/**
 * The decks an Adventures set actually uses.
 *  - `action`     — the cards a figure plays on its turn.
 *  - `initiative` — drives the villain's turn. Usually owned by the adventure
 *                   itself rather than by a character.
 *  - `rules`      — reference cards that ship with the set.
 *  - `event`      — cards the adventure deals out mid-fight.
 *  - `special`    — anything else the adventure deals from: hazards, a boss's
 *                   second phase.
 */
export const DECK_KINDS = ['action', 'initiative', 'rules', 'event', 'special'] as const;
export type DeckKind = (typeof DECK_KINDS)[number];

export const ACTION_DECK_TEMPLATES = [
  { value: 'hero', label: 'Hero Action' },
  { value: 'opponent', label: 'Villain/Minion Action' },
  { value: 'illustrated', label: 'Illustrated Text' },
  { value: 'text-only', label: 'Text Only' },
  { value: 'full-art', label: 'Full Art' },
  { value: 'two-part', label: 'Two-Part' },
  { value: 'track', label: 'Track' }
] as const;

export type ActionDeckTemplate = (typeof ACTION_DECK_TEMPLATES)[number]['value'];
export type NonCombatTemplate = Exclude<ActionDeckTemplate, 'hero' | 'opponent'>;

export interface ActionDeckLayout {
  template?: ActionDeckTemplate;
  /** Preserve adjustable formats when switching to a combat template. */
  orientation?: 'portrait' | 'landscape';
  size?: 'standard' | 'mini';
}

export interface Deck {
  readonly id: DeckId;
  name: string;
  kind: DeckKind;
  /**
   * Owning character, or `null` when the deck belongs to the adventure.
   * A deck outlives its owner: deleting a character unsets this rather than
   * destroying the cards.
   */
  ownerId: CharacterId | null;
  /** Sparse overrides: absent fields continue following the character or set. */
  style?: CardStyleOverride;
  cardback?: Partial<CardbackDesign>;
  /** Absent settings follow the original format and the owner's template. */
  layout?: ActionDeckLayout;
  /** Author-only. Never printed. */
  notes: string;
  readonly createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

export interface DeckKindMeta {
  readonly label: string;
  readonly defaultName: string;
  readonly description: string;
  /** CSS custom property carrying this kind's accent colour in the chrome. */
  readonly colorVar: string;
}

export const DECK_KIND_META: Readonly<Record<DeckKind, DeckKindMeta>> = {
  action: {
    label: 'Action',
    defaultName: 'Action deck',
    description: 'The cards this figure plays on its turn.',
    colorVar: '--kind-versatile'
  },
  initiative: {
    label: 'Initiative',
    defaultName: 'Initiative deck',
    description: 'Drives the villain’s turn during an adventure.',
    colorVar: '--kind-initiative'
  },
  rules: {
    label: 'Rules',
    defaultName: 'Rules cards',
    description: 'Reference cards that ship with the adventure.',
    colorVar: '--kind-defense'
  },
  event: {
    label: 'Event',
    defaultName: 'Event cards',
    description: 'Cards the adventure deals out mid-fight.',
    colorVar: '--kind-versatile'
  },
  special: {
    label: 'Special',
    defaultName: 'Special deck',
    description: 'Hazards, or anything else the adventure deals from.',
    colorVar: '--kind-scheme'
  }
} as const;

export function isInitiativeDeck(deck: Deck): boolean {
  return deck.kind === 'initiative';
}

/** Decks the adventure owns directly rather than a character. */
export function isSetLevelDeck(deck: Deck): boolean {
  return deck.ownerId === null;
}

/** A resolved back is a view, never a character inserted into the saved roster. */
export type CardbackSubject = Character | {
  readonly id: DeckId;
  readonly deckName: string;
  readonly name: string;
  readonly role: CharacterRole;
  readonly cardback: CardbackDesign;
  readonly format: CardFormat;
};
