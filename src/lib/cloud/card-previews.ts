/**
 * Card pictures stored beside one published revision.
 *
 * These are not a second renderer or a parallel export plan. Publication runs
 * the same canonical jobs as "All cards as PNGs", then the shared gallery
 * displays those resulting pixels without reconstructing the card.
 */
import { withCardStage } from '$lib/export/card-stage';
import { cardPngRenderJob, planCardPngJobs } from '$lib/export/card-pngs';
import type { CardPngJob } from '$lib/export/card-pngs';
import { hashEntity } from '$lib/sets/fingerprint';
import type { AdventureSet } from '$lib/sets/types';
import { appearanceCopyFor, cardAppearanceCopies, physicalCopies, resolveCardCopy } from '$lib/cards/copy-visuals';
import { resolveActionLayout } from '$lib/cards/presentation';
import type { Card } from '$lib/cards/types';

/** Bump whenever the renderer or stored image format changes. */
export const CARD_PREVIEW_RENDERER_VERSION = 24;

/**
 * Width of a stored gallery card face, in pixels.
 *
 * Gallery cards are viewed on screen, even when the lightbox is open. Storing
 * the renderer's roughly print-sized cut area made each published face carry
 * substantially more pixels than that surface can use. This matches the
 * character-card preview width, where the small rules text remains readable.
 */
export const CARD_PREVIEW_WIDTH = 700;

/** WebP quality shared with the character-card gallery previews. */
const CARD_PREVIEW_QUALITY = 0.82;

/** Older snapshots remain usable while the admin refresh replaces them. */
export function usableCardPreviewVersion(version: number): boolean {
  return version >= 4 && version <= CARD_PREVIEW_RENDERER_VERSION;
}

export type CardPreviewSide = 'front' | 'back';
export type CardPreviewManifest = Record<string, string>;
export type CardPreviewFingerprintManifest = Record<string, string>;
export type CardPreviewCopyAliases = Record<string, Record<number, number>>;

/** An absent copy image normally points to copy 1. Retain the uncommon aliases
 * to other copies so a future revision can still find the right older image. */
export function cardPreviewCopyAliases(set: AdventureSet): CardPreviewCopyAliases {
  const cards: CardPreviewCopyAliases = {};
  for (const card of set.cards) {
    if (card.type !== 'action' || card.copyVisuals.length === 0) continue;
    const appearances = cardAppearanceCopies(card);
    const copies = physicalCopies(card);
    if (appearances.length === 1 || appearances.length === copies.length) continue;
    const aliases: Record<number, number> = {};
    for (const copy of copies) {
      if (appearances.includes(copy)) continue;
      const source = appearanceCopyFor(card, copy);
      if (source > 1) aliases[copy] = source;
    }
    cards[card.id] = aliases;
  }
  return cards;
}

export interface ReusableCardPreviews {
  manifest: CardPreviewManifest;
  fingerprints: CardPreviewFingerprintManifest;
  rendererVersion: number;
}

export interface CardPreviewRenderResult {
  /** Faces whose stored pixels are no longer valid and were photographed. */
  rendered: Map<string, Blob>;
  /** Current faces proven to still match their stored immutable image. */
  reused: CardPreviewManifest;
  /** A proof for every current face, including both rendered and reused ones. */
  fingerprints: CardPreviewFingerprintManifest;
  total: number;
}

export function printedCardPreviewKey(cardId: string, side: CardPreviewSide = 'front', copy = 1): string {
  return copy > 1 ? `card:${cardId}:copy:${copy}:${side}` : `card:${cardId}:${side}`;
}

export function cardCopyPreviewKey(card: Card, side: CardPreviewSide = 'front', copy = 1): string {
  return printedCardPreviewKey(card.id, side, appearanceCopyFor(card, copy));
}

export function deckBackPreviewKey(characterId: string): string {
  return `deck-back:${characterId}:front`;
}

export function characterCardPreviewKey(identityId: string): string {
  return `character-card:${identityId}:front`;
}

/** An absent or malformed value is shown as unavailable, never reconstructed. */
export function cardPreviewUrl(manifest: CardPreviewManifest | null | undefined, key: string): string {
  const value = manifest?.[key];
  return typeof value === 'string' ? value.trim() : '';
}

function previewKey(job: CardPngJob): string {
  if (job.card) return printedCardPreviewKey(job.card.id, job.side ?? 'front', job.copy);
  if (job.cardback) return deckBackPreviewKey(job.cardback.id);
  if (job.statCard) return characterCardPreviewKey(job.statCardEntry?.id ?? job.statCard.id);
  throw new Error(`The card PNG job “${job.name}” has no publishable face.`);
}

/**
 * Hash the exact payload handed to the canonical card renderer.
 *
 * It is tempting to hash only `job.card`, but a card's pixels also depend on
 * inherited style, its owning character, initiative fallback, custom symbols,
 * which side is showing, and the physical format. A broader proof may
 * occasionally re-render more than strictly necessary; a narrower one can
 * silently reuse the wrong picture, which is not an acceptable trade here.
 */
