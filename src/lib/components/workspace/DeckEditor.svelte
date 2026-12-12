<script lang="ts">
  import type { CardTheme } from '$lib/cards/style';
  import { isNonCombatTemplate, resolveActionLayout, supportsDeckLayout } from '$lib/cards/presentation';
  import { ACTION_SURFACES, EVENT_SURFACES, NON_COMBAT_SURFACES, PROSE_SURFACES, styleOrigin, STYLE_ORIGIN_LABELS } from '$lib/cards/theme';
  import { characterLabel } from '$lib/characters/factory';
  import { deckLabel } from '$lib/decks/factory';
  import { ACTION_DECK_TEMPLATES, DECK_KIND_META } from '$lib/decks/types';
  import type { ActionDeckLayout } from '$lib/decks/types';
  import { deckOwner, resolveStyleForDeck } from '$lib/sets/queries';
  import { deckEditorView } from '$lib/state/deck-editor-view.svelte';
  import { workshop } from '$lib/state/workshop.svelte';
  import { Button, Field, Section, SegmentedControl, Tabs, TextInput, TextArea } from '$lib/ui';
  import CardbackPanel from './CardbackPanel.svelte';
  import StylePanel from './StylePanel.svelte';
  import WorkspaceHeader from './WorkspaceHeader.svelte';

  const deck = $derived(workshop.selectedDeck);
  const owner = $derived(deck ? deckOwner(workshop.adventure, deck) : null);
  const resolved = $derived(deck ? resolveStyleForDeck(workshop.adventure, deck) : null);
  const layout = $derived(deck && supportsDeckLayout(deck) ? resolveActionLayout(deck.layout, owner?.role) : null);
  const usesFixedFormat = $derived(!isNonCombatTemplate(layout?.template));
  const surfaces = $derived(deck?.kind === 'rules' ? PROSE_SURFACES
    : deck?.kind === 'event' ? EVENT_SURFACES
    : deck?.kind === 'initiative' ? ['frame'] as const
    : usesFixedFormat ? ACTION_SURFACES : NON_COMBAT_SURFACES);
  const tabs = [
    { value: 'details', label: 'Details' },
    { value: 'cardback', label: 'Deck back' },
    { value: 'defaults', label: 'Card defaults' }
  ];
  $effect(() => { void deck?.id; deckEditorView.tab = 'details'; });
  const orientations = $derived([
    { value: 'portrait', label: 'Portrait' },
    { value: 'landscape', label: 'Landscape', disabled: usesFixedFormat }
  ] as const);
  const sizes = $derived([
    { value: 'standard', label: '63 × 88 mm' },
    { value: 'mini', label: '44 × 67 mm', disabled: usesFixedFormat }
  ] as const);

  function updateLayout(patch: ActionDeckLayout): void {
    if (deck) workshop.setDeckLayout(deck.id, patch);
  }
  function originFor(key: keyof CardTheme): string {
    return STYLE_ORIGIN_LABELS[styleOrigin(key, workshop.adventure.style, owner?.style ?? null, null)];
  }
</script>

