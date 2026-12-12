<script lang="ts">
  /**
   * Initiative card: three bands — who acts, what happens Right Now, and what
   * happens at the End of Round.
   *
   * Each band label is set bottom-up to the left of a vertical separator. Bands
   * take their own fill and can each carry artwork, so any mix of image and
   * colour is possible.
   *
   * The bars between the bands and the label separators are drawn here rather
   * than masked out of the template: the template bakes them in at the villain
   * card's band positions, which a minion's shorter subject band does not
   * share. `initiative_frame.png` is the same file with both erased.
   */
  import type { CardTheme } from '$lib/cards/style';
  import { fillCss, solid } from '$lib/cards/style';
  import type { InitiativeBands } from '$lib/cards/types';
  import { INITIATIVE_SUBJECT_LABELS } from '$lib/cards/types';
  import { createArtwork } from '$lib/core/artwork';
  import type { InitiativeCard } from '$lib/cards/types';
  import { initiativeBandLabel } from '$lib/cards/types';
  import type { CustomSymbol } from '$lib/symbols/types';
  import { renderRichAbilityText } from '$lib/text/action-text';
  import { escapeHtml, richTextIsEmpty } from '$lib/text/rich-text';
  import CardArt from './CardArt.svelte';
  import type { InitiativeBandBox } from './geometry';
  import {
    capTopToBoxTop,
    digitTopToBoxTop,
    INITIATIVE,
    INITIATIVE_BAND_DEFAULTS,
    INITIATIVE_BLEED as FRAME,
    initiativeBands,
    px,
    pu,
    py,
    seamBed
  } from './geometry';

  function fallbackBands(): InitiativeBands {
    const band = (key: keyof typeof INITIATIVE_BAND_DEFAULTS) => ({
      fill: solid(INITIATIVE_BAND_DEFAULTS[key].fill),
      ink: INITIATIVE_BAND_DEFAULTS[key].ink,
      artwork: createArtwork(),
      showArtwork: false
    });
    return {
      subject: band('subject'),
      rightNow: band('rightNow'),
      endOfRound: band('endOfRound')
    };
  }

  interface Props {
    card: InitiativeCard;
    theme: CardTheme;
    /** Assigned figure name, used only when the saved top-band copy is exactly empty. */
    subjectFallback?: string | null;
    customSymbols?: CustomSymbol[];
  }

  let { card, theme, subjectFallback = null, customSymbols = [] }: Props = $props();

  const badge = INITIATIVE.moveBadge;
  const badgeLeft = $derived(badge.right - badge.width - (card.moveValue >= 10 ? badge.twoDigitRoom : 0));
  // Preserve the printed inset as text grows the band beneath the badge.
  const badgeTop = (INITIATIVE.rightNowHeight - badge.height) / 2;

  /**
   * Custom headings share the minion card's starting height so a short heading
   * keeps the extra room available for the other bands.
   */
  const bandBoxes = $derived(
    initiativeBands(card.useCustomHeading || (card.subject === 'minion' && card.variant === 'card')
      ? 'minion' : 'villain')
  );

  /**
   * Documents are repaired on load, so `bands` should always be present. This
   * fallback is here because a render that throws does not just blank the
   * card — it leaves the effect graph broken, so later edits stop painting too.
   * A preview that is merely wrong is far cheaper than one that is dead.
   */
  const bands = $derived(card.bands ?? fallbackBands());

  /** The Right Now copy gives way to the badge rather than running under it. */
  const rightNowWidth = $derived(
    card.showMove
      ? badgeLeft - 40 - INITIATIVE.textX
      : INITIATIVE.textWidth
  );

  const fallbackActor = $derived(
    subjectFallback?.trim() || INITIATIVE_SUBJECT_LABELS[card.subject]
  );

  /*
   * Exact empty means "follow the assigned figure". Whitespace is deliberately
   * different: it is the author's escape hatch for a visually blank top band.
   * Keep a non-blank subject for generated prose and `{{name}}` tokens even
   * when that band is intentionally blank.
   */
  const actor = $derived(card.subjectText.length === 0 ? fallbackActor : card.subjectText.trim());
  const abilitySubject = $derived(actor || fallbackActor);

  /**
   * A character card almost always just says the figure takes a turn, so that
   * is what it prints until the author writes something else. Derived rather
   * than seeded into the document, so it follows the figure's name instead of
   * going stale the moment they rename it.
   *
   * An *effect* card gets no such default — there is nothing a generic effect
   * can be assumed to do — so this is legitimately empty, and an empty band
   * must print empty.
   */
  const authoredRightNow = $derived(renderRichAbilityText(card.rightNow, abilitySubject, customSymbols));
  const rightNowText = $derived(
    card.variant === 'card' && richTextIsEmpty(authoredRightNow)
      ? renderRichAbilityText(`${escapeHtml(abilitySubject)} takes a turn.`, abilitySubject, customSymbols)
      : authoredRightNow
  );
  const endOfRoundText = $derived(renderRichAbilityText(card.endOfRound, abilitySubject, customSymbols));

  /**
   * The interior, bled out under the border on every side. It shows in the two
   * gaps between the bands — which is what draws the bars separating them — and
   * closes the hairline the border and the bands would otherwise round apart at
   * some zooms.
   */
  const bed = seamBed(INITIATIVE.interior, FRAME, INITIATIVE.radius);
