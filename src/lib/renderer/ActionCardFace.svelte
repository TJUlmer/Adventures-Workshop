<script lang="ts">
  /**
   * Villain / minion / hero action card.
   *
   * The printed chrome is the real template art used as alpha masks, so the
   * frame, ribbon, divider and boost disc keep their exact drawn shapes while
   * still taking any colour or gradient. Everything else is positioned from
   * `geometry.ts`, in bleed pixels, converted to percentages.
   *
   * A hero's card shares this component rather than getting its own, because
   * almost everything about it is unchanged: the frame, the artwork, the
   * divider, the boost disc, the title and its rule, and — the moment a card
   * has no attack/defense values to separate it from — the ability text's own
   * left-aligned layout. What differs is
   * confined to two places, both branched on `isHero`: the ribbon, and the
   * line above the copies count.
   */
  import type { CardTheme } from '$lib/cards/style';
  import { fillCss } from '$lib/cards/style';
  import type {
    ActionCard,
    CardArtworkLayer,
    CardCompositeLayerId
  } from '$lib/cards/types';
  import { abilityIsEmpty } from '$lib/cards/types';
  import { primaryCardName, resolvedHeroName, sidekickForCardOwner } from '$lib/characters/factory';
  import type { Character } from '$lib/characters/types';
  import type { CustomSymbol } from '$lib/symbols/types';
  import { CARD_EDIT_MARKERS } from '$lib/cards/edit-targets';
  import { actionTextIsEmpty, renderActionText, renderCustomSymbolText } from '$lib/text/action-text';
  import { parseAbilityText } from '$lib/text/tokens';
  import AbilityText from './AbilityText.svelte';
  import SurfacePattern from './SurfacePattern.svelte';
  import {
    CARD_SYMBOL_COLORS,
    CARD_SYMBOL_LABELS,
    CARD_SYMBOL_SIZES,
    CARD_SYMBOLS,
    symbolUrl,
    TEMPLATE_ASSETS
  } from './assets';
  import type { CardSymbolName } from './assets';
  import CardArt from './CardArt.svelte';
  import { fitCondenseHeight, fitCondenseWidth, fitHeight } from './fit-text';
  import {
    ABILITY,
    ABILITY_RULE,
    ART_WINDOW,
    BANNER,
    BANNER_HEAD,
    BANNER_HEAD_BELOW,
    belowTitleRule,
    BLEED,
    BODY_PANEL,
    BODY_PANEL_MAX_HEIGHT,
    BONUS_ATTACK,
    BONUS_ATTACK_TITLE_OFFSET,
    BOOST,
    BOOST_DISC_RADIUS,
    BOOST_EFFECT,
    BOOST_RING,
    BOOST_VALUE,
    CORNER_BADGE,
    CHROME_SEAM,
    capTopToBoxTop,
    digitMiddleToBoxTop,
    digitTopToBoxTop,
    DIVIDER,
    HERO_ART_WINDOW_HEIGHT,
    HERO_BODY_PANEL_FOOT_CLEARANCE,
    HERO_BODY_PANEL_HEIGHT,
    HERO_SPLIT_ART_WINDOW_HEIGHT,
    HERO_SPLIT_BODY_PANEL_HEIGHT,
    HERO_POINT_BELOW,
    HERO_HYBRID_ATTACK_SYMBOL_WIDTH,
    HERO_RIBBON,
    HERO_RIBBON_OWNER,
    HERO_RIBBON_OWNER_LEFT,
    HERO_RIBBON_SYMBOL,
    HERO_SPLIT_RIBBON_SYMBOL,
    HERO_RIBBON_VALUE,
    inPanel,
    INTERIOR,
    INTERIOR_RADIUS,
    LANDSCAPE_ACTION_ART_SHARE,
    NAME,
    NAME_METRICS,
    NAME_TOP,
    OWNER_LINE,
    px,
    pu,
    py,
    QUANTITY,
    RIBBON_FOOT,
    seamBed,
    SPLIT,
    SPLIT_DEFAULT_HEIGHT,
    SPLIT_SEPARATOR,
    SPLIT_SEPARATOR_BAR,
    SPLIT_SEPARATOR_OVERHANG,
    SPLIT_TOP,
    TITLE,
    TITLE_BOX_TOP,
    TITLE_RULE,
    TITLE_RULE_GAP,
    TUCK_EFFECT,
    VALUE_STACK
  } from './geometry';

  interface Props {
    card: ActionCard;
    character: Character | null;
    theme: CardTheme;
    customSymbols?: CustomSymbol[];
    isHero: boolean;
    landscape: boolean;
  }

  let { card, character, theme, customSymbols = [], isHero, landscape }: Props = $props();
  const landscapeRibbonWidth = 1 - LANDSCAPE_ACTION_ART_SHARE;
  const ribbonOffset = $derived(landscape ? HERO_RIBBON.x * (1 / landscapeRibbonWidth - 1) : 0);

  /**
   * How many lines a card title may wrap to before it is clipped.
   *
   * A policy rather than a measurement, which is why it lives here and not in
   * `geometry.ts`: no printed card has a title this long, so there is nothing
   * to measure — two lines is as far as one can run before it starts pushing
   * the ability copy somewhere the card cannot hold it.
   */
  const TITLE_MAX_LINES = 2;

  interface ValueRow {
    key: CardSymbolName;
    value: number;
    /** Row top edge, in bleed pixels. */
    top: number;
  }

  /** Ordinary ability copy stays at the size measured into the card geometry. */
  const abilitySize = ABILITY.size;
  const bonusAttackAbilitySize = $derived(card.bonusAttackAbilityTextSize ?? abilitySize);

  /**
   * The primary character's name as the *ribbon* prints it.
   *
   * `subtitle` is a shortened form — "Geralt" against "Geralt of Rivia" — and
   * the ribbon is where the difference matters, because it is the one place a
   * name is set at display size in a column two centimetres wide. Blank is the
   * ordinary case, and then there is only the one name.
   *
   * For a hero, that "one name" is the *primary identity's* own name
   * (`primaryCardName`), not the whole hero's — a duo's ribbon must still say
   * "Cloak," never "Cloak & Dagger," on a card only she plays.
   */
  function firstRibbonName(...names: (string | undefined)[]): string {
    return names.find((name) => name?.trim()) ?? '';
  }
  const shortName = $derived(
    firstRibbonName(character?.subtitle, character ? primaryCardName(character) : '')
  );

  /**
   * The selected player's resolved ribbon name. A per-card override always
   * wins, followed by that identity's shortened and full names. Keeping this
   * single value behind both the printed ribbon and `{{name}}` prevents the
   * two from disagreeing when the selected player is a sidekick.
   */
  const printedRibbonName = $derived.by(() => {
    if (card.name.trim()) return card.name;
    if (!isHero) return shortName || 'Villain Name';
    if (card.owner === 'any') return 'ANY';
    const sidekick = character && sidekickForCardOwner(character, card.owner);
    if (sidekick || card.owner === 'sidekick') {
      return firstRibbonName(sidekick?.subtitle, sidekick?.name) || 'Sidekick';
    }
    const extra = character?.additionalCards.find((entry) => entry.id === card.owner);
    return firstRibbonName(extra?.subtitle, extra?.name, shortName) || 'Hero Name';
  });
  // Ribbon padding is authored with spaces; substituted rules copy stays unpadded.
  const ribbonName = $derived(printedRibbonName.trim());
  const hasRibbonNameSymbol = $derived(
    customSymbols.some((symbol) =>
      symbol.source && printedRibbonName.includes(`{{custom:${symbol.id}}}`)
    )
  );
  const title = $derived(actionTextIsEmpty(card.title) ? 'Card Title' : card.title);
  const bonusCombatType = $derived(card.bonusCombatType ?? 'attack');
  const bonusAttackTitle = $derived(
    actionTextIsEmpty(card.bonusAttackTitle)
      ? `Bonus ${CARD_SYMBOL_LABELS[bonusCombatType]}`
      : card.bonusAttackTitle
  );
  const hasBonusAttackAbility = $derived(!actionTextIsEmpty(card.bonusAttackAbility));
  const hasBottomTuckEffect = $derived(
    card.showTuckEffect && card.tuckEffectOrientation === 'bottom'
  );
  const hasRightTuckEffect = $derived(
    card.showTuckEffect && card.tuckEffectOrientation === 'right'
  );
  const artWindowHeight = $derived(
    isHero
      ? card.split
        ? HERO_SPLIT_ART_WINDOW_HEIGHT
        : HERO_ART_WINDOW_HEIGHT
      : ART_WINDOW.height
  );

  const bodyPanelHeight = $derived(
    isHero
      ? card.split
        ? HERO_SPLIT_BODY_PANEL_HEIGHT
        : HERO_BODY_PANEL_HEIGHT
      : BODY_PANEL.height
  );

  /**
   * Who may play this card: the primary identity's own name, an additional
   * character card's own name, the sidekick's, or the literal word "ANY".
   * Follows the same empty-name fallback as `ribbonName`, because it is the
   * same situation — a card newly dropped into the deck, before anyone has
   * named it. An `owner` that doesn't resolve to anything (a deleted
   * additional card, most likely) falls through to the primary identity,
   * same as `'hero'` itself.
   *
   * Twice, because the two places it prints want different lengths: the
   * ribbon takes the short name, and the line above the copies count — which
   * has a whole card's width to run in — takes the full one.
   */
  const ownerLabel = $derived.by(() => {
    if (card.owner === 'any' && !card.name.trim()) return 'ANY';
    return printedRibbonName;
  });

  /**
   * The line above the copies count is always the *whole hero's* resolved
   * identity, whoever may play the card. It says which figure's deck this
   * card belongs to — which is the same deck either way, sidekick and every
   * additional card's cards included — where the ribbon says who
   * specifically plays it. Falls back to every card's own name joined, the
   * same as the sidebar and the deck back, so a duo with no group name typed
   * in yet still prints something sensible instead of "Hero Name."
   */
  const ownerFullLabel = $derived(
    (character ? resolvedHeroName(character) : '').trim() || 'Hero Name'
  );

  /** Untouched defense copy shares the attack effect; an intentional space retains the split. */
  const hasSeparateDefenseAbility = $derived(!abilityIsEmpty(card.defenseAbility, true));
  const usesSplitBody = $derived(card.split && hasSeparateDefenseAbility);
  // Reserve divider space separately so a full body keeps the same room for copy.
  const bonusDividerClearance = $derived(
    card.showBonusAttack && (usesSplitBody || !abilityIsEmpty(card.ability))
      ? BONUS_ATTACK.primaryEffectClearance
      : 0
  );
  const bodyBottomPadding = $derived(
    (isHero && !card.showBonusAttack ? HERO_BODY_PANEL_FOOT_CLEARANCE : 0) +
      (hasBottomTuckEffect ? TUCK_EFFECT.thickness : 0)
  );

  /**
   * The title rule is optional chrome, keyed to whether the author entered any
   * ability copy. A whitespace-only value is deliberately different from an
   * untouched field: it prints no copy, but lets an author retain the rule on
   * an otherwise blank body. Empty editor scaffolding such as `<br>` remains
   * empty because the editor normalises it to an empty string.
   */
  function abilityHasEntry(ability: ActionCard['ability']): boolean {
    const entered = (value: string): boolean => {
      const template = document.createElement('template');
      template.innerHTML = value;
      return (
        template.content.querySelector('img') !== null ||
        (template.content.textContent ?? '').length > 0
      );
    };

    return (
      entered(ability.plain) ||
      entered(ability.immediately) ||
      entered(ability.duringCombat) ||
      entered(ability.afterCombat) ||
      ability.bonusAbilities.some((bonus) => entered(bonus.text))
    );
  }

  const showTitleRule = $derived(
    abilityHasEntry(card.ability) || (card.split && abilityHasEntry(card.defenseAbility))
  );

  /**
   * Attack then defense, skipping whichever the card does not print.
   *
   * An ordinary hero's combat value lives in the ribbon. Split combat with no
   * defense copy deliberately falls through to this ordinary value-stack
   * layout, so both values sit beside the one shared attack ability; once the
   * defense side has copy, `splitBody()` reads the values instead.
   */
  const values = $derived.by((): ValueRow[] => {
    if (isHero && (!card.split || usesSplitBody)) return [];
    const present: { key: CardSymbolName; value: number }[] = [];
    if (card.attack !== null) present.push({ key: 'attack', value: card.attack });
    if (card.defense !== null) present.push({ key: 'defense', value: card.defense });

    return present.map((row, index) => ({
      ...row,
      top: VALUE_STACK.firstRowTop + index * VALUE_STACK.rowPitch
    }));
  });

  const hasValues = $derived(values.length > 0);

  /**
   * The primary ability's printed left edge, reused by the bonus attack below.
   * A value column shifts villain/minion and split copy right; ordinary hero
   * cards and cards without values use the title's full-width text column.
   */
  const primaryAbilityLeft = $derived(
    usesSplitBody || hasValues ? ABILITY.x - BODY_PANEL.x : TITLE.x - BODY_PANEL.x
  );

  /**
   * How far the value stack runs below the rule's top edge.
   *
   * The rule is as long as the taller of the two columns it separates. The
   * values column can be measured here — it is symbols at known sizes — and
   * the ability column measures itself, by being the thing that sizes the
   * block the rule stretches inside. Neither needs JS.
   */
  const valuesRun = $derived.by(() => {
    const last = values.at(-1);
    if (!last) return 0;
    return last.top + CARD_SYMBOL_SIZES[last.key].height - ABILITY_RULE.y;
  });

  /** Where the ability text's line box starts, relative to the rule's top. */
  const abilityOffset = $derived(
    capTopToBoxTop(ABILITY.capTop, ABILITY.size, ABILITY.lineHeight) - ABILITY_RULE.y
  );

  /**
   * Gap from the rule to the copy. The text follows the rule in flow, so this
   * is measured from the rule's *right* edge, not from its position — which is
   * what keeps the copy on the template's x 520 whatever the rule weighs.
   */
  const abilityGap = ABILITY.x - (ABILITY_RULE.x + ABILITY_RULE.width);

  /** With no values there is no rule, so the copy starts at its own cap line. */
  const abilityTop = capTopToBoxTop(ABILITY.capTop, ABILITY.size, ABILITY.lineHeight);

  /** Attack half first, then defense — the printed order. */
  const SPLIT_SIDES = [{ key: 'attack' as const }, { key: 'defense' as const }];

  /** Split combat is inherently versatile; the stored ordinary type returns when disabled. */
  const heroSymbol = $derived(isHero && card.split ? 'versatile' : card.symbol ?? 'attack');

  /**
   * A scheme card prints no number.
   *
   * Attack, defense and versatile all name a value the card is played *for*;
   * scheme names a card played for none, which is exactly why the symbol is
   * drawn tall enough to fill the head on its own. Gated on the symbol rather
   * than on the field being empty, so switching a card to scheme and back
   * returns the value it had.
   */
  const showSymbolValue = $derived(
    !card.split && heroSymbol !== 'scheme' && card.symbolValue !== null
  );

  /*
   * The ribbon's foot follows whichever ribbon this card carries — a hero's
   * (252 wide, its own axis at 262) or a villain's (230, centred on its run).
   * Offsets are relative to `.interior`, which is what the strip lives in.
   *
   * A villain's ribbon starts left of the interior, so `footLeft` is negative
   * there. The hero's begins four pixels inside it, so the strip extends those
   * four pixels back under the frame. In both cases `.interior` and the painted
   * frame crop the overhang while the measured right edge stays unchanged.
   */
  const ribbonLeft = $derived((isHero ? HERO_RIBBON.x : BANNER.x) - INTERIOR.x);
  const ribbonRight = $derived(
    (isHero ? HERO_RIBBON.x + HERO_RIBBON.width : BANNER.x + BANNER.width) - INTERIOR.x
  );
  /*
   * The hero ribbon begins four bleed pixels inside `.interior`. The frame
   * covers those pixels at export scale, but its antialiased mask can expose a
   * subpixel of the panel when the live card is reduced to a gallery tile.
   * Paint the foot underneath the frame instead; its right edge remains at the
   * ribbon's measured coordinate, so the visible geometry does not change.
   */
  const footLeft = $derived(Math.min(ribbonLeft, 0));
  const footWidth = $derived(ribbonRight - footLeft);
  const footAxis = $derived(
    (isHero ? HERO_RIBBON.centerX : BANNER.x + BANNER.width / 2) - INTERIOR.x
  );
  /* The ribbon's own stroke weight, so the bar below it is the same line. */
  const footEdgeWidth = $derived(isHero ? HERO_RIBBON.edgeWidth : BANNER.edge.width);

  /* Resolved exactly as `AbilityText` resolves a Bonus ability icon — same token, same
     lookup — so a built-in and an author's own glyph behave identically. */
  const ribbonSymbolSrc = $derived.by(() => {
    if (!card.showRibbonSymbol || !card.ribbonSymbol) return null;
    const [segment] = parseAbilityText(card.ribbonSymbol);
    if (segment?.kind === 'symbol') return symbolUrl(segment.name);
    if (segment?.kind === 'customSymbol') {
      return customSymbols.find((entry) => entry.id === segment.id)?.source ?? null;
    }
    return null;
  });

  /* Only custom symbols are offered for this slot. A missing/deleted symbol
     falls back to the number, keeping older or partially edited cards legible. */
  const boostSymbolSrc = $derived.by(() => {
    if (!card.boostSymbol) return null;
    const [segment] = parseAbilityText(card.boostSymbol);
    if (segment?.kind !== 'customSymbol') return null;
    return customSymbols.find((entry) => entry.id === segment.id)?.source ?? null;
  });

  function layerZ(layerId: CardCompositeLayerId): number {
    const index = card.layerOrder.indexOf(layerId);
    // Reserve gaps between authored layers for the ribbon's symbol plane.
    return index < 0 ? 0 : (index + 1) * 4;
  }

  // Foreground artwork, the divider and the frame must cover enlarged glyphs.
  const ribbonSymbolZ = $derived(
    Math.min(
      layerZ('name-ribbon'),
      layerZ('card-content'),
      layerZ('outer-frame'),
      ...card.artworkLayers
        .filter((layer) => layerZ(layer.id) > layerZ('main-artwork'))
        .map((layer) => layerZ(layer.id))
    ) - 1
  );
