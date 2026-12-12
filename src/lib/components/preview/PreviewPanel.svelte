<script lang="ts">
  /**
   * The live card. This panel is the point of the app, so it carries as little
   * chrome as it can get away with: a bleed toggle, the cut line, and zoom.
   */
  import { tick } from 'svelte';
  import { cardLabel, createCard } from '$lib/cards/factory';
  import { resolveCardTheme } from '$lib/cards/theme';
  import { CARD_TYPE_META } from '$lib/cards/types';
  import { characterLabel, createCharacter, primaryCardName } from '$lib/characters/factory';
  import { CHARACTER_BAND_NAMES, type HeroCharacterCard } from '$lib/characters/types';
  import { auth } from '$lib/cloud/auth.svelte';
  import { assetPrefix } from '$lib/cloud/sets';
  import { asId } from '$lib/core/id';
  import { deckLabel } from '$lib/decks/factory';
  import type { DeckId } from '$lib/decks/types';
  import { formatForCard, renderCardImage, renderPlateImage, saveExport, slugify } from '$lib/export';
  import { cardTemplateHasArtwork, isNonCombatTemplate } from '$lib/cards/presentation';
  import { CardRenderer } from '$lib/renderer';
  import type { CardFormat } from '$lib/renderer/geometry';
  import { BLEED_MM, CARD_FORMATS, trimBox } from '$lib/renderer/geometry';
  import { artworkAdjustmentView } from '$lib/state/artwork-adjustment-view.svelte';
  import { cardArtworkLayerView } from '$lib/state/card-artwork-layer-view.svelte';
  import { cardEditorView } from '$lib/state/card-editor-view.svelte';
  import { characterEditorView } from '$lib/state/character-editor-view.svelte';
  import { actionLayoutForCard, findDeck, initiativeSubjectForCard } from '$lib/sets/queries';
  import { workshop } from '$lib/state/workshop.svelte';
  import { Button, EmptyState, Icon } from '$lib/ui';
  import ArtworkTransformOverlay from './ArtworkTransformOverlay.svelte';
  import CardRevisionHistory from './CardRevisionHistory.svelte';
  import PreviewFieldOverlay from './PreviewFieldOverlay.svelte';
  import DeckPreviewPanel from './DeckPreviewPanel.svelte';

  let { visible }: { visible: boolean } = $props();

  let showBleed = $state(false);
  let showGuides = $state(false);
  /** Preview width as a fraction of the panel's available width. */
  let zoom = $state(1);

  /**
   * A selected character previews its deck back — that is what the character
   * workspace is for. A selected card previews the card.
   */
  const cardback = $derived(workshop.selectedCharacter);
  const card = $derived(cardback ? null : workshop.previewCard);
  const selectedCopy = $derived(workshop.selection.target === 'card' ? workshop.selection.copy ?? 0 : 1);
  const published = $derived(card ? cardEditorView.publishedRevision : null);
  const historyTarget = $derived({
    selection: workshop.selection,
    setId: workshop.adventure.id,
    accountId: auth.user?.id
  });

  /**
   * A hero's character card(s), shown above its deck back.
   *
   * Only a hero prints one — it is the sheet the figure is set up from, and
   * the one thing in the character workspace with no other preview: its stats,
   * its ability and its sidekick are all edited there and until now none of
   * them appeared anywhere until the card was exported.
   */
  const statCard = $derived(cardback?.role === 'hero' ? cardback : null);

  /**
   * Which one thing the character workspace's active tab is about, so this
   * panel shows exactly that rather than stacking the deck back and the
   * action-card-defaults sample together.
   *
   * Every role, not just a hero. This was hero-only while the tabs were, and
   * the `null` it returned for a villain meant *both* the deck back and the
   * defaults sample rendered at once — the stacking the tabs exist to stop.
   * `null` now means only "no character is selected", i.e. a card is.
   *
   * The `card` kind stays hero-only, since a character card is the one
   * printable thing a villain or minion does not have: any tab value that
   * would select one falls through to the deck back for them.
   */
  type CharacterSlot =
    | { kind: 'card'; entry: HeroCharacterCard | null }
    | { kind: 'cardback' }
    | { kind: 'defaults' };

  const characterSlot = $derived.by((): CharacterSlot | null => {
    if (!cardback) return null;
    const tab = characterEditorView.tab;
    if (tab === 'defaults') return { kind: 'defaults' };
    if (tab === 'cardback' || tab === 'identity') return { kind: 'cardback' };
    if (!statCard) return { kind: 'cardback' };
    if (tab.startsWith('card:')) {
      const id = tab.slice(5);
      return { kind: 'card', entry: statCard.additionalCards.find((entry) => entry.id === id) ?? null };
    }
    // 'primary', 'design', and anything unrecognised all mean the primary sheet.
    return { kind: 'card', entry: null };
  });

  const owner = $derived(workshop.previewCharacter);
  const theme = $derived(workshop.previewTheme);
  const initiativeSubject = $derived(
    card ? initiativeSubjectForCard(workshop.adventure, card) : null
  );
  const deck = $derived(card ? findDeck(workshop.adventure, card.deckId) : null);
  const actionLayout = $derived(card ? actionLayoutForCard(workshop.adventure, card) : undefined);
  const meta = $derived(card ? CARD_TYPE_META[card.type] : null);
  const selectedArtworkLayer = $derived.by(() => {
    if (
      card?.type !== 'action' || isNonCombatTemplate(actionLayout?.template) || selectedCopy > 0 ||
      cardArtworkLayerView.cardId !== card.id ||
      !cardArtworkLayerView.layerId
    ) {
      return null;
    }
    return (
      card.artworkLayers.find((layer) => layer.id === cardArtworkLayerView.layerId) ?? null
    );
  });
  const selectedArtworkTarget = $derived(
    card?.type === 'action' && selectedArtworkLayer
      ? {
          entity: 'cardArtworkLayer' as const,
          id: card.id,
          layerId: selectedArtworkLayer.id
        }
      : null
  );
  const selectedMainArtworkTarget = $derived(
    card?.type === 'action' && cardTemplateHasArtwork(actionLayout?.template) ? selectedCopy > 0
      ? { entity: 'cardCopy' as const, id: card.id, copy: selectedCopy }
      : { entity: 'card' as const, id: card.id } : null
  );
  const selectedMainArtwork = $derived(
    selectedMainArtworkTarget && artworkAdjustmentView.active(selectedMainArtworkTarget)
      ? card?.type === 'action'
        ? workshop.artworkFor(selectedMainArtworkTarget)
        : null
      : null
  );
  const characterCardDesign = $derived(
    statCard && characterSlot?.kind === 'card'
      ? (characterSlot.entry?.characterCard ?? statCard.characterCard)
      : null
  );
  const selectedCharacterArtwork = $derived.by(() => {
    if (!statCard || !characterCardDesign || characterSlot?.kind !== 'card') return null;
    for (const band of CHARACTER_BAND_NAMES) {
      const target = {
        entity: 'characterBand' as const,
        id: statCard.id,
        cardId: characterSlot.entry?.id,
        band
      };
      const artwork = characterCardDesign[band].artwork;
      if (artwork.source && artworkAdjustmentView.active(target)) {
        return { target, artwork, band };
      }
    }
    return null;
  });
  /**
   * A stand-in action card, so the figure's style controls have something to
   * act on. It is invented here and belongs to no deck: it is never saved,
   * counted or exported — the point is only to answer "what will my cards look
   * like" without making the author create a card to find out.
   */
  const sampleCard = $derived.by(() => {
    if (!cardback) return null;
    const sample = createCard('action', asId<DeckId>('sample'));
    sample.title = 'Card title';
    sample.ability.plain = 'Ability text appears here.';
    return sample;
  });

  /** The figure's layer of the cascade, which is what its controls edit. */
  const sampleTheme = $derived(
    cardback
      ? resolveCardTheme(workshop.adventure.style, cardback.style, null, 'action', cardback.role)
      : undefined
  );

  /**
   * The set's own layer of the cascade, previewed the same way a figure's
   * defaults are — invented here, never saved or exported. Shown exactly
   * when nothing is selected, which is exactly when `Workspace` falls
   * through to `SetEditor`: the two are the only things that put nothing on
   * screen, so `!cardback && !card` reliably means "looking at Set style."
   */
  const setSample = $derived.by(() => {
    if (cardback || card) return null;
    const sample = createCard('action', asId<DeckId>('sample'));
    sample.title = 'Card title';
    sample.ability.plain = 'Ability text appears here.';
    return sample;
  });
  const setSampleHero = createCharacter('hero');
  const setSampleTheme = $derived(
    resolveCardTheme(
      workshop.adventure.style,
      null,
      null,
      'action',
      workshop.adventure.kind === 'heroes' ? 'hero' : undefined
    )
  );

  /**
   * The template on screen. Every character's deck back includes bleed,
   * even when its source line art was supplied at trim size. `CardRenderer`
   * picks the same format so the toggle and the photographed crop agree.
   */
  const format = $derived.by((): CardFormat | null => {
    if (cardback) return cardback.role === 'hero' ? CARD_FORMATS.action : CARD_FORMATS.cardback;
    return card ? formatForCard(card, actionLayout) : null;
  });

  /**
   * Formats explicitly drawn without bleed must not offer a crop into their
   * finished artwork. All character deck backs now have a bleed canvas.
   */
  const hasBleed = $derived(format === null || (format.bleedMm ?? BLEED_MM) > 0);
  const bleeding = $derived(showBleed && hasBleed);

  /** The finished size the viewer is looking at, so the crop is verifiable. */
  const dimensions = $derived.by(() => {
    if (!format) return null;
    const box = bleeding ? format.bleed : trimBox(format);
    return {
      label: format.label,
      pixels: `${Math.round(box.width)} × ${Math.round(box.height)}`
    };
  });

  let stage = $state<HTMLDivElement | null>(null);
  let exporting = $state<string | null>(null);
  let exportError = $state<string | null>(null);

  const MIN_CARD_QUANTITY = 1;
  const MAX_CARD_QUANTITY = 20;

  function changeCardQuantity(delta: -1 | 1): void {
    if (!card) return;
    const next = Math.min(
      MAX_CARD_QUANTITY,
      Math.max(MIN_CARD_QUANTITY, Math.trunc(card.quantity) + delta)
    );
    if (next === card.quantity) return;
    workshop.requestCardQuantity(card.id, next);
  }

  /**
   * A regular card exports through `renderCardImage`, which already knows how
   * to derive its own format and filename. The character card is not a
   * `Card` — nothing in `set.cards` — so it takes the same underlying
   * `renderPlateImage` a regular card's export ultimately calls, with the
   * format and filename worked out here instead.
   */
  async function exportPng(bleed: boolean): Promise<void> {
    if (published || cardEditorView.previewEditAddress) return;
    const plate = stage?.querySelector<HTMLElement>('.plate');
    if (!plate) return;

    exporting = bleed ? 'bleed' : 'trim';
    exportError = null;
    try {
      if (card) {
        const copy = selectedCopy;
        const result = await renderCardImage(plate, card, { bleed }, format ?? undefined);
        if (copy > 0) result.filename = result.filename.replace(/\.png$/i, `-copy-${copy}.png`);
        saveExport(result);
      } else if (statCard && format) {
        const label =
          (characterSlot?.kind === 'card' ? characterSlot.entry?.name.trim() : '') ||
          primaryCardName(statCard) ||
          characterLabel(statCard);
        const blob = await renderPlateImage(plate, format, { bleed });
        saveExport({
          filename: `${slugify(label, 'character-card')}${bleed ? '-bleed' : ''}.png`,
          mimeType: 'image/png',
          blob
        });
      }
    } catch (cause) {
      exportError = cause instanceof Error ? cause.message : 'Export failed.';
    } finally {
      exporting = null;
    }
  }

  async function fitPreview(): Promise<void> {
    zoom = 1;
    await tick();
    stage?.scrollTo({ left: 0, top: 0 });
  }
