/**
 * Repairing a loaded document.
 *
 * A set that was saved before a field existed is missing that field. Rejecting
 * it would cost the author their work, and leaving it alone means the renderer
 * reads `undefined` and throws — which, inside Svelte's effect graph, also
 * stops *later* updates from painting. So every document is normalised on the
 * way in: known gaps are filled with the same defaults the factories use.
 *
 * This runs on file import and on session restore alike, because both are
 * equally likely to be out of date.
 */
import {
  CARD_OWNERS,
  COPY_SYMBOL_SLOTS,
  COPY_STYLE_KEYS,
  CARD_ARTWORK_LAYER_PLACEMENTS,
  CARD_FIXED_LAYERS,
  CARD_TRACK_SPACES,
  COMBAT_SYMBOLS,
  DEFAULT_CARD_LAYER_ORDER,
  DEFAULT_CARD_ARTWORK_LAYER_PLACEMENT,
  MAX_ABILITY_TEXT_SIZE,
  createAbilityBlocks,
  createBonusAbility,
  createHeadingPlacement,
  HEADING_ALIGNMENTS,
  MAX_BONUS_ABILITIES,
  MIN_ABILITY_TEXT_SIZE
} from '$lib/cards/types';
import type {
  AdventureMap,
  AdventureMapId,
  MapEnvironmentPiece,
  MapEnvironmentPieceId,
  MapNoteId,
  MapPath,
  MapPathId,
  MapSecretPassage,
  MapSpace,
  MapSpaceId,
  MapZoneStyle
} from '$lib/map/types';
import {
  createAdventureMap,
  createMapEnvironmentPiece,
  createMapNote,
  createMapPath,
  createMapSecretPassage,
  createMapSpace,
  createMapZoneStyle,
  DEFAULT_SECRET_PASSAGE_COLOR,
  DEFAULT_SECRET_PASSAGE_FADE,
  MAP_LABEL_CORNERS,
  MAP_SIZES_ALL
} from '$lib/map/types';
import type {
  ActionCard,
  CardCopyVisual,
  BonusAbility,
  Card,
  CardArtworkLayer,
  CardArtworkLayerPlacement,
  CardCompositeLayerId,
  CardOwner,
  CombatSymbol,
  EventCard,
  HeadingAlign,
  HeadingPlacement,
  InitiativeBands,
  InitiativeCard,
  RulesCard
} from '$lib/cards/types';
import { DEFAULT_CARD_THEME, NO_CUSTOM_PATTERN, NO_PATTERN, solid } from '$lib/cards/style';
import type { CustomPatternStyle, Fill, PatternStyle } from '$lib/cards/style';
import {
  createCardback,
  createCharacterCard,
  createHeroCharacterCard,
  createHeroSidekick
} from '$lib/characters/factory';
import { ATTACK_TYPES, CHARACTER_BAND_NAMES, CHARACTER_ROLES } from '$lib/characters/types';
import type { CardbackDesign, CharacterBandName } from '$lib/characters/types';
import type {
  AttackType,
  CharacterAbility,
  CharacterCardDesign,
  HeroCharacterCard,
  HeroCharacterCardId,
  HeroQuote,
  HeroSidekick
} from '$lib/characters/types';
import type { Artwork } from '$lib/core/artwork';
import { createArtwork, DEFAULT_TRANSFORM } from '$lib/core/artwork';
import { createDeck } from '$lib/decks/factory';
import { ACTION_DECK_TEMPLATES } from '$lib/decks/types';
import type { ActionDeckLayout, DeckId } from '$lib/decks/types';
import type { DialRange, Figure, ModelFile, TokenBuild } from '$lib/figures/types';
import { createDialRange, createFigure, createTokenBuild, FIGURE_KINDS } from '$lib/figures/types';
import { MAX_POLYGON_SIDES, MIN_POLYGON_SIDES, TOKEN_SHAPES } from '$lib/models/token';
import type { TokenOutline } from '$lib/models/silhouette';
import { MAX_OUTLINE_DETAIL, MIN_OUTLINE_DETAIL } from '$lib/models/silhouette';
import { INITIATIVE_BAND_DEFAULTS } from '$lib/renderer/geometry';
import type { CustomSymbol } from '$lib/symbols/types';
import type { CustomSymbolId } from '$lib/symbols/types';
import { createCustomSymbol } from '$lib/symbols/types';
import type { ThreatNote, ThreatSlot, ThreatTrack } from '$lib/threat/types';
import {
  clampNotePosition,
  createThreatNote,
  createThreatSlot,
  createThreatStep,
  createThreatTrack
} from '$lib/threat/types';
import { SET_KINDS } from './types';
import { isRulebookSource } from './rulebooks';
import { createPresentationBox } from './box';
import type { AdventureSet, SetKind, SetOrigin } from './types';

/** Anything loaded from JSON is untrusted shape-wise. */
type Loose = Record<string, unknown>;

