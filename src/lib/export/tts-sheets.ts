/**
 * Face sheets: a pile of cards drawn onto one image.
 *
 * Tabletop Simulator does not load cards one file at a time. A `DeckCustom`
 * names a single image and a grid, and slot *n* of that grid is card *n* of the
 * deck — so an export has to photograph every card and then lay the results out
 * in a lattice.
 *
 * Two limits shape everything here. TTS refuses a texture over 4096px on either
 * side, while this exporter deliberately stops at 3072px to avoid permanently
 * hosting pixels that are lost to table-scale mip-mapping. Its grid is at most
 * 10 × 7, so cell size is still *derived* from the count: a four-card rules pile
 * has no reason to be as soft as a full deck of them.
 */
import type { AdventureSet } from '$lib/sets/types';
import { appearanceCopyFor } from '$lib/cards/copy-visuals';
import { actionLayoutForCard, initiativeSubjectForCard, resolveStyleForCard } from '$lib/sets/queries';
import { cardbackFormat } from '$lib/decks/factory';
import { trimBox } from '$lib/renderer/geometry';
import type { Photograph } from './card-stage';
import {
  MAX_SHEET_CARDS,
  MAX_SHEET_COLUMNS,
  MAX_SHEET_ROWS
} from './tabletop-simulator';
import type { TtsCardPlan, TtsDeckPlan } from './tabletop-simulator';

/** Deliberately below TTS's 4096px ceiling to bound hosted derivatives. */
export const MAX_SHEET_PIXELS = 3072;

/** Opaque TTS textures are much smaller as JPEGs without visible table-scale loss. */
export const TTS_JPEG_QUALITY = 0.92;

/**
 * Cell width beyond which nothing is gained.
 *
 * A card is a couple of inches on a table and TTS mip-maps it anyway, so a
 * two-card pile rendered near print resolution would cost a slow export and a
 * large file to show the same card. 820px keeps Alt-zoom legible on a 1440p
 * screen. It was 600 while every physical copy took its own cell; drawing
 * each design once (see `paginate`) roughly halved the cells a deck needs, so
 * the same sheet bytes now buy about twice the pixels per card.
 */
const MAX_CELL_WIDTH = 820;

export interface SheetGrid {
  readonly columns: number;
  readonly rows: number;
  readonly cellWidth: number;
  readonly cellHeight: number;
}

/**
 * The grid that gives this many cards the largest cell.
 *
 * Searched rather than computed: the two limits pull opposite ways — more
 * columns means narrower cells, fewer columns means more rows and shorter ones
 * — and with at most 70 arrangements to consider, trying them all is both
 * shorter and obviously correct.
 */
export function chooseGrid(count: number, aspect: number): SheetGrid {
  let best: SheetGrid = { columns: 1, rows: 1, cellWidth: 0, cellHeight: 0 };

  for (let columns = 1; columns <= MAX_SHEET_COLUMNS; columns += 1) {
    const rows = Math.ceil(count / columns);
    if (rows > MAX_SHEET_ROWS) continue;

    const cellWidth = Math.floor(
      Math.min(MAX_SHEET_PIXELS / columns, (MAX_SHEET_PIXELS / rows) * aspect, MAX_CELL_WIDTH)
    );
    if (cellWidth <= best.cellWidth) continue;

    best = { columns, rows, cellWidth, cellHeight: Math.floor(cellWidth / aspect) };
  }

  return best;
}

/** What makes two planned cards the same picture. */
function designKey(planned: TtsCardPlan): string {
  if (planned.card) return `card:${planned.card.id}:${appearanceCopyFor(planned.card, planned.copy)}:${planned.character?.id ?? ''}`;
  return `stat:${planned.statCard?.id ?? ''}:${planned.statCardEntry?.id ?? ''}`;
}

