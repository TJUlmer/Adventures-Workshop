/**
 * Which cards go on which sheet.
 *
 * Pure, no DOM — the same split as the Tabletop Simulator export, and for the
 * same reason: a sheet has one cell size, so a run of cards has to be grouped
 * by *printed size* before anything can be laid out. `PrintSheet.svelte` draws
 * what this decides.
 *
 * This is deliberately not `card-pngs.ts`'s `planJobs`. That plans an archive —
 * one image per card, foldered by what it is, quantities irrelevant because a
 * file is a file. This plans paper: a card with `quantity: 3` is three cards,
 * and a page that would come out empty must not be printed at all.
 */
import type { ActionDeckLayout, CardbackSubject } from '$lib/decks/types';
import { cardLabel } from '$lib/cards/factory';
import { resolveActionLayout } from '$lib/cards/presentation';
import { cardAppearanceCopies, physicalCopies } from '$lib/cards/copy-visuals';
import type { CardTheme } from '$lib/cards/style';
import type { Card } from '$lib/cards/types';
import { characterLabel } from '$lib/characters/factory';
import type { Character, HeroCharacterCard } from '$lib/characters/types';
import { CARD_FORMATS } from '$lib/renderer/geometry';
import { cardbackForDeck, findDeck } from '$lib/sets/queries';
import {
  actionLayoutForCard,
  characterForCard,
  initiativeSubjectForCard,
  outline,
  resolveStyleForCard
} from '$lib/sets/queries';
import type { AdventureSet } from '$lib/sets/types';
import type { CustomSymbol } from '$lib/symbols/types';
import { gridFor } from './paper';
import type { PageGrid, Paper } from './paper';

/** One printed card, in the shape `CardRenderer` wants. */
export interface PrintItem {
  copy?: number;
  key: string;
  /** For the screen-only page heading, never printed on the card. */
  label: string;
  card: Card | null;
  character: Character | null;
  cardback: CardbackSubject | null;
  /**
   * Draw this hero's character card. Same shape `CardRenderer` and the export
   * stage take — the stat sheet is read off the character rather than out of
   * `set.cards`, so it needs its own way in, exactly as `cardback` does.
   */
  statCard?: Character | null;
  /** Which of `statCard`'s identities. Absent draws their own. */
  statCardEntry?: HeroCharacterCard | null;
  theme: CardTheme | undefined;
  actionLayout?: ActionDeckLayout;
  /**
   * The registry this card's `{{custom:…}}` glyphs resolve against.
   *
   * Per item rather than per page, and for the same reason `theme` is: a
   * collection's sheet can carry two creators' cards, and a custom symbol is
   * identified by an id that means something only inside its own set. Read
   * off the page — or worse, off whichever set the print screen happened to
   * default to — a member's glyphs resolve against a registry that does not
   * contain them.
   */
  customSymbols?: CustomSymbol[];
  side: 'front' | 'back';
  /** Assigned figure name for an initiative card whose saved subject is empty. */
  initiativeSubject?: string | null;
}

export interface PrintPage {
  key: string;
  label: string;
  /** Cell size in millimetres. Every card on a page shares it. */
  sizeMm: { width: number; height: number };
  grid: PageGrid;
  /**
   * Row-major, `grid.perPage` long. `null` is a cell left empty — back pages
   * need those, because a card with no designed back still has to hold its
   * place or every card after it prints on the wrong reverse.
   */
  cells: (PrintItem | null)[];
  side: 'front' | 'back';
}

export interface PrintPlan {
  pages: PrintPage[];
  /** Things the author should know before spending paper. */
  warnings: string[];
}

export interface PrintPlanOptions {
  paper: Paper;
  /** Print each card as many times as the set says it exists. */
  useQuantities: boolean;
  /**
   * Follow every sheet with its reverse, laid out for a long-edge duplex flip.
   */
  backs: boolean;
}

/** One creator's deck in a collection, for the combined sheets. */
export interface PrintMember {
  /** Carried for the caller's own labelling; the sheets group by size, not author. */
  author: string;
  set: AdventureSet;
}

/** A front and the reverse it should be printed against, if it has one. */
interface Pairing {
  front: PrintItem;
  back: PrintItem | null;
}

/**
 * The formats a sheet can be built for, keyed by the printed size they share.
 *
 * A character's deck back is 63 × 88 like the action card it backs, which is
 * what lets a back page reuse the front page's grid untouched.
 */
const SIZES = {
  poker: CARD_FORMATS.action.mm,
  initiative: CARD_FORMATS.initiative.mm,
  event: CARD_FORMATS.event.mm,
  rulesLandscape: CARD_FORMATS.rulesLandscape.mm
} as const;