{#if deck && resolved}
  <WorkspaceHeader eyebrow={`${DECK_KIND_META[deck.kind].label} deck`} title={deckLabel(deck)} subtitle={owner ? `Defaults for this deck only. Inherits from ${characterLabel(owner)}.` : 'Defaults for this deck only. Inherits from the set.'} colorVar={DECK_KIND_META[deck.kind].colorVar} />
  <div class="tabs"><Tabs bind:value={deckEditorView.tab} {tabs} label="Deck editor sections" /></div>
  <div class="body scroll-y">
    {#if deckEditorView.tab === 'cardback'}
      <CardbackPanel target={{ entity: 'deck', id: deck.id }} />
    {:else if deckEditorView.tab === 'defaults'}
      <div class="inheritance">
        <p>Only this deck's cards use these overrides. Individual card overrides still take precedence.</p>
        <Button size="sm" disabled={Object.keys(deck.style ?? {}).length === 0} onclick={() => workshop.clearStyle({ entity: 'deck', id: deck.id })}>Reset card defaults</Button>
      </div>
      <StylePanel target={{ entity: 'deck', id: deck.id }} {resolved} {originFor} {surfaces} />
    {:else}
      <Field label="Deck name"><TextInput bind:value={deck.name} /></Field>
      {#if layout}
        <Section title="Card layout">
          <div class="templates" role="group" aria-label="Card template">
            {#each ACTION_DECK_TEMPLATES as template (template.value)}
              <button type="button" class="template" aria-pressed={layout.template === template.value}
                onclick={() => updateLayout({ template: template.value })}>
                <span class="thumbnail {template.value}" class:sideways={layout.orientation === 'landscape' &&
                  isNonCombatTemplate(template.value)} aria-hidden="true">
                  <span class="thumbnail-art"></span>
                  <span class="thumbnail-ribbon"></span>
                  <span class="thumbnail-text"></span>
                  {#if template.value === 'two-part' || template.value === 'track'}
                    <span class="thumbnail-detail"></span>
                  {/if}
                </span>
                {template.label}
              </button>
            {/each}
          </div>
          <Field label="Orientation">
            <SegmentedControl label="Orientation" value={layout.orientation} segments={orientations}
              onchange={(orientation) => updateLayout({ orientation })} />
          </Field>
          <Field label="Card size">
            <SegmentedControl label="Card size" value={layout.size} segments={sizes}
              onchange={(size) => updateLayout({ size })} />
          </Field>
        </Section>
      {/if}
      <Field label="Private notes"><TextArea bind:value={deck.notes} rows={3} /></Field>
    {/if}
  </div>
{/if}

<style>
  .tabs { flex: none; padding-inline: var(--workspace-inline-padding, var(--space-7)); }
  .body { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: var(--space-5); padding: var(--space-5) var(--workspace-inline-padding, var(--space-7)) var(--space-9); }
  .inheritance { display: flex; flex-direction: column; align-items: flex-start; gap: var(--space-3); }
  .inheritance p { margin: 0; color: var(--text-secondary); font-size: var(--text-sm); }
  .templates { display: grid; grid-template-columns: repeat(auto-fit, minmax(112px, 1fr)); gap: var(--space-2); }
  .template {
    display: grid; justify-items: center; align-content: start; gap: var(--space-2);
    padding: var(--space-3); border: 1px solid var(--border-default); border-radius: var(--radius-md);
    background: var(--surface-inset); color: var(--text-secondary); font-size: var(--text-xs);
    text-align: center; cursor: pointer;
  }
  .template[aria-pressed="true"] { border-color: var(--accent); color: var(--text-primary); background: var(--accent-soft); }
  .template:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .thumbnail {
    position: relative; display: block; width: 49px; height: 66px; overflow: hidden;
    border: 3px solid var(--text-secondary); border-radius: var(--radius-sm);
    background: var(--text-secondary); color: var(--surface-inset);
  }
  .thumbnail-art { position: absolute; inset: 0 0 40%; background: currentColor; }
  .thumbnail-ribbon { position: absolute; inset: 0 auto 28% 3px; width: 7px; background: var(--text-secondary); }
  .hero .thumbnail-ribbon { bottom: 47%; clip-path: polygon(0 0,100% 0,100% 85%,50% 100%,0 85%); width: 10px; }
  .thumbnail-text { position: absolute; inset: 68% 19% auto 19%; height: 2px; background: currentColor; box-shadow: 0 5px currentColor, 0 10px currentColor; }
  .illustrated { width: 67px; height: 49px; align-self: center; margin-block: 8.5px; }
  .illustrated .thumbnail-art { inset: 0 66% 0 0; }
  .illustrated .thumbnail-ribbon { display: none; }
  .illustrated .thumbnail-text { inset: 24% 13% auto 47%; }
  .sideways { width: 67px; height: 49px; margin-block: 8.5px; }
  :is(.text-only, .two-part, .track) .thumbnail-art,
  :is(.text-only, .full-art, .two-part, .track) .thumbnail-ribbon { display: none; }
  .text-only .thumbnail-text { inset: 20% 14% auto; box-shadow: 0 7px currentColor, 0 12px currentColor, 0 17px currentColor; }
  .full-art .thumbnail-art { inset: 0; }
  .full-art .thumbnail-text {
    inset: auto 8% 7%; height: 16%; background: var(--text-secondary); box-shadow: none;
  }
  .full-art .thumbnail-text::after {
    content: ''; position: absolute; inset: 30% 16% auto; height: 2px; background: currentColor;
  }
  .two-part .thumbnail-text { inset: 21% 15% auto; }
  .two-part .thumbnail-detail {
    position: absolute; inset: 59% 15% auto; height: 2px; background: currentColor;
    box-shadow: 0 5px currentColor, 0 10px currentColor;
  }
  .two-part.sideways .thumbnail-text { inset: 32% 56% auto 12%; }
  .two-part.sideways .thumbnail-detail { inset: 32% 12% auto 56%; }
  .track .thumbnail-text { inset: 18% 16% auto; box-shadow: none; }
  .track .thumbnail-detail {
    position: absolute; inset: 32% 15% 15%;
    background: repeating-linear-gradient(to right, transparent 0 calc(33.333% - 1px), var(--text-secondary) 0 33.333%),
      repeating-linear-gradient(to bottom, currentColor 0 calc(33.333% - 1px), var(--text-secondary) 0 33.333%);
  }
</style>