/** One sheet's worth: its distinct pictures, and every physical card that uses them. */
export interface SheetPage {
  /** One representative per cell, in slot order. */
  readonly designs: readonly TtsCardPlan[];
  /** Every physical card on this sheet, in deal order. */
  readonly cards: readonly TtsCardPlan[];
  /** The cell each of `cards` is drawn in. */
  readonly slots: readonly number[];
}

/**
 * Pages of at most one sheet's worth of *designs*, in order.
 *
 * A card with ×3 is three physical cards but one picture. TTS lets several
 * cards in a deck name the same `CardID`, so every copy points at one cell —
 * giving each copy a cell of its own drew every picture about twice over
 * (1,329 physical cards across 618 designs in the published gallery) and left
 * each cell about half the size the sheet could afford.
 */
export function paginate(cards: readonly TtsCardPlan[]): SheetPage[] {
  const pageOf = new Map<string, { page: number; slot: number }>();
  const pages: Array<{ designs: TtsCardPlan[]; cards: TtsCardPlan[]; slots: number[] }> = [];

  for (const planned of cards) {
    const key = designKey(planned);
    let cell = pageOf.get(key);
    if (!cell) {
      let last = pages[pages.length - 1];
      if (!last || last.designs.length >= MAX_SHEET_CARDS) {
        last = { designs: [], cards: [], slots: [] };
        pages.push(last);
      }
      cell = { page: pages.length - 1, slot: last.designs.length };
      last.designs.push(planned);
      pageOf.set(key, cell);
    }
    const page = pages[cell.page];
    if (!page) continue;
    page.cards.push(planned);
    page.slots.push(cell.slot);
  }

  return pages;
}

async function toTtsImage(canvas: HTMLCanvasElement): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', TTS_JPEG_QUALITY)
  );
  if (!blob) throw new Error('Could not encode a face sheet.');
  return blob;
}

/**
 * Draw a page's images into their slots.
 *
 * Slots are filled row by row from the top left, which is the order TTS reads
 * them in — card *n* of the deck is cell *n* of the grid, and any other order
 * would deal a shuffled deck that is also mislabelled.
 */
async function composite(images: readonly Blob[], grid: SheetGrid): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = grid.columns * grid.cellWidth;
  canvas.height = grid.rows * grid.cellHeight;

  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not get a drawing context.');

  /* JPEG has no alpha channel. Empty cells are outside `NumWidth`/`NumHeight`
     in TTS, but filling them prevents a browser-specific transparent-to-black
     conversion from creating an accidental visual edge around the sheet. */
  context.fillStyle = '#14161d';
  context.fillRect(0, 0, canvas.width, canvas.height);

  for (const [index, blob] of images.entries()) {
    const bitmap = await createImageBitmap(blob);
    try {
      context.drawImage(
        bitmap,
        (index % grid.columns) * grid.cellWidth,
        Math.floor(index / grid.columns) * grid.cellHeight,
        grid.cellWidth,
        grid.cellHeight
      );
    } finally {
      bitmap.close();
    }
  }

  return toTtsImage(canvas);
}

export interface RenderedSheet {
  readonly grid: SheetGrid;
  /** Every physical card on this sheet, in deal order. */
  readonly cards: readonly TtsCardPlan[];
  /** The cell each of `cards` is drawn in; copies of one design share a cell. */
  readonly slots: readonly number[];
  readonly face: Blob;
  /** A cell per design, when the cards carry their own backs. */
  readonly back: Blob | null;
}

export interface SheetRenderContext {
  readonly set: AdventureSet;
  readonly photograph: Photograph;
  /** Called after each card image, so a long export can say where it is. */
  readonly onImage?: () => void;
}

/** How many images a plan will produce, for a progress count. */
export function imageCount(plan: TtsDeckPlan): number {
  const designs = paginate(plan.cards).reduce((total, page) => total + page.designs.length, 0);
  const perCardBacks = plan.back.kind === 'perCard' ? designs : 0;
  const sharedBack = plan.back.kind === 'character' || plan.back.kind === 'plain' ? 1 : 0;
  return designs + perCardBacks + sharedBack;
}

