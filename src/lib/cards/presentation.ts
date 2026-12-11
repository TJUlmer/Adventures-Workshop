import type { CardType, Card } from './types';
import type { CharacterRole } from '$lib/characters/types';
import type { ActionDeckLayout, Deck } from '$lib/decks/types';
import {
  ART_WINDOW, BLEED, CARD_FORMATS, HERO_ART_WINDOW_HEIGHT, ILLUSTRATED_TEXT, INTERIOR,
  LANDSCAPE_ACTION_ART_SHARE, trimBox
} from '$lib/renderer/geometry';
import type { CardFormat } from '$lib/renderer/geometry';

export function supportsDeckLayout(deck: Deck): boolean {
  return deck.kind === 'action' || deck.kind === 'special';
}

export function resolveActionLayout(
  layout: ActionDeckLayout | undefined,
  role?: CharacterRole
): Required<ActionDeckLayout> {
  return {
    template: layout?.template ?? (role === 'hero' ? 'hero' : 'opponent'),
    orientation: layout?.orientation ?? 'portrait',
    size: layout?.size ?? 'standard'
  };
}

const STANDARD_LANDSCAPE = {
  mm: CARD_FORMATS.rulesLandscape.mm,
  bleed: { width: CARD_FORMATS.action.bleed.height, height: CARD_FORMATS.action.bleed.width },
  label: CARD_FORMATS.rulesLandscape.label
} satisfies CardFormat;

export function formatForType(type: CardType, landscape = false, layout?: ActionDeckLayout): CardFormat {
  if (type === 'initiative') return CARD_FORMATS.initiative;
  if (type === 'rules') return landscape ? CARD_FORMATS.rulesLandscape : CARD_FORMATS.rules;
  if (type === 'event') return CARD_FORMATS.event;
  if (layout?.size === 'mini') {
    return layout.orientation === 'landscape' ? CARD_FORMATS.event : CARD_FORMATS.initiative;
  }
  return layout?.orientation === 'landscape' ? STANDARD_LANDSCAPE : CARD_FORMATS.action;
}

export function formatForCard(card: Card, layout?: ActionDeckLayout): CardFormat {
  return formatForType(card.type, card.type === 'rules' && card.landscape, layout);
}

export function actionArtworkAspect(layout: Required<ActionDeckLayout>): number {
  const format = formatForType('action', false, layout);
  if (layout.template === 'illustrated') {
    const trim = trimBox(format);
    const short = Math.min(format.bleed.width, format.bleed.height);
    const inset = 2 * short * ILLUSTRATED_TEXT.inset;
    return ((trim.width - inset) * ILLUSTRATED_TEXT.artShare - short * ILLUSTRATED_TEXT.divider) /
      (trim.height - inset);
  }
  if (layout.orientation === 'landscape') {
    return (format.bleed.width / BLEED.width * INTERIOR.width * LANDSCAPE_ACTION_ART_SHARE) /
      (format.bleed.height / BLEED.height * INTERIOR.height);
  }
  return ART_WINDOW.width / (layout.template === 'hero' ? HERO_ART_WINDOW_HEIGHT : ART_WINDOW.height);
}
