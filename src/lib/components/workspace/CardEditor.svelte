<script lang="ts">
  /**
   * The card editor panel.
   *
   * Content is what you edit on every card,
   * Design is what you touch once and then leave alone. Splitting them keeps
   * the common path short and stops the colour controls from burying the
   * ability text. Action cards also expose Copies for visual-only overrides.
   *
   * The header is the card's identity and its two destructive-ish actions,
   * nothing else — the preview panel is where the eye should go.
   */
  import { tick } from 'svelte';
  import { cardLabel } from '$lib/cards/factory';
  import { actionArtworkAspect, cardTemplateHasArtwork, formatForCard, isNonCombatTemplate, resolveActionLayout } from '$lib/cards/presentation';
  import { cardEditTargetForAddress } from '$lib/cards/edit-targets';
  import type { CardTheme } from '$lib/cards/style';
  import type { StyleOrigin } from '$lib/cards/theme';
  import {
    ACTION_SURFACES,
    EVENT_SURFACES,
    NON_COMBAT_SURFACES,
    PROSE_SURFACES,
    STYLE_ORIGIN_LABELS
  } from '$lib/cards/theme';
  import {
    DISPLAY_FONT_NAMES,
    DISPLAY_FONTS,
    displayFontStack,
    displayFontWeight
  } from '$lib/renderer/fonts';
  import type { Card, CardId } from '$lib/cards/types';
  import { CARD_TYPE_META } from '$lib/cards/types';
  import { hasArtwork } from '$lib/core/artwork';
  import { actionLayoutForCard, characterForCard, resolveStyleForCard, styleOriginForCard } from '$lib/sets/queries';
  import { cardEditorView } from '$lib/state/card-editor-view.svelte';
  import type { CardContentTab } from '$lib/state/card-editor-view.svelte';
  import { workshop } from '$lib/state/workshop.svelte';
  import { Button, ConfirmAction, Field, FillEditor, Icon, Section, Select, Tabs } from '$lib/ui';
  import ActionCardContent from './ActionCardContent.svelte';
  import CardCopiesPanel from './CardCopiesPanel.svelte';
  import ArtworkLayersPanel from './ArtworkLayersPanel.svelte';
  import ArtworkPanel from './ArtworkPanel.svelte';
  import InitiativeBandsPanel from './InitiativeBandsPanel.svelte';
  import InitiativeCardContent from './InitiativeCardContent.svelte';
  import ReplacementPanel from './ReplacementPanel.svelte';
  import RulesCardContent from './RulesCardContent.svelte';
  import StylePanel from './StylePanel.svelte';

  type Tab = CardContentTab | 'copies';

  const SURFACES: Partial<Record<Card['type'], readonly (keyof CardTheme)[]>> = {
    action: ACTION_SURFACES,
    rules: PROSE_SURFACES,
    event: EVENT_SURFACES
  };

  const fontOptions = DISPLAY_FONT_NAMES.map((name) => ({
    value: name,
    label: DISPLAY_FONTS[name].label
  }));

  /** Read from the store rather than taken as a prop — see Workspace.svelte. */
  const card = $derived(workshop.selectedCard);

  const actionLayout = $derived(card?.type === 'action' ? resolveActionLayout(
    actionLayoutForCard(workshop.adventure, card), characterForCard(workshop.adventure, card)?.role
  ) : undefined);
  const nonCombat = $derived(isNonCombatTemplate(actionLayout?.template));
  const supportsCopies = $derived(card?.type === 'action' && cardTemplateHasArtwork(actionLayout?.template));
  const format = $derived(card ? formatForCard(card, actionLayout) : null);
  const landscape = $derived(format !== null && format.mm.width > format.mm.height);
  const surfaces = $derived(card ? (nonCombat ? NON_COMBAT_SURFACES : SURFACES[card.type]) : undefined);
  const artworkAspect = $derived(actionLayout ? actionArtworkAspect(actionLayout) : undefined);

  let body = $state<HTMLDivElement | null>(null);
  let handledTargetRevision = 0;
  let borderBreaksVisible = $state(false);
  let borderBreaksCardId = $state<CardId | null>(null);

  const selectedCopy = $derived(workshop.selection.target === 'card' ? workshop.selection.copy ?? 0 : 0);
  const tab = $derived<Tab>(supportsCopies && selectedCopy > 0 ? 'copies' : cardEditorView.tab);

  function changeTab(next: Tab): void {
    if (!card) return;
    workshop.selectCard(card.id, next === 'copies' ? selectedCopy || 1 : 0);
    if (next !== 'copies') cardEditorView.tab = next;
  }

  $effect(() => {
    const nextId = card?.id ?? null;
    if (nextId === borderBreaksCardId) return;
    borderBreaksCardId = nextId;
    borderBreaksVisible = false;
  });

  /* Every preview request resolves through the same typed marker on the existing control. */
  $effect(() => {
    const request = cardEditorView.request;
    if (!request || request.revision === handledTargetRevision) return;
    if (request.address.cardId !== card?.id) return;
    handledTargetRevision = request.revision;

    if (selectedCopy > 0 && card) workshop.selectCard(card.id);
    cardEditorView.tab = 'content';
    void tick().then(async () => {
      await tick();
      if (workshop.selectedCard?.id !== request.address.cardId) return;
      if (cardEditorView.request?.revision !== request.revision) return;
      const marker = cardEditTargetForAddress(request.address);
      const target = body?.querySelector<HTMLElement>(
        `[data-card-editor-target="${marker}"]`
      );
      target?.scrollIntoView({ block: 'center', inline: 'nearest' });
      target?.focus({ preventScroll: true });
    });
  });

  /**
   * Whether the composed design is reachable at all.
   *
   * An event card has two sides and only both being replaced hides the design
   * controls — replacing one still leaves the other to compose.
   */
  const replacedEntirely = $derived.by(() => {
    if (!card) return false;
    const front = card.useReplacement && hasArtwork(card.replacement);
    if (!front) return false;
    if (card.type !== 'event') return true;
    return card.useBackReplacement && hasArtwork(card.backReplacement);
  });

  const meta = $derived(card ? CARD_TYPE_META[card.type] : null);
  const resolvedTheme: CardTheme | null = $derived(
    card ? resolveStyleForCard(workshop.adventure, card) : null
  );

  /** Overrides on this card, shown as a badge so Design is never a mystery. */
  const overrideCount = $derived(card ? Object.keys(card.style).length : 0);

  const tabs = $derived([
    { value: 'content' as const, label: 'Content' },
    { value: 'design' as const, label: 'Design', badge: overrideCount },
    ...(supportsCopies ? [{ value: 'copies' as const, label: 'Copies' }] : [])
  ]);

  function originFor(key: keyof CardTheme): string {
    if (!card) return '';
    const origin: StyleOrigin = styleOriginForCard(workshop.adventure, card, key);
    return STYLE_ORIGIN_LABELS[origin];
  }

  function frontReplacementPicker(cardId: CardId): (source: string, label: string) => void {
    return (source, label) => {
      workshop.editCard(cardId, (next) => {
        next.replacement.source = source;
        next.replacement.label = label;
        next.useReplacement = true;
      });
    };
  }

  function backReplacementPicker(cardId: CardId): (source: string, label: string) => void {
    return (source, label) => {
      workshop.editCard(cardId, (next) => {
        if (next.type !== 'event') return;
        next.backReplacement.source = source;
        next.backReplacement.label = label;
        next.useBackReplacement = true;
      });
    };
  }