type SizeName = keyof typeof SIZES;

function sizeFor(card: Card, layout?: ActionDeckLayout): SizeName {
  if (card.type === 'action' && layout) {
    const { size, orientation } = resolveActionLayout(layout);
    if (size === 'mini') return orientation === 'landscape' ? 'event' : 'initiative';
    if (orientation === 'landscape') return 'rulesLandscape';
  }
  if (card.type === 'rules' && card.landscape) return 'rulesLandscape';
  if (card.type === 'initiative') return 'initiative';
  if (card.type === 'event') return 'event';
  return 'poker';
}

/**
 * A hero's character card sheets, as print items.
 *
 * Heroes only — the stat sheet is a hero-only face, drawn by
 * `HeroCharacterCardFace` and reached through `CardRenderer`'s `statCard`
 * rather than through `set.cards`, which is why no amount of walking the decks
 * finds one. Same enumeration `AssetsOverview` uses: the primary identity,
 * then `additionalCards` in order.
 *
 * `theme: undefined` because this card does not go through the style cascade
 * at all — `Character.characterCard` is its own small design object. Passing a
 * resolved card theme here would be passing a look it cannot read.
 */
function characterCardItems(character: Character): PrintItem[] {
  if (character.role !== 'hero') return [];

  const base = {
    card: null,
    character: null,
    cardback: null,
    statCardEntry: null,
    theme: undefined,
    side: 'front' as const
  };

  return [
    {
      ...base,
      key: `${character.id}-charactercard`,
      label: `${characterLabel(character)} character card`,
      statCard: character
    },
    ...character.additionalCards.map((extra) => ({
      ...base,
      key: `${extra.id}-charactercard`,
      label: `${characterLabel(character)} — ${extra.name.trim() || 'second character card'}`,
      statCard: character,
      statCardEntry: extra
    }))
  ];
}

/**
 * Every printable card, paired with its reverse, grouped by printed size.
 *
 * Order follows the set outline, so a printed run comes out in the order the
 * author sees in the sidebar — which is what makes a stack of cut cards
 * sortable without reading every one.
 */