</script>

{#snippet artworkLayer(layer: CardArtworkLayer)}
  {#if layerZ(layer.id) < layerZ('card-content')}
    <div
      class="artwork-overlay-clip"
      style:left={px(INTERIOR.x)}
      style:top={py(INTERIOR.y)}
      style:width={px(INTERIOR.width)}
      style:height={py(INTERIOR.height)}
      style:border-radius={pu(INTERIOR_RADIUS)}
      style:z-index={layerZ(layer.id)}
    >
      <div
        class="artwork-overlay full-card-coordinates"
        style:left={pu(-INTERIOR.x)}
        style:top={pu(-INTERIOR.y)}
        style:width={pu(BLEED.width)}
        style:height={pu(BLEED.height)}
      >
        <CardArt artwork={layer.artwork} background="transparent" fit="contain" useCrop={false} />
      </div>
    </div>
  {:else}
    <div class="artwork-overlay" style:z-index={layerZ(layer.id)}>
      <CardArt artwork={layer.artwork} background="transparent" fit="contain" useCrop={false} />
    </div>
  {/if}
{/snippet}

<!--
  The interior bled out under the border, in the border's own fill. The two
  boxes are drawn to meet exactly, so at some zooms they round to positions a
  fraction of a pixel apart and the plate behind shows as a hairline; this is
  what it shows instead.
-->
<div
  class="bed"
  style:clip-path={seamBed(INTERIOR, BLEED, INTERIOR_RADIUS)}
  style:background={fillCss(theme.frame)}
></div>

<!-- The illustration and card content use separate clipped planes so either
     can move independently through the card's compositing stack. -->
<div
  class="interior artwork-interior"
  style:left={px(INTERIOR.x)}
  style:top={py(INTERIOR.y)}
  style:width={px(INTERIOR.width)}
  style:height={py(INTERIOR.height)}
  style:border-radius={pu(INTERIOR_RADIUS)}
  style:z-index={layerZ('main-artwork')}
>
  <div class="art" data-artwork-surface="action-main" style:height={landscape ? '100%' : pu(artWindowHeight)}
    style:width={landscape ? `${LANDSCAPE_ACTION_ART_SHARE * 100}%` : undefined}>
    <CardArt artwork={card.artwork} background={fillCss(theme.artBackground)} useCrop={false} />
  </div>
  {#if landscape && card.showRibbonSymbol}
    <div class="landscape-ribbon-foot" style:background={fillCss(theme.ribbonFoot)}
      style:border-color={theme.divider}>
      {#if ribbonSymbolSrc}<img src={ribbonSymbolSrc} alt="" style:height={pu(theme.ribbonSymbolSize * landscapeRibbonWidth)} />{/if}
    </div>
  {/if}
</div>

{#each card.artworkLayers as layer (layer.id)}
  {@render artworkLayer(layer)}
{/each}

<!-- Bottom-anchored content rises over the illustration without resizing it. -->
<div
  class="interior content-interior"
  class:landscape
  class:split-symbol-plane={hasRibbonNameSymbol}
  style:left={px(INTERIOR.x + (landscape ? INTERIOR.width * LANDSCAPE_ACTION_ART_SHARE : 0))}
  style:top={py(INTERIOR.y)}
  style:width={px(INTERIOR.width * (landscape ? landscapeRibbonWidth : 1))}
  style:height={py(INTERIOR.height)}
  style:border-radius={pu(INTERIOR_RADIUS)}
  style:z-index={layerZ('card-content')}
  style:--content-z={layerZ('card-content')}
  style:--ribbon-foot-z={ribbonSymbolZ - 1}
  style:background={landscape ? fillCss(theme.body) : undefined}
>
  {#if card.showCornerBadge}
    <!-- The frame is painted later and trims the outer corner, making this read
         as a notch in the card rather than a square floating over the artwork. -->
    <div
      class="corner-badge"
      style:top="0"
      style:right={pu(hasRightTuckEffect ? TUCK_EFFECT.thickness : 0)}
      style:width={pu(CORNER_BADGE.size)}
      style:height={pu(CORNER_BADGE.size)}
      style:border-bottom-left-radius={pu(CORNER_BADGE.cornerRadius)}
      style:padding={pu(CORNER_BADGE.contentInset)}
      style:font-size={pu(CORNER_BADGE.contentSize)}
      style:color={theme.cornerBadgeInk}
    >
      <div
        class="corner-badge-background"
        style:background={fillCss(theme.cornerBadge)}
        style:opacity={theme.cornerBadgeOpacity}
      ></div>
      <span
        class="corner-badge-content"
        style:translate="0 {pu(CORNER_BADGE.contentOffsetY)}"
      >
        {@html renderActionText(card.cornerBadge, ribbonName, customSymbols, 'corner-badge-symbol')}
      </span>
    </div>
  {/if}

  <!--
    Bottom-anchored, so the panel grows upward. Its own height is its copy's,
    which is what carries the divider — and the boost riding on it — up the
    card.
  -->
  <div class="stack" style:max-height={pu(INTERIOR.height - ART_WINDOW.minHeight)}>
  <!--
    The ribbon's foot: the strip between the ribbon's point and the divider.

    Drawn as one tall column standing *on* the divider and running up behind
    the ribbon, rather than as a box measured to fit the gap — because the gap
    has no measurable size. The ribbon's length is its contents (see `.banner`)
    and the divider rides up with the body panel, so both ends of that strip
    move independently and nothing in this file is allowed to measure text at
    runtime. Over-running upward costs nothing: the ribbon paints over it, and
    `.interior`'s own `overflow: hidden` crops whatever reaches the top.

    Two layers, not one: the strip is filled in `ribbonFoot` — black on the
    printed card — and only the bar down its right edge is `divider`. That bar
    is the continuous line, picking up where the ribbon's own stroke ends and
    running into the divider, and it has to be able to differ from the field it
    crosses or there is no line to see. It is right-aligned rather than placed,
    because a ribbon's stroke sits flush with its outer edge on both layouts:
    380..399 of the hero's 147..399, and 345..362 of the villain's 132..362.
  -->
  {#if card.showRibbonSymbol && !landscape}
    <div
      class="ribbon-foot"
      style:left={pu(footLeft)}
      style:width={pu(footWidth)}
      style:height={pu(INTERIOR.height)}
      style:background={fillCss(theme.ribbonFoot)}
    >
      <div
        class="ribbon-foot-edge"
        style:width={pu(footEdgeWidth)}
        style:background={theme.divider}
      ></div>
      {#if ribbonSymbolSrc}
        <!--
          A plain `<img>`, not a mask over a fill — tried once, reverted.
          Every *other* themed glyph in this file is a single-colour shape on
          transparency, which is what makes masking it work at all; a combat
          symbol is a small multi-colour illustration with an opaque
          background, so masking it just filled a rectangle with the chosen
          colour and hid the art entirely. `ribbonFoot` (below) is the actual
          author-facing colour choice here — the strip behind the symbol, not
          the symbol itself.
        -->
        <img
          class="ribbon-foot-symbol"
          src={ribbonSymbolSrc}
          alt=""
          style:left={pu(footAxis - footLeft)}
          style:bottom={pu(RIBBON_FOOT.gap)}
          style:height={pu(theme.ribbonSymbolSize)}
        />
      {/if}
    </div>
  {/if}

  <!--
    The divider, drawn rather than masked: it is a plain bar in the art. Only
    the boost ring has shape, so only the ring is masked — and it hangs off the
    bar on both sides, which is why the divider lifts above the panel.
  -->
  <div class="divider" style:height={pu(DIVIDER.height)} style:background={theme.divider}>
    {#if card.boost !== null}
      <!-- The whole assembly shifts as one when a right-side tuck bar claims
           that edge: disc, ring, value and the optional capsule stay joined. -->
      <div
        class="boost-assembly"
        style:translate="{pu(hasRightTuckEffect ? -TUCK_EFFECT.thickness : 0)} 0"
      >
      {#if card.showBoostEffect}
        <!--
          The capsule is painted before the disc and ends under its centre,
          so the existing boost layers cover the join without a second seam.
          It lives inside the divider for the same reason the boost does: both
          ride upward together when additional ability copy grows the panel.
        -->
        <div
          class="boost-effect"
          style:right={pu(
            INTERIOR.x + INTERIOR.width - (BOOST.cx + BOOST_EFFECT.offsetX)
          )}
          style:top={pu(
            BOOST.cy - BOOST_EFFECT.height / 2 - DIVIDER.y + BOOST_EFFECT.offsetY
          )}
          style:min-width={pu(BOOST_EFFECT.minWidth)}
          style:max-width={pu(BOOST.cx + BOOST_EFFECT.offsetX - INTERIOR.x)}
          style:height={pu(BOOST_EFFECT.height)}
          style:border-width={pu(BOOST_EFFECT.borderWidth)}
          style:border-radius={pu(BOOST_EFFECT.height / 2)}
          style:border-color={theme.divider}
          style:background={fillCss(theme.boost)}
          style:padding-right={pu(
            Math.max(
              0,
              BOOST_EFFECT.label.right + BOOST_EFFECT.offsetX - BOOST_EFFECT.borderWidth
            )
          )}
        >
          <!-- The label, not the capsule, is the edit target: the capsule runs
               under the boost disc, and an overlapping target would make the
               boost value's own target crowded. The left padding sits on the
               label and it fills the capsule, so blank copy still leaves a
               sized region to click — with the text exactly where it was. -->
          <div
            class="boost-effect-label"
            data-card-edit-target={CARD_EDIT_MARKERS.boostEffect}
            style:padding-left={pu(BOOST_EFFECT.label.left - BOOST_EFFECT.borderWidth)}
            style:font-size={pu(BOOST_EFFECT.label.size)}
            style:line-height={BOOST_EFFECT.label.lineHeight}
            style:transform="translateY({pu(BOOST_EFFECT.label.offsetY)})"
            style:color={theme.boostInk}
          >
            {card.boostEffect}
          </div>
        </div>
      {/if}

      <div
        class="boost-disc"
        style:left={pu(BOOST.cx - BOOST_DISC_RADIUS - INTERIOR.x)}
        style:top={pu(BOOST.cy - BOOST_DISC_RADIUS - DIVIDER.y)}
        style:width={pu(BOOST_DISC_RADIUS * 2)}
        style:height={pu(BOOST_DISC_RADIUS * 2)}
        style:background={fillCss(theme.boost)}
      ></div>

      <div
        class="boost-ring"
        style:left={pu(BOOST_RING.x - INTERIOR.x)}
        style:top={pu(BOOST_RING.y - DIVIDER.y)}
        style:width={pu(BOOST_RING.width)}
        style:height={pu(BOOST_RING.height)}
        style:border-width={pu(BOOST.outerRadius - BOOST.innerRadius)}
        style:border-color={theme.divider}
      ></div>

      {#if boostSymbolSrc}
        <!-- The square uses the value's existing nominal size, so custom art
             gains a consistent safe inset without inventing new disc geometry. -->
        <img
          class="boost-symbol"
          data-card-edit-target={CARD_EDIT_MARKERS.boostSymbol}
          src={boostSymbolSrc}
          alt=""
          style:left={pu(BOOST.cx - BOOST_VALUE.size / 2 - INTERIOR.x)}
          style:top={pu(BOOST.cy - BOOST_VALUE.size / 2 - DIVIDER.y)}
          style:width={pu(BOOST_VALUE.size)}
          style:height={pu(BOOST_VALUE.size)}
        />
      {:else}
        <div
          class="boost-value"
          data-card-edit-target={CARD_EDIT_MARKERS.boost}
          style:left={pu(BOOST.cx - INTERIOR.x)}
          style:top={pu(
            digitMiddleToBoxTop(BOOST.cy, BOOST_VALUE.size, BOOST_VALUE.lineHeight) - DIVIDER.y
          )}
          style:font-size={pu(BOOST_VALUE.size)}
          style:line-height={BOOST_VALUE.lineHeight}
          style:color={theme.boostInk}
        >
          {card.boost}
        </div>
      {/if}
      </div>
    {/if}
  </div>

  <div
    class="body"
    style:min-height={pu(bodyPanelHeight + bonusDividerClearance)}
    style:max-height={pu(BODY_PANEL_MAX_HEIGHT + bonusDividerClearance)}
    style:padding-bottom={bodyBottomPadding > 0 ? pu(bodyBottomPadding) : undefined}
    style:background={fillCss(theme.body)}
  >
    <SurfacePattern pattern={theme.pattern} customPattern={theme.customPattern} />

    <!--
      Body panel content. The title is the one thing here still placed off the
      panel's top; everything else is placed off the rule beneath it instead,
      so a title that wraps to a second line carries the rule — and the values
      and ability text below it — down with it. See `TITLE_RULE_GAP` and
      `belowTitleRule`.
    -->
    <div class="title-zone">
      <div class="panel-lead" style:height={pu(inPanel(TITLE_BOX_TOP))}></div>

      {#if card.boost !== null && card.showBoostEffect}
        <!-- The capsule belongs to the divider, which moves with this panel.
             A same-width invisible float lets inline layout decide whether the
             entire title fits beside it without measuring either text run. -->
        <div
          class="boost-title-clearance"
          style:height={pu(BOOST_EFFECT.titleClearanceHeight)}
          style:margin-right={pu(
            INTERIOR.x + INTERIOR.width - (BOOST.cx + BOOST_EFFECT.offsetX) +
              (hasRightTuckEffect ? TUCK_EFFECT.thickness : 0)
          )}
          style:min-width={pu(BOOST_EFFECT.minWidth)}
          style:max-width={pu(BOOST.cx + BOOST_EFFECT.offsetX - INTERIOR.x)}
          style:border-width={pu(BOOST_EFFECT.borderWidth)}
          style:padding-left={pu(BOOST_EFFECT.label.left - BOOST_EFFECT.borderWidth)}
          style:padding-right={pu(
            Math.max(
              0,
              BOOST_EFFECT.label.right + BOOST_EFFECT.offsetX - BOOST_EFFECT.borderWidth
            )
          )}
          style:font-size={pu(BOOST_EFFECT.label.size)}
        >
          {card.boostEffect}
        </div>
      {/if}

    <!--
      Set in flow rather than pinned, so a long title wraps to a second line
      instead of running off the panel or ellipsising into something
      unreadable — the printed cards have no such limit on a title's length.
    -->
    <div
      class="title"
      data-card-edit-target={CARD_EDIT_MARKERS.title}
      class:boost-aware={card.boost !== null && card.showBoostEffect}
      style:margin-left={pu(TITLE.x - BODY_PANEL.x)}
      style:width={card.boost !== null && card.showBoostEffect ? 'max-content' : pu(TITLE.width)}
      style:max-width={pu(TITLE.width)}
      style:font-size={pu(TITLE.size)}
      style:line-height={TITLE.lineHeight}
      style:letter-spacing="{TITLE.tracking}em"
      style:scale="{TITLE.condense} 1"
      style:max-height={pu(TITLE.size * TITLE.lineHeight * TITLE_MAX_LINES)}
      style:color={theme.bodyInk}
      style:--title-symbol-height={pu(TITLE.size * NAME_METRICS.cap)}
      style:--title-symbol-scale={1 / TITLE.condense}
    >
      <!--
        Tokens, same as ability copy — the editor offers the palette here, so
        this has to understand what it inserts or the braces print. `subject`
        resolves to `ribbonName`, matching the ability text below, so `{{name}}`
        means the same thing wherever it is written on the card.

        Inline content of an ordinary block, which is the whole of why this
        works — see `.title`'s own note on why it is no longer a `-webkit-box`.
        Sized inline in `pu()` like every other symbol on this face rather than
        through an `em` and a custom property, so there is one mechanism to be
        wrong about instead of three.
      -->
      <!-- Sanitised first; the helper also resolves tokens inside bold/italic runs. -->
      {@html renderActionText(title, ribbonName, customSymbols, 'title-symbol')}
    </div>

    <div class="panel-lead" style:height={pu(TITLE_RULE_GAP)}></div>

    <div
      class="rule"
      class:absent={!showTitleRule}
      style:margin-left={pu(TITLE_RULE.x - BODY_PANEL.x)}
      style:width={pu(TITLE_RULE.width)}
      style:height={pu(TITLE_RULE.height)}
      style:background={theme.bodyInk}
    ></div>
    </div>

    <!--
      Everything from here down is positioned against this wrapper's own top
      edge rather than the panel's — which is wherever the rule above ended up
      once the title had its say, in flow, rather than a number fixed in
      advance. `belowTitleRule` is the conversion.
    -->
    <div
      class="below-title"
      class:split-layout={usesSplitBody}
      style:margin-bottom={bonusDividerClearance > 0 ? pu(bonusDividerClearance) : undefined}
    >
      {#if usesSplitBody}
        <div class="panel-lead" style:height={pu(belowTitleRule(SPLIT_TOP))}></div>
        {@render splitBody()}
        <!-- Hero cards already reserve their owner line through the body's own
             foot clearance; adding the villain inset again stranded the lower
             half well above the frame. -->
        <div class="panel-foot" style:height={pu(isHero ? 0 : SPLIT.bottom)}></div>
      {:else}
        {#if hasValues}
          {#each values as row (row.key)}
            {@const size = CARD_SYMBOL_SIZES[row.key]}
            <img
              class="value-symbol"
              src={CARD_SYMBOLS[row.key]}
              alt={row.key}
              style:left={pu(VALUE_STACK.symbolCenterX - size.width / 2 - BODY_PANEL.x)}
              style:top={pu(belowTitleRule(row.top))}
              style:width={pu(size.width)}
            />
            <span
              class="value-number"
              data-card-edit-target={row.key === 'attack'
                ? CARD_EDIT_MARKERS.attack
                : CARD_EDIT_MARKERS.defense}
              style:left={pu(VALUE_STACK.numberX - BODY_PANEL.x)}
              style:top={pu(
                belowTitleRule(
                  digitTopToBoxTop(row.top + VALUE_STACK.numberOffset, VALUE_STACK.numberSize)
                )
              )}
              style:font-size={pu(VALUE_STACK.numberSize)}
              style:color={theme.bodyInk}
            >
              {row.value}
            </span>
          {/each}
        {/if}

        <div
          class="panel-lead"
          style:height={pu(belowTitleRule(hasValues ? ABILITY_RULE.y : abilityTop))}
        ></div>

        {#if hasValues}
          <!--
            Rule and ability text as one block, so the rule can be as long as the
            taller of the two columns without anything measuring anything: the
            block is sized by the text and floored by the value stack, and the
            rule stretches. The panel is sized by the block in turn.
          -->
          <div
            class="ability-block"
            style:margin-left={pu(ABILITY_RULE.x - BODY_PANEL.x)}
            style:min-height={pu(valuesRun)}
          >
            <div
              class="rule-v"
              style:width={pu(ABILITY_RULE.width)}
              style:background={theme.bodyInk}
            ></div>

            <div
              class="block-ability"
              style:margin-left={pu(abilityGap)}
              style:padding-top={pu(abilityOffset)}
              style:width={pu(ABILITY.width)}
              style:font-size={pu(abilitySize)}
              style:line-height={ABILITY.lineHeight}
              style:letter-spacing="{ABILITY.tracking}em"
              style:color={theme.bodyInk}
            >
              <AbilityText
                ability={card.ability}
                sourceRegion="primary-ability"
                placeholder=""
                subject={ribbonName}
                bonusInk={theme.bonusAbilityInk}
                bonusTextSize={theme.abilityFontSize}
                bonusIconSize={theme.bonusIconSize}
                {customSymbols}
              />
            </div>
          </div>
        {:else}
          <!-- No values to separate: the copy runs the panel's full measure. -->
          <div
            class="block-ability"
            style:margin-left={pu(TITLE.x - BODY_PANEL.x)}
            style:width={pu(ABILITY.x + ABILITY.width - TITLE.x)}
            style:font-size={pu(abilitySize)}
            style:line-height={ABILITY.lineHeight}
            style:letter-spacing="{ABILITY.tracking}em"
            style:color={theme.bodyInk}
          >
            <AbilityText
              ability={card.ability}
              sourceRegion="primary-ability"
              placeholder=""
              subject={ribbonName}
              bonusInk={theme.bonusAbilityInk}
              bonusTextSize={theme.abilityFontSize}
              bonusIconSize={theme.bonusIconSize}
              {customSymbols}
            />
          </div>
        {/if}

        <div class="panel-foot" style:height={pu(ABILITY.bottomInset)}></div>
      {/if}
    </div>

    {#if card.showBonusAttack}
      <!-- Same stock as the art/body divider, by definition of this treatment. -->
      <div
        class="bonus-attack-divider"
        style:height={pu(DIVIDER.height)}
        style:background={theme.divider}
      ></div>

      <div
        class="bonus-attack-panel"
        style:min-height={pu(BONUS_ATTACK.minHeight)}
        style:padding-bottom={isHero ? pu(HERO_BODY_PANEL_FOOT_CLEARANCE) : undefined}
      >
        <!-- A translucent paper wash lightens the body fill without flattening its pattern. -->
        <div class="bonus-attack-wash" style:opacity={BONUS_ATTACK.washOpacity}></div>

        <div
          class="bonus-attack-copy"
          style:--bonus-title-column={pu(BONUS_ATTACK.content.left)}
          style:padding-right={pu(BONUS_ATTACK.content.right)}
          style:padding-bottom={pu(BONUS_ATTACK.content.bottom)}
          style:color={theme.bodyInk}
        >
          <div
            class="bonus-attack-badge"
            style:width={pu(BONUS_ATTACK.banner.width)}
            style:height={pu(BONUS_ATTACK.banner.height)}
          >
            <div class="bonus-attack-banner" aria-hidden="true">
              {#if bonusCombatType === 'attack'}
                <img class="bonus-attack-banner-art" src={TEMPLATE_ASSETS.bonusAttackBanner} alt="" />
              {:else}
                <div
                  class="mask"
                  style:mask-image={`url('${TEMPLATE_ASSETS.bonusAttackBanner}')`}
                  style:background={CARD_SYMBOL_COLORS[bonusCombatType]}
                ></div>
                <div
                  class="bonus-combat-glyph"
                  style:mask-image={`url('${CARD_SYMBOLS[bonusCombatType]}')`}
                  style:left={pu(BONUS_ATTACK.banner.glyphCenterX)}
                  style:top={pu(BONUS_ATTACK.banner.glyphCenterY)}
                  style:width={pu(BONUS_ATTACK.banner.glyphSize)}
                  style:height={pu(BONUS_ATTACK.banner.glyphSize)}
                ></div>
              {/if}
            </div>
            <span
              class="bonus-attack-value"
              data-card-edit-target={CARD_EDIT_MARKERS.bonusAttackValue}
              style:left={pu(BONUS_ATTACK.banner.valueCenterX)}
              style:top={pu(
                digitMiddleToBoxTop(
                  BONUS_ATTACK.banner.valueCenterY,
                  BONUS_ATTACK.banner.valueSize
                )
              )}
              style:font-size={pu(BONUS_ATTACK.banner.valueSize)}
              style:color={theme.bannerInk}
            >
              {card.bonusAttackValue}
            </span>
          </div>

          <div
            class="bonus-attack-title"
            data-card-edit-target={CARD_EDIT_MARKERS.bonusAttackTitle}
            style:font-size={pu(BONUS_ATTACK.title.size)}
            style:line-height={BONUS_ATTACK.title.lineHeight}
            style:letter-spacing="{BONUS_ATTACK.title.tracking}em"
            style:scale="{BONUS_ATTACK.title.condense} 1"
            style:translate="0 {pu(BONUS_ATTACK_TITLE_OFFSET)}"
            style:margin-block={hasBonusAttackAbility ? pu(BONUS_ATTACK.rule.wrappedTitleClearance) : undefined}
            style:max-height={pu(
              BONUS_ATTACK.title.size *
                BONUS_ATTACK.title.lineHeight *
                BONUS_ATTACK.title.maxLines
            )}
            style:--bonus-title-symbol-height={pu(BONUS_ATTACK.title.size * NAME_METRICS.cap)}
            style:--bonus-title-symbol-scale={1 / BONUS_ATTACK.title.condense}
          >
            {@html renderActionText(
              bonusAttackTitle,
              ribbonName,
              customSymbols,
              'bonus-title-symbol'
            )}
          </div>

          {#if hasBonusAttackAbility}
            <div
              class="bonus-attack-title-rule"
              style:margin-top={pu(-BONUS_ATTACK.rule.height / 2)}
              style:height={pu(BONUS_ATTACK.rule.height)}
              style:background={theme.bodyInk}
            ></div>
            <div
              class="bonus-attack-ability"
              data-card-edit-target={CARD_EDIT_MARKERS.bonusAttackAbility}
              style:margin-top={pu(BONUS_ATTACK.rule.gapBelow)}
              style:margin-left={pu(primaryAbilityLeft)}
              style:font-size={pu(bonusAttackAbilitySize)}
              style:line-height={ABILITY.lineHeight}
              style:letter-spacing="{ABILITY.tracking}em"
            >
              {@html renderActionText(card.bonusAttackAbility, ribbonName, customSymbols)}
            </div>
          {/if}
        </div>
      </div>
    {/if}

    {#if hasBottomTuckEffect}
      <!-- The whole bar is the target, so blank copy is still clickable. It is
           a surface: painted over whatever it covers, so the overlay layers it
           above other targets instead of treating the overlap as crowding. -->
      <div
        class="tuck-effect tuck-effect-bottom"
        data-card-edit-target={CARD_EDIT_MARKERS.tuckEffect}
        data-card-edit-surface
        style:height={pu(TUCK_EFFECT.thickness + INTERIOR_RADIUS + CHROME_SEAM)}
        style:bottom={pu(-CHROME_SEAM)}
        style:left={pu(-CHROME_SEAM)}
        style:right={pu(-CHROME_SEAM)}
        style:padding-top={pu(INTERIOR_RADIUS)}
        style:padding-bottom={pu(CHROME_SEAM)}
        style:padding-inline={pu(TUCK_EFFECT.padding + CHROME_SEAM)}
        style:--tuck-corner-left={`url("${TEMPLATE_ASSETS.tuckCornerLeft}")`}
        style:--tuck-corner-right={`url("${TEMPLATE_ASSETS.tuckCornerRight}")`}
        style:--tuck-radius={pu(INTERIOR_RADIUS)}
        style:--tuck-mask-overlap={pu(CHROME_SEAM)}
        style:background={fillCss(theme.tuckEffect)}
        style:color={theme.tuckEffectInk}
      >
        <span
          class="tuck-effect-text"
          use:fitCondenseWidth={card.tuckEffect}
          style:font-size={pu(TUCK_EFFECT.text.size)}
          style:line-height={TUCK_EFFECT.text.lineHeight}
          style:translate="0 {pu(TUCK_EFFECT.text.offsetY)}"
        >{@html renderActionText(card.tuckEffect, ribbonName, customSymbols, 'tuck-effect-symbol')}</span>
      </div>
    {/if}
  </div>
  </div>

  {#if hasRightTuckEffect}
    <!-- Full interior height: a side-tucked card exposes its long edge, not only
         the much shorter body panel, and ordinary reminder copy needs that run. -->
    <div
      class="tuck-effect tuck-effect-right"
      data-card-edit-target={CARD_EDIT_MARKERS.tuckEffect}
      data-card-edit-surface
      style:width={pu(TUCK_EFFECT.thickness)}
      style:padding-block={pu(TUCK_EFFECT.padding)}
      style:background={fillCss(theme.tuckEffect)}
      style:color={theme.tuckEffectInk}
    >
      <span
        class="tuck-effect-text"
        use:fitCondenseHeight={card.tuckEffect}
        style:font-size={pu(TUCK_EFFECT.text.right.size)}
        style:line-height={TUCK_EFFECT.text.right.lineHeight}
        style:translate="{pu(TUCK_EFFECT.text.right.offsetX)} {pu(TUCK_EFFECT.text.right.offsetY)}"
      >{@html renderActionText(card.tuckEffect, ribbonName, customSymbols, 'tuck-effect-symbol')}</span>
    </div>
  {/if}
</div>

<!-- The owner and copies line belongs to the card-content layer even though it
     sits outside the clipped interior. Keeping it before `above-content` lets
     border-break artwork cross this copy at the same boundary as the title,
     values and abilities instead of inventing a separate fixed layer. -->
<div
  class="quantity"
  style:bottom={landscape ? `calc(8% + ${pu(hasBottomTuckEffect ? TUCK_EFFECT.thickness * landscapeRibbonWidth : 0)})` : undefined}
  style:right={px(
    BLEED.width -
      (isHero ? OWNER_LINE.right : QUANTITY.right) +
      (hasRightTuckEffect ? TUCK_EFFECT.thickness : 0)
  )}
  style:top={landscape ? undefined : py(
    capTopToBoxTop(
        (isHero ? OWNER_LINE.capTop : QUANTITY.capTop) -
          (hasBottomTuckEffect ? TUCK_EFFECT.thickness : 0),
      QUANTITY.size
    )
  )}
  style:font-size={landscape ? 'calc(var(--card-short) * .030)' : pu(QUANTITY.size)}
  style:color={theme.bodyInk}
  style:z-index={layerZ('card-content')}
>
  <!--
    Who owns the card, ahead of the count — the one thing here that is new for
    a hero card. `right` alone anchors this element, with no `left` or `width`
    set, so prepending copy grows the box leftward and the count stays put
    exactly where it already was.
  -->
  {#if isHero}
    <span class="quantity-owner">{ownerFullLabel}</span>
    <span class="quantity-rule" style:width={pu(OWNER_LINE.ruleWidth)}></span>
  {/if}
  <!--
    A lowercase letter x, not the multiplication sign: the printed mark is a
    full x-height "x" sitting on the baseline beside the figure, where "×" sets
    small and centres itself on the digit's middle.
  -->
  x{card.quantity}
</div>

{#snippet nameRibbon(symbolPlane: boolean)}
<div
  class="ribbon-layer"
  class:landscape
  class:symbol-plane={symbolPlane}
  class:text-plane={!symbolPlane && hasRibbonNameSymbol}
  style:width={landscape ? `${landscapeRibbonWidth * 100}%` : undefined}
  aria-hidden={symbolPlane ? true : undefined}
  style:z-index={symbolPlane ? ribbonSymbolZ : layerZ('name-ribbon')}
>
{#if isHero}
  <!--
    A hero's combat ribbon.

    Same column as the name ribbon below, and for the same reason: the ribbon's
    length *is* its contents, so the name sets it without anything being
    measured. What is stacked in it is a fixed lead for the head, the name, the
    clearance above the shoulder, and the pennant point.

    The three painted layers are not in that column — each spans the whole
    ribbon and is cut to shape by a mask, so none of them has to know how long
    it is. Their order is the whole of the ribbon's construction:

      fill     the run and its point, in the banner colour
      head     the combat block over the top of it, in the symbol's colour —
               which is what keeps it still while the name grows underneath,
               and what makes the seam between the two colours the head's own
               printed chevron rather than a line ruled across a box
      outline  over both, because the head is the ribbon's full width and an
               outline under it is one the head paints out
  -->
  <div
    class="banner"
    class:hero-banner={isHero}
    style:--symbol-run-size="100% calc(100% - {pu(HERO_RIBBON.pointHeight)})"
    style:--symbol-head-size="{pu(BLEED.width)} {pu(BLEED.height)}"
    style:--symbol-head-position="left {pu(-HERO_RIBBON.x)} bottom {pu(-HERO_POINT_BELOW)}"
    style:left={px(landscape ? HERO_RIBBON.x / landscapeRibbonWidth : HERO_RIBBON.x)}
    style:width={px(HERO_RIBBON.width)}
    style:top={py(HERO_RIBBON.top)}
  >
    <div
      class="banner-ink hero-face"
      style:left="0"
      style:width="100%"
      style:--run-size="calc(100% - {pu(HERO_RIBBON.edgeWidth)}) calc(100% - {pu(HERO_RIBBON.pointHeight)})"
      style:--run-position="left 0 top 0"
      style:--head-size="{pu(BLEED.width)} {pu(BLEED.height)}"
      style:--head-position="left {pu(-HERO_RIBBON.x)} bottom {pu(-HERO_POINT_BELOW)}"
      style:background={fillCss(theme.banner)}
    >
      <SurfacePattern
        pattern={theme.ribbonPattern}
        customPattern={theme.ribbonCustomPattern}
        customWidth={100}
      />
    </div>
    <div
      class="hero-head"
      style:--head-size="{pu(BLEED.width)} {pu(BLEED.height)}"
      style:--head-position="left {pu(-HERO_RIBBON.x)} top {pu(-HERO_RIBBON.top)}"
      style:background={CARD_SYMBOL_COLORS[heroSymbol]}
    ></div>
    <!--
      The stroke: down the right edge, and round the foot. Nowhere else — the
      printed ribbon has none on its left, where it meets the frame, and none
      across its top.

      It does not lie *over* the fill; the two are cut from one silhouette and
      tile. That is why the fill's own run stops `edgeWidth` short of the right
      edge above: laying a stroke over a full-width fill can only eat back into
      it, which is what made the point come out solid stroke-colour and the
      corners look bitten.
    -->
    <div
      class="hero-outline"
      style:left="0"
      style:width="100%"
      style:--edge-run="calc(100% - {pu(HERO_RIBBON.pointHeight)})"
      style:--edge-width={pu(HERO_RIBBON.edgeWidth)}
      style:--point-size="{pu(BLEED.width)} {pu(BLEED.height)}"
      style:--point-position="left {pu(-HERO_RIBBON.x)} bottom {pu(-HERO_POINT_BELOW)}"
      style:background={theme.divider}
    ></div>

    <div class="banner-lead" style:height={pu(HERO_RIBBON_OWNER.top - HERO_RIBBON.top)}></div>

    <!--
      Who may play the card. Vertical for the same reason the name it replaces
      is, and positioned across the ribbon rather than centred in it — see
      `HERO_RIBBON_OWNER_LEFT`, and note that `align-items: center` on the
      column would centre this on the run at 268.5 rather than on the point
      at 262.
    -->
    <div
      class="hero-owner-text"
      style:--ribbon-name-symbol-scale={card.ribbonNameSymbolScale}
      style:--ribbon-name-symbol-cap={NAME_METRICS.cap}
      style:--ribbon-name-symbol-align={(NAME_METRICS.cap - NAME_METRICS.ascent + NAME_METRICS.descent) / 2}
      use:fitHeight={{ text: ownerLabel, condense: card.ribbonNameCondense }}
      data-card-edit-target={symbolPlane ? undefined : CARD_EDIT_MARKERS.ownerName}
      style:align-self="flex-start"
      style:margin-left="calc({pu(HERO_RIBBON_OWNER_LEFT - HERO_RIBBON.x)} + {pu(
        (HERO_RIBBON_OWNER.size * HERO_RIBBON_OWNER.lineHeight) / 2
      )} * (1 - var(--name-run-scale, 1)))"
      style:font-size="calc({pu(HERO_RIBBON_OWNER.size)} * var(--name-condense, 1) * var(--fit-scale, 1))"
      style:scale="var(--name-cross-scale, 1) 1"
      style:line-height={HERO_RIBBON_OWNER.lineHeight}
      style:max-height={pu(HERO_RIBBON_OWNER.maxLength)}
      style:color={theme.bannerInk}
    >
      {@html renderCustomSymbolText(ownerLabel, customSymbols, 'ribbon-name-symbol', 'ribbon-name-symbol-slot')}
    </div>

    <div class="banner-tail" style:height={pu(HERO_RIBBON_OWNER.pointGap)}></div>

    <!-- The point is painted by the ink layers; here it only reserves its run. -->
    <div class="banner-head" style:height={pu(HERO_RIBBON.pointHeight)}></div>
  </div>

  <!--
    Icon and value, in the coloured head. The icon is forced white by filter
    rather than swapped for a white asset: `CARD_SYMBOLS` already exists in the
    villain/minion colours this same file draws elsewhere, and
    `brightness(0) invert(1)` turns any opaque pixel white while leaving
    transparency alone — the identical trick printer-friendly mode already uses
    on these same symbol files, for the same reason.
  -->
  {@const size = CARD_SYMBOL_SIZES[heroSymbol]}
  {@const symbolWidth = card.split
    ? HERO_SPLIT_RIBBON_SYMBOL.width
    : heroSymbol === 'hybrid-attack'
      ? HERO_HYBRID_ATTACK_SYMBOL_WIDTH
      : size.width}
  {@const symbolTop = card.split ? HERO_SPLIT_RIBBON_SYMBOL.top : HERO_RIBBON_SYMBOL.top}
  {@const symbolCenterX =
    HERO_RIBBON_SYMBOL.centerX + (card.split ? HERO_SPLIT_RIBBON_SYMBOL.offsetX : 0)}
  <img
    class="hero-symbol"
    src={CARD_SYMBOLS[heroSymbol]}
    alt={heroSymbol}
    style:left={pu(ribbonOffset + symbolCenterX - symbolWidth / 2)}
    style:top={pu(symbolTop)}
    style:width={pu(symbolWidth)}
  />

  {#if showSymbolValue}
    <span
      class="hero-symbol-value"
      data-card-edit-target={symbolPlane ? undefined : CARD_EDIT_MARKERS.symbolValue}
      style:left={pu(ribbonOffset + HERO_RIBBON.centerX)}
      style:top={pu(digitTopToBoxTop(HERO_RIBBON_VALUE.top, HERO_RIBBON_VALUE.size))}
      style:font-size={pu(HERO_RIBBON_VALUE.size)}
      style:color={theme.bannerInk}
    >
      {card.symbolValue}
    </span>
  {/if}
{:else}
  <!--
    Name ribbon. A column: the clearance below the frame, the name, the
    clearance above the shoulder, then the pennant head — so the ribbon's
    length *is* its contents, and the name sets it without anything being
    measured.

    Fill and outline are each one element spanning the whole ribbon, so a
    gradient is painted once down its full length rather than restarting at the
    point. Each is cut to shape by two mask layers: a plain rectangle for the
    straight run — which can therefore be any length without distorting — and
    the art itself for the pennant head, sampled at its natural size.
  -->
  <div
    class="banner villain-banner"
    style:left={px(landscape ? INTERIOR.x / landscapeRibbonWidth : BANNER.x)}
    style:width={px(BANNER.width)}
    style:--symbol-run-size="100% calc(100% - {pu(BANNER_HEAD.height)})"
    style:--symbol-head-size="{pu(BLEED.width)} {pu(BLEED.height)}"
    style:--symbol-head-position="left {pu(-BANNER.x)} bottom {pu(-BANNER_HEAD_BELOW)}"
  >
    <div
      class="banner-ink banner-face"
      style:left={pu(BANNER_HEAD.x - BANNER.x)}
      style:width={pu(BANNER_HEAD.width)}
      style:--run-size="{pu(BANNER.width)} calc(100% - {pu(BANNER_HEAD.height)})"
      style:--run-position="left {pu(BANNER.x - BANNER_HEAD.x)} top 0"
      style:--head-size="{pu(BLEED.width)} {pu(BLEED.height)}"
      style:--head-position="left {pu(-BANNER_HEAD.x)} bottom {pu(-BANNER_HEAD_BELOW)}"
      style:background={fillCss(theme.banner)}
    >
      <SurfacePattern
        pattern={theme.ribbonPattern}
        customPattern={theme.ribbonCustomPattern}
        customWidth={100}
      />
    </div>
    <div
      class="banner-ink banner-outline"
      style:left={pu(BANNER_HEAD.x - BANNER.x)}
      style:width={pu(BANNER_HEAD.width)}
      style:--run-size="{pu(BANNER.edge.width)} calc(100% - {pu(BANNER_HEAD.height)})"
      style:--run-position="left {pu(BANNER.edge.x - BANNER_HEAD.x)} top 0"
      style:--head-size="{pu(BLEED.width)} {pu(BLEED.height)}"
      style:--head-position="left {pu(-BANNER_HEAD.x)} bottom {pu(-BANNER_HEAD_BELOW)}"
      style:background={theme.divider}
    ></div>

    <div class="banner-lead" style:height={pu(NAME_TOP)}></div>

    <!--
      Set vertically rather than rotated, so the name's length is its box's
      height and the column above can lay itself out around it. The half turn
      puts the reading direction bottom-up, which also puts the last character
      at the top, against the clearance the frame is measured from. Names that
      fill that measured run condense rather than losing their final characters
      or shrinking across the ribbon.
    -->
    <div
      class="name"
      style:--ribbon-name-symbol-scale={card.ribbonNameSymbolScale}
      style:--ribbon-name-symbol-cap={NAME_METRICS.cap}
      style:--ribbon-name-symbol-align={(NAME_METRICS.cap - NAME_METRICS.ascent + NAME_METRICS.descent) / 2}
      use:fitHeight={{ text: printedRibbonName, condense: card.ribbonNameCondense }}
      data-card-edit-target={symbolPlane ? undefined : CARD_EDIT_MARKERS.ownerName}
      style:font-size="calc({pu(NAME.size)} * var(--name-condense, 1) * var(--fit-scale, 1))"
      style:scale="var(--name-cross-scale, 1) 1"
      style:max-height={pu(NAME.maxLength)}
      style:color={theme.bannerInk}
    >
      {@html renderCustomSymbolText(printedRibbonName, customSymbols, 'ribbon-name-symbol', 'ribbon-name-symbol-slot')}
    </div>

    <div class="banner-tail" style:height={pu(NAME.headGap)}></div>

    <!-- The head is painted by the ink layers; here it only reserves its run. -->
    <div class="banner-head" style:height={pu(BANNER_HEAD.height)}></div>
  </div>
{/if}
</div>
{/snippet}

{#if hasRibbonNameSymbol}
  {@render nameRibbon(true)}
{/if}
{@render nameRibbon(false)}

<!--
  Split card: two stacked halves with a floating separator. The lower half is
  sized by its own content and the upper half absorbs the remainder, so the
  separator rises as the defense side fills up — no measuring, no JS.

  `min-height` is the printed run. Past that the column grows, which is what
  lets a busy split card push the whole panel up rather than truncate.
-->
{#snippet splitBody()}
  <div
    class="split"
    style:margin-inline={pu(-SPLIT_SEPARATOR_OVERHANG)}
    style:min-height={pu(isHero ? 0 : SPLIT_DEFAULT_HEIGHT)}
    style:color={theme.bodyInk}
  >
    {#each SPLIT_SIDES as side (side.key)}
      {#if side.key === 'defense'}
        <!--
          Only the bar is in the flow; the art hangs below the box's bottom
          edge so its shoulders rise into the upper half, and it takes the
          frame's fill so the join with the border is seamless.

          A solid frame matches exactly. A *gradient* frame does not: the
          border samples it across the whole card and the separator can only
          sample it across its own 46px, because where the separator lands is
          decided by flex — by how far the defense side has filled — and CSS
          cannot read that back to offset the gradient. Fixing it would mean
          measuring the run position at every keystroke.
        -->
        <div class="split-separator" style:height={pu(SPLIT_SEPARATOR_BAR)}>
          <div
            class="separator-art"
            style:height={pu(SPLIT_SEPARATOR.file.height)}
            style:left={pu(-SPLIT_SEPARATOR.inkX)}
            style:width={pu(SPLIT_SEPARATOR.file.width)}
            style:background={fillCss(theme.frame)}
          ></div>
        </div>
      {/if}

      {@const value = side.key === 'attack' ? card.attack : card.defense}
      {@const ability = side.key === 'attack' ? card.ability : card.defenseAbility}
      {@const symbol = CARD_SYMBOL_SIZES[side.key]}
      <div
        class="half"
        class:upper={side.key === 'attack'}
        style:margin-inline={pu(SPLIT_SEPARATOR_OVERHANG)}
        style:min-height={pu(
          isHero ? 0 : side.key === 'attack' ? SPLIT.minUpper : SPLIT.minLower
        )}
        style:padding-block={pu(SPLIT.padding)}
      >
        <!-- The upper half owns the spare height, but its content sits against
             the separator rather than at the top of that spare space. Keeping
             every element in one wrapper makes the symbol, value and copy move
             together as the half expands. -->
        <div class="half-content">
          {#if value !== null}
            <img
              class="split-symbol"
              src={CARD_SYMBOLS[side.key]}
              alt={side.key}
              style:left={px(VALUE_STACK.symbolCenterX - symbol.width / 2 - BODY_PANEL.x, BODY_PANEL)}
              style:top="0"
              style:width={pu(symbol.width)}
            />
            <span
              class="split-number"
              data-card-edit-target={side.key === 'attack'
                ? CARD_EDIT_MARKERS.attack
                : CARD_EDIT_MARKERS.defense}
              style:left={px(VALUE_STACK.numberX - BODY_PANEL.x, BODY_PANEL)}
              style:top={pu(VALUE_STACK.numberOffset - 25)}
              style:font-size={pu(VALUE_STACK.numberSize)}
            >
              {value}
            </span>
          {/if}

          <!--
            Same block as the unsplit card: the rule stretches to whichever is
            taller, this half's symbol or its ability text.

            `min-height` holds even with no rule to stretch — it is what keeps
            the half tall enough for its symbol, which is positioned over the
            block rather than inside it.
          -->
          <div
            class="ability-block"
            style:margin-left={px(ABILITY_RULE.x - BODY_PANEL.x, BODY_PANEL)}
            style:min-height={pu(value === null ? 0 : symbol.height)}
          >
            <!--
              The horizontal split can be intentional even without printed copy.
              Each vertical rule still needs visible content on its own half.
            -->
            {#if value !== null && !abilityIsEmpty(ability)}
              <div
                class="rule-v"
                style:width={pu(ABILITY_RULE.width)}
                style:background={theme.bodyInk}
              ></div>
            {/if}

            <div
              class="block-ability"
              style:margin-left={pu(abilityGap)}
              style:width={pu(ABILITY.width)}
              style:font-size={pu(abilitySize)}
              style:line-height={ABILITY.lineHeight}
              style:letter-spacing="{ABILITY.tracking}em"
            >
              <AbilityText
                {ability}
                sourceRegion={side.key === 'attack' ? 'primary-ability' : 'defense-ability'}
                placeholder=""
                subject={ribbonName}
                bonusInk={theme.bonusAbilityInk}
                bonusTextSize={theme.abilityFontSize}
                bonusIconSize={theme.bonusIconSize}
                {customSymbols}
              />
            </div>
          </div>
        </div>
      </div>
    {/each}
  </div>
{/snippet}

<!--
  Outer frame: it covers everything outside the card window.

  A hero's is its own file, not a reuse of the villain's. The supplied art
  differs in one visible way — its bottom right corner takes the same radius as
  the other three, where the villain frame sweeps out to clear the copies count
  — and in one invisible one: its window sits four pixels further in, which is
  why the interior behind it is drawn to `INTERIOR` either way and simply
  covered a little more.
-->
<div
  class="mask outer-border"
  class:hero-border={isHero}
  style:background={fillCss(theme.frame)}
  style:z-index={layerZ('outer-frame')}
></div>

<style>
  .bed {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  /*
   * `isolation: isolate` is load bearing, and the reason is worth keeping.
   *
   * `.divider`, `.title`, `.rule` and `.below-title` all carry `z-index: 1`
   * so they paint above `.pattern`/`.custom-pattern` — see `.title`'s own
   * note on why that had to be pinned explicitly for the `foreignObject`
   * rasteriser. But `position: absolute` with `z-index: auto` does **not**
   * establish a stacking context, so those z-indexes were not scoped to the
   * interior at all: they resolved against the *plate*, and a positioned
   * element with `z-index: 1` paints above one with `z-index: auto`
   * regardless of DOM order — which is what `.outer-border` is. The frame
   * was therefore painted *under* the divider rather than over it.
   *
   * Invisible on a villain or minion, whose frame window is exactly
   * `INTERIOR` (143..1488 in `outer_border.png`), so the divider has nothing
   * to stick out past. A hero's window sits four pixels further in
   * (148..1484 in `hero_action_frame.png` — the difference the frame comment
   * above calls out), so the divider printed 5px into the frame on the left
   * and 4px on the right. `overflow: hidden` still clipped it to `INTERIOR`,
   * which is why it looked like a neat couple-pixel overhang rather than
   * anything wilder.
   *
   * Isolating here keeps the ordering those z-indexes were added for — every
   * one of them is a descendant of this box, as are the pattern layers they
   * sit above — while putting the interior as a whole back underneath the
   * frame where DOM order already had it.
   */
  .interior {
    position: absolute;
    overflow: hidden;
    isolation: isolate;
  }

  /* The tall foot strip runs behind the ribbon. Keep it there when the
     symbol is lowered beneath the divider, without lowering the body copy. */
  .content-interior.split-symbol-plane {
    z-index: auto !important;
    isolation: auto;
  }

  .split-symbol-plane .ribbon-foot {
    z-index: var(--ribbon-foot-z);
  }

  .split-symbol-plane .body,
  .split-symbol-plane .bonus-attack-panel {
    z-index: var(--content-z);
  }

  .split-symbol-plane .divider,
  .split-symbol-plane .bonus-attack-divider {
    z-index: calc(var(--content-z) + 1);
  }

  .split-symbol-plane .corner-badge {
    z-index: calc(var(--content-z) + 2);
  }

  .split-symbol-plane .tuck-effect {
    z-index: calc(var(--content-z) + 3);
  }

  /*
   * Always its printed size. The panel rises over the artwork rather than
   * resizing it, so the image is never rescaled to fit a moving window —
   * what it shows is the Design tab's business and nothing else's.
   */
  .art {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    overflow: hidden;
  }

  /* Give the combat copy its own width reference on a sideways card so
     the original badges and special effects stay in proportion to its pane. */
  .content-interior.landscape { container-type: inline-size; border-start-start-radius: 0 !important; border-end-start-radius: 0 !important; }
  .content-interior.landscape .stack { top: 0; bottom: auto; padding-top: 12cqw; }
  .landscape-ribbon-foot {
    position: absolute;
    inset: auto auto 0 0;
    display: grid;
    place-items: center;
    min-width: 7cqw;
    padding: .8cqw;
    border: .3cqw solid;
  }
  .landscape-ribbon-foot img { width: auto; object-fit: contain; }
  .ribbon-layer.landscape { container-type: inline-size; }

  /*
   * Divider and panel, anchored to the bottom of the interior and sized by
   * their contents, so the panel grows upward and carries the divider — and
   * the boost riding on it — up the card.
   */
  .stack {
    position: absolute;
    bottom: 0;
    left: 0;
    width: 100%;
    display: flex;
    flex-direction: column;
  }

  /*
   * Lifted above the panel because the boost ring hangs well below the bar,
   * and the panel's background would otherwise paint over its lower half.
   */
  /*
   * Stands on the divider (`bottom: 100%` against `.stack`, whose first flow
   * child is the bar) and runs up behind the ribbon. No `z-index`: it must
   * stay *under* `.divider`, which has one, and under the ribbon, which is
   * outside `.interior` and painted after it.
   */
  .ribbon-foot {
    position: absolute;
    bottom: 100%;
    pointer-events: none;
  }

  /*
   * Bottom-aligned, and centred on the ribbon's own axis rather than on the
   * strip's — a hero's ribbon comes to its point at 262, not at the middle of
   * its run, and the symbol has to stand over the point like the name above it
   * does. `translateX(-50%)` is what lets `left` be that axis directly.
   */
  /* Flush with the strip's right edge and running its whole height, so it
     meets the ribbon's stroke above and the divider bar below with nothing
     between. Under the symbol, which is a later sibling. */
  .ribbon-foot-edge {
    position: absolute;
    top: 0;
    bottom: 0;
    right: 0;
  }

  .ribbon-foot-symbol {
    position: absolute;
    display: block;
    width: auto;
    transform: translateX(-50%);
    object-fit: contain;
  }

  .divider {
    position: relative;
    flex: none;
    z-index: 1;
  }

  /* Sized by its contents, floored at the printed height, capped past that. */
  .body {
    position: relative;
    flex: none;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .bonus-attack-divider {
    position: relative;
    z-index: 2;
    flex: none;
  }

  .bonus-attack-panel {
    position: relative;
    z-index: 1;
    /* Fill slack left by `.body`'s minimum height, especially with no ability copy. */
    flex: 1 0 auto;
    overflow: hidden;
  }

  .bonus-attack-wash {
    position: absolute;
    inset: 0;
    background: var(--print-paper);
    pointer-events: none;
  }

  .bonus-attack-badge {
    position: relative;
  }

  .bonus-attack-banner {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  .bonus-attack-banner-art {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  .bonus-combat-glyph {
    position: absolute;
    translate: -50% -50%;
    background: var(--print-paper);
    mask: center / contain no-repeat;
  }

  .bonus-attack-value {
    position: absolute;
    z-index: 2;
    translate: -50% 0;
    font-family: var(--card-font-numeral);
    font-weight: var(--card-font-numeral-weight);
    line-height: 1;
  }

  .bonus-attack-copy {
    position: relative;
    z-index: 2;
    display: grid;
    grid-template-columns: var(--bonus-title-column) minmax(0, 1fr);
    align-items: center;
    min-width: 0;
  }

  .bonus-attack-title {
    display: block;
    overflow: hidden;
    font-family: var(--card-font-name);
    font-weight: var(--card-font-name-weight);
    transform-origin: left center;
    text-transform: uppercase;
  }

  .bonus-attack-title :global(.bonus-title-symbol) {
    display: inline-block;
    width: auto;
    height: var(--bonus-title-symbol-height);
    object-fit: contain;
    scale: var(--bonus-title-symbol-scale) 1;
  }

  .bonus-attack-title :global(.bonus-title-symbol[src^='/assets/symbols/bonus_']) {
    height: calc(var(--bonus-title-symbol-height) * 0.86);
  }

  .bonus-attack-title :global(b),
  .bonus-attack-title :global(strong),
  .bonus-attack-ability :global(b),
  .bonus-attack-ability :global(strong) {
    font-weight: 700;
    font-synthesis-weight: auto;
  }

  .bonus-attack-title :global(i),
  .bonus-attack-title :global(em),
  .bonus-attack-ability :global(i),
  .bonus-attack-ability :global(em) {
    font-style: italic;
  }

  .bonus-attack-title-rule {
    grid-column: 2;
  }

  .bonus-attack-ability {
    grid-column: 1 / -1;
    font-family: var(--card-font-text);
    font-weight: var(--card-font-text-weight);
    text-wrap: pretty;
    white-space: pre-wrap;
  }

  .bonus-attack-ability :global(.symbol) {
    display: inline-block;
    width: auto;
    height: 0.82em;
    margin-inline: 0.06em;
    vertical-align: -0.08em;
  }

  .bonus-attack-ability :global(.symbol[src^='/assets/symbols/bonus_']) {
    /* The wide badge needs a shorter box and a neutral baseline. */
    height: 0.68em;
    vertical-align: 0em;
  }

  .artwork-overlay {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
  }

  .artwork-overlay-clip {
    position: absolute;
    overflow: hidden;
    pointer-events: none;
  }

  .artwork-overlay.full-card-coordinates {
    inset: auto;
  }

  .ribbon-layer {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  .text-plane .banner-ink,
  .text-plane .hero-head,
  .text-plane .hero-outline,
  .text-plane :global(.ribbon-name-symbol),
  .symbol-plane .hero-symbol,
  .symbol-plane .hero-symbol-value {
    visibility: hidden;
  }

  .symbol-plane .name,
  .symbol-plane .hero-owner-text {
    color: transparent !important;
  }

  /* Reuse the printed silhouettes: a scaled glyph may fill the ribbon, but
     cannot paint over the illustration beside its run or pointed foot. */
  .symbol-plane .banner {
    mask-repeat: no-repeat;
    mask-clip: no-clip;
    mask-size: var(--symbol-run-size), var(--symbol-head-size), var(--symbol-head-size);
    mask-position: left top, var(--symbol-head-position), var(--symbol-head-position);
  }

  .symbol-plane .hero-banner {
    mask-image: linear-gradient(#000, #000), url('/assets/templates/hero_ribbon_point.png'), url('/assets/templates/hero_ribbon_point_edge.png');
  }

  .symbol-plane .villain-banner {
    mask-image: linear-gradient(#000, #000), url('/assets/templates/banner_fill.png'), url('/assets/templates/banner_border.png');
  }

  .symbol-plane .hero-outline,
  .symbol-plane .banner-outline {
    z-index: 1;
  }

  .tuck-effect {
    position: absolute;
    z-index: 3;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
  }

  .corner-badge {
    position: absolute;
    z-index: 2;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    font-family: var(--card-font-numeral);
    font-weight: var(--card-font-numeral-weight);
    line-height: 1;
    text-align: center;
    white-space: nowrap;
  }

  .corner-badge-content {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
  }

  .corner-badge-background {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  .corner-badge-content :global(.corner-badge-symbol) {
    display: inline-block;
    width: auto;
    max-width: 100%;
    height: 100%;
    object-fit: contain;
  }

  .tuck-effect-bottom {
    right: 0;
    bottom: 0;
    left: 0;
    /* The frame-coloured strip must round the body above it, so its upper
       corners fill the space outside quarter-circles. Ordinary border radii
       would cut those fills away and curve the body in the opposite direction.
       The extra top padding keeps reminder text in its original strip.
       Extend the fill below and beside the interior clip so fractional mask
       edges cannot expose the dark panel at the frame join; padding keeps text
       fixed. SVG arcs provide antialiasing that hard gradient stops lack at
       preview scale. Wider tiles keep the circle centres at the same position.
       Overlap the masks by the chrome seam allowance so their rasterised edges
       cannot leave a hairline at small preview scales. */
    mask:
      var(--tuck-corner-left)
        top left / calc(var(--tuck-radius) + var(--tuck-mask-overlap)) calc(var(--tuck-radius) + var(--tuck-mask-overlap)) no-repeat,
      var(--tuck-corner-right)
        top right / calc(var(--tuck-radius) + var(--tuck-mask-overlap)) calc(var(--tuck-radius) + var(--tuck-mask-overlap)) no-repeat,
      linear-gradient(var(--print-paper), var(--print-paper))
        bottom / 100% calc(100% - var(--tuck-radius)) no-repeat;
  }

  .tuck-effect-right {
    top: 0;
    right: 0;
    bottom: 0;
  }

  .tuck-effect-text {
    display: block;
    flex: none;
    min-width: 0;
    overflow: visible;
    font-family: var(--card-font-text);
    font-weight: var(--card-font-text-weight);
    text-align: center;
    white-space: nowrap;
    transform-origin: center;
  }

  .tuck-effect-bottom .tuck-effect-text {
    transform: scaleX(var(--fit-condense, 1));
  }

  .tuck-effect-text :global(.tuck-effect-symbol) {
    display: inline;
    width: auto;
    height: 0.85em;
    vertical-align: -0.1em;
  }

  .tuck-effect-right .tuck-effect-text {
    overflow: visible;
    writing-mode: vertical-rl;
    text-orientation: mixed;
    transform: rotate(180deg) scaleY(var(--fit-condense, 1));
  }

  .panel-lead,
  .panel-foot {
    flex: none;
    width: 100%;
  }

  /* -- masked template chrome ------------------------------------------ */
  .mask {
    position: absolute;
    inset: 0;
    pointer-events: none;
    mask-size: 100% 100%;
    -webkit-mask-size: 100% 100%;
    mask-repeat: no-repeat;
    -webkit-mask-repeat: no-repeat;
  }

  .outer-border {
    mask-image: url('/assets/templates/outer_border.png');
    -webkit-mask-image: url('/assets/templates/outer_border.png');
  }

  .outer-border.hero-border {
    mask-image: url('/assets/templates/hero_action_frame.png');
    -webkit-mask-image: url('/assets/templates/hero_action_frame.png');
  }

  /* -- hero combat ribbon ----------------------------------------------- */
  /*
   * The combat head. It spans the whole ribbon and is cut to shape by the art
   * at its natural size, anchored to the ribbon's *top* — which is fixed —
   * rather than to its bottom, which is wherever the name has pushed it. That
   * is what leaves the head still while the ribbon lengthens under it.
   */
  .hero-head {
    position: absolute;
    inset: 0;
    pointer-events: none;
    mask-image: url('/assets/templates/hero_combat_banner.png');
    -webkit-mask-image: url('/assets/templates/hero_combat_banner.png');
    mask-size: var(--head-size);
    -webkit-mask-size: var(--head-size);
    mask-position: var(--head-position);
    -webkit-mask-position: var(--head-position);
    mask-repeat: no-repeat;
    -webkit-mask-repeat: no-repeat;
  }

  /*
   * The ribbon's fill and its outline, cut the same way `.banner-face` and
   * `.banner-outline` are: a plain rectangle for the run, so it stretches
   * without distorting, plus the pennant point's own art at natural size,
   * anchored to whatever bottom the name has pushed it to.
   */
  .hero-face {
    mask-image: linear-gradient(#000, #000), url('/assets/templates/hero_ribbon_point.png');
    -webkit-mask-image: linear-gradient(#000, #000),
      url('/assets/templates/hero_ribbon_point.png');
  }

  /*
   * One bar down the run's right edge, plus the foot's own art. Nothing on the
   * left or the top, because the printed ribbon has nothing there.
   *
   * Deliberately *not* a `.banner-ink`: that class describes a fill, in two
   * mask layers sized from `--run-size`/`--head-size`, and wearing both meant
   * its `mask-size` won the cascade and then computed to `auto` because those
   * two custom properties are not set here — which painted the whole ribbon
   * box in the stroke's colour.
   */
  .hero-outline {
    position: absolute;
    top: 0;
    bottom: 0;
    pointer-events: none;
    mask-repeat: no-repeat;
    -webkit-mask-repeat: no-repeat;
    mask-composite: add;
    mask-image: linear-gradient(#000, #000),
      url('/assets/templates/hero_ribbon_point_edge.png');
    -webkit-mask-image: linear-gradient(#000, #000),
      url('/assets/templates/hero_ribbon_point_edge.png');
    mask-size: var(--edge-width) var(--edge-run), var(--point-size);
    -webkit-mask-size: var(--edge-width) var(--edge-run), var(--point-size);
    mask-position: right 0 top 0, var(--point-position);
    -webkit-mask-position: right 0 top 0, var(--point-position);
  }

  /*
   * Drawn, not masked. It used to be lifted out of `inner_border.png` at
   * natural size, which kept its drawn shape — but a mask can only ever be as
   * smooth as its own alpha, and that art's ring was thresholded flat: its
   * inner edge ran 255,255,239,16,0, a transition crammed into a single pixel.
   * That is the stepped inner circle on an exported card, and no amount of
   * resampling recovers a curve the art no longer has.
   *
   * `BOOST_RING` is exactly the annulus's bounding box (`cx/cy ± outerRadius`),
   * so the ring *is* a circle with a 16px stroke — `outerRadius - innerRadius`
   * — and a `border-radius: 50%` border draws precisely that, antialiased by
   * the browser at whatever size the card is rasterised to. Nothing about the
   * geometry moves: both radii still come from `BOOST`, which was measured off
   * that same art. It leaves `inner_border.png` unused, which is why nothing
   * in `card-masks.py` touches it.
   *
   * `box-sizing: border-box` comes from `base.css`, so the border grows inward
   * from `BOOST_RING.width` rather than adding to it.
   */
  .boost-ring {
    position: absolute;
    pointer-events: none;
    border-radius: 50%;
    border-style: solid;
  }

  .title-zone {
    flex: none;
    font-size: 0;
    line-height: 0;
  }

  .boost-title-clearance {
    float: right;
    box-sizing: border-box;
    width: max-content;
    overflow: hidden;
    border-style: solid;
    visibility: hidden;
    font-family: var(--card-font-text);
    font-weight: var(--card-font-text-weight);
    white-space: nowrap;
  }

  .boost-assembly {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  /* -- name ribbon ----------------------------------------------------- */
  /*
   * Hangs from the card's top edge; its height is whatever its contents come
   * to, which is how the name sets the ribbon's length.
   */
  .banner {
    position: absolute;
    top: 0;
    display: flex;
    flex-direction: column;
    /* The ribbon's centre line is the name's, so this is what keeps type on axis. */
    align-items: center;
  }

  /*
   * One painted box for the whole ribbon — which is what keeps a gradient
   * running unbroken from the top of the run into the point — cut to shape by
   * two mask layers. The first is a plain rectangle covering everything above
   * the head, so the run stretches without distorting. The second is the art,
   * placed at its natural size and anchored to the ribbon's bottom, so the
   * point translates rather than scales and keeps its proportions.
   *
   * The box is as wide as the head, which overhangs the run on the left; the
   * run layer is inset to match.
   */
  .banner-ink {
    position: absolute;
    top: 0;
    bottom: 0;
    mask-size: var(--run-size), var(--head-size);
    -webkit-mask-size: var(--run-size), var(--head-size);
    mask-position: var(--run-position), var(--head-position);
    -webkit-mask-position: var(--run-position), var(--head-position);
    mask-repeat: no-repeat;
    -webkit-mask-repeat: no-repeat;
    mask-composite: add;
    pointer-events: none;
  }

  .banner-face {
    mask-image: linear-gradient(#000, #000), url('/assets/templates/banner_fill.png');
    -webkit-mask-image: linear-gradient(#000, #000), url('/assets/templates/banner_fill.png');
  }

  .banner-outline {
    mask-image: linear-gradient(#000, #000), url('/assets/templates/banner_border.png');
    -webkit-mask-image: linear-gradient(#000, #000), url('/assets/templates/banner_border.png');
  }

  .banner-lead,
  .banner-tail,
  .banner-head {
    flex: none;
    width: 100%;
  }

  /*
   * A plain circle rather than a masked full-card layer, so a gradient fill
   * spans the disc instead of the whole 1632px frame.
   */
  .boost-disc {
    position: absolute;
    border-radius: 50%;
    pointer-events: none;
  }

  /* -- type ------------------------------------------------------------ */
  /*
   * Set in a vertical writing mode rather than rotated: the type really is
   * laid out down the ribbon, so the box's height is the name's length and the
   * column can size itself from it. A rotation would have left a horizontal
   * box that the column could not read.
   *
   * `vertical-rl` sets Latin sideways clockwise; the half turn brings it back
   * to reading bottom-up — the same face the rotation used to give — and puts
   * the name's end at the top of the box.
   */
  .name {
    position: relative;
    flex: none;
    writing-mode: vertical-rl;
    rotate: 180deg;
    font-family: var(--card-font-name);
    font-weight: var(--card-font-name-weight);
    line-height: 0.88;
    white-space: pre;
    overflow: visible;
  }

  .name :global(.ribbon-name-symbol-slot),
  .hero-owner-text :global(.ribbon-name-symbol-slot) {
    position: relative;
    display: inline-block;
    width: calc(1em * var(--ribbon-name-symbol-cap));
    height: calc(1em * var(--ribbon-name-symbol-cap) * var(--ribbon-name-symbol-aspect, 1));
    /* In vertical text, `middle` shifts the image towards the cap tops.
       Match the central baseline, then offset from the em centre to the caps. */
    vertical-align: calc(1em * var(--ribbon-name-symbol-align));
    margin-inline: 0.08em;
  }

  /* Keep spacing between symbols and letters, without adding to the ribbon's
     measured outer clearance when a symbol starts or ends the name. */
  .name :global(.ribbon-name-symbol-slot-start),
  .hero-owner-text :global(.ribbon-name-symbol-slot-start) {
    margin-inline-start: 0;
  }

  .name :global(.ribbon-name-symbol-slot-end),
  .hero-owner-text :global(.ribbon-name-symbol-slot-end) {
    margin-inline-end: 0;
  }

  .name :global(.ribbon-name-symbol),
  .hero-owner-text :global(.ribbon-name-symbol) {
    position: absolute;
    left: 50%;
    top: 50%;
    width: calc(1em * var(--ribbon-name-symbol-cap) * var(--ribbon-name-symbol-aspect, 1));
    height: calc(1em * var(--ribbon-name-symbol-cap));
    max-width: none;
    object-fit: contain;
    translate: -50% -50%;
    /* The slot reserves the rotated bounds, rather than a square with empty
       space either side of a narrow glyph. */
    rotate: 90deg;
    scale: var(--ribbon-name-symbol-scale, 1);
    transform-origin: center;
  }

  /* -- hero ribbon content ----------------------------------------------- */
  .hero-symbol {
    position: absolute;
    height: auto;
    /* Recoloured white regardless of the file's own ink — see the markup. */
    filter: brightness(0) invert(1);
  }

  .hero-symbol-value {
    position: absolute;
    translate: -50% 0;
    font-family: var(--card-font-numeral);
    font-weight: var(--card-font-numeral-weight);
    line-height: 1;
  }

  .hero-owner-text {
    position: relative;
    flex: none;
    writing-mode: vertical-rl;
    rotate: 180deg;
    font-family: var(--card-font-name);
    font-weight: var(--card-font-name-weight);
    text-transform: uppercase;
    white-space: pre;
    overflow: visible;
  }

  /*
   * `line-height` and the horizontal squeeze both come from `TITLE` — see there
   * for why. The squeeze is anchored left because that is the edge the title is
   * positioned by; scaling about the centre would walk it off its measured `x`.
   *
   * In flow rather than pinned, so it can wrap, and bounded to two lines so a
   * long title cannot push the ability copy an unbounded distance down the
   * card.
   *
   * **An ordinary block, deliberately not a `-webkit-box`.** The bound used to
   * be `-webkit-line-clamp`, which buys an ellipsis on the clipped line and
   * costs the ability to put anything but text in here: legacy box layout
   * blockifies every child of the box, so a symbol inserted into a title took a
   * line of its own wherever it sat. Wrapping the run in a single inline child
   * was tried and did not fix it. `max-height` at exactly `TITLE_MAX_LINES`
   * line boxes bounds the same thing through the ordinary inline layout every
   * other piece of copy on this card already uses.
   *
   * What that gives up is the ellipsis, which this face can afford: `.split`,
   * `.half` and `.ability-block` all clip rather than ellipsise, so a clipped
   * title reads as the same "this does not fit" signal they do. Nothing legible
   * is lost to the clip either — at this face's metrics the second line's
   * capitals sit about 0.15em clear of the cut, because `line-height` is 0.9
   * against a cap height of 0.703.
   */
  .title {
    /*
     * A flex item with no explicit `position` still paints above an absolute
     * sibling with `z-index: auto` in an ordinary document — flexbox gives
     * `z-index: auto` items the same stacking as `position: relative` for
     * exactly this reason — but that rule did not carry over into the
     * `foreignObject` this face gets cloned into for rasterising (see
     * `card-image.ts`), where `.pattern`/`.custom-pattern` painted over this,
     * the rule and the ability copy below it instead. Pinning the stacking
     * explicitly, the same three lines on all three, is what makes the
     * screen preview and the export agree.
     */
    position: relative;
    z-index: 1;
    display: block;
    font-family: var(--card-font-name);
    font-weight: var(--card-font-name-weight);
    transform-origin: left center;
    text-transform: uppercase;
    /* `max-height` is inline, in `pu()` — two of this face's own line boxes. */
    overflow: hidden;
  }

  /*
   * A symbol inserted into the title, sized to the title's own cap height so
   * it stands exactly as tall as the capitals either side of it. No printed
   * card sets a symbol in its title, so there is no template to measure this
   * against — matching the caps is the only choice with a reason behind it.
   *
   * Height alone is enough to place it: an image sits its bottom edge on the
   * baseline by default, which is where a capital's foot is too.
   *
   * Both the height and the counter-scale are computed **inline** on the title
   * in `pu()`, like every other measured thing on this face. The generated
   * token image reads those values through custom properties because markup
   * inserted by `{@html}` cannot carry Svelte style directives of its own.
   *
   * The counter-scale undoes `.title`'s own 4% horizontal squeeze. That
   * squeeze is a type correction — the stand-in face sets wider than Knockout
   * — and applying it to a round symbol would just make it an oval. A
   * transform does not affect layout, so the glyph's advance stays squeezed
   * with the type around it while its ink comes out circular.
   */
  .title :global(.title-symbol) {
    /*
     * `inline-block`, and it is not optional: `base.css` resets every `img`
     * to `display: block`, so a symbol in the title came out block-level and
     * broke the line either side of itself — `Card Title{{defense}}` printed
     * the words on one line and the shield alone on the next, with nothing
     * near the box's width to blame it on (105px of text plus an 18px glyph
     * in a 289px box). Every *other* symbol on this face is absolutely
     * positioned, where `block` is right and no override is wanted, which is
     * exactly why this one was easy to miss — it is the only one that is
     * inline content. `AbilityText`'s `.symbol` and `HeroCharacterCardFace`'s
     * `.ability-symbol` already carry the same override for the same reason.
     */
    display: inline-block;
    height: var(--title-symbol-height);
    width: auto;
    object-fit: contain;
    scale: var(--title-symbol-scale) 1;
  }

  .title :global(.title-symbol[src^='/assets/symbols/bonus_']) {
    height: calc(var(--title-symbol-height) * 0.46);
  }

  .boost-effect {
    position: absolute;
    display: flex;
    align-items: center;
    overflow: hidden;
    width: max-content;
    border-style: solid;
    pointer-events: none;
  }

  .boost-effect-label {
    flex: 1 1 auto;
    min-width: 0;
    /* One line box even when blank: empty, it collapsed to no height and left
       the direct-edit target unclickable. Non-empty copy is exactly one line. */
    min-height: 1lh;
    overflow: hidden;
    font-family: var(--card-font-text);
    font-weight: var(--card-font-text-weight);
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  /* Bebas ships as one weight; bold title runs deliberately permit synthesis. */
  .title :global(b),
  .title :global(strong) {
    font-weight: 700;
    font-synthesis-weight: auto;
  }

  .title :global(i),
  .title :global(em) {
    font-style: italic;
  }

  /* Now a flow sibling of `.title`, so it rides down when the title wraps. */
  .rule {
    /* See `.title`'s own comment — same reason, same fix. */
    position: relative;
    z-index: 1;
    flex: none;
  }

  /* Keep the measured title-to-body geometry unchanged when the optional
     rule is absent; only its ink disappears. */
  .rule.absent {
    visibility: hidden;
  }

  /*
   * Everything from the rule down, repositioned against wherever the title's
   * flow put it rather than against the panel's own top — see
   * `belowTitleRule`. `overflow: hidden` resets this flex item's automatic
   * minimum size to zero, the same trick `.ability-block` and `.split` already
   * rely on, so it can still shrink if the panel runs out of room.
   */
  .below-title {
    /* See `.title`'s own comment — same reason, same fix. */
    position: relative;
    z-index: 1;
    flex: 0 1 auto;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .title.boost-aware {
    display: inline-block;
    vertical-align: top;
  }

  /* A compact split stack belongs at the panel's foot. Any unused room sits
     above the attack half and is surrendered as either side gains copy. */
  .below-title.split-layout {
    flex: 1 1 auto;
  }

  .value-symbol {
    position: absolute;
    height: auto;
  }

  /* -- split layout ---------------------------------------------------- */
  /*
   * Grows the panel while there is room to give and shrinks once the panel is
   * at its cap, so an over-full split card truncates with its separator still
   * on the card rather than pushing it off the bottom.
   */
  .split {
    position: relative;
    flex: 0 1 auto;
    display: flex;
    flex-direction: column;
    /*
     * Once both halves are at their floors there is no more room to give, so an
     * over-full card truncates at the panel edge rather than printing over the
     * border. Visible truncation is the signal that the text is too long.
     */
    overflow: hidden;
    margin-top: auto;
  }

  /*
   * The lower half is sized by its content; the upper half grows into what is
   * left. That is what makes the rule float without measuring anything.
   */
  .half {
    position: relative;
    display: flex;
    flex-direction: column;
    /* Sized by content while there is slack; gives way once there is none. */
    flex: 0 1 auto;
    /*
     * A half that has run out of room truncates at its own edge. Without this
     * the copy — and now the rule, which is as long as the copy — would carry
     * on across the separator and into the other half.
     */
    overflow: hidden;
  }

  .half.upper {
    flex: 1 1 auto;
  }

  /*
   * The lower half ends with the Bonus ability, so letting it shrink alongside
   * the upper half clips that final line at the card foot even while the upper
   * half still has room it can surrender. Keep the lower half at its content
   * height; the flexible upper half gives way first when both sides are busy.
   */
  .half:not(.upper) {
    flex-shrink: 0;
  }

  .half-content {
    position: relative;
    flex: none;
    width: 100%;
  }

  .half.upper .half-content {
    margin-top: auto;
  }

  /*
   * The separator occupies only its flat bar. The art is taller and hangs from
   * the bar's bottom edge, so its curved shoulders rise into the upper half's
   * outer corners — where the value symbol and the ability column never reach.
   */
  .split-separator {
    position: relative;
    flex: none;
    width: 100%;
  }

  .separator-art {
    position: absolute;
    bottom: 0;
    mask-image: url('/assets/templates/split_effect_separator.png');
    -webkit-mask-image: url('/assets/templates/split_effect_separator.png');
    mask-size: 100% 100%;
    -webkit-mask-size: 100% 100%;
    mask-repeat: no-repeat;
    -webkit-mask-repeat: no-repeat;
    pointer-events: none;
  }

  .split-symbol {
    position: absolute;
    height: auto;
  }

  .split-number {
    position: absolute;
    font-family: var(--card-font-numeral);
    font-weight: var(--card-font-numeral-weight);
    line-height: 1;
  }

  .value-number {
    position: absolute;
    font-family: var(--card-font-numeral);
    font-weight: var(--card-font-numeral-weight);
    line-height: 1;
  }

  /* -- rule and ability text ------------------------------------------- */
  /*
   * The rule and the copy it separates are one row, and the rule is a flex
   * item that stretches. Its length is therefore the row's height: the ability
   * text's own height, floored at the value stack's run and capped at the
   * bottom the copy was already held to. That is how the rule matches the
   * taller of the two columns without measuring either.
   */
  .ability-block {
    position: relative;
    display: flex;
    align-items: stretch;
    overflow: hidden;
  }

  .rule-v {
    flex: none;
  }

  .block-ability {
    position: relative;
    font-family: var(--card-font-text);
    font-weight: var(--card-font-text-weight);
  }

  /*
   * Centred across by the box — a digit's ink is near enough symmetrical
   * horizontally — and down by its *digits*, which is not the same thing. See
   * `digitMiddleToBoxTop`. Leading comes from `BOOST_VALUE.lineHeight`, set
   * inline, because the placement is solved against that same number.
   */
  .boost-value {
    position: absolute;
    translate: -50% 0;
    font-family: var(--card-font-numeral);
    font-weight: var(--card-font-numeral-weight);
  }

  .boost-symbol {
    position: absolute;
    display: block;
    object-fit: contain;
  }

  .quantity {
    position: absolute;
    display: flex;
    align-items: center;
    gap: 0.3em;
    font-family: var(--card-font-text);
    font-weight: var(--card-font-text-weight);
    line-height: 1;
    opacity: 0.9;
  }

  .quantity-owner {
    text-transform: uppercase;
    white-space: nowrap;
  }

  .quantity-rule {
    align-self: stretch;
    background: currentColor;
    opacity: 0.6;
  }
</style>