</script>

{#if card && meta && resolvedTheme}
  <header class="head">
    <div class="identity">
      <span class="eyebrow" style:color="var({meta.colorVar})">{meta.label}</span>
      <h1 class="title">{cardLabel(card)}</h1>
    </div>

    <div class="actions">
      <Button
        size="sm"
        variant="ghost"
        iconOnly
        aria-label="Duplicate card"
        title="Duplicate"
        onclick={() => workshop.duplicateCard(card.id)}
      >
        <Icon name="copy" size={14} />
      </Button>
      <ConfirmAction
        size="sm"
        variant="ghost"
        armedVariant="danger"
        iconOnly
        label="Delete card"
        onconfirm={() => workshop.removeCard(card.id)}
      >
        <Icon name="trash" size={14} />
      </ConfirmAction>
    </div>
  </header>

  <div class="tabs">
    <Tabs bind:value={() => tab, changeTab} {tabs} label="Card editor sections" />
  </div>

  <div class="body scroll-y" bind:this={body}>
    {#if tab === 'copies'}
      <CardCopiesPanel />
    {:else if tab === 'content'}
      {#if card.type === 'action'}
        <ActionCardContent {card} />
      {:else if card.type === 'initiative'}
        <InitiativeCardContent {card} />
      {:else}
        <RulesCardContent {card} />
      {/if}
    {:else}
      <!--
        Design reads in the order you work: the picture, then what colour the
        card is, then the finish laid over it. One block each, so a long run of
        controls does not read as one undifferentiated column.

        The replacement comes first because it is the question that decides
        whether any of the rest applies — and everything below it hides while it
        is on, for the same reason.
      -->
      <ReplacementPanel
        artwork={card.replacement}
        enabled={card.useReplacement}
        operationKey={`card:${card.id}:replacement:front`}
        hint="A finished card, used instead of composing one."
        replaces="Replaces the whole face, template and all."
        {landscape}
        onpick={frontReplacementPicker(card.id)}
        ontoggle={(useReplacement) =>
          workshop.editCard(card.id, (next) => (next.useReplacement = useReplacement))}
        onclear={() =>
          workshop.editCard(card.id, (next) => {
            next.replacement.source = null;
            next.replacement.label = '';
            next.useReplacement = false;
          })}
      />

      <!-- The reverse is a second designed side, so it gets its own. -->
      {#if card.type === 'event'}
        <ReplacementPanel
          artwork={card.backReplacement}
          enabled={card.useBackReplacement}
          operationKey={`card:${card.id}:replacement:back`}
          title="Replacement image — reverse"
          hint="A finished back for this event card."
          replaces="Replaces the whole reverse, template and all."
          landscape
          onpick={backReplacementPicker(card.id)}
          ontoggle={(use) =>
            workshop.editCard(card.id, (next) => {
              if (next.type === 'event') next.useBackReplacement = use;
            })}
          onclear={() =>
            workshop.editCard(card.id, (next) => {
              if (next.type !== 'event') return;
              next.backReplacement.source = null;
              next.backReplacement.label = '';
              next.useBackReplacement = false;
            })}
        />
      {/if}

      {#if replacedEntirely}
        <p class="replaced-note">
          This card prints as the image above. Turn the replacement off to get its
          composition back — nothing here has been discarded.
        </p>
      {:else if card.type === 'initiative'}
        <!--
          Initiative cards have no single art window; each band has its own,
          and the border is the only surface outside them — so it sits here
          rather than alone in a Colours block of one.
        -->
        <Section title="Artwork & text" description="Each band carries its own art and ink.">
          <FillEditor
            label="Frame & border"
            value={resolvedTheme.frame}
            origin={originFor('frame')}
            overridden={card.style.frame !== undefined}
            onchange={(fill) => workshop.setStyle({ entity: 'card', id: card.id }, 'frame', fill)}
            onreset={() =>
              workshop.setStyle({ entity: 'card', id: card.id }, 'frame', undefined)}
          />
          <InitiativeBandsPanel {card} />
        </Section>

        <!-- No pattern: the template has no panel for one to sit on. -->
        <Section title="Finish" description="Laid across the printed card.">
          <StylePanel
            target={{ entity: 'card', id: card.id }}
            resolved={resolvedTheme}
            {originFor}
            show={['texture']}
          />
        </Section>
      {:else}
        {#if card.type === 'action' && supportsCopies}
          <Section title="Artwork" description={actionLayout?.template === 'full-art' ? 'Covers the card face.' : 'Shown in the card’s art window.'}>
            <ArtworkPanel
              target={{ entity: 'card', id: card.id }}
              styleTarget={{ entity: 'card', id: card.id }}
              resolved={resolvedTheme}
              bedOrigin={originFor('artBackground')}
              aspect={artworkAspect}
            />
          </Section>
          {#if !nonCombat}
          <Section
            title="Border breaks"
            description="Layer transparent images over the composed card and position each independently."
          >
            {#snippet actions()}
              <Button size="sm" onclick={() => (borderBreaksVisible = !borderBreaksVisible)}>
                {borderBreaksVisible ? 'Hide border breaks' : 'Show border breaks'}
                {#if !borderBreaksVisible && card.artworkLayers.length > 0}
                  ({card.artworkLayers.length})
                {/if}
              </Button>
            {/snippet}
            {#if borderBreaksVisible}
              <ArtworkLayersPanel {card} />
            {/if}
          </Section>
          {/if}
        {:else if card.type === 'event'}
          <!--
            The event heading is the card's one piece of display type, and the
            printed original is a face we do not have — so which cut it takes
            is the author's call rather than a fixed choice.
          -->
          <Section
            title="Heading"
            description="The display face, on both the front and the reverse."
          >
            <Field label="Display font">
              <Select
                value={resolvedTheme.displayFont}
                options={fontOptions}
                onchange={(next) =>
                  workshop.setStyle({ entity: 'card', id: card.id }, 'displayFont', next)}
              />
            </Field>

            <div
              class="font-preview"
              style:font-family={displayFontStack(resolvedTheme.displayFont)}
              style:font-weight={displayFontWeight(resolvedTheme.displayFont)}
            >
              {card.heading.trim() || 'Adjective Event'}
            </div>
          </Section>
        {/if}

        <Section title="Colours" description="Surfaces and ink for this card only.">
          <StylePanel
            target={{ entity: 'card', id: card.id }}
            resolved={resolvedTheme}
            {originFor}
            show={['colour']}
            {surfaces}
          />
        </Section>

        <Section
          title="Pattern & texture"
          description={card.type === 'action' && !nonCombat
            ? 'Separate patterns for the body and name ribbon, plus a finish for the card.'
            : 'Body patterns and a finish for the printed card.'}
        >
          <StylePanel
            target={{ entity: 'card', id: card.id }}
            resolved={resolvedTheme}
            {originFor}
            show={['pattern', 'texture']}
            {surfaces}
          />
        </Section>
      {/if}
    {/if}
  </div>
{/if}

<style>
  /* Says why the design controls are gone, where they would have been. */
  .replaced-note {
    margin: 0;
    padding: var(--space-4);
    border-radius: var(--radius-md);
    background: var(--surface-inset);
    border: 1px solid var(--border-subtle);
    font-size: var(--text-xs);
    color: var(--text-muted);
    line-height: var(--leading-normal);
  }

  .head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-4);
    padding: var(--space-6) var(--workspace-inline-padding, var(--space-7)) var(--space-4);
  }

  .identity {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-width: 0;
  }

  .eyebrow {
    font-size: var(--text-2xs);
    font-weight: var(--weight-semibold);
    letter-spacing: var(--tracking-caps);
    text-transform: uppercase;
  }

  .title {
    font-family: var(--font-display);
    font-size: var(--text-2xl);
    font-weight: var(--weight-semibold);
    letter-spacing: var(--tracking-tight);
    line-height: var(--leading-tight);
    color: var(--text-primary);
    overflow-wrap: anywhere;
  }

  .actions {
    display: flex;
    gap: var(--space-2);
    flex: none;
  }

  .tabs {
    padding-inline: var(--workspace-inline-padding, var(--space-7));
  }

  .body {
    display: flex;
    flex-direction: column;
    gap: var(--space-7);
    flex: 1 1 auto;
    min-height: 0;
    padding: var(--space-6) var(--workspace-inline-padding, var(--space-7)) var(--space-10);
  }

  /* The chosen face, set in the words that will actually be on the card. */
  .font-preview {
    padding: var(--space-3);
    border-radius: var(--radius-sm);
    background: var(--surface-inset);
    font-size: 30px;
    line-height: 1.1;
    text-transform: uppercase;
    color: var(--text-primary);
    overflow-wrap: anywhere;
  }

  @media (max-height: 500px) {
    .head {
      align-items: center;
      padding-block: var(--space-2);
    }

    .title {
      font-size: var(--text-xl);
    }

    .body {
      gap: var(--space-4);
      padding-block: var(--space-2) var(--space-6);
    }
  }

  @container workspace (max-width: 430px) {
    .head {
      flex-direction: column;
      align-items: stretch;
      gap: var(--space-3);
    }

    .actions {
      flex-wrap: wrap;
      justify-content: flex-end;
    }
  }
</style>