export async function renderDeckSheets(
  plan: TtsDeckPlan,
  context: SheetRenderContext
): Promise<RenderedSheet[]> {
  const trim = trimBox(plan.format);
  const perCardBacks = plan.back.kind === 'perCard';
  const sheets: RenderedSheet[] = [];

  for (const page of paginate(plan.cards)) {
    const grid = chooseGrid(page.designs.length, trim.width / trim.height);

    /*
     * Cards are photographed at trim rather than with bleed: bleed is a
     * printer's margin, and a card in TTS is the finished object — leaving it
     * on would put a sliver of the next card's art around every edge.
     */
    const options = { bleed: false, width: grid.cellWidth };
    const faces: Blob[] = [];
    const backs: Blob[] = [];

    for (const planned of page.designs) {
      /* A character card has no `Card` to resolve a theme from, and needs
         none: `Character.characterCard` is its own design object and does not
         go through the style cascade at all. */
      const job = {
        card: planned.card,
        copy: planned.copy,
        character: planned.character,
        statCard: planned.statCard ?? null,
        statCardEntry: planned.statCardEntry ?? null,
        theme: planned.card ? resolveStyleForCard(context.set, planned.card) : undefined,
        actionLayout: planned.card ? actionLayoutForCard(context.set, planned.card) : undefined,
        initiativeSubject: planned.card
          ? initiativeSubjectForCard(context.set, planned.card)
          : null,
        customSymbols: context.set.customSymbols
      };

      const face = await context.photograph(job, plan.format, options);
      if (face) faces.push(face);
      context.onImage?.();

      if (perCardBacks) {
        const back = await context.photograph({ ...job, side: 'back' }, plan.format, options);
        if (back) backs.push(back);
        context.onImage?.();
      }
    }

    sheets.push({
      grid,
      cards: page.cards,
      slots: page.slots,
      face: await composite(faces, grid),
      back: perCardBacks ? await composite(backs, grid) : null
    });
  }

  return sheets;
}

/**
 * The one image a whole pile shows face down, when it has one.
 *
 * `perCard` returns nothing — those backs are drawn into the sheets above —
 * and an `asset` back is a finished file that only has to be copied, so
 * neither reaches a renderer.
 */
export async function renderSharedBack(
  plan: TtsDeckPlan,
  context: SheetRenderContext,
  format: { width: number; height: number }
): Promise<Blob | null> {
  if (plan.back.kind === 'perCard') return null;

  if (plan.back.kind === 'asset') {
    return (await fetch(plan.back.url)).blob();
  }

  if (plan.back.kind === 'character') {
    /*
     * Photograph the renderer's full bleed canvas, then crop to the cut line
     * for TTS. Villain/minion line art is inset inside that canvas; treating
     * the source's trim dimensions as the print size would crop it twice.
     */
    const backFormat =
      cardbackFormat(plan.back.character);

    const back = await context.photograph(
      { card: null, cardback: plan.back.character },
      backFormat,
      {
        bleed: false,
        width: format.width,
        mimeType: 'image/jpeg',
        quality: TTS_JPEG_QUALITY
      }
    );
    context.onImage?.();
    return back;
  }

  /*
   * Nothing designed to draw. A flat card in the set's stock slate is still a
   * usable back — a deck whose reverse is a transparent PNG reads as a bug in
   * TTS, where the table shows through it.
   */
  const canvas = document.createElement('canvas');
  canvas.width = format.width;
  canvas.height = format.height;
  const context2d = canvas.getContext('2d');
  if (!context2d) throw new Error('Could not get a drawing context.');
  context2d.fillStyle = '#14161d';
  context2d.fillRect(0, 0, canvas.width, canvas.height);
  context.onImage?.();
  return toTtsImage(canvas);
}