</script>

{#snippet exportButtons()}
  <div class="exports">
    <Button
      size="sm"
      disabled={exporting !== null || cardEditorView.previewEditAddress !== null}
      title={cardEditorView.previewEditAddress ? 'Commit or cancel the preview edit first' : undefined}
      onclick={() => exportPng(false)}
    >
      <Icon name="download" size={13} />
      {exporting === 'trim' ? 'Rendering…' : 'Export PNG'}
    </Button>
    <Button
      size="sm"
      variant="secondary"
      disabled={exporting !== null || cardEditorView.previewEditAddress !== null}
      title={cardEditorView.previewEditAddress ? 'Commit or cancel the preview edit first' : undefined}
      onclick={() => exportPng(true)}
    >
      <Icon name="download" size={13} />
      {exporting === 'bleed' ? 'Rendering…' : 'PNG — bleed'}
    </Button>
  </div>

  {#if exportError}<p class="export-error">{exportError}</p>{/if}
{/snippet}

{#if workshop.selectedDeck}
  <DeckPreviewPanel />
{:else}
<div class="panel">
  <div class="head">
    <span class="eyebrow">Preview</span>

    {#if !published}
      <div class="tools">
        <Button
          size="sm"
          title={hasBleed ? undefined : 'This template is drawn at trim size — it has no bleed'}
          aria-pressed={bleeding}
          disabled={!hasBleed}
          onclick={() => (showBleed = !showBleed)}
        >
          {bleeding ? 'Hide bleed' : 'Show bleed'}
        </Button>
        <Button
          size="sm"
          aria-pressed={showGuides}
          disabled={!bleeding}
          onclick={() => (showGuides = !showGuides)}
        >
          {showGuides ? 'Hide cut line' : 'Show cut line'}
        </Button>
      </div>
    {/if}
  </div>

  {#if visible && card}
    {#key historyTarget}
      <CardRevisionHistory setId={historyTarget.setId} cardId={card.id} copy={Math.max(1, selectedCopy)}
        disabled={cardEditorView.previewEditAddress !== null || exporting !== null} />
    {/key}
  {/if}

  <div class="stage scroll-y" bind:this={stage}>
    {#if statCard && characterSlot?.kind === 'card'}
      <!--
        Exactly one sheet at a time, matching whichever tab the character
        workspace has open — labelled with its name only once there is more
        than one identity to tell apart, the same as before this showed every
        identity stacked together.
      -->
      <span class="face-label">
        Character card{statCard.additionalCards.length > 0
          ? ` — ${characterSlot.entry?.name.trim() || primaryCardName(statCard) || 'Untitled'}`
          : ''}
      </span>
      <div class="card-slot" style:width="{zoom * 100}%" style:--zoom={zoom}>
        <div class="card-canvas">
          <CardRenderer
            card={null}
            {statCard}
            statCardEntry={characterSlot.entry}
            options={{ showBleed: bleeding, showGuides: showGuides && bleeding }}
            customSymbols={workshop.adventure.customSymbols}
          />
          {#if selectedCharacterArtwork}
            <ArtworkTransformOverlay
              target={selectedCharacterArtwork.target}
              artwork={selectedCharacterArtwork.artwork}
              windowSelector={`[data-artwork-surface="character-${selectedCharacterArtwork.band}"]`}
              useCrop={false}
              allowStretch
            />
          {/if}
        </div>
      </div>
    {/if}

    <!--
      `card` is the card-selected case: no character, so this renders the
      selected card rather than anybody's deck back. Gated on `card` itself
      rather than `!cardback`, which was also true with nothing selected at
      all — `CardRenderer` draws a visible "No card selected" blank plate for
      `card: null`, and that used to render underneath the set-level sample
      below rather than giving way to it.
    -->
    {#if card && published}
      <div class="card-slot" style:width="{zoom * 100}%" style:--zoom={zoom}>
        <img class="published-preview" src={`${assetPrefix()}${published.frontPath}`}
          alt={`${cardLabel(card)}, published revision ${published.revision}`} />
      </div>
      {#if published.backPath}
        <span class="face-label">Reverse</span>
        <div class="card-slot" style:width="{zoom * 100}%" style:--zoom={zoom}>
          <img class="published-preview" src={`${assetPrefix()}${published.backPath}`}
            alt={`${cardLabel(card)}, reverse of published revision ${published.revision}`} />
        </div>
      {/if}
    {:else if card || characterSlot?.kind === 'cardback'}
      {#if statCard}<span class="face-label">Deck back</span>{/if}
      {#if card?.type === 'action' && (selectedCopy > 0 || card.copyVisuals.length)}
        <span class="face-label">{selectedCopy > 0 ? `Copy ${selectedCopy} of ${card.quantity}` : 'Shared card design'}</span>
      {/if}
      <div class="card-slot" style:width="{zoom * 100}%" style:--zoom={zoom}>
        <div class="card-canvas">
          <CardRenderer
            {card}
            copy={selectedCopy}
            {actionLayout}
            {cardback}
            character={owner}
            {theme}
            {initiativeSubject}
            options={{ showBleed: bleeding, showGuides: showGuides && bleeding }}
            customSymbols={workshop.adventure.customSymbols}
          />
          {#if card?.type === 'action' && !isNonCombatTemplate(actionLayout?.template)}
            <PreviewFieldOverlay
              cardId={card.id}
              {zoom}
              showBleed={bleeding}
              {showGuides}
              disabled={Boolean(
                selectedCopy > 0 || selectedMainArtwork ||
                  (selectedArtworkTarget && artworkAdjustmentView.active(selectedArtworkTarget))
              )}
            />
          {/if}
          {#if card?.type === 'action' && selectedMainArtwork && selectedMainArtworkTarget}
            <ArtworkTransformOverlay
              target={selectedMainArtworkTarget}
              artwork={selectedMainArtwork}
              windowSelector='[data-artwork-surface="action-main"]'
              useCrop={false}
              allowStretch
            />
          {/if}
          <!-- Selecting a border-break layer is already the deliberate edit action. A second
               adjustment mode hid these handles until the author repeated that choice. -->
          {#if card?.type === 'action' && selectedArtworkLayer?.artwork.source && selectedArtworkTarget && artworkAdjustmentView.active(selectedArtworkTarget)}
            <ArtworkTransformOverlay
              target={selectedArtworkTarget}
              artwork={selectedArtworkLayer.artwork}
              windowSelector=".plate"
              fit="contain"
              useCrop={false}
              allowStretch
            />
          {/if}
        </div>
      </div>
    {/if}

    {#if card?.type === 'event' && !published}
      <!--
        An event card is designed on both sides, so both are on screen. The
        reverse is part of the card rather than a shared deck back, which is
        why it sits in the same stack rather than in a panel of its own.
      -->
      <span class="face-label">Reverse</span>
      <div class="card-slot" style:width="{zoom * 100}%" style:--zoom={zoom}>
        <CardRenderer
          {card}
          character={owner}
          {theme}
          side="back"
          {initiativeSubject}
          options={{ showBleed: bleeding, showGuides: showGuides && bleeding }}
          customSymbols={workshop.adventure.customSymbols}
        />
      </div>
    {/if}

    {#if cardback && sampleCard && characterSlot?.kind === 'defaults'}
      <!--
        The figure's card style, shown on a card. Labelled as a sample so it is
        never mistaken for one of the set's own — it is not in the document and
        no export will ever contain it.
      -->
      <div class="sample">
        <span class="sample-label">Action card defaults</span>
        <div class="card-slot" style:width="{zoom * 100}%" style:--zoom={zoom}>
          <CardRenderer
            card={sampleCard}
            character={cardback}
            theme={sampleTheme}
            options={{ showBleed: bleeding, showGuides: showGuides && bleeding }}
            customSymbols={workshop.adventure.customSymbols}
          />
        </div>
        <span class="sample-note">A preview of this figure’s defaults. Not part of the set.</span>
      </div>
    {/if}

    {#if setSample}
      <!-- Same idea one level up: the set's own defaults, previewed on a
           card that belongs to no deck and is never saved. -->
      <div class="sample">
        <span class="sample-label">{workshop.adventure.kind === 'heroes' ? 'Hero action card' : 'Set style'} defaults</span>
        <div class="card-slot" style:width="{zoom * 100}%" style:--zoom={zoom}>
          <CardRenderer
            card={setSample}
            character={workshop.adventure.kind === 'heroes' ? setSampleHero : null}
            theme={setSampleTheme}
            options={{ showBleed: bleeding, showGuides: showGuides && bleeding }}
            customSymbols={workshop.adventure.customSymbols}
          />
        </div>
        <span class="sample-note">A preview of the set’s own defaults. Not part of the set.</span>
      </div>
    {/if}

    {#if card && meta && !published}
      <div class="facts">
        <span class="fact type" style:--type-color="var({meta.colorVar})">{meta.label}</span>
        <span class="fact">{deck ? deckLabel(deck) : 'No deck'}</span>
        {#if owner}<span class="fact">{characterLabel(owner)}</span>{/if}
        <div class="quantity-control" role="group" aria-label="Copies in deck">
          <span class="fact numeric quantity-value" aria-live="polite">×{card.quantity}</span>
          <span class="quantity-stepper">
            <button
              type="button"
              class="quantity-step"
              aria-label="Increase copies in deck"
              title="Increase copies in deck"
              disabled={card.quantity >= MAX_CARD_QUANTITY}
              onclick={() => changeCardQuantity(1)}
            ><span aria-hidden="true">▲</span></button>
            <button
              type="button"
              class="quantity-step"
              aria-label="Decrease copies in deck"
              title="Decrease copies in deck"
              disabled={card.quantity <= MIN_CARD_QUANTITY}
              onclick={() => changeCardQuantity(-1)}
            ><span aria-hidden="true">▼</span></button>
          </span>
        </div>
      </div>

      {#if dimensions}
        <div class="size">
          <span>{dimensions.label}</span>
          <span class="numeric">{dimensions.pixels} px</span>
        </div>
      {/if}

      {@render exportButtons()}
    {:else if statCard && characterSlot?.kind === 'card'}
      <div class="facts">
        <span class="fact type" style:--type-color="var(--role-{statCard.role})">Character card</span>
        <span class="fact">
          {characterSlot.entry?.name.trim() || primaryCardName(statCard) || characterLabel(statCard)}
        </span>
      </div>

      {#if dimensions}
        <div class="size">
          <span>{dimensions.label}</span>
          <span class="numeric">{dimensions.pixels} px</span>
        </div>
      {/if}

      {@render exportButtons()}
    {:else if cardback}
      <div class="facts">
        <span class="fact type" style:--type-color="var(--role-{cardback.role})">Deck back</span>
        <span class="fact">{characterLabel(cardback)}</span>
      </div>

      {#if dimensions}
        <div class="size">
          <span>{dimensions.label}</span>
          <span class="numeric">{dimensions.pixels} px</span>
        </div>
      {/if}
    {:else if setSample}
      <!--
        No dimensions or export here — the sample has no fixed format of its
        own (it never resolves `format`, which needs a real `card` or
        `cardback`) and, like the figure-defaults sample above it, is not a
        thing to export at all.
      -->
      <div class="facts">
        <span class="fact type" style:--type-color="var(--accent-press)">Set style</span>
        <span class="fact">{workshop.adventure.kind === 'heroes'
            ? 'Previewed on a hero action card'
            : 'Defaults for every card in the set'}</span>
      </div>
    {:else if !published}
      <EmptyState
        icon="card"
        title="Nothing to preview"
        description="Pick a card in the sidebar, or add one to a deck."
        compact
      />
    {/if}
  </div>

  <div class="zoom">
    <Icon name="search" size={12} />
    <input
      class="zoom-range"
      type="range"
      min="0.5"
      max="2"
      step="0.01"
      value={zoom}
      aria-label="Preview size"
      oninput={(event) => (zoom = event.currentTarget.valueAsNumber)}
    />
    <button
      type="button"
      class="zoom-value numeric"
      class:fit={Math.abs(zoom - 1) < 0.001}
      aria-label="Fit preview to pane"
      title="Fit preview to pane"
      onclick={() => void fitPreview()}
    >{Math.round(zoom * 100)}%</button>
  </div>
</div>

{/if}

<style>
  .panel {
    display: flex;
    flex-direction: column;
    min-height: 0;
    height: 100%;
  }

  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-4);
    border-bottom: 1px solid var(--border-subtle);
  }

  .tools {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .stage {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    align-items: safe center;
    gap: var(--space-5);
    padding: var(--space-6) var(--space-5);
    overflow-x: auto;
    overscroll-behavior-inline: contain;
  }

  .card-slot {
    flex: none;
    max-width: calc(372px * var(--zoom));
    transition: width var(--duration-fast) var(--ease-out);
  }

  .published-preview {
    display: block;
    width: 100%;
    height: auto;
  }

  /*
   * Direct-manipulation chrome is a sibling of the renderer's `.frame`, not a
   * child of its `.plate`. The export photographs only `.plate`, so selection
   * boxes and transform handles can never leak into a saved card.
   */
  .card-canvas {
    position: relative;
    width: 100%;
  }

  /* Set apart from the deck back above it, which *is* part of the set. */
  .sample {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    width: 100%;
    padding-top: var(--space-5);
    border-top: 1px dashed var(--border-subtle);
  }

  /* The divider separates this from a deck back rendered above it — with
     nothing above (the set-level sample, on its own), it has nothing to
     divide from. */
  .sample:first-child {
    border-top: none;
    padding-top: 0;
  }

  .face-label,
  .sample-label {
    font-size: var(--text-2xs);
    font-weight: var(--weight-semibold);
    letter-spacing: var(--tracking-caps);
    text-transform: uppercase;
    color: var(--text-tertiary);
  }

  .sample-note {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    text-align: center;
    max-width: 30ch;
    text-wrap: pretty;
  }

  .facts {
    display: flex;
    align-items: center;
    justify-content: center;
    flex-wrap: wrap;
    gap: var(--space-3);
  }

  .fact {
    font-size: var(--text-xs);
    color: var(--text-muted);
  }

  .quantity-control,
  .quantity-stepper {
    display: inline-flex;
    align-items: center;
  }

  .quantity-control {
    gap: var(--space-1);
  }

  .quantity-value {
    min-width: 2.25ch;
    text-align: right;
  }

  .quantity-stepper {
    flex-direction: column;
    overflow: hidden;
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-xs);
    background: var(--surface-raised);
  }

  .quantity-step {
    display: grid;
    place-items: center;
    width: 22px;
    height: 15px;
    color: var(--text-muted);
    font-size: 7px;
    line-height: 1;
  }

  .quantity-step + .quantity-step {
    border-top: 1px solid var(--border-subtle);
  }

  .quantity-step:hover,
  .quantity-step:focus-visible {
    background: var(--surface-hover);
    color: var(--text-primary);
    outline: none;
  }

  .quantity-step:focus-visible {
    box-shadow: inset 0 0 0 1px var(--accent);
  }

  .quantity-step:disabled {
    opacity: 0.35;
    cursor: default;
  }

  .size {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    font-size: var(--text-2xs);
    color: var(--text-muted);
    opacity: 0.75;
  }

  .exports {
    display: flex;
    gap: var(--space-2);
  }

  .export-error {
    font-size: var(--text-xs);
    color: var(--danger);
    text-align: center;
    max-width: 32ch;
  }

  .type {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    color: var(--text-tertiary);
  }

  .type::before {
    content: '';
    width: 6px;
    height: 6px;
    border-radius: var(--radius-full);
    background: var(--type-color);
  }

  @media (hover: none), (any-pointer: coarse) {
    .quantity-step {
      width: var(--touch-target);
      height: calc(var(--touch-target) / 2);
      font-size: 9px;
    }
  }

  @media (forced-colors: active) {
    .quantity-step:focus-visible {
      outline: 2px solid currentColor;
      outline-offset: -2px;
    }
  }

  .zoom {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-4);
    border-top: 1px solid var(--border-subtle);
    color: var(--text-muted);
  }

  .zoom-range {
    flex: 1 1 auto;
    -webkit-appearance: none;
    appearance: none;
    height: 14px;
    background: transparent;
    cursor: pointer;
  }

  .zoom-range::-webkit-slider-runnable-track {
    height: 2px;
    border-radius: var(--radius-full);
    background: var(--grey-750);
  }

  .zoom-range::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 10px;
    height: 10px;
    margin-top: -4px;
    border-radius: 50%;
    background: var(--grey-300);
  }

  .zoom-value {
    font-size: var(--text-2xs);
    min-width: 4ch;
    min-height: 22px;
    padding-inline: var(--space-1);
    border-radius: var(--radius-xs);
    text-align: right;
  }

  .zoom-value:hover,
  .zoom-value:focus-visible {
    background: var(--surface-hover);
    color: var(--text-secondary);
  }

  .zoom-value.fit {
    color: var(--text-secondary);
  }

  @media (max-width: 760px) {
    .stage {
      /* Keep the full coarse-pointer handles inside the scrollport. The
         rotation target sits 24px above the artwork, so it needs more room
         than the edge and corner targets. */
      padding: var(--space-9) var(--space-6) var(--space-6);
    }

    /* At 100% the selected card consumes the available phone width. Zooming
       multiplies that fitted width, after which the stage owns both axes. */
    .card-slot {
      max-width: calc((100dvw - 2 * var(--space-6)) * var(--zoom));
    }
  }

  @media (hover: none), (any-pointer: coarse) {
    .head {
      min-height: calc(var(--touch-target) + 2 * var(--space-1));
      padding-block: var(--space-1);
    }

    .zoom {
      min-height: calc(var(--touch-target) + 2 * var(--space-1));
    }

    .zoom-range {
      height: var(--touch-target);
    }

    .zoom-range::-webkit-slider-thumb {
      width: 16px;
      height: 16px;
      margin-top: -7px;
    }

    .zoom-range::-moz-range-thumb {
      width: 16px;
      height: 16px;
    }

    .zoom-value {
      min-width: var(--touch-target);
      min-height: var(--touch-target);
    }
  }
</style>