</script>

{#snippet band(key: 'subject' | 'rightNow' | 'endOfRound', box: InitiativeBandBox)}
  {@const style = bands[key]}
  {@const customHeading = key === 'subject' && card.useCustomHeading}
  <section
    class="initiative-band"
    class:subject-band={key === 'subject'}
    class:custom-heading={customHeading}
    class:right-now-band={key === 'rightNow'}
    class:end-of-round-band={key === 'endOfRound'}
    aria-label={initiativeBandLabel(card, key)}
    style:--band-min-height={pu(key === 'endOfRound' ? 0 : box.height, FRAME)}
    style:--label-inset={pu(INITIATIVE.textTop, FRAME)}
    style:--label-max-height={customHeading
      ? pu(INITIATIVE.subjectHeight.villain - 2 * INITIATIVE.textTop, FRAME)
      : undefined}
    style:--rule-bottom={pu(INITIATIVE.ruleBottomInset[key], FRAME)}
  >
    <div
      class="band-bg"
      style:background={fillCss(style.fill)}
    >
      {#if style.showArtwork}
        <CardArt artwork={style.artwork} background="transparent" useCrop={false} offsetFromWindow />
      {/if}
    </div>

    <!--
      Set vertically rather than rotated, so the label's run is its box's height
      and it can be aligned within the band. `text-align: end` puts it at the top
      of the section, level with the copy beside it, which is how the template
      sets all three.
    -->
    <div
      class="label"
      style:left={pu(INITIATIVE.labelCenterX - INITIATIVE.labelSize / 2 - INITIATIVE.interior.x, FRAME)}
      style:top={customHeading ? undefined : 'var(--label-inset)'}
      style:bottom={customHeading ? undefined : 'var(--label-inset)'}
      style:width={pu(INITIATIVE.labelSize, FRAME)}
      style:font-size={pu(INITIATIVE.labelSize, FRAME)}
      style:color={style.ink}
    >
      {initiativeBandLabel(card, key)}
    </div>

    <!-- Band 1 body: the card type line. -->
    {#if key === 'subject'}
      <div
        class="subject"
        style:left={pu(INITIATIVE.textX - INITIATIVE.interior.x, FRAME)}
        style:top="50%"
        style:width={pu(INITIATIVE.textWidth, FRAME)}
        style:font-size={pu(INITIATIVE.subjectSize, FRAME)}
        style:color={style.ink}
      >
        {actor}
      </div>
    <!-- Band 2 body: Right Now, with the MOVE badge aligned right. -->
    {:else if key === 'rightNow'}
      <div
        class="body rich-card-text"
        style:margin-left={pu(INITIATIVE.textX - INITIATIVE.interior.x, FRAME)}
        style:padding-block={pu(INITIATIVE.textTop, FRAME)}
        style:width={pu(rightNowWidth, FRAME)}
        style:line-height={INITIATIVE.bodyLineHeight}
        style:color={style.ink}
      >
        {@html rightNowText}
      </div>

      {#if card.showMove}
        <div
          class="move"
          style:left={pu(badgeLeft - INITIATIVE.interior.x, FRAME)}
          style:top={pu(badgeTop, FRAME)}
          style:width={pu(badge.width, FRAME)}
          style:height={pu(badge.height, FRAME)}
          style:background={style.ink}
          role="img"
          aria-label="Move {card.moveValue}"
        ></div>
        <!--
          Condensed horizontally to the printed proportions, from its left edge so
          the squeeze does not walk the digit off its measured position.
        -->
        <div
          class="move-value"
          style:left={pu(badgeLeft + badge.numberOffsetX - INITIATIVE.interior.x, FRAME)}
          style:top={pu(digitTopToBoxTop(badgeTop + badge.numberOffsetY, badge.numberSize), FRAME)}
          style:font-size={pu(badge.numberSize, FRAME)}
          style:scale="{badge.numberCondense} 1"
          style:color={style.ink}
        >
          {card.moveValue}
        </div>
      {/if}
    <!-- Band 3 body: End of Round. -->
    {:else}
      <div
        class="body rich-card-text"
        style:margin-left={pu(INITIATIVE.textX - INITIATIVE.interior.x, FRAME)}
        style:padding-top={pu(
          capTopToBoxTop(
            INITIATIVE.textTop,
            INITIATIVE.bodySize,
            INITIATIVE.bodyLineHeight
          ),
          FRAME
        )}
        style:padding-bottom={pu(INITIATIVE.textTop, FRAME)}
        style:width={pu(INITIATIVE.textWidth, FRAME)}
        style:line-height={INITIATIVE.bodyLineHeight}
        style:color={style.ink}
      >
        {@html endOfRoundText}
      </div>
    {/if}
  </section>
{/snippet}

<!-- Gaps and the cut-outs in each band reveal the same full-card gradient. -->
<div class="chrome" style:clip-path={bed} style:background={fillCss(theme.frame)}></div>
<div
  class="bands"
  style:left={px(INITIATIVE.interior.x, FRAME)}
  style:top={py(INITIATIVE.interior.y, FRAME)}
  style:width={px(INITIATIVE.interior.width, FRAME)}
  style:height={py(INITIATIVE.interior.height, FRAME)}
  style:gap={pu(INITIATIVE.bandGap, FRAME)}
  style:--copy-size={pu(INITIATIVE.bodySize, FRAME)}
  style:--rule-x={pu(INITIATIVE.ruleX - INITIATIVE.interior.x, FRAME)}
  style:--rule-width={pu(INITIATIVE.ruleWidth, FRAME)}
>
  {#each bandBoxes as box (box.key)}
    {@render band(box.key, box)}
  {/each}
</div>

<!-- The outer frame covers the band edges at the trim corners. -->
<div class="mask frame" style:background={fillCss(theme.frame)}></div>

<style>
  .bands {
    position: absolute;
    display: flex;
    flex-direction: column;
    isolation: isolate;
    overflow: hidden;
  }

  .initiative-band {
    position: relative;
    flex: none;
    min-height: var(--band-min-height);
    isolation: isolate;
  }

  .subject-band { height: var(--band-min-height); }
  .end-of-round-band { flex: 1 0 auto; }

  /* Let a custom heading grow a short minion band up to the standard subject height. */
  .subject-band.custom-heading {
    display: grid;
    align-items: start;
    height: auto;
    padding-block: var(--label-inset);
  }

  .custom-heading .label {
    position: relative;
    height: max-content;
    max-height: var(--label-max-height);
  }

  .band-bg {
    position: absolute;
    inset: 0;
    overflow: hidden;
    /* The rule is a hole through the fill and artwork, so its gradient keeps
       sampling the full card even when the text moves the band boundary. */
    mask-image: linear-gradient(to right, #000 var(--rule-x), transparent var(--rule-x) calc(var(--rule-x) + var(--rule-width)), #000 calc(var(--rule-x) + var(--rule-width))), linear-gradient(#000, #000);
    mask-size: 100% 100%, 100% var(--rule-bottom);
    mask-position: top, bottom;
    mask-repeat: no-repeat;
  }

  /* Border-coloured chrome, cut to shape. See `rect` above. */
  .chrome {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  /* Band labels read bottom-up, left of the template's vertical separator. */
  /*
   * `vertical-rl` sets the caps sideways clockwise; the half turn brings them
   * back to reading bottom-up. The box then runs down the band, so `end` is
   * its top — where the template puts every one of these.
   */
  .label {
    position: absolute;
    writing-mode: vertical-rl;
    rotate: 180deg;
    text-align: end;
    font-family: var(--card-font-title);
    font-weight: var(--card-font-title-weight);
    text-transform: uppercase;
    letter-spacing: 0.04em;
    line-height: 1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .subject {
    position: absolute;
    translate: 0 -50%;
    font-family: var(--card-font-title);
    font-weight: var(--card-font-title-weight);
    text-transform: uppercase;
    line-height: 0.9;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* Leading comes from `INITIATIVE.bodyLineHeight`, set inline on each band. */
  .body {
    position: relative;
    font-family: var(--card-font-text);
    font-weight: var(--card-font-text-weight);
    font-size: var(--copy-size);
    text-wrap: pretty;
    white-space: pre-wrap;
    /* Natural text height grows Right Now; flex gives End of Round the rest. */
  }

  .body :global(p:last-child) { margin-bottom: 0; }
  .body :global(b), .body :global(strong) {
    font-weight: 700;
    font-synthesis-weight: auto;
  }

  /* Badge art is a black shape with alpha, so it is masked, not drawn. */
  .move {
    position: absolute;
    mask-image: url('/assets/templates/UMA_initiative_no_move_value.png');
    -webkit-mask-image: url('/assets/templates/UMA_initiative_no_move_value.png');
    mask-size: 100% 100%;
    -webkit-mask-size: 100% 100%;
    mask-repeat: no-repeat;
    -webkit-mask-repeat: no-repeat;
  }

  .move-value {
    position: absolute;
    /* Squeeze from the left edge; the measured offset is to the digit's start. */
    transform-origin: left center;
    font-family: var(--card-font-numeral);
    font-weight: var(--card-font-numeral-weight);
    line-height: 1;
  }

  .mask {
    position: absolute;
    inset: 0;
    pointer-events: none;
    mask-size: 100% 100%;
    -webkit-mask-size: 100% 100%;
    mask-repeat: no-repeat;
    -webkit-mask-repeat: no-repeat;
  }

  /*
   * `Initiative Card_border.png` with the band bars and label separators
   * erased — they are drawn per band instead, because the template's are at the
   * villain card's positions and a minion's bands are not there.
   */
  .frame {
    mask-image: url('/assets/templates/initiative_frame.png');
    -webkit-mask-image: url('/assets/templates/initiative_frame.png');
  }
</style>