function planPairings(
  set: AdventureSet,
  options: PrintPlanOptions
): { groups: Map<SizeName, Pairing[]>; warnings: string[] } {
  const groups = new Map<SizeName, Pairing[]>();
  const warnings: string[] = [];
  const view = outline(set);

  const add = (size: SizeName, pairing: Pairing, quantity: number): void => {
    const bucket = groups.get(size) ?? [];
    const own = (item: PrintItem): PrintItem => ({ ...item, customSymbols: set.customSymbols });
    pairing = { front: own(pairing.front), back: pairing.back ? own(pairing.back) : null };
    // `quantity` is the physical count, so a 3-of is three cards on the paper.
    for (let copy = 0; copy < quantity; copy += 1) {
      bucket.push(
        copy === 0
          ? pairing
          : {
              front: { ...pairing.front, key: `${pairing.front.key}#${copy}` },
              back: pairing.back ? { ...pairing.back, key: `${pairing.back.key}#${copy}` } : null
            }
      );
    }
    groups.set(size, bucket);
  };

  const pairingFor = (card: Card, character: Character | null): Pairing => {
    const theme = resolveStyleForCard(set, card);
    const front: PrintItem = {
      key: `${card.id}-front`,
      label: cardLabel(card),
      card,
      character,
      cardback: null,
      theme,
      actionLayout: actionLayoutForCard(set, card),
      side: 'front',
      initiativeSubject: initiativeSubjectForCard(set, card)
    };

    const deck = findDeck(set, card.deckId);
    const deckBack = deck ? cardbackForDeck(set, deck, card) : null;
    if (deckBack) {
      return { front, back: { ...front, key: `${card.id}-deckback`, label: `${cardLabel(card)} deck back`,
        card: null, character: null, cardback: deckBack, theme: undefined, side: 'front' } };
    }

    /*
     * An event card is designed on both sides, so its reverse is a face the
     * renderer already draws. Everything a figure owns backs onto that
     * figure's deck back. A rules card has no designed reverse and prints
     * single-sided — its cell on the back page stays empty rather than being
     * filled with something the author never asked for.
     */
    if (card.type === 'event') {
      return {
        front,
        back: { ...front, key: `${card.id}-back`, side: 'back' }
      };
    }

    if (character) {
      return {
        front,
        back: {
          key: `${card.id}-deckback`,
          label: `${characterLabel(character)} deck back`,
          card: null,
          character: null,
          cardback: character,
          theme: undefined,
          side: 'front'
        }
      };
    }

    return { front, back: null };
  };

  /*
   * Heroes first, matching the sidebar's own order — which is the point of
   * following the outline at all: a printed run comes out sortable without
   * reading every card.
   *
   * Written as one loop over both halves rather than a hero pass and a villain
   * pass, because heroes were left out of exactly this kind of hand-written
   * role list for a whole release and printed nothing at all.
   */
  for (const entry of [...view.heroes, ...view.villains, ...view.minions, ...view.others]) {
    for (const deck of entry.decks) {
      for (const card of deck.cards) {
        for (const copy of options.useQuantities ? physicalCopies(card) : cardAppearanceCopies(card)) {
          const pairing = pairingFor(card, entry.character);
          pairing.front = { ...pairing.front, copy, key: `${pairing.front.key}:copy:${copy}` };
          if (pairing.back) pairing.back = { ...pairing.back, copy, key: `${pairing.back.key}:copy:${copy}` };
          add(sizeFor(card, pairing.front.actionLayout), pairing, 1);
        }
      }
    }

    /*
     * A hero's character card, which is not in `set.cards` and so cannot come
     * out of the deck loop above. One per identity — a duo prints two sheets.
     * Single-sided by design: it is a reference card, so like a rules card its
     * cell on the back page stays empty rather than being filled with a deck
     * back the author never asked for.
     *
     * Always one copy, never `card.quantity`: there is no quantity to read,
     * and one stat sheet per identity is what a box holds.
     */
    for (const sheet of characterCardItems(entry.character)) {
      add('poker', { front: sheet, back: null }, 1);
    }
  }

  // A figure's deck outlives it; its cards still print.
  for (const entries of [view.initiative, view.rules, view.events, view.loose]) {
    for (const entry of entries) {
      for (const card of entry.cards) {
        const character = characterForCard(set, card);
        for (const copy of options.useQuantities ? physicalCopies(card) : cardAppearanceCopies(card)) {
          const pairing = pairingFor(card, character);
          pairing.front = { ...pairing.front, copy, key: `${pairing.front.key}:copy:${copy}` };
          if (pairing.back) pairing.back = { ...pairing.back, copy, key: `${pairing.back.key}:copy:${copy}` };
          add(sizeFor(card, pairing.front.actionLayout), pairing, 1);
        }
      }
    }
  }

  if (options.backs) {
    const initiative = view.initiative.some((entry) => entry.cards.length > 0);
    if (initiative) {
      /*
       * The initiative deck's printed back is a finished image with no face
       * behind it — nothing in the renderer draws it, which is the same gap
       * the Tabletop Simulator export works around by swapping a URL. Saying
       * so is better than printing a blank and letting it be discovered after
       * the paper is used.
       */
      warnings.push(
        'Initiative cards print single-sided: the initiative deck back has no face to draw.'
      );
    }
    if (view.rules.some((entry) => entry.cards.length > 0)) {
      warnings.push('Rules cards print single-sided: they have no designed reverse.');
    }
    if (view.heroes.length > 0) {
      warnings.push(
        'Character cards print single-sided: a hero’s stat sheet is a reference ' +
          'card, so it has no reverse to design.'
      );
    }
  }

  return { groups, warnings };
}

/**
 * Reverse each row.
 *
 * A duplex printer flipping on the long edge turns the sheet about its vertical
 * axis, so the leftmost cell of a row comes back as the rightmost. Laying the
 * backs out in reading order is what puts every card's reverse on its
 * neighbour.
 */
function mirror<T>(cells: T[], columns: number): T[] {
  const out: T[] = [];
  for (let start = 0; start < cells.length; start += columns) {
    out.push(...cells.slice(start, start + columns).reverse());
  }
  return out;
}

const SIZE_LABELS: Readonly<Record<SizeName, string>> = {
  poker: 'Cards',
  initiative: 'Initiative cards',
  event: 'Event cards',
  rulesLandscape: 'Rules cards (landscape)'
};

export function planPrintPages(set: AdventureSet, options: PrintPlanOptions): PrintPlan {
  const { groups, warnings } = planPairings(set, options);
  return paginate(groups, warnings, options);
}

