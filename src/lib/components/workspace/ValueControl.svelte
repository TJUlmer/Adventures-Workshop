<script lang="ts">
  /**
   * One combat value: the printed symbol, the number, and whether the card
   * carries it at all.
   *
   * `null` means "not on this card", so the symbol itself is the on/off switch —
   * one click to add a defense value, one click to take it away, no separate
   * checkbox. Scroll or arrow keys change the number without leaving the mouse.
   */
  import { clampPreviewNumber } from '$lib/cards/edit-targets';

  interface Props {
    label: string;
    /** `null` when the card does not print this value. */
    value: number | null;
    /** Required combat values remain editable without offering a hide action. */
    removable?: boolean;
    disabled?: boolean;
    /** Symbol image, or a drawn ring for boost. */
    symbol?: string;
    min?: number;
    max?: number;
    /** Value used the first time the control is switched on. */
    defaultValue?: number;
    /** Stable destination for preview-to-editor navigation. */
    editorTarget?: string;
    onchange: (value: number | null) => void;
  }

  let {
    label,
    value,
    removable = true,
    disabled = false,
    symbol,
    min = 0,
    max = 20,
    defaultValue = 1,
    editorTarget,
    onchange
  }: Props = $props();

  const on = $derived(value !== null);

  /**
   * The number this value last carried, so taking it off the card and putting
   * it back restores what the author chose rather than the template's default.
   *
   * `null` on the card means "not printed" — the right model for the document,
   * but it leaves nowhere to keep the old number, so the control holds it.
   * `null` here means nothing to restore yet, which is what `defaultValue` is
   * for. The editor re-creates these per card, so one card's value cannot
   * surface on another.
   */
  let remembered = $state<number | null>(null);

  $effect(() => {
    if (value !== null) remembered = value;
  });

  function clamp(next: number): number {
    return clampPreviewNumber({ kind: 'number', value: next, min, max }, next);
  }

  function toggle(): void {
    if (disabled || (on && !removable)) return;
    onchange(on ? null : clamp(remembered ?? defaultValue));
  }

  function nudge(delta: number): void {
    if (disabled || value === null) return;
    onchange(clamp(value + delta));
  }

  function onWheel(event: WheelEvent): void {
    if (!on || disabled) return;
    event.preventDefault();
    nudge(event.deltaY < 0 ? 1 : -1);
  }

  function onKey(event: KeyboardEvent): void {
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      nudge(1);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      nudge(-1);
    }
  }
</script>

<div class="value" class:on class:disabled>
  {#snippet valueLabel()}
    {#if symbol}
      <img class="symbol" src={symbol} alt="" />
    {:else}
      <span class="ring"></span>
    {/if}
    <span class="name">{label}</span>
  {/snippet}

  {#if removable || !on}
    <!-- Existing cards with a hidden required value can still add it back. -->
    <button
      type="button"
      class="toggle"
      aria-pressed={on}
      {disabled}
      title={on ? `Remove ${label.toLowerCase()}` : `Add ${label.toLowerCase()}`}
      onclick={toggle}
    >
      {@render valueLabel()}
    </button>
  {:else}
    <div class="toggle fixed">{@render valueLabel()}</div>
  {/if}

  {#if on && value !== null}
    <div class="stepper">
      <button type="button" class="step" aria-label="Decrease {label}" {disabled} onclick={() => nudge(-1)}>
        −
      </button>
      <input
        class="number numeric"
        type="number"
        {min}
        {max}
        {value}
        {disabled}
        aria-label={label}
        data-card-editor-target={editorTarget}
        onwheel={onWheel}
        onkeydown={onKey}
        oninput={(event) => {
          const next = event.currentTarget.valueAsNumber;
          if (!Number.isNaN(next)) onchange(clamp(next));
        }}
      />
      <button type="button" class="step" aria-label="Increase {label}" {disabled} onclick={() => nudge(1)}>
        +
      </button>
    </div>
  {:else}
    <span class="off">Not printed</span>
  {/if}
</div>

<style>
  .value {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
    /* Touch targets can be as tall as the tile's desktop minimum. Leave
       room for both borders when those controls grow. */
    min-height: 44px;
    padding: 0 var(--space-2) 0 var(--space-3);
    border-radius: var(--radius-md);
    background: var(--surface-sunken);
    border: 1px solid var(--border-subtle);
    transition:
      border-color var(--duration-fast) var(--ease-out),
      background-color var(--duration-fast) var(--ease-out);
  }

  .value.on {
    background: var(--surface-raised);
    border-color: var(--border-default);
  }

  .value.disabled { opacity: 0.55; }

  /* Stretched across the tile so the whole surface is the hit area. */
  .toggle {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding-left: var(--space-3);
    min-width: 0;
    color: var(--text-muted);
    transition: color var(--duration-fast) var(--ease-out);
  }

  .on .toggle {
    color: var(--text-secondary);
  }

  .toggle:not(.fixed):hover {
    color: var(--text-primary);
  }

  .symbol {
    width: 20px;
    height: 20px;
    flex: none;
    object-fit: contain;
    filter: grayscale(1) opacity(0.45);
    transition: filter var(--duration-fast) var(--ease-out);
  }

  .on .symbol {
    filter: none;
  }

  .ring {
    width: 18px;
    height: 18px;
    flex: none;
    border-radius: 50%;
    border: 2px solid currentColor;
    opacity: 0.55;
  }

  .on .ring {
    opacity: 1;
    border-color: var(--accent-press);
  }

  .name {
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    white-space: nowrap;
  }

  .off {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    padding-right: var(--space-2);
  }

  .stepper {
    position: relative;
    display: flex;
    align-items: center;
    gap: 1px;
  }

  .off {
    position: relative;
  }

  .step {
    display: grid;
    place-items: center;
    width: 22px;
    height: 26px;
    border-radius: var(--radius-xs);
    color: var(--text-muted);
    font-size: var(--text-md);
    line-height: 1;
    transition:
      background-color var(--duration-fast) var(--ease-out),
      color var(--duration-fast) var(--ease-out);
  }

  .step:hover {
    background: var(--surface-hover);
    color: var(--text-primary);
  }

  .step:active {
    background: var(--surface-active);
    color: var(--text-primary);
  }

  .number {
    width: 2.6ch;
    height: 26px;
    text-align: center;
    font-family: var(--font-display);
    font-size: var(--text-lg);
    color: var(--text-primary);
    appearance: textfield;
    -moz-appearance: textfield;
  }

  .number::-webkit-outer-spin-button,
  .number::-webkit-inner-spin-button {
    appearance: none;
    margin: 0;
  }

  .number:focus {
    outline: none;
  }

  @media (hover: none), (any-pointer: coarse) {
    .step,
    .number {
      min-width: var(--touch-target);
      min-height: var(--touch-target);
    }
  }
</style>
