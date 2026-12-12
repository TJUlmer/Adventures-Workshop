import type { CardType, Card } from './types';
import type { CharacterRole } from '$lib/characters/types';
import type { ActionDeckLayout, ActionDeckTemplate, Deck, NonCombatTemplate } from '$lib/decks/types';
import {
  ART_WINDOW, CARD_FORMATS, HERO_ART_WINDOW_HEIGHT, ILLUSTRATED_TEXT, trimBox
} from '$lib/renderer/geometry';
import type { CardFormat } from '$lib/renderer/geometry';

export function supportsDeckLayout(deck: Deck): boolean {
  return deck.kind === 'action' || deck.kind === 'special';
}

export function isNonCombatTemplate(template?: ActionDeckTemplate): template is NonCombatTemplate {
  return template !== undefined && template !== 'hero' && template !== 'opponent';
}

export function cardTemplateHasArtwork(template?: ActionDeckTemplate): boolean {
  return !isNonCombatTemplate(template) || template === 'illustrated' || template === 'full-art';
}

export function resolveActionLayout(
  layout: ActionDeckLayout | undefined,
  role?: CharacterRole
): Required<ActionDeckLayout> {
  const adjustable = isNonCombatTemplate(layout?.template);
  return {
    template: layout?.template ?? (role === 'hero' ? 'hero' : 'opponent'),
    orientation: adjustable ? layout?.orientation ?? 'portrait' : 'portrait',
    size: adjustable ? layout?.size ?? 'standard' : 'standard'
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
  const { orientation, size } = resolveActionLayout(layout);
  const sideways = orientation === 'landscape';
  if (size === 'mini') {
    return sideways ? CARD_FORMATS.event : CARD_FORMATS.initiative;
  }
  return sideways ? STANDARD_LANDSCAPE : CARD_FORMATS.action;
}

export function formatForCard(card: Card, layout?: ActionDeckLayout): CardFormat {
  return formatForType(card.type, card.type === 'rules' && card.landscape, layout);
}

export function actionArtworkAspect(layout: Required<ActionDeckLayout>): number {
  const format = formatForType('action', false, layout);
  if (layout.template === 'full-art') return format.bleed.width / format.bleed.height;
  if (layout.template === 'illustrated') {
    const trim = trimBox(format);
    const short = Math.min(format.bleed.width, format.bleed.height);
    const inset = 2 * short * ILLUSTRATED_TEXT.inset;
    return ((trim.width - inset) * ILLUSTRATED_TEXT.artShare - short * ILLUSTRATED_TEXT.divider) /
      (trim.height - inset);
  }
  return ART_WINDOW.width / (layout.template === 'hero' ? HERO_ART_WINDOW_HEIGHT : ART_WINDOW.height);
}
