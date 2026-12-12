<script lang="ts">
  import { fillCss } from '$lib/cards/style';
  import type { CardTheme } from '$lib/cards/style';
  import type { ActionCard } from '$lib/cards/types';
  import { CARD_TRACK_SPACES } from '$lib/cards/types';
  import type { NonCombatTemplate } from '$lib/decks/types';
  import type { CustomSymbol } from '$lib/symbols/types';
  import { renderActionText } from '$lib/text/action-text';
  import { renderRichTextBreaks, resolveCustomSymbolImages, richTextIsEmpty, sanitizeRichText } from '$lib/text/rich-text';
  import CardArt from './CardArt.svelte';
  import { ILLUSTRATED_TEXT } from './geometry';
  import SurfacePattern from './SurfacePattern.svelte';

  interface Props {
    card: ActionCard;
    theme: CardTheme;
    customSymbols: CustomSymbol[];
    ownerName: string;
    template: NonCombatTemplate;
    landscape: boolean;
  }

  let { card, theme, customSymbols, ownerName, template, landscape }: Props = $props();
  const title = $derived(renderActionText(card.title, ownerName, customSymbols));
  const body = $derived(renderBody(card.illustratedBody));
  const secondBody = $derived(renderBody(card.textPanels?.secondBody));
  const hasCaption = $derived(!richTextIsEmpty(card.illustratedBody ?? ''));
  const spaceCount = $derived(card.track?.count ?? CARD_TRACK_SPACES.default);
  const maxColumns = $derived(landscape ? 4 : 3);
  const columns = $derived(Math.ceil(spaceCount / Math.ceil(spaceCount / maxColumns)));

  function renderBody(text?: string): string {
    return renderRichTextBreaks(resolveCustomSymbolImages(sanitizeRichText(text ?? ''), customSymbols));
  }
</script>

<div class="layout-face" class:landscape data-template={template} style:background={fillCss(theme.frame)}>
  {#if template === 'full-art'}
    <div class="full-illustration" data-artwork-surface="action-main">
      <CardArt artwork={card.artwork} background={fillCss(theme.artBackground)} useCrop={false} />
    </div>
  {/if}
  {#if template !== 'full-art' || title || hasCaption}
  <div class="panel" style:background={fillCss(theme.body)} style:--rule={theme.divider}
    style:--art-share="{ILLUSTRATED_TEXT.artShare * 100}%"
    style:--panel-inset={ILLUSTRATED_TEXT.inset}
    style:--panel-divider={ILLUSTRATED_TEXT.divider}
    style:--title-size={ILLUSTRATED_TEXT.titleSize}
    style:--body-size={ILLUSTRATED_TEXT.bodySize}>
    {#if template === 'illustrated'}
      <div class="illustration" data-artwork-surface="action-main">
        <CardArt artwork={card.artwork} background={fillCss(theme.artBackground)} useCrop={false} />
      </div>
    {/if}
    <div class="text-panel">
      <SurfacePattern pattern={theme.pattern} customPattern={theme.customPattern} />
      <div class="copy" style:color={theme.bodyInk}>
        {#if template !== 'full-art' || title}
          <h3 class:title-only={template === 'full-art' && !hasCaption} style:color={theme.headerInk}>
            {@html title || 'Card title'}
          </h3>
        {/if}
        {#if template === 'two-part'}
          <div class="text-sections">
            {#each [{ heading: card.textPanels?.firstHeading, html: body },
              { heading: card.textPanels?.secondHeading, html: secondBody }] as section}
              <div class="text-section">
                {#if section.heading}<h4 style:color={theme.headerInk}>{section.heading}</h4>{/if}
                <div class="rich-card-text">{@html section.html}</div>
              </div>
            {/each}
          </div>
        {:else if template !== 'full-art' || hasCaption}
          <div class="rich-card-text">{@html body}</div>
        {/if}
        {#if template === 'track'}
          <ol class="spaces" style:--columns={columns}>
            {#each { length: spaceCount } as _, i (i)}
              <li>{card.track?.labels[i]?.trim() || i + 1}</li>
            {/each}
          </ol>
        {/if}
      </div>
    </div>
  </div>
  {/if}
</div>

<style>
  .layout-face, .full-illustration { position: absolute; inset: 0; }
  .panel {
    position: absolute;
    inset: calc(var(--trim-y) + var(--card-short) * var(--panel-inset))
      calc(var(--trim-x) + var(--card-short) * var(--panel-inset));
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    overflow: hidden;
    border-radius: calc(var(--card-short) * .034);
  }
  [data-template="illustrated"] .panel { grid-template-columns: var(--art-share) minmax(0, 1fr); }
  [data-template="full-art"] .panel {
    inset-block-start: auto;
    max-height: calc(100% - 2 * (var(--trim-y) + var(--card-short) * var(--panel-inset)));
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
  .title-only { padding: 0; margin: 0; border: 0; }
  .rich-card-text {
    --copy-size: calc(var(--card-short) * var(--body-size));
    --divider-height: calc(var(--card-short) * .006);
    --divider-fill: var(--rule);
    font-family: var(--card-font-text);
    font-weight: var(--card-font-text-weight);
    font-size: var(--copy-size);
    line-height: 1.22;
  }
  :is([data-template="two-part"], [data-template="track"]) .copy {
    display: flex;
    flex-direction: column;
  }
  .text-sections {
    display: grid;
    flex: 1;
    min-height: 0;
    grid-template-rows: repeat(2, minmax(0, 1fr));
  }
  .landscape .text-sections {
    grid-template-rows: minmax(0, 1fr);
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .text-section { overflow: hidden; padding: calc(var(--card-short) * .025) 0; }
  .text-section + .text-section { border-block-start: calc(var(--card-short) * .005) solid var(--rule); }
  .landscape .text-section { padding-inline: calc(var(--card-short) * .035); }
  .landscape .text-section:first-child { padding-inline-start: 0; }
  .landscape .text-section:last-child { padding-inline-end: 0; }
  .landscape .text-section + .text-section {
    border-block-start: 0;
    border-inline-start: calc(var(--card-short) * .005) solid var(--rule);
  }
  h4 {
    margin: 0 0 .35em;
    font: var(--card-font-name-weight) calc(var(--card-short) * .064) / 1.04 var(--card-font-name);
    text-transform: uppercase;
  }
  [data-template="track"] .copy > .rich-card-text {
    max-height: 30%;
    overflow: hidden;
  }
  .spaces {
    display: grid;
    flex: 1;
    grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
    grid-auto-rows: minmax(0, 1fr);
    gap: calc(var(--card-short) * .02);
    min-height: 0;
    margin: calc(var(--card-short) * .04) 0 0;
    padding: 0;
    list-style: none;
  }
  .spaces li {
    display: grid;
    place-items: center;
    min-height: 0;
    overflow: hidden;
    padding: calc(var(--card-short) * .015);
    border: calc(var(--card-short) * .005) solid var(--rule);
    border-radius: calc(var(--card-short) * .02);
    font: var(--card-font-name-weight) calc(var(--card-short) * .07) / 1.05 var(--card-font-name);
    text-align: center;
  }
</style>