/**
 * Every deck in a collection, on one set of sheets.
 *
 * Pages are grouped by printed size exactly as a single set's are, so two
 * creators' cards share a sheet wherever they share a size, rather than each
 * member being paged on its own.
 *
 * **The paper this saves is small, and can be none.** Merging can only ever
 * recover whole sheets out of the members' combined leftovers, so the ceiling
 * is one sheet per member less one — and the floor is zero. Measured on a real
 * two-member box at A4, nine cards to a sheet: 35 cards and 122 cards waste one
 * cell and four separately, five together, so both ways came to 18 sheets and
 * merging saved nothing at all. It is worth doing for the case where the
 * leftovers do combine; it is not worth claiming as the reason a box prints
 * more cheaply than its decks would apart.
 *
 * Each member is paired by `planPairings` against **its own document**, which
 * is what keeps every card under its own author's styling: `resolveStyleForCard`
 * reads the set's and the character's layers, so passing one merged document
 * would silently redraw everybody's cards under one theme. Nothing here merges
 * documents — the same rule the Tabletop Simulator box follows.
 */
export function planCollectionPrintPages(
  members: readonly PrintMember[],
  options: PrintPlanOptions
): PrintPlan {
  const groups = new Map<SizeName, Pairing[]>();
  const warnings: string[] = [];

  members.forEach((member, index) => {
    const plan = planPairings(member.set, options);

    for (const [size, pairings] of plan.groups) {
      const bucket = groups.get(size) ?? [];
      bucket.push(...pairings.map((pairing) => namespaced(pairing, index)));
      groups.set(size, bucket);
    }

    /* The same three single-sided warnings come back per member, worded
       identically, and N copies of one sentence says nothing the first did
       not. Deduped rather than attributed: which creator's rules cards lack a
       reverse does not change what the author has to do about it. */
    for (const warning of plan.warnings) {
      if (!warnings.includes(warning)) warnings.push(warning);
    }
  });

  return paginate(groups, warnings, options);
}

/**
 * Prefix a pairing's keys with the member it came from.
 *
 * **Two members can hold the same card ids.** `sets/fork.ts` keeps every id
 * inside a document deliberately, so that a change can later be described as
 * "this card moved and nothing else did" — which means a collection holding
 * two forks of one published set holds two cards claiming the same id. Their
 * keys are what `{#each}` tracks pages by, so without this the second card
 * silently replaces the first on the sheet.
 */
function namespaced(pairing: Pairing, member: number): Pairing {
  return {
    front: { ...pairing.front, key: `m${member}-${pairing.front.key}` },
    back: pairing.back ? { ...pairing.back, key: `m${member}-${pairing.back.key}` } : null
  };
}

/** Lay grouped pairings onto paper. Shared by the single-set and box planners. */
function paginate(
  groups: Map<SizeName, Pairing[]>,
  warnings: string[],
  options: PrintPlanOptions
): PrintPlan {
  const pages: PrintPage[] = [];

  for (const [size, pairings] of groups) {
    if (pairings.length === 0) continue;

    const sizeMm = SIZES[size];
    const label = size !== 'poker' && pairings.some(({ front }) => front.card?.type === 'action')
      ? `${sizeMm.width} × ${sizeMm.height} mm cards`
      : SIZE_LABELS[size];
    const grid = gridFor(options.paper, sizeMm);

    if (grid.perPage === 0) {
      warnings.push(
        `${label} will not fit on this paper with a 10 mm margin.`
      );
      continue;
    }

    const sheets = Math.ceil(pairings.length / grid.perPage);
    for (let sheet = 0; sheet < sheets; sheet += 1) {
      const slice = pairings.slice(sheet * grid.perPage, (sheet + 1) * grid.perPage);
      const pad = <T>(cells: (T | null)[]): (T | null)[] => [
        ...cells,
        ...Array.from({ length: grid.perPage - cells.length }, () => null)
      ];

      pages.push({
        key: `${size}-${sheet}-front`,
        label: `${label} — sheet ${sheet + 1} of ${sheets}`,
        sizeMm,
        grid,
        cells: pad(slice.map((pairing) => pairing.front)),
        side: 'front'
      });

      if (!options.backs) continue;

      const backs = pad(slice.map((pairing) => pairing.back));
      // A sheet whose cards all print single-sided has no reverse worth paper.
      if (backs.every((cell) => cell === null)) continue;

      pages.push({
        key: `${size}-${sheet}-back`,
        label: `${label} — sheet ${sheet + 1} of ${sheets}, reverse`,
        sizeMm,
        grid,
        cells: mirror(backs, grid.columns),
        side: 'back'
      });
    }
  }

  return { pages, warnings };
}

/** Total physical cards a plan puts on paper. Drives the summary line. */
export function countCards(plan: PrintPlan): number {
  return plan.pages
    .filter((page) => page.side === 'front')
    .reduce((total, page) => total + page.cells.filter((cell) => cell !== null).length, 0);
}