function asRecord(value: unknown): Loose {
  return typeof value === 'object' && value !== null ? (value as Loose) : {};
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function nullableNum(value: unknown, fallback: number | null): number | null {
  if (value === null) return null;
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function fill(value: unknown, fallback: Fill): Fill {
  const raw = asRecord(value);
  if (typeof raw['color'] !== 'string') return fallback;
  const start = Math.min(100, Math.max(0, num(raw['start'], 0)));
  return {
    kind: raw['kind'] === 'gradient' ? 'gradient' : 'solid',
    color: raw['color'],
    color2: str(raw['color2'], raw['color']),
    angle: num(raw['angle'], 180),
    start,
    end: Math.min(100, Math.max(start, num(raw['end'], 100)))
  };
}

function customPatternStyle(value: unknown): CustomPatternStyle {
  const raw = asRecord(value);
  return {
    source: typeof raw['source'] === 'string' ? raw['source'] : null,
    label: str(raw['label']),
    /*
     * `scale` briefly split into independent `scaleX`/`scaleY` mid-development
     * before going back to one uniform slider — never shipped either way, but
     * a document saved during that window is still a real document someone
     * has open. `scaleX` is read as the fallback (arbitrary, but no worse a
     * guess than `scaleY` for a shape nothing can recover losslessly).
     */
    scale: num(raw['scale'], num(raw['scaleX'], NO_CUSTOM_PATTERN.scale)),
    offsetX: num(raw['offsetX'], NO_CUSTOM_PATTERN.offsetX),
    offsetY: num(raw['offsetY'], NO_CUSTOM_PATTERN.offsetY),
    rotation: num(raw['rotation'], NO_CUSTOM_PATTERN.rotation),
    opacity: num(raw['opacity'], NO_CUSTOM_PATTERN.opacity),
    brightness: num(raw['brightness'], NO_CUSTOM_PATTERN.brightness),
    contrast: num(raw['contrast'], NO_CUSTOM_PATTERN.contrast),
    saturation: num(raw['saturation'], NO_CUSTOM_PATTERN.saturation),
    hue: num(raw['hue'], NO_CUSTOM_PATTERN.hue),
    grayscale: num(raw['grayscale'], NO_CUSTOM_PATTERN.grayscale),
    sepia: num(raw['sepia'], NO_CUSTOM_PATTERN.sepia)
  };
}

/**
 * A style override is read generically elsewhere — `CardStyleOverride` is
 * sparse by design, and `mergeCardStyle` treats an absent key as "inherit"
 * — so there is deliberately no per-key normalize branch for most of
 * `CardTheme`. `customPattern` was the original exception: unlike adding a
 * new key (which an older document simply lacks and resolves from the default
 * theme), its own shape changed after shipping. It gained rotation and a
 * colour grade, and scale went through a brief scaleX/scaleY detour. An older
 * saved object wins the whole cascade key, so missing fields read as undefined
 * and crash the first control that formats them as a number.
 * Repairing it once here makes that self-heal on load, rather than needing
 * every reader to guard itself. Present ribbon objects receive the same repair;
 * absent ribbon keys stay absent so sparse overrides keep inheriting.
 */
function repairStyleOverride(raw: Loose): Loose {
  const repaired = { ...raw };
  // Repair only authored fills so absent style keys keep inheriting.
  for (const key of ['frame', 'banner', 'body', 'header', 'back', 'artBackground', 'cornerBadge', 'ribbonFoot', 'boost', 'tuckEffect'] as const) {
    if (raw[key] !== undefined) repaired[key] = fill(raw[key], DEFAULT_CARD_THEME[key]);
  }
  for (const key of ['customPattern', 'ribbonCustomPattern']) {
    if (raw[key] !== undefined) repaired[key] = customPatternStyle(raw[key]);
  }
  if (raw['ribbonPattern'] !== undefined) {
    const pattern = asRecord(raw['ribbonPattern']);
    repaired['ribbonPattern'] = {
      name: typeof pattern['name'] === 'string' ? pattern['name'] : null,
      color: str(pattern['color'], NO_PATTERN.color),
      opacity: num(pattern['opacity'], NO_PATTERN.opacity),
      scale: num(pattern['scale'], NO_PATTERN.scale)
    } satisfies PatternStyle;
  }
  return repaired;
}

/** Fills in transform, adjustments and effects added after the first release. */
function artwork(value: unknown): Artwork {
  const raw = asRecord(value);
  const transform = asRecord(raw['transform']);
  return createArtwork({
    source: typeof raw['source'] === 'string' ? raw['source'] : null,
    label: str(raw['label']),
    crop: asRecord(raw['crop']),
    transform: {
      scale: num(transform['scale'], DEFAULT_TRANSFORM.scale),
      stretchX: Math.min(4, Math.max(0.1, num(transform['stretchX'], DEFAULT_TRANSFORM.stretchX))),
      stretchY: Math.min(4, Math.max(0.1, num(transform['stretchY'], DEFAULT_TRANSFORM.stretchY))),
      offsetX: num(transform['offsetX'], DEFAULT_TRANSFORM.offsetX),
      offsetY: num(transform['offsetY'], DEFAULT_TRANSFORM.offsetY),
      rotation: num(transform['rotation'], DEFAULT_TRANSFORM.rotation),
      flipX: bool(transform['flipX'], DEFAULT_TRANSFORM.flipX)
    },
    adjustments: asRecord(raw['adjustments']),
    effects: asRecord(raw['effects'])
  });
}

function cardCopyVisuals(value: unknown, quantity: number): CardCopyVisual[] {
  if (!Array.isArray(value)) return [];
  const copies = new Map<number, CardCopyVisual>();
  for (const entry of value) {
    const raw = asRecord(entry);
    const copy = num(raw['copy'], 0);
    if (!Number.isInteger(copy) || copy < 1 || copy > Math.max(1, Math.trunc(quantity)) || copies.has(copy)) continue;
    const visual: CardCopyVisual = { copy };
    const art = asRecord(raw['artwork']);
    const clean = artwork(art);
    const override: NonNullable<CardCopyVisual['artwork']> = {};
    if (typeof art['source'] === 'string' || art['source'] === null) override.source = clean.source;
    if (typeof art['label'] === 'string') override.label = clean.label;
    for (const group of ['crop', 'transform', 'adjustments', 'effects'] as const) {
      const incoming = asRecord(art[group]);
      const defaults = asRecord(createArtwork()[group]);
      const normalized = asRecord(clean[group]);
      const part: Record<string, unknown> = {};
      for (const key of Object.keys(defaults)) {
        const candidate = incoming[key];
        if (typeof candidate !== typeof defaults[key]) continue;
        if (typeof candidate === 'number' && !Number.isFinite(candidate)) continue;
        part[key] = normalized[key];
      }
      if (Object.keys(part).length) Object.assign(override, { [group]: part });
    }
    if (Object.keys(override).length) visual.artwork = override;
    const symbols = asRecord(raw['symbols']);
    for (const slot of COPY_SYMBOL_SLOTS) {
      if (typeof symbols[slot] === 'string' && symbols[slot].trim()) {
        visual.symbols ??= {};
        visual.symbols[slot] = symbols[slot] as CustomSymbolId;
      }
    }
    if (raw['boost'] === null || (typeof raw['boost'] === 'number' && Number.isFinite(raw['boost']))) visual.boost = raw['boost'];
    for (const field of ['tuckEffect', 'cornerBadge'] as const) {
      if (typeof raw[field] === 'string') visual[field] = raw[field];
    }
    for (const field of ['boostSymbol', 'ribbonSymbol'] as const) {
      const token = raw[field];
      if (typeof token === 'string' && (token === '' || /^\{\{custom:[^{}]+\}\}$/.test(token) ||
          (field === 'ribbonSymbol' && /^\{\{(attack|defense|versatile|scheme)\}\}$/.test(token)))) visual[field] = token;
    }
    const style = asRecord(raw['style']);
    for (const key of COPY_STYLE_KEYS) {
      const value = style[key];
      if (key === 'ribbonFoot' || key === 'cornerBadge' || key === 'tuckEffect') {
        if (typeof asRecord(value)['color'] === 'string') {
          visual.style ??= {};
          visual.style[key] = fill(value, DEFAULT_CARD_THEME[key]);
        }
      } else if (key === 'ribbonSymbolSize' || key === 'cornerBadgeOpacity') {
        if (typeof value === 'number' && Number.isFinite(value)) {
          visual.style ??= {};
          visual.style[key] = key === 'ribbonSymbolSize' ? Math.max(40, Math.min(220, value)) : Math.max(0, Math.min(1, value));
        }
      } else if (typeof value === 'string') {
        visual.style ??= {};
        visual.style[key] = value;
      }
    }
    if (visual.artwork || visual.symbols || visual.style || visual.boostSymbol !== undefined || visual.ribbonSymbol !== undefined ||
        visual.boost !== undefined || visual.tuckEffect !== undefined || visual.cornerBadge !== undefined) copies.set(copy, visual);
  }
  return [...copies.values()].sort((a, b) => a.copy - b.copy);
}

/** `null` is a valid, meaningful value here — see `ActionCard.symbol`. */
function combatSymbol(value: unknown): CombatSymbol | null {
  return (COMBAT_SYMBOLS as readonly unknown[]).includes(value) ? (value as CombatSymbol) : null;
}

function headingAlign(value: unknown): HeadingAlign {
  return (HEADING_ALIGNMENTS as readonly unknown[]).includes(value)
    ? (value as HeadingAlign)
    : 'left';
}

/**
 * `'hero'`/`'sidekick'`/`'any'`, or an additional character card id, optionally
 * qualified with `sidekick:` to address its companion. Keep references to
 * missing identities so the renderer can apply its usual fallback.
 */
function cardOwner(value: unknown): CardOwner {
  if ((CARD_OWNERS as readonly unknown[]).includes(value)) return value as CardOwner;
  return typeof value === 'string' && value.length > 0 ? (value as CardOwner) : 'hero';
}

function heroSidekick(value: unknown): HeroSidekick {
  const raw = asRecord(value);
  const defaults = createHeroSidekick();
  return {
    enabled: bool(raw['enabled'], defaults.enabled),
    name: str(raw['name'], defaults.name),
    subtitle: str(raw['subtitle'], defaults.subtitle),
    attackType: (ATTACK_TYPES as readonly unknown[]).includes(raw['attackType'])
      ? (raw['attackType'] as HeroSidekick['attackType'])
      : defaults.attackType,
    multiple: bool(raw['multiple'], defaults.multiple),
    health: nullableNum(raw['health'], defaults.health),
    count: num(raw['count'], defaults.count)
  };
}

function heroQuote(value: unknown): HeroQuote {
  const raw = asRecord(value);
  return { text: str(raw['text']), attribution: str(raw['attribution']) };
}

function characterAbilities(value: unknown): CharacterAbility[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => {
    const raw = asRecord(entry);
    return {
      name: str(raw['name']),
      text: str(raw['text']),
      kind: raw['kind'] === 'triggered' ? 'triggered' : 'passive',
      ...(raw['textFormat'] === 'html' ? { textFormat: 'html' as const } : {})
    };
  });
}

/**
 * `fallbackDesign` is what an entry with no `characterCard` of its own seeds
 * from — a pre-v17 document's additional cards never had one, and starting
 * them from the *primary's own current colours* (a clone, via `characterCard`
 * itself — never the same object twice, or editing one card's design would
 * silently repaint another's) reads as "nothing changed yet" rather than a
 * surprise reset to the stock template the moment the document is reopened.
 */
function heroCharacterCard(value: unknown, fallbackDesign: CharacterCardDesign): HeroCharacterCard {
  const raw = asRecord(value);
  const defaults = createHeroCharacterCard();
  return {
    id: typeof raw['id'] === 'string' ? (raw['id'] as HeroCharacterCardId) : defaults.id,
    name: str(raw['name'], defaults.name),
    subtitle: str(raw['subtitle'], defaults.subtitle),
    attackType: (ATTACK_TYPES as readonly unknown[]).includes(raw['attackType'])
      ? (raw['attackType'] as AttackType)
      : defaults.attackType,
    health: nullableNum(raw['health'], defaults.health),
    move: num(raw['move'], defaults.move),
    abilities: characterAbilities(raw['abilities']),
    // Adding a default here would mark untouched character cards as edited
    // against the fingerprints of existing forks.
    ...(raw['sidekick'] === undefined ? {} : { sidekick: heroSidekick(raw['sidekick']) }),
    quote: heroQuote(raw['quote']),
    characterCard: characterCard(raw['characterCard'] ?? fallbackDesign)
  };
}

/**
 * The character card's border and its three bands, keyed by band rather than
 * by position — a document written before this existed simply gets the printed
 * template's own colours and three empty artwork slots.
 */
function characterCard(value: unknown): CharacterCardDesign {
  const raw = asRecord(value);
  const defaults = createCharacterCard();
  const band = (name: CharacterBandName) => {
    const entry = asRecord(raw[name]);
    return {
      fill: fill(entry['fill'], defaults[name].fill),
      artwork: artwork(entry['artwork']),
      labelInk: fill(entry['labelInk'], defaults[name].labelInk)
    };
  };
  return {
    border: fill(raw['border'], defaults.border),
    healthBadge: fill(raw['healthBadge'], defaults.healthBadge),
    healthBadgeAccent: fill(raw['healthBadgeAccent'], defaults.healthBadgeAccent),
    healthInk: fill(raw['healthInk'], defaults.healthInk),
    sidekickDisc: fill(raw['sidekickDisc'], defaults.sidekickDisc),
    sidekickCountInk: fill(raw['sidekickCountInk'], defaults.sidekickCountInk),
    quoteInk: fill(raw['quoteInk'], defaults.quoteInk),
    quoteScale: num(raw['quoteScale'], defaults.quoteScale),
    abilityInk: fill(raw['abilityInk'], defaults.abilityInk),
    abilityScale: num(raw['abilityScale'], defaults.abilityScale),
    moveInk: fill(raw['moveInk'], defaults.moveInk),
    ...(Object.fromEntries(CHARACTER_BAND_NAMES.map((name) => [name, band(name)])) as Pick<
      CharacterCardDesign,
      CharacterBandName
    >),
    replacement: artwork(raw['replacement']),
    useReplacement: bool(raw['useReplacement'], defaults.useReplacement)
  };
}

function cardback(value: unknown, role: string) {
  const raw = asRecord(value);
  const defaults = createCardback(
    (CHARACTER_ROLES as readonly string[]).includes(role)
      ? (role as (typeof CHARACTER_ROLES)[number])
      : 'minion'
  );
  return {
    background: fill(raw['background'], defaults.background),
    ink: str(raw['ink'], defaults.ink),
    artwork: artwork(raw['artwork']),
    replacement: artwork(raw['replacement']),
    useReplacement: bool(raw['useReplacement'], false),
    label: str(raw['label'], defaults.label),
    frame: fill(raw['frame'], defaults.frame)
  };
}

function bonusAbility(value: unknown): BonusAbility {
  const raw = asRecord(value);
  const textSize = nullableNum(raw['textSize'], null);
  const iconSize = nullableNum(raw['iconSize'], null);
  return createBonusAbility({
    text: str(raw['text']),
    icon: str(raw['icon']),
    showDivider: bool(raw['showDivider'], false),
    ink: typeof raw['ink'] === 'string' && raw['ink'] !== '' ? raw['ink'] : null,
    textSize: textSize === null ? null : Math.min(130, Math.max(50, textSize)),
    iconSize: iconSize === null ? null : Math.min(4, Math.max(1, iconSize))
  });
}

function cardArtworkState(
  value: unknown,
  orderValue: unknown
): { artworkLayers: CardArtworkLayer[]; layerOrder: CardCompositeLayerId[] } {
  if (!Array.isArray(value)) {
    return { artworkLayers: [], layerOrder: [...DEFAULT_CARD_LAYER_ORDER] };
  }
  const seen = new Set<string>();
  const layers: CardArtworkLayer[] = [];
  const legacyPlacements = new Map<string, CardArtworkLayerPlacement>();
  for (const entry of value) {
    const raw = asRecord(entry);
    const id = raw['id'];
    if (typeof id !== 'string' || id.length === 0 || seen.has(id)) continue;
    seen.add(id);
    const placement = CARD_ARTWORK_LAYER_PLACEMENTS.includes(
      raw['placement'] as CardArtworkLayerPlacement
    )
      ? (raw['placement'] as CardArtworkLayerPlacement)
      : DEFAULT_CARD_ARTWORK_LAYER_PLACEMENT;
    layers.push({
      id: id as CardArtworkLayer['id'],
      artwork: artwork(raw['artwork'])
    });
    legacyPlacements.set(id, placement);
  }

  const artworkIds = new Set(layers.map((layer) => layer.id as string));
  const fixedIds = new Set<string>(CARD_FIXED_LAYERS);
  const ordered: CardCompositeLayerId[] = [];
  const orderedIds = new Set<string>();
  const push = (id: string): void => {
    if (orderedIds.has(id) || (!fixedIds.has(id) && !artworkIds.has(id))) return;
    orderedIds.add(id);
    ordered.push(id as CardCompositeLayerId);
  };

  if (Array.isArray(orderValue)) {
    for (const id of orderValue) if (typeof id === 'string') push(id);
    for (const id of DEFAULT_CARD_LAYER_ORDER) push(id);
    for (const layer of layers) push(layer.id);
  } else {
    const after = (placement: CardArtworkLayerPlacement) => {
      for (const layer of layers) {
        if (legacyPlacements.get(layer.id) === placement) push(layer.id);
      }
    };
    push('main-artwork');
    after('above-artwork');
    push('card-content');
    after('above-content');
    push('name-ribbon');
    after('above-ribbon');
    push('outer-frame');
    after('above-frame');
  }

  return { artworkLayers: layers, layerOrder: ordered };
}

function abilityBlocks(value: unknown) {
  const raw = asRecord(value);
  const textSize = nullableNum(raw['textSize'], null);
  /* v59 and earlier stored one Bonus ability as two sibling strings. It becomes
     the first entry with inherited presentation, preserving both its copy and
     the card-theme values that already styled it. */
  const rawBonuses = Array.isArray(raw['bonusAbilities'])
    ? raw['bonusAbilities']
    : [{ text: raw['bonusAbility'], icon: raw['bonusIcon'] }];
  return createAbilityBlocks({
    textSize: textSize === null
      ? null
      : Math.min(
          MAX_ABILITY_TEXT_SIZE,
          Math.max(MIN_ABILITY_TEXT_SIZE, textSize)
        ),
    plain: str(raw['plain']),
    immediately: str(raw['immediately']),
    duringCombat: str(raw['duringCombat']),
    afterCombat: str(raw['afterCombat']),
    bonusAbilities: rawBonuses
      .slice(0, MAX_BONUS_ABILITIES)
      .map((bonus) => bonusAbility(bonus))
  });
}

/**
 * The reverse heading's placement. Clamped to the card and to one turn, so a
 * hand-edited file cannot push the title off the face or spin it past sense.
 */
function headingPlacement(value: unknown): HeadingPlacement {
  const raw = asRecord(value);
  const base = createHeadingPlacement();
  const clamp = (at: number) => Math.min(100, Math.max(-100, at));
  return {
    offsetX: clamp(num(raw['offsetX'], base.offsetX)),
    offsetY: clamp(num(raw['offsetY'], base.offsetY)),
    rotation: Math.min(180, Math.max(-180, num(raw['rotation'], base.rotation)))
  };
}

function initiativeBands(value: unknown): InitiativeBands {
  const raw = asRecord(value);

  const band = (key: keyof InitiativeBands) => {
    const source = asRecord(raw[key]);
    const stock = INITIATIVE_BAND_DEFAULTS[key];
    return {
      fill: fill(source['fill'], solid(stock.fill)),
      ink: str(source['ink'], stock.ink),
      artwork: artwork(source['artwork']),
      showArtwork: bool(source['showArtwork'], false)
    };
  };

  return {
    subject: band('subject'),
    rightNow: band('rightNow'),
    endOfRound: band('endOfRound')
  };
}

/**
 * The adventure map.
 *
 * Every field falls back to the factory, so a document from before v10 opens
 * with the map switched off and empty rather than with a half-built one. The
 * spaces and paths are rebuilt rather than trusted: a path naming a space that
 * is not there would draw a line to nowhere, and it is cheaper to drop it here
 * than to guard every consumer.
 */
function adventureMap(value: unknown, repairFormerPathBlack = false): AdventureMap {
  const raw = asRecord(value);
  const defaults = createAdventureMap();
  const legacySecretPassageColor = str(
    raw['secretPassageColor'],
    DEFAULT_SECRET_PASSAGE_COLOR
  );

  const secretPassage = (value: unknown): MapSecretPassage | null => {
    if (!value || typeof value !== 'object') return null;
    const source = asRecord(value);
    const base = createMapSecretPassage();
    return {
      angle: Math.min(180, Math.max(-180, num(source['angle'], base.angle))),
      curve: Math.min(1, Math.max(-1, num(source['curve'], base.curve))),
      fade: Math.min(2, Math.max(0.05, num(source['fade'], base.fade))),
      color: str(source['color'], legacySecretPassageColor),
      symbolId: typeof source['symbolId'] === 'string'
        ? (source['symbolId'] as CustomSymbolId)
        : null
    };
  };

  const spaces: MapSpace[] = (Array.isArray(raw['spaces']) ? raw['spaces'] : []).map((entry) => {
    const space = asRecord(entry);
    const zones = Array.isArray(space['zones']) ? space['zones'] : [];
    const base =
      typeof space['id'] === 'string'
        ? { id: space['id'] as MapSpaceId }
        : createMapSpace(0, 0);
    return {
      ...createMapSpace(num(space['x'], 0.5), num(space['y'], 0.5)),
      ...base,
      x: num(space['x'], 0.5),
      y: num(space['y'], 0.5),
      /* Never empty: a space with no wedge would draw as a hole in the board. */
      zones: zones.length > 0 ? zones.map((z) => fill(z, solid('#cfd3d6'))) : [solid('#cfd3d6')],
      stroke: typeof space['stroke'] === 'string' ? space['stroke'] : null,
      label: str(space['label']),
      /* 1..5, and anything else is no marker at all rather than a guess. */
      start:
        typeof space['start'] === 'number' && space['start'] >= 1 && space['start'] <= 5
          ? Math.round(space['start'])
          : null,
      startSide: (['top', 'right', 'bottom', 'left'] as const).includes(
        space['startSide'] as never
      )
        ? (space['startSide'] as MapSpace['startSide'])
        : 'top',
      rotation: num(space['rotation'], 0),
      secretPassage: secretPassage(space['secretPassage']),
      notes: str(space['notes'])
    };
  });

  const known = new Set(spaces.map((space) => space.id));
  const paths: MapPath[] = (Array.isArray(raw['paths']) ? raw['paths'] : [])
    .map((entry) => {
      const path = asRecord(entry);
      const from = path['from'] as MapSpaceId;
      const to = path['to'] as MapSpaceId;
      if (typeof from !== 'string' || typeof to !== 'string') return null;
      if (!known.has(from) || !known.has(to) || from === to) return null;
      const legacySecretPassage = bool(path['secretPassage'], false);
      const modifier =
        typeof path['modifier'] === 'boolean'
          ? path['modifier']
          : path['modifier'] === 'oneway';

      /* v41 briefly stored one secret passage as a connection path. Preserve
         those documents by splitting that record into one independent portal
         on each space, then drop the forced line between them. New v42 files
         never enter this branch, which also keeps normalisation idempotent. */
      if (legacySecretPassage) {
        const fromSpace = spaces.find((space) => space.id === from);
        const toSpace = spaces.find((space) => space.id === to);
        if (fromSpace && toSpace) {
          const dx = toSpace.x - fromSpace.x;
          const dy = toSpace.y - fromSpace.y;
          const length = Math.hypot(dx, dy);
          const curve = Math.min(1, Math.max(-1, num(path['curve'], 0)));
          const fade = Math.min(
            2,
            Math.max(0.05, num(path['secretPassageFade'], DEFAULT_SECRET_PASSAGE_FADE))
          );
          if (length > 0) {
            const controlX = (fromSpace.x + toSpace.x) / 2 + (-dy / length) * curve * length;
            const controlY = (fromSpace.y + toSpace.y) / 2 + (dx / length) * curve * length;
            fromSpace.secretPassage ??= {
              angle: (Math.atan2(controlY - fromSpace.y, controlX - fromSpace.x) * 180) / Math.PI,
              curve,
              fade,
              color: legacySecretPassageColor,
              symbolId: null
            };
            toSpace.secretPassage ??= {
              angle: (Math.atan2(controlY - toSpace.y, controlX - toSpace.x) * 180) / Math.PI,
              curve: -curve,
              fade,
              color: legacySecretPassageColor,
              symbolId: null
            };
          }
        }
        return null;
      }

      return {
        ...createMapPath(from, to),
        ...(typeof path['id'] === 'string' ? { id: path['id'] as MapPathId } : {}),
        curve: num(path['curve'], 0),
        oneWay: bool(path['oneWay'], false),
        /* v39's `modifier: 'oneway'` was the black pointed attack +1 tag,
           despite that old value's misleading name. Preserve its appearance
           as modifier-on / orange-one-way-off when repairing that shape. */
        modifier,
        largeFighter: bool(path['largeFighter'], false)
      };
    })
    .filter((path): path is MapPath => path !== null);

  return {
    id: typeof raw['id'] === 'string' ? (raw['id'] as AdventureMapId) : defaults.id,
    enabled: bool(raw['enabled'], defaults.enabled),
    name: str(raw['name']),
    showSpacesAndPaths: bool(raw['showSpacesAndPaths'], defaults.showSpacesAndPaths),
    showLabel: bool(raw['showLabel'], defaults.showLabel),
    labelCorner: (MAP_LABEL_CORNERS as readonly string[]).includes(raw['labelCorner'] as string)
      ? (raw['labelCorner'] as AdventureMap['labelCorner'])
      : defaults.labelCorner,
    /* Absent on anything written before `size` existed, which read `aspect`
       below verbatim rather than through a preset — defaulting to `large`
       here is a label for that existing shape, not a repair of it.
       `MAP_SIZES_ALL` rather than a literal list, so adding a shape is one
       edit: the literal that used to be here silently rejected `custom` the
       moment it was added and snapped every custom board back to `large`. */
    size: (MAP_SIZES_ALL as readonly string[]).includes(raw['size'] as string)
      ? (raw['size'] as AdventureMap['size'])
      : defaults.size,
    /* A zero or negative aspect would divide by nothing in `mapHeight`. */
    aspect: num(raw['aspect'], defaults.aspect) > 0 ? num(raw['aspect'], defaults.aspect) : defaults.aspect,
    artwork: artwork(raw['artwork']),
    background: fill(raw['background'], defaults.background),
    spaceDiameter: num(raw['spaceDiameter'], defaults.spaceDiameter),
    autoLargeFighter: bool(raw['autoLargeFighter'], defaults.autoLargeFighter),
    spaceOpacity: Math.min(1, Math.max(0, num(raw['spaceOpacity'], defaults.spaceOpacity))),
    spaceStroke: str(raw['spaceStroke'], defaults.spaceStroke),
    pathColor:
      repairFormerPathBlack && str(raw['pathColor'], '#101010').toLowerCase() === '#101010'
        ? defaults.pathColor
        : str(raw['pathColor'], defaults.pathColor),
    oneWayColor: str(raw['oneWayColor'], defaults.oneWayColor),
    startInk: str(raw['startInk'], defaults.startInk),
    palette: (Array.isArray(raw['palette']) ? raw['palette'] : []).filter(
      (color): color is string => typeof color === 'string'
    ),
    spaces,
    paths,
    notes: (Array.isArray(raw['notes']) ? raw['notes'] : []).map((entry) => {
      const note = asRecord(entry);
      const base = createMapNote();
      return {
        ...base,
        ...(typeof note['id'] === 'string' ? { id: note['id'] as MapNoteId } : {}),
        text: str(note['text']),
        x: num(note['x'], base.x),
        y: num(note['y'], base.y),
        size: num(note['size'], base.size),
        rotation: num(note['rotation'], 0),
        color: str(note['color'], base.color)
      };
    }),
    environment: (Array.isArray(raw['environment']) ? raw['environment'] : [])
      .map((entry): MapEnvironmentPiece | null => {
        const piece = asRecord(entry);
        if (typeof piece['source'] !== 'string' || piece['source'] === '') return null;
        const base = createMapEnvironmentPiece(
          piece['source'],
          str(piece['label'], 'Environment piece'),
          num(piece['aspect'], 1)
        );
        return {
          ...base,
          ...(typeof piece['id'] === 'string'
            ? { id: piece['id'] as MapEnvironmentPieceId }
            : {}),
          x: num(piece['x'], base.x),
          y: num(piece['y'], base.y),
          width: Math.min(2, Math.max(0.01, num(piece['width'], base.width))),
          aspect: num(piece['aspect'], base.aspect) > 0
            ? num(piece['aspect'], base.aspect)
            : base.aspect,
          rotation: num(piece['rotation'], 0),
          opacity: Math.min(1, Math.max(0, num(piece['opacity'], 1)))
        };
      })
      .filter((piece): piece is MapEnvironmentPiece => piece !== null),
    zoneStyles: (Array.isArray(raw['zoneStyles']) ? raw['zoneStyles'] : [])
      .map((entry): MapZoneStyle | null => {
        const zone = asRecord(entry);
        if (typeof zone['color'] !== 'string' || zone['color'] === '') return null;
        const base = createMapZoneStyle(zone['color']);
        return {
          ...base,
          patternName: typeof zone['patternName'] === 'string' ? zone['patternName'] : null,
          patternColor: str(zone['patternColor'], base.patternColor),
          customSource: typeof zone['customSource'] === 'string' ? zone['customSource'] : null,
          customLabel: str(zone['customLabel']),
          opacity: Math.min(1, Math.max(0, num(zone['opacity'], base.opacity))),
          scale: num(zone['scale'], base.scale)
        };
      })
      .filter((zone): zone is MapZoneStyle => zone !== null)
  };
}

function threatTrack(value: unknown): ThreatTrack {
  const raw = asRecord(value);
  const defaults = createThreatTrack();
  const steps = Array.isArray(raw['steps']) ? raw['steps'] : null;
  const slots = Array.isArray(raw['slots']) ? raw['slots'] : null;

  return {
    enabled: bool(raw['enabled'], false),
    villainId: typeof raw['villainId'] === 'string' ? (raw['villainId'] as never) : null,
    steps: steps
      ? steps.map((entry) => {
          const step = asRecord(entry);
          const base =
            typeof step['id'] === 'string'
              ? { id: step['id'] as never, value: num(step['value'], 1), effect: str(step['effect']) }
              : createThreatStep(num(step['value'], 1), str(step['effect']));
          /* Absent means "follow the board", which is not the same as a colour. */
          return {
            ...base,
            fill: step['fill'] === undefined ? null : fill(step['fill'], solid('#3d4450')),
            stroke:
              step['stroke'] === undefined
                ? null
                : fill(step['stroke'], solid(defaults.spaceStroke)),
            bannerFill:
              step['bannerFill'] === undefined
                ? null
                : fill(step['bannerFill'], solid(defaults.accent)),
            /* Absent is "the printed white", which is not the same as white. */
            numberColor: typeof step['numberColor'] === 'string' ? step['numberColor'] : null
          };
        })
      : defaults.steps,
    finalLabel: str(raw['finalLabel'], defaults.finalLabel),
    finalEffect: str(raw['finalEffect']),
    subtitle: str(raw['subtitle']),
    /*
     * Absent means a set written before the board had slots, and an empty row
     * of them is what that board looked like — so it gets the stock three
     * rather than none, which would read as a deliberate choice.
     */
    slots: slots ? slots.map(threatSlot) : defaults.slots,
    winLabel: str(raw['winLabel']),
    notes: (Array.isArray(raw['notes']) ? raw['notes'] : []).map(threatNote),
    /* Absent means the drawn placeholder, which is every board before v11. */
    logo: artwork(raw['logo']),
    background: artwork(raw['background']),
    replacement: artwork(raw['replacement']),
    useReplacement: bool(raw['useReplacement'], false),
    rules: str(raw['rules']),
    accent: str(raw['accent'], defaults.accent),
    /*
     * A board written before spaces had outlines gets the stock one rather
     * than none: the outline is part of how a space is drawn now, and an
     * unstroked board would look like a rendering fault, not an old file.
     */
    spaceStroke: str(raw['spaceStroke'], defaults.spaceStroke)
  };
}

function threatSlot(value: unknown): ThreatSlot {
  const raw = asRecord(value);
  return typeof raw['id'] === 'string'
    ? { id: raw['id'] as never, label: str(raw['label']), note: str(raw['note']) }
    : createThreatSlot(str(raw['label']), str(raw['note']));
}

function threatNote(value: unknown): ThreatNote {
  const raw = asRecord(value);
  const base = createThreatNote(str(raw['text']));
  const at = clampNotePosition(num(raw['x'], base.x), num(raw['y'], base.y));
  return {
    id: typeof raw['id'] === 'string' ? (raw['id'] as never) : base.id,
    text: base.text,
    x: at.x,
    y: at.y,
    size: Math.min(6, Math.max(0.6, num(raw['size'], base.size))),
    /* Absent means level, which is what every note was before v11. */
    rotation: num(raw['rotation'], 0),
    /* Notes written before they had a colour keep the ink they were shown in. */
    color: str(raw['color'], base.color)
  };
}

function figure(value: unknown): Figure {
  const raw = asRecord(value);
  const base = createFigure();

  return {
    ...base,
    ...(typeof raw['id'] === 'string' ? { id: raw['id'] as never } : {}),
    name: str(raw['name']),
    kind: (FIGURE_KINDS as readonly string[]).includes(String(raw['kind']))
      ? (raw['kind'] as Figure['kind'])
      : 'figure',
    characterId: typeof raw['characterId'] === 'string' ? (raw['characterId'] as never) : null,
    quantity: num(raw['quantity'], 1),
    reference: artwork(raw['reference']),
    model: modelFile(raw['model']),
    ttsSave: modelFile(raw['ttsSave']),
    token: tokenBuild(raw['token']),
    dialRange: dialRange(raw['dialRange']),
    notes: str(raw['notes']),
    /*
     * Carried over, not taken from `base`.
     *
     * `createFigure()` stamps both with `now()`, and every field above is set
     * explicitly — so without these two lines each load handed every figure a
     * fresh pair of timestamps and destroyed the real ones. That made
     * `normalizeSet` non-idempotent, which is what a fingerprint cannot
     * survive: a fork reported all of its components as edited the instant it
     * was made, because hashing the document twice gave two answers.
     */
    createdAt: str(raw['createdAt'], base.createdAt) as Figure['createdAt'],
    updatedAt: str(raw['updatedAt'], base.updatedAt) as Figure['updatedAt']
  };
}

function customSymbol(value: unknown): CustomSymbol {
  const raw = asRecord(value);
  const base = createCustomSymbol();

  return {
    ...base,
    ...(typeof raw['id'] === 'string' ? { id: raw['id'] as never } : {}),
    name: str(raw['name']),
    source: typeof raw['source'] === 'string' ? raw['source'] : null,
    // Carried over, not taken from `base` — see `figure()`, which fixed the
    // same non-idempotency bug for the same reason.
    createdAt: str(raw['createdAt'], base.createdAt) as CustomSymbol['createdAt'],
    updatedAt: str(raw['updatedAt'], base.updatedAt) as CustomSymbol['updatedAt']
  };
}

function dialRange(value: unknown): DialRange {
  const raw = asRecord(value);
  const base = createDialRange();
  // Older files allowed a custom minimum; health dials now always count down to zero.
  const max = Math.max(1, Math.round(num(raw['max'], base.max)));
  return { min: 0, max };
}

/** An attached file: only a stored source makes it real. */
function modelFile(value: unknown): ModelFile | null {
  const raw = asRecord(value);
  return typeof raw['source'] === 'string'
    ? { name: str(raw['name']), source: raw['source'], size: num(raw['size'], 0) }
    : null;
}

/**
 * Validated point by point rather than trusted: `outline` drives geometry
 * directly, and a NaN in it produces a mesh with no bounds for the camera to
 * frame. Anything malformed becomes `null` — which leaves `shape` exactly as
 * the author chose it and lets the retrace effect fill it back in from the
 * picture, rather than rewriting `shape` back to `'circle'` and silently
 * throwing the choice away. Until it is refilled, `faceGeometry` draws the
 * circle it always drew, which is the same graceful loss `hex` got in v7.
 */
function tokenOutline(value: unknown): TokenOutline | null {
  const raw = asRecord(value);
  const points = raw['points'];
  if (!Array.isArray(points) || points.length < 6 || points.length % 2 !== 0) return null;
  if (points.length > 1024 || !points.every((n) => typeof n === 'number' && Number.isFinite(n))) {
    return null;
  }
  if (typeof raw['key'] !== 'string') return null;
  return { points: points as number[], key: raw['key'] };
}

function tokenBuild(value: unknown): TokenBuild {
  const raw = asRecord(value);
  const base = createTokenBuild();

  /* v7 folded `hex` into a six-sided `polygon`. A document written before that
     still says `hex`, and dropping it to the default would silently round the
     token off. */
  const stored = String(raw['shape']);
  const shape: TokenBuild['shape'] = stored === 'hex'
    ? 'polygon'
    : (TOKEN_SHAPES as readonly string[]).includes(stored)
      ? (stored as TokenBuild['shape'])
      : base.shape;
  const sides = stored === 'hex' ? 6 : num(raw['sides'], base.sides);

  /* Clamped rather than trusted: these drive geometry, and a zero or a
     negative would generate a mesh with no volume to look at. */
  const diameterMm = Math.min(200, Math.max(5, num(raw['diameterMm'], base.diameterMm)));

  return {
    enabled: bool(raw['enabled'], false),
    shape,
    sides: Math.min(MAX_POLYGON_SIDES, Math.max(MIN_POLYGON_SIDES, Math.round(sides))),
    diameterMm,
    /* v29. Defaulted to the document's own `diameterMm`, not the factory's —
       a token saved before this field existed was regular, and a document
       that has always agreed with itself must go on agreeing with itself
       rather than being pulled toward whatever `createTokenBuild()` happens
       to default to. */
    lengthMm: Math.min(200, Math.max(5, num(raw['lengthMm'], diameterMm))),
    thicknessMm: Math.min(30, Math.max(0.5, num(raw['thicknessMm'], base.thicknessMm))),
    rimColor: str(raw['rimColor'], base.rimColor),
    twoSided: bool(raw['twoSided'], base.twoSided),
    /* v36. See `tokenOutline`'s own comment for why a malformed outline
       drops to `null` rather than rewriting `shape`. */
    outline: tokenOutline(raw['outline']),
    outlineDetail: Math.min(
      MAX_OUTLINE_DETAIL,
      Math.max(MIN_OUTLINE_DETAIL, num(raw['outlineDetail'], base.outlineDetail))
    )
  };
}

/**
 * v6 renamed the `modifier` card type and deck kind to `event`. The word is the
 * only thing that changed — same template, same fields — so a document saved
 * under the old name is renamed on the way in rather than refused.
 */
function renameLegacyKind(value: unknown): unknown {
  return value === 'modifier' ? 'event' : value;
}

function normalizeCard(value: unknown): Card | null {
  const raw = asRecord(value);
  if (typeof raw['id'] !== 'string' || typeof raw['deckId'] !== 'string') return null;

  const common = {
    id: raw['id'],
    name: str(raw['name']),
    deckId: raw['deckId'],
    quantity: num(raw['quantity'], 1),
    artwork: artwork(raw['artwork']),
    replacement: artwork(raw['replacement']),
    useReplacement: bool(raw['useReplacement'], false),
    style: repairStyleOverride(asRecord(raw['style'])),
    notes: str(raw['notes']),
    createdAt: str(raw['createdAt'], new Date().toISOString()),
    updatedAt: str(raw['updatedAt'], new Date().toISOString())
  };

  switch (renameLegacyKind(raw['type'])) {
    case 'initiative':
      return {
        ...common,
        type: 'initiative',
        variant: raw['variant'] === 'effect' ? 'effect' : 'card',
        useCustomHeading: bool(raw['useCustomHeading'], false),
        customHeading: str(raw['customHeading']),
        subject: raw['subject'] === 'minion' ? 'minion' : 'villain',
        characterId: typeof raw['characterId'] === 'string' ? raw['characterId'] : null,
        subjectText: str(raw['subjectText']),
        moveValue: num(raw['moveValue'], 3),
        rightNow: str(raw['rightNow']),
        endOfRound: str(raw['endOfRound']),
        showMove: bool(raw['showMove'], true),
        bands: initiativeBands(raw['bands'])
      } as InitiativeCard;

    case 'rules':
      return {
        ...common,
        type: 'rules',
        heading: str(raw['heading']),
        headingAlign: headingAlign(raw['headingAlign']),
        body: str(raw['body']),
        landscape: bool(raw['landscape'], false)
      } as RulesCard;

    case 'event':
      return {
        ...common,
        type: 'event',
        heading: str(raw['heading']),
        body: str(raw['body']),
        backHeading: headingPlacement(raw['backHeading']),
        backReplacement: artwork(raw['backReplacement']),
        useBackReplacement: bool(raw['useBackReplacement'], false)
      } as EventCard;

    default: {
      const artworkState = cardArtworkState(raw['artworkLayers'], raw['layerOrder']);
      const bonusAttackAbilityTextSize = nullableNum(raw['bonusAttackAbilityTextSize'], null);
      const bonusCombatType = raw['bonusCombatType'];
      const textPanels = asRecord(raw['textPanels']);
      const track = asRecord(raw['track']);
      const trackLabels = track['labels'];
      return {
        ...common,
        type: 'action',
        copyVisuals: cardCopyVisuals(raw['copyVisuals'], common.quantity),
        ...artworkState,
        title: str(raw['title']),
        ...(typeof raw['illustratedBody'] === 'string' && raw['illustratedBody']
          ? { illustratedBody: raw['illustratedBody'] }
          : {}),
        ...(Object.keys(textPanels).length ? { textPanels: {
          firstHeading: str(textPanels['firstHeading']),
          secondHeading: str(textPanels['secondHeading']),
          secondBody: str(textPanels['secondBody'])
        } } : {}),
        ...(Object.keys(track).length ? { track: {
          count: Math.max(CARD_TRACK_SPACES.min, Math.min(CARD_TRACK_SPACES.max,
            Math.round(num(track['count'], CARD_TRACK_SPACES.default)))),
          labels: Array.isArray(trackLabels)
            ? Array.from(trackLabels.slice(0, CARD_TRACK_SPACES.max), (label) => str(label))
            : []
        } } : {}),
        attack: nullableNum(raw['attack'], 2),
        opponentScheme: bool(raw['opponentScheme'], false),
        defense: nullableNum(raw['defense'], null),
        boost: nullableNum(raw['boost'], null),
        boostSymbol: str(raw['boostSymbol']),
        ability: abilityBlocks(raw['ability']),
        symbol: combatSymbol(raw['symbol']),
        symbolValue: nullableNum(raw['symbolValue'], 2),
        owner: cardOwner(raw['owner']),
        split: bool(raw['split'], false),
        defenseAbility: abilityBlocks(raw['defenseAbility']),
        /* Off on a document written before the ribbon foot existed, which is
           what keeps every existing card looking exactly as it did. */
        showRibbonSymbol: bool(raw['showRibbonSymbol'], false),
        ribbonSymbol: str(raw['ribbonSymbol']),
        /* Off on documents written before the attached boost capsule existed. */
        showBoostEffect: bool(raw['showBoostEffect'], false),
        boostEffect: str(raw['boostEffect']),
        /* Off on documents written before the lower bonus-attack panel existed. */
        showBonusAttack: bool(raw['showBonusAttack'], false),
        ...(bonusCombatType === 'defense' || bonusCombatType === 'versatile'
          ? { bonusCombatType }
          : {}),
        bonusAttackTitle: str(raw['bonusAttackTitle']),
        bonusAttackValue: num(raw['bonusAttackValue'], 2),
        bonusAttackAbility: str(raw['bonusAttackAbility']),
        bonusAttackAbilityTextSize: bonusAttackAbilityTextSize === null
          ? null
          : Math.min(
              MAX_ABILITY_TEXT_SIZE,
              Math.max(MIN_ABILITY_TEXT_SIZE, bonusAttackAbilityTextSize)
            ),
        ribbonNameCondense: Math.min(1, Math.max(0.6, num(raw['ribbonNameCondense'], 1))),
        ribbonNameSymbolScale: Math.min(3, Math.max(0.5, num(raw['ribbonNameSymbolScale'], 1))),
        /* Off on documents written before an exposed tuck reminder existed. */
        showTuckEffect: bool(raw['showTuckEffect'], false),
        tuckEffect: str(raw['tuckEffect']),
        tuckEffectOrientation: raw['tuckEffectOrientation'] === 'right' ? 'right' : 'bottom',
        /* Off on documents written before an upper-right corner badge existed. */
        showCornerBadge: bool(raw['showCornerBadge'], false),
        cornerBadge: str(raw['cornerBadge'])
      } as ActionCard;
    }
  }
}

/**
 * Where a set was copied from, or `null`.
 *
 * Stricter than most of what is repaired here, and deliberately: a half-read
 * origin is worse than none. It is the address a contribution gets sent to, so
 * a record missing its slug or its revision would point at nothing while
 * looking like provenance. Absent, malformed and "authored here" all collapse
 * to the same honest answer.
 *
 * The fingerprint is passed through only where it is a flat string map. It is
 * optional by design — a fork whose fingerprint did not survive is still a
 * fork, and still knows what it came from.
 */
function origin(value: unknown): SetOrigin | null {
  if (value === null || value === undefined) return null;
  const raw = asRecord(value);

  const slug = str(raw['slug']);
  const setId = str(raw['setId']);
  const revision = num(raw['revision'], 0);
  if (!slug || !setId || revision < 1) return null;

  const marks = asRecord(raw['fingerprint']);
  const fingerprint: Record<string, string> = {};
  for (const [key, mark] of Object.entries(marks)) {
    if (typeof mark === 'string' && mark.length > 0) fingerprint[key] = mark;
  }

  return {
    slug,
    setId,
    revision,
    authorName: str(raw['authorName']),
    copiedAt: str(raw['copiedAt'], new Date().toISOString()) as SetOrigin['copiedAt'],
    ...(Object.keys(fingerprint).length > 0 ? { fingerprint } : {})
  };
}

/**
 * Bring a loaded document up to the current shape. Cards that cannot be
 * identified at all are dropped rather than crashing the app; everything else
 * is repaired in place.
 */
export function normalizeSet(value: AdventureSet): AdventureSet {
  const raw = value as unknown as Loose;
  const rawMeta = asRecord(raw['meta']);

  const stringRecord = (candidate: unknown): Record<string, string> =>
    Object.fromEntries(
      Object.entries(asRecord(candidate)).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string'
      )
    );
  const rawPublication = asRecord(rawMeta['publication']);

  const characters = (Array.isArray(raw['characters']) ? raw['characters'] : []).map((entry) => {
    const character = asRecord(entry);
    const role = typeof character['role'] === 'string' ? character['role'] : 'minion';

    const sidekick = heroSidekick(character['sidekick']);
    const rawAdditionalCards = character['additionalCards'];
    const normalizedCharacterCard = characterCard(character['characterCard']);

    /*
     * A single tracked companion (not a swarm) folds into a first additional
     * card the first time this document loads under the new shape — see the
     * v16 note in `sets/types.ts`. Gated on *presence* of `additionalCards`
     * rather than on `sidekick`'s own value, and `sidekick` is reset to fully
     * disabled the moment the fold happens — that is what keeps this
     * idempotent, the same way `tokenBuild`'s `hex`→`polygon` migration
     * self-terminates: once folded, the trigger condition can never be true
     * again on a re-pass.
     */
    let additionalCards: HeroCharacterCard[];
    let normalizedSidekick: HeroSidekick;
    if (Array.isArray(rawAdditionalCards)) {
      additionalCards = rawAdditionalCards.map((entry) =>
        heroCharacterCard(entry, normalizedCharacterCard)
      );
      normalizedSidekick = sidekick;
    } else if (sidekick.enabled && !sidekick.multiple) {
      additionalCards = [
        {
          ...createHeroCharacterCard(),
          name: sidekick.name,
          subtitle: sidekick.subtitle,
          attackType: sidekick.attackType,
          health: sidekick.health,
          characterCard: characterCard(normalizedCharacterCard)
        }
      ];
      normalizedSidekick = createHeroSidekick();
    } else {
      additionalCards = [];
      normalizedSidekick = sidekick;
    }

    return {
      ...character,
      artwork: artwork(character['artwork']),
      cardback: cardback(character['cardback'], role),
      sidekick: normalizedSidekick,
      quote: heroQuote(character['quote']),
      additionalCards,
      printedName: str(character['printedName']),
      characterCard: normalizedCharacterCard,
      style: repairStyleOverride(asRecord(character['style'])),
      abilities: characterAbilities(character['abilities'])
    };
  });

  const decks: Loose[] = (Array.isArray(raw['decks']) ? raw['decks'] : []).map((entry) => {
    const deck = asRecord(entry);
    const { style, cardback: back, layout: rawLayout, ...rest } = deck;
    const kind = renameLegacyKind(deck['kind']);
    const layout: ActionDeckLayout = {};
    if (kind === 'action' || kind === 'special') {
      const fields = asRecord(rawLayout);
      const template = ACTION_DECK_TEMPLATES.find((option) => option.value === fields['template']);
      if (template) layout.template = template.value;
      if (fields['orientation'] === 'portrait' || fields['orientation'] === 'landscape') {
        layout.orientation = fields['orientation'];
      }
      if (fields['size'] === 'standard' || fields['size'] === 'mini') layout.size = fields['size'];
    }
    const parsedBack = cardback(back, 'minion');
    const backKeys = Object.keys(parsedBack) as (keyof CardbackDesign)[];
    const overrides = Object.fromEntries(backKeys.filter((key) => asRecord(back)[key] !== undefined)
      .map((key) => [key, parsedBack[key]]));
    return {
      ...rest,
      kind,
      ...(Object.keys(layout).length > 0 ? { layout } : {}),
      ...(style === undefined ? {} : { style: repairStyleOverride(asRecord(style)) }),
      ...(back === undefined ? {} : { cardback: overrides })
    };
  });

  const cards = (Array.isArray(raw['cards']) ? raw['cards'] : [])
    .map(normalizeCard)
    .filter((card): card is Card => card !== null);

  /*
   * CharacterEditor once offered every deck kind for every character-owned
   * deck. Changing the stock "Action deck" to Initiative moved it out of the
   * character branch immediately. A later Add card then quite reasonably
   * created a real Initiative card inside that damaged deck, so blindly
   * changing the kind back would preserve one mismatch while fixing another.
   *
   * The unchanged stock name makes the damaged origin unambiguous. Restore
   * that deck to Action and move any genuine Initiative cards into the
   * adventure's set-level Initiative deck, creating it only when necessary.
   * Both changes self-terminate on the next pass, keeping normalization
   * idempotent, and no authored card content is reinterpreted or discarded.
   */
  const damagedActionDeckIds = new Set(
    decks
      .filter(
        (deck) =>
          deck['kind'] === 'initiative' &&
          typeof deck['ownerId'] === 'string' &&
          str(deck['name']).trim().toLowerCase() === 'action deck'
      )
      .map((deck) => deck['id'])
      .filter((id): id is string => typeof id === 'string')
  );

  let repairedDecks = decks.map((deck) =>
    damagedActionDeckIds.has(deck['id'] as string) ? { ...deck, kind: 'action' } : deck
  );
  let repairedCards = cards;
  const initiativeCardsToMove = cards.filter(
    (card) => damagedActionDeckIds.has(card.deckId) && card.type === 'initiative'
  );
  if (initiativeCardsToMove.length > 0) {
    let initiativeDeck = decks.find(
      (deck) => deck['kind'] === 'initiative' && deck['ownerId'] === null
    );
    if (!initiativeDeck) {
      initiativeDeck = createDeck('initiative') as unknown as Loose;
      repairedDecks = [...repairedDecks, initiativeDeck];
    }
    const storedInitiativeDeckId = initiativeDeck['id'];
    if (typeof storedInitiativeDeckId === 'string') {
      const initiativeDeckId = storedInitiativeDeckId as DeckId;
      repairedCards = cards.map((card) =>
        damagedActionDeckIds.has(card.deckId) && card.type === 'initiative'
          ? { ...card, deckId: initiativeDeckId }
          : card
      );
    }
  }

  const kind = SET_KINDS.includes(raw['kind'] as SetKind)
    ? (raw['kind'] as SetKind)
    : 'adventure';

  const repairFormerPathBlack = num(raw['schemaVersion'], 0) < 46;
  const repairedMaps = Array.isArray(raw['maps'])
    ? raw['maps'].map((entry) => adventureMap(entry, repairFormerPathBlack))
    : [adventureMap(raw['map'], repairFormerPathBlack)];
  const mapIds = new Set<AdventureMapId>();
  const storedMaps = repairedMaps.map((map) => {
    if (!mapIds.has(map.id)) {
      mapIds.add(map.id);
      return map;
    }
    /* A duplicate ID would collapse two keyed editor tabs into one. Repair it
       once at the import boundary; the generated replacement is persisted,
       so subsequent normalization passes remain stable. */
    const id = createAdventureMap().id;
    mapIds.add(id);
    return { ...map, id };
  });

  const normalized = {
    ...value,
    /* Read back from the raw value, never defaulted blind — a set authored
       before `kind` existed opens as an adventure, which is what it was. */
    kind,
    singleHero: kind === 'heroes' && bool(raw['singleHero'], false),
    /* v77. Both maps are derived/validated strings rather than trusted JSON:
       malformed bookkeeping must never make an otherwise valid set unloadable. */
    meta: {
      ...rawMeta,
      author: str(rawMeta['author']),
      description: str(rawMeta['description']),
      createdAt: str(rawMeta['createdAt'], new Date().toISOString()),
      updatedAt: str(rawMeta['updatedAt'], new Date().toISOString()),
      publication: {
        current: stringRecord(rawPublication['current']),
        published: stringRecord(rawPublication['published'])
      }
    },
    style: repairStyleOverride(asRecord(raw['style'])),
    characters,
    decks: repairedDecks,
    cards: repairedCards,
    threat: threatTrack(raw['threat']),
    maps: storedMaps.length > 0 ? storedMaps : [createAdventureMap()],
    figures: (Array.isArray(raw['figures']) ? raw['figures'] : []).map(figure),
    rulebooks: (Array.isArray(raw['rulebooks']) ? raw['rulebooks'] : [])
      .map(asRecord)
      .filter((book) => typeof book['id'] === 'string' && isRulebookSource(book['source']))
      .map((book) => ({
        id: book['id'] as never,
        name: str(book['name'], 'Rulebook'),
        source: book['source'] as string,
        size: Math.max(0, num(book['size'], 0))
      })),
    box: (() => {
      const saved = asRecord(raw['box']);
      const skin = asRecord(saved['skin']);
      const source = skin['source'];
      return {
        ...createPresentationBox(),
        enabled: bool(saved['enabled'], false),
        skin: typeof source === 'string' && /^data:image\/(png|jpeg);base64,/i.test(source)
          ? { source, label: str(skin['label'], 'Box skin') }
          : null
      };
    })(),
    customSymbols: (Array.isArray(raw['customSymbols']) ? raw['customSymbols'] : []).map(
      customSymbol
    ),
    boxArt: artwork(raw['boxArt']),
    initiativeBack: artwork(raw['initiativeBack']),
    useInitiativeBack: bool(raw['useInitiativeBack'], false),
    origin: origin(raw['origin'])
  } as unknown as AdventureSet & { map?: unknown };

  /* v66 replaces the singleton rather than mirroring it. Leaving the legacy
     property on a normalized object would write two competing sources back
     to IndexedDB and make a hand-edited file's winner depend on its schema
     number. The array is the only persisted source after this boundary. */
  delete normalized.map;
  // Leave legacy sets implicit so their existing board choices and fork hashes survive.
  if (typeof raw['mapsEnabled'] !== 'boolean') delete normalized.mapsEnabled;
  return normalized;
}
