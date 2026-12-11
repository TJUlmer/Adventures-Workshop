import { symbolUrl, TEXT_SYMBOL_LABELS } from '$lib/renderer/assets';
import type { CustomSymbol } from '$lib/symbols/types';
import {
  escapeHtml,
  renderRichTextBreaks,
  resolveCustomSymbolImages,
  richTextIsEmpty,
  sanitizeRichText
} from '$lib/text/rich-text';
import { customSymbolToken, parseAbilityText, SUBJECT_TOKEN } from '$lib/text/tokens';
import type { CharacterAbility } from './types';

/** Give the shared editor HTML without coercing legacy plain text into markup. */
export function characterAbilityEditorHtml(
  ability: CharacterAbility,
  customSymbols: readonly CustomSymbol[]
): string {
  if (ability.textFormat === 'html') return sanitizeRichText(ability.text);

  const html = parseAbilityText(ability.text).map((segment) => {
    switch (segment.kind) {
      case 'text':
        return escapeHtml(segment.value).replace(/\r\n?|\n/g, '<br>');
      case 'symbol':
        return `<img src="${symbolUrl(segment.name)}" alt="${TEXT_SYMBOL_LABELS[segment.name]}" />`;
      case 'customSymbol': {
        const symbol = customSymbols.find((entry) => entry.id === segment.id);
        if (!symbol?.source) return customSymbolToken(segment.id);
        return `<img data-symbol-id="${escapeHtml(symbol.id)}" src="${escapeHtml(symbol.source)}" alt="${escapeHtml(symbol.name)}" />`;
      }
      case 'subject':
        return SUBJECT_TOKEN;
    }
  }).join('');

  return sanitizeRichText(html);
}

export function renderCharacterAbilityHtml(
  html: string,
  customSymbols: readonly CustomSymbol[]
): string {
  const clean = resolveCustomSymbolImages(sanitizeRichText(html), customSymbols);
  return richTextIsEmpty(clean) ? '' : renderRichTextBreaks(clean);
}

/** The share image has a plain text column, including a label for inline symbols. */
export function characterAbilityPlainText(ability: CharacterAbility): string {
  if (ability.textFormat !== 'html') return ability.text;
  const template = document.createElement('template');
  template.innerHTML = sanitizeRichText(ability.text);
  for (const node of template.content.querySelectorAll('img, br, p, div, li, h3, h4')) {
    if (node instanceof HTMLImageElement) node.replaceWith(` ${node.alt || 'symbol'} `);
    else node.after(' ');
  }
  return (template.content.textContent ?? '')
    .replace(/\{\{\s*break\s*\}\}/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
