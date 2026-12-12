import type { CharacterId, HeroCharacterCardId } from '$lib/characters/types';
import type { Artwork, ArtworkInit } from '$lib/core/artwork';
import type { CustomSymbolId } from '$lib/symbols/types';
import type { Id, IsoDateTime } from '$lib/core/id';
import type { DeckId } from '$lib/decks/types';
import type { CardStyleOverride, CardTheme, Fill } from './style';

export type CardId = Id<'Card'>;
export type CardArtworkLayerId = Id<'CardArtworkLayer'>;

export const COPY_SYMBOL_SLOTS = ['ribbonSymbol', 'boostSymbol', 'cornerBadge'] as const;
export type CopySymbolSlot = (typeof COPY_SYMBOL_SLOTS)[number];

export const COPY_STYLE_KEYS = [
  'ribbonSymbolSize', 'ribbonFoot', 'cornerBadge', 'cornerBadgeOpacity',
  'cornerBadgeInk', 'tuckEffect', 'tuckEffectInk'
] as const satisfies readonly (keyof CardTheme)[];
export type CopyStyleKey = (typeof COPY_STYLE_KEYS)[number];
export type CardCopyStyle = Partial<Pick<CardTheme, CopyStyleKey>>;

/** Copy exceptions are explicit; identity, combat rules and quantity stay shared. */
export interface CardCopyVisual {
  copy: number;
  artwork?: ArtworkInit;
  symbols?: Partial<Record<CopySymbolSlot, CustomSymbolId>>;
  style?: CardCopyStyle;
  boostSymbol?: string;
  ribbonSymbol?: string;
  boost?: number | null;
  tuckEffect?: string;
  cornerBadge?: string;
}

export type CopyDetailField = 'boost' | 'tuckEffect' | 'cornerBadge' | 'boostSymbol' | 'ribbonSymbol';

/** Legacy v70 insertion points, retained only to repair saved documents. */
export const CARD_ARTWORK_LAYER_PLACEMENTS = [
  'above-artwork',
  'above-content',
  'above-ribbon',
  'above-frame'
] as const;
export type CardArtworkLayerPlacement = (typeof CARD_ARTWORK_LAYER_PLACEMENTS)[number];
export const DEFAULT_CARD_ARTWORK_LAYER_PLACEMENT: CardArtworkLayerPlacement = 'above-frame';

/** Built-in action-card groups that participate in the compositing stack. */
export const CARD_FIXED_LAYERS = [
  'main-artwork',
  'card-content',
  'name-ribbon',
  'outer-frame'
] as const;
export type CardFixedLayer = (typeof CARD_FIXED_LAYERS)[number];
export type CardCompositeLayerId = CardFixedLayer | CardArtworkLayerId;
export const DEFAULT_CARD_LAYER_ORDER: CardFixedLayer[] = [...CARD_FIXED_LAYERS];

/**
 * The three printed card templates in an Adventures set. This is the card's
 * *layout*, not its combat role — an action card carries an attack value, a
 * defense value, or both.
 */
export const CARD_TYPES = ['action', 'initiative', 'rules', 'event'] as const;
export type CardType = (typeof CARD_TYPES)[number];

/**
 * One optional rules paragraph printed after the ordinary ability timings.
 *
 * Its presentation belongs to this one paragraph rather than to the whole card:
 * each Bonus ability can independently show a divider and override the
 * inherited ink, text size and icon size. `null` means to keep using the
 * resolved card-theme default.
 */
export interface BonusAbility {
  text: string;
  /** The same `{{token}}` representation used by symbols inside ability copy. */
  icon: string;
  /** A rule above this paragraph, in the same effective ink as its copy. */
  showDivider: boolean;
  ink: string | null;
  /** Artwork units; the measured ordinary ability size is 90. */
  textSize: number | null;
  /** Icon height in multiples of this Bonus ability's own text size. */
  iconSize: number | null;
}

/** The editor intentionally offers one optional second Bonus ability, no more. */
export const MAX_BONUS_ABILITIES = 2;

export function createBonusAbility(init: Partial<BonusAbility> = {}): BonusAbility {
  return {
    text: '',
    icon: '',
    showDivider: false,
    ink: null,
    textSize: null,
    iconSize: null,
    ...init
  };
}

/**
 * Timed ability blocks. Rendered in declaration order — plain text first, then
 * Immediately, During Combat, After Combat, then Bonus abilities last — and
 * only where an entry is present. An intentionally entered space retains its
 * timing label without printing a sentence.
 */