function dependencyFingerprint(
  value: unknown,
  cache: WeakMap<object, string>
): unknown {
  if ((typeof value !== 'object' && typeof value !== 'function') || value === null) return value;
  const object = value as object;
  const cached = cache.get(object);
  if (cached) return cached;
  const fingerprint = hashEntity(value);
  cache.set(object, fingerprint);
  return fingerprint;
}

function renderFingerprint(
  set: AdventureSet,
  job: CardPngJob,
  cache: WeakMap<object, string>
): string {
  const renderJob = cardPngRenderJob(set, job);
  const resolved = job.card ? resolveCardCopy(job.card, job.copy) : null;
  // Sibling copy images are not inputs to this face. Including them would
  // re-render every appearance when only one copy's picture changes.
  const face = resolved?.type === 'action' ? { ...resolved, copyVisuals: [], updatedAt: null } : resolved;
  return hashEntity({
    stage: {
      card: dependencyFingerprint(face, cache),
      copy: renderJob.stage.copy,
      character: dependencyFingerprint(renderJob.stage.character, cache),
      cardback: dependencyFingerprint(renderJob.stage.cardback, cache),
      statCard: dependencyFingerprint(renderJob.stage.statCard, cache),
      statCardEntry: dependencyFingerprint(renderJob.stage.statCardEntry, cache),
      theme: dependencyFingerprint(renderJob.stage.theme, cache),
      ...(renderJob.stage.actionLayout ? { actionLayout: renderJob.stage.actionLayout } : {}),
      // Renderer changes invalidate only previews that use the affected face.
      ...(renderJob.stage.actionLayout?.template === 'illustrated' ? { illustratedFaceVersion: 3 } : {}),
      ...(face?.type === 'initiative' ? { initiativeFaceVersion: face.useCustomHeading ? 3 : 2 } : {}),
      ...(face?.type === 'action' && renderJob.stage.character?.role === 'minion' ? { minionFaceVersion: 1 } : {}),
      ...(face?.type === 'action' && face.split && resolveActionLayout(
        renderJob.stage.actionLayout, renderJob.stage.character?.role
      ).template === 'opponent' ? { opponentSplitFaceVersion: 1 } : {}),
      side: renderJob.stage.side,
      initiativeSubject: renderJob.stage.initiativeSubject,
      customSymbols: dependencyFingerprint(renderJob.stage.customSymbols, cache)
    },
    format: dependencyFingerprint(renderJob.format, cache),
    bleed: false
  });
}

/**
 * Render a complete publication manifest.
 *
 * A single missing face rejects the operation. Published previews are the
 * approved visual snapshot, so a partial manifest must never replace the
 * previous revision's complete one.
 */
export async function renderCardPreviews(
  set: AdventureSet,
  previous: ReusableCardPreviews | null = null,
  onProgress?: (done: number, total: number) => void
): Promise<CardPreviewRenderResult> {
  const jobs = planCardPngJobs(set);
  const rendered = new Map<string, Blob>();
  const reused: CardPreviewManifest = {};
  const fingerprints: CardPreviewFingerprintManifest = {};
  const pending: Array<{ job: CardPngJob; key: string }> = [];
  const mayReuse = previous?.rendererVersion === CARD_PREVIEW_RENDERER_VERSION;
  /* Character art and the custom-symbol registry are shared by many jobs. Hash
     each object identity once so proving an unchanged hundred-card set does
     not repeatedly walk the same embedded images a hundred times. */
  const dependencyCache = new WeakMap<object, string>();

  for (const job of jobs) {
    const key = previewKey(job);
    const fingerprint = renderFingerprint(set, job, dependencyCache);
    fingerprints[key] = fingerprint;
    const previousUrl = previous?.manifest[key]?.trim() ?? '';

    if (
      mayReuse &&
      /[.]webp(?:[?#]|$)/i.test(previousUrl) &&
      previous?.fingerprints[key] === fingerprint
    ) {
      reused[key] = previousUrl;
    } else {
      pending.push({ job, key });
    }
  }

  let done = Object.keys(reused).length;
  onProgress?.(done, jobs.length);

  /* An unchanged re-publish never mounts the off-screen stage at all. Loading
     fonts and photographing an empty queue would retain much of the cost this
     cache exists to remove. */
  if (pending.length > 0) {
    await withCardStage(async (photograph) => {
      for (const { job, key } of pending) {
        const renderJob = cardPngRenderJob(set, job);
        const image = await photograph(renderJob.stage, renderJob.format, {
          bleed: false,
          maxWidth: CARD_PREVIEW_WIDTH,
          mimeType: 'image/webp',
          quality: CARD_PREVIEW_QUALITY
        });
        if (!image) throw new Error(`Could not render ${job.name} for the published gallery.`);
        rendered.set(key, image);
        done += 1;
        onProgress?.(done, jobs.length);
      }
    });
  }

  return { rendered, reused, fingerprints, total: jobs.length };
}
