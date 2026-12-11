<script lang="ts">
  import { fillCss } from '$lib/cards/style';
  import type { CardTheme } from '$lib/cards/style';
  import type { ActionCard } from '$lib/cards/types';
  import type { CustomSymbol } from '$lib/symbols/types';
  import { renderActionText } from '$lib/text/action-text';
  import { renderRichTextBreaks, resolveCustomSymbolImages, sanitizeRichText } from '$lib/text/rich-text';
  import CardArt from './CardArt.svelte';
  import { ILLUSTRATED_TEXT } from './geometry';
  import SurfacePattern from './SurfacePattern.svelte';

  interface Props {
    card: ActionCard;
    theme: CardTheme;
    customSymbols: CustomSymbol[];
    ownerName: string;
  }

  let { card, theme, customSymbols, ownerName }: Props = $props();
  const title = $derived(renderActionText(card.title, ownerName, customSymbols));
  const body = $derived(renderRichTextBreaks(resolveCustomSymbolImages(
    sanitizeRichText(card.illustratedBody ?? ''), customSymbols
  )));
</script>

<div class="illustrated-face" style:background={fillCss(theme.frame)}>
  <div class="panel" style:background={fillCss(theme.body)} style:--rule={theme.divider}
    style:--art-share="{ILLUSTRATED_TEXT.artShare * 100}%"
    style:--panel-inset={ILLUSTRATED_TEXT.inset}
    style:--panel-divider={ILLUSTRATED_TEXT.divider}
    style:--title-size={ILLUSTRATED_TEXT.titleSize}
    style:--body-size={ILLUSTRATED_TEXT.bodySize}>
    <div class="illustration" data-artwork-surface="action-main">
      <CardArt artwork={card.artwork} background={fillCss(theme.artBackground)} useCrop={false} />
    </div>
    <div class="text-panel">
      <SurfacePattern pattern={theme.pattern} customPattern={theme.customPattern} />
      <div class="copy" style:color={theme.bodyInk}>
        <h3 style:color={theme.headerInk}>{@html title || 'Card title'}</h3>
        <div class="rich-card-text">{@html body}</div>
      </div>
    </div>
  </div>
</div>

<style>
  .illustrated-face { position: absolute; inset: 0; }
  .panel {
    position: absolute;
    inset: calc(var(--trim-y) + var(--card-short) * var(--panel-inset))
      calc(var(--trim-x) + var(--card-short) * var(--panel-inset));
    display: grid;
    grid-template-columns: var(--art-share) minmax(0, 1fr);
    overflow: hidden;
    border-radius: calc(var(--card-short) * .034);
  }
  .illustration { position: relative; border-inline-end: calc(var(--card-short) * var(--panel-divider)) solid var(--rule); }
  .text-panel { position: relative; display: flex; min-width: 0; min-height: 0; }
  .copy {
    position: relative;
    width: 100%;
    overflow: hidden;
    padding: calc(var(--card-short) * .048);
    overflow-wrap: anywhere;
  }
  h3 {
    margin: 0 0 .30em;
    padding-bottom: .28em;
    border-bottom: calc(var(--card-short) * .005) solid var(--rule);
    font-family: var(--card-font-name);
    font-weight: var(--card-font-name-weight);
    font-size: calc(var(--card-short) * var(--title-size));
    line-height: 1.02;
    text-transform: uppercase;
  }
  h3 :global(img.symbol) { height: .82em; width: auto; vertical-align: -.06em; }
  .rich-card-text {
    --copy-size: calc(var(--card-short) * var(--body-size));
    --divider-height: calc(var(--card-short) * .006);
    --divider-fill: var(--rule);
    font-family: var(--card-font-text);
    font-weight: var(--card-font-text-weight);
    font-size: var(--copy-size);
    line-height: 1.22;
  }
</style>