export interface AbilityBlocks {
  /**
   * Artwork units shared by the untimed paragraph and all three timing blocks.
   * `null` keeps the measured 90-unit template size.
   */
  textSize: number | null;
  /** Untimed text, printed with no label. */
  plain: string;
  immediately: string;
  duringCombat: string;
  afterCombat: string;
  /** Printed last, in author order, without timing labels of their own. */
  bonusAbilities: BonusAbility[];
}

export const DEFAULT_ABILITY_TEXT_SIZE = 90;
export const MIN_ABILITY_TEXT_SIZE = 50;
export const MAX_ABILITY_TEXT_SIZE = 130;

export const ABILITY_TIMINGS = ['immediately', 'duringCombat', 'afterCombat'] as const;
export type AbilityTiming = (typeof ABILITY_TIMINGS)[number];

export const ABILITY_TIMING_LABELS: Readonly<Record<AbilityTiming, string>> = {
  immediately: 'IMMEDIATELY',
  duringCombat: 'DURING COMBAT',
  afterCombat: 'AFTER COMBAT'
} as const;

export function createAbilityBlocks(init: Partial<AbilityBlocks> = {}): AbilityBlocks {
  const bonusAbilities =
    init.bonusAbilities && init.bonusAbilities.length > 0
      ? init.bonusAbilities
          .slice(0, MAX_BONUS_ABILITIES)
          .map((bonus) => createBonusAbility(bonus))
      : [createBonusAbility()];
  return {
    textSize: null,
    plain: '',
    immediately: '',
    duringCombat: '',
    afterCombat: '',
    ...init,
    bonusAbilities
  };
}

/*
 * Kept local to the dependency-root card model: importing the DOM-backed text
 * sanitiser here would make cards depend on their own render stack. The editor
 * stores only its small allowlist, so removing tags and non-breaking spaces is
 * enough to distinguish formatting scaffolding from printable copy.
 */
function actionTextHasContent(value: string, preserveWhitespace = false): boolean {
  if (/<img\b/i.test(value)) return true;
  const text = value
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:nbsp|#160);/gi, ' ');
  return (preserveWhitespace ? text : text.trim()).length > 0;
}

/** A deliberate space keeps a timing heading, just as it keeps the title rule. */
export function usedTimings(ability: AbilityBlocks): AbilityTiming[] {
  return ABILITY_TIMINGS.filter((timing) => actionTextHasContent(ability[timing], true));
}

/** Split halves may use a deliberate space to retain their separator without text. */
export function abilityIsEmpty(ability: AbilityBlocks, preserveWhitespace = false): boolean {
  return (
    !actionTextHasContent(ability.plain, preserveWhitespace) &&
    ability.bonusAbilities.every((bonus) => !actionTextHasContent(bonus.text, preserveWhitespace)) &&
    usedTimings(ability).length === 0
  );
}

/** Everything every card carries, whatever its template. */
export interface CardCommon {
  readonly id: CardId;
  name: string;
  /** The deck this card sits in. Every card belongs to exactly one. */
  deckId: DeckId;
  /** Copies of this card in its deck. */
  quantity: number;
  artwork: Artwork;
  /**
   * A finished image standing in for the whole composed face.
   *
   * The same escape hatch the deck back and the threat board already have, and
   * for the same reason: an author who has drawn a card elsewhere should not
   * have to rebuild it here to get it into a set. When it is on it replaces the
   * card entirely — template, type, artwork and all — so nothing else on the
   * card can contradict it.
   *
   * Kept alongside the composed card rather than instead of it, so turning it
   * off gets the composition back untouched.
   */
  replacement: Artwork;
  useReplacement: boolean;
  /** Sparse look overrides. Absent keys inherit from character, set, then stock. */
  style: CardStyleOverride;
  /** Author-only working notes. Never rendered on the card. */
  notes: string;
  readonly createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

/** The original four action-card types, kept as the first picker row. */
export const TRADITIONAL_COMBAT_SYMBOLS = [
  'attack',
  'defense',
  'versatile',
  'scheme'
] as const;

export const BONUS_COMBAT_TYPES = ['attack', 'defense', 'versatile'] as const;
export type BonusCombatType = (typeof BONUS_COMBAT_TYPES)[number];

/** Scheme/combat combinations, printed as the second picker row. */
export const HYBRID_COMBAT_SYMBOLS = [
  'hybrid-attack',
  'hybrid-defense',
  'hybrid-versatile'
] as const;
export type HybridCombatSymbol = (typeof HYBRID_COMBAT_SYMBOLS)[number];

/**
 * The seven combat symbols a hero's action card can print — exactly one per
 * card, in the ribbon, rather than the attack-and-defense pair a villain or
 * minion card carries in its body. Named to match `CardSymbolName` in
 * `renderer/assets.ts`, which this module cannot import — cards depend on
 * nothing, everything depends on cards — so the two are kept structurally
 * identical instead of sharing a type.
 */
export const COMBAT_SYMBOLS = [
  ...TRADITIONAL_COMBAT_SYMBOLS,
  ...HYBRID_COMBAT_SYMBOLS
] as const;
export type CombatSymbol = (typeof COMBAT_SYMBOLS)[number];

export function isHybridCombatSymbol(
  symbol: CombatSymbol | null
): symbol is HybridCombatSymbol {
  return (
    symbol === 'hybrid-attack' ||
    symbol === 'hybrid-defense' ||
    symbol === 'hybrid-versatile'
  );
}

export function isAttackCapableSymbol(symbol: CombatSymbol | null): boolean {
  return (
    symbol === 'attack' ||
    symbol === 'versatile' ||
    symbol === 'hybrid-attack' ||
    symbol === 'hybrid-versatile'
  );
}

export function isDefenseCapableSymbol(symbol: CombatSymbol | null): boolean {
  return (
    symbol === 'defense' ||
    symbol === 'versatile' ||
    symbol === 'hybrid-defense' ||
    symbol === 'hybrid-versatile'
  );
}

/**
 * Who may play a hero's action card. Printed in the ribbon's tail and again
 * beside the copies count — see `ActionCardFace`. Meaningless, and ignored,
 * on a villain or minion card.
 *
 * The built-in owners address the primary hero, its sidekick and any fighter.
 * An additional card is addressed by id, and its sidekick by that same id
 * qualified with `sidekick:`. A removed identity falls back to the primary
 * ribbon, so a saved card can still render if its owner was removed.
 */
export const CARD_OWNERS = ['hero', 'sidekick', 'any'] as const;
export type AdditionalSidekickOwner = `sidekick:${HeroCharacterCardId}`;
export type CardOwner = (typeof CARD_OWNERS)[number] | HeroCharacterCardId | AdditionalSidekickOwner;

/** Which exposed edge carries a tuck effect's reminder copy. */
export const TUCK_EFFECT_ORIENTATIONS = ['bottom', 'right'] as const;
export type TuckEffectOrientation = (typeof TUCK_EFFECT_ORIENTATIONS)[number];

/**
 * A transparent image participating in an action card's compositing stack.
 */
export interface CardArtworkLayer {
  readonly id: CardArtworkLayerId;
  artwork: Artwork;
}

export interface CardTextPanels {
  firstHeading: string;
  secondHeading: string;
  secondBody: string;
}

export interface CardTrack {
  count: number;
  labels: string[];
}

export const CARD_TRACK_SPACES = { min: 2, max: 12, default: 6 } as const;

/** A card in an Action or Special deck. */
export interface ActionCard extends CardCommon {
  /** Rich body copy shared by non-combat layouts, independently of combat effects. */
  illustratedBody?: string;
  textPanels?: CardTextPanels;
  track?: CardTrack;
  type: 'action';
  copyVisuals: CardCopyVisual[];
  /** Optional full-card overlays used for border breaks and foreground details. */
  artworkLayers: CardArtworkLayer[];
  /** Every built-in and uploaded layer, ordered back-to-front. */
  layerOrder: CardCompositeLayerId[];
  /** `CardCommon.name` is a ribbon-name override, never the card's own label. */
  /** Sanitised inline HTML, printed above the ability text. */
  title: string;
  /** `null` means the symbol is not printed at all. */
  attack: number | null;
  /** In the opponent template, prints Scheme in the attack slot. */
  opponentScheme: boolean;
  defense: number | null;
  boost: number | null;
  /** A custom-symbol token rendered in the boost disc instead of its value. */
  boostSymbol: string;
  ability: AbilityBlocks;
  /**
   * A hero card's own combat display: one symbol and one value in the ribbon,
   * in place of the attack/defense pair a villain or minion card prints in its
   * body. `null` outside a hero's deck, where `attack`/`defense` carry the
   * value instead.
   */
  symbol: CombatSymbol | null;
  symbolValue: number | null;
  /**
   * Which of a hero's identities may play this card. Read only inside a
   * hero's deck — a villain or minion card ignores it entirely, the way it
   * already ignores `split` when unset. See `CardOwner`.
   */
  owner: CardOwner;
  /**
   * Split cards divide the body panel: the attack value and `ability` above a
   * floating separator, the defense value and `defenseAbility` below it.
   */
  split: boolean;
  defenseAbility: AbilityBlocks;
  /**
   * The ribbon's foot: the strip between the name ribbon's point and the
   * divider, filled in `divider` so the ribbon's own stroke and the divider
   * read as one continuous line, with a symbol standing at its bottom.
   *
   * Its own toggle rather than "on when a symbol is chosen", because the
   * filled strip is the visible half of the idea — a card can want the
   * unbroken line with no glyph in it, and `''` then means an empty foot
   * rather than no foot at all.
   *
   * `ribbonSymbol` is a token string, exactly like `BonusAbility.icon`,
   * and resolved through the same `parseAbilityText` lookup, so a built-in
   * and an author's own glyph are the same kind of thing here.
   */
  showRibbonSymbol: boolean;
  ribbonSymbol: string;
  /**
   * A short rules reminder attached to the boost disc. Its capsule follows the
   * divider as the body panel grows, so it remains joined to the boost value.
   * Kept behind an explicit toggle so a blank label can still be designed
   * without changing every existing card.
   */
  showBoostEffect: boolean;
  boostEffect: string;
  /**
   * A bonus combat effect printed in its own lighter panel at the bottom of
   * the card. The title and ability use the same compact inline
   * formatting dialect as the card's primary title and ability copy.
   */
  showBonusAttack: boolean;
  /** Attack is the default when no override is stored. */
  bonusCombatType?: Exclude<BonusCombatType, 'attack'>;
  bonusAttackTitle: string;
  bonusAttackValue: number;
  bonusAttackAbility: string;
  /** Artwork units; `null` keeps the measured 90-unit template size. */
  bonusAttackAbilityTextSize: number | null;
  /** Horizontal width of the name-ribbon glyphs, from 0.6 to the natural 1. */
  ribbonNameCondense: number;
  /** Inline ribbon symbols scale about their centre without moving the name. */
  ribbonNameSymbolScale: number;
  /** A reminder kept visible when this card is tucked behind another card. */
  showTuckEffect: boolean;
  tuckEffect: string;
  tuckEffectOrientation: TuckEffectOrientation;
  /** A symbol or short value set into the artwork's upper-right corner. */
  showCornerBadge: boolean;
  cornerBadge: string;
}

/**
 * Initiative deck card. `variant` is the toggle between an acting card
 * ("Villain") and an effect card ("Villain Effect"); `subject` picks which
 * figure it refers to, because the initiative deck belongs to the adventure
 * rather than to one character.
 */
export const INITIATIVE_VARIANTS = ['card', 'effect'] as const;
export type InitiativeVariant = (typeof INITIATIVE_VARIANTS)[number];

export const INITIATIVE_SUBJECTS = ['villain', 'minion'] as const;
export type InitiativeSubject = (typeof INITIATIVE_SUBJECTS)[number];

export const INITIATIVE_BANDS = ['subject', 'rightNow', 'endOfRound'] as const;
export type InitiativeBandKey = (typeof INITIATIVE_BANDS)[number];

/**
 * Each band is styled independently, and can carry its own artwork over its
 * fill, so any mix of image and flat colour is possible across the three.
 */
export interface InitiativeBandStyle {
  fill: Fill;
  ink: string;
  artwork: Artwork;
  showArtwork: boolean;
}

export type InitiativeBands = Record<InitiativeBandKey, InitiativeBandStyle>;

export interface InitiativeCard extends CardCommon {
  type: 'initiative';
  variant: InitiativeVariant;
  /** Heading choice is independent of whether the card acts or resolves an effect. */
  useCustomHeading: boolean;
  customHeading: string;
  subject: InitiativeSubject;
  /** The figure this card acts for. Supplies the move value when set. */
  characterId: CharacterId | null;
  /** Top band copy: the character's name, or the effect text. */
  subjectText: string;
  /** Used when no character is assigned. */
  moveValue: number;
  /** Middle band rich text, including legacy plain text and tokens. */
  rightNow: string;
  /** Bottom band rich text, including legacy plain text and tokens. */
  endOfRound: string;
  /** Print the MOVE badge on the right of the Right Now band. */
  showMove: boolean;
  bands: InitiativeBands;
}

/** A rules or reference card. Body is sanitised rich text. */
/** Where a rules card's heading sits across its own band. */
export const HEADING_ALIGNMENTS = ['left', 'center', 'right'] as const;
export type HeadingAlign = (typeof HEADING_ALIGNMENTS)[number];

export interface RulesCard extends CardCommon {
  type: 'rules';
  heading: string;
  /** Left, centred or right across the heading band. */
  headingAlign: HeadingAlign;
  /** Sanitised HTML. See `lib/text/rich-text.ts`. */
  body: string;
  /**
   * Printed sideways — `CARD_FORMATS.rulesLandscape` instead of `.rules`, and
   * `RulesCardFace` draws it from `RULES_LANDSCAPE` instead of `RULES`. A
   * per-card flag rather than a second `CardType`: the heading and body are
   * the same fields either way, so a set can hold both orientations in one
   * deck, and toggling this back and forth is only ever a look, never a
   * content change — see `RulesCardFace` for why the layout is redrawn
   * rather than the portrait one rotated.
   */
  landscape: boolean;
}

/**
 * Where the reverse's heading sits, relative to where the template puts it.
 *
 * Offsets are a percentage of the card's own width and height rather than
 * pixels, so a placement holds at a 120px thumbnail and at print size alike —
 * the same reason a threat note is placed by fraction. Rotation is degrees,
 * about the block's centre.
 */
export interface HeadingPlacement {
  offsetX: number;
  offsetY: number;
  rotation: number;
}

export function createHeadingPlacement(): HeadingPlacement {
  return { offsetX: 0, offsetY: 0, rotation: 0 };
}

/**
 * Event card. Same authoring shape as a rules card — heading plus rich text —
 * but a distinct type because it prints landscape on mini European stock, and
 * because its *reverse* is designed too: the printed title runs on a slant, so
 * the heading there can be moved and turned.
 */
export interface EventCard extends CardCommon {
  type: 'event';
  heading: string;
  body: string;
  /** Placement of the heading on the reverse. The front's is fixed. */
  backHeading: HeadingPlacement;
  /**
   * The reverse's own replacement. An event card is the one template designed
   * on both sides, so `useReplacement` covering only the front would leave half
   * of it unreachable.
   */
  backReplacement: Artwork;
  useBackReplacement: boolean;
}

export type Card = ActionCard | InitiativeCard | RulesCard | EventCard;

/** Cards authored as a heading plus rich text. */
export function isProseCard(card: Card): card is RulesCard | EventCard {
  return card.type === 'rules' || card.type === 'event';
}

/** Narrow the union by template: `CardOfType<'rules'>` → `RulesCard`. */
export type CardOfType<TType extends CardType> = Extract<Card, { type: TType }>;

export interface CardTypeMeta {
  readonly label: string;
  readonly plural: string;
  readonly description: string;
  /** CSS custom property carrying this type's accent colour in the chrome. */
  readonly colorVar: string;
}

export const CARD_TYPE_META: Readonly<Record<CardType, CardTypeMeta>> = {
  action: {
    label: 'Action',
    plural: 'Action cards',
    description: 'A villain or minion card with combat values and an ability.',
    colorVar: '--kind-attack'
  },
  initiative: {
    label: 'Initiative',
    plural: 'Initiative cards',
    description: 'Drives the villain’s turn: Right Now, then End of Round.',
    colorVar: '--kind-initiative'
  },
  rules: {
    label: 'Rules',
    plural: 'Rules cards',
    description: 'Reference text for the adventure.',
    colorVar: '--kind-scheme'
  },
  event: {
    label: 'Event',
    plural: 'Event cards',
    description: 'Something the adventure deals out mid-fight. Prints landscape.',
    colorVar: '--kind-versatile'
  }
} as const;

export const INITIATIVE_VARIANT_LABELS: Readonly<Record<InitiativeVariant, string>> = {
  card: 'Card',
  effect: 'Effect'
} as const;

export const INITIATIVE_SUBJECT_LABELS: Readonly<Record<InitiativeSubject, string>> = {
  villain: 'Villain',
  minion: 'Minion'
} as const;

/** The banner an initiative card prints, e.g. "Villain Effect". */
export function initiativeHeading(card: InitiativeCard): string {
  if (card.useCustomHeading) return card.customHeading.trim() || 'Custom';
  const subject = INITIATIVE_SUBJECT_LABELS[card.subject];
  return card.variant === 'effect' ? `${subject} Effect` : subject;
}

/** The rotated label printed to the left of a band's separator. */
export function initiativeBandLabel(card: InitiativeCard, band: InitiativeBandKey): string {
  if (band === 'rightNow') return 'Right Now';
  if (band === 'endOfRound') return 'End of Round';
  return initiativeHeading(card);
}

export function isActionCard(card: Card): card is ActionCard {
  return card.type === 'action';
}

export function isInitiativeCard(card: Card): card is InitiativeCard {
  return card.type === 'initiative';
}

export function isRulesCard(card: Card): card is RulesCard {
  return card.type === 'rules';
}
