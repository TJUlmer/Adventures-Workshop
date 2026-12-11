/**
 * Static card chrome, served from `public/assets` as stable URLs.
 *
 * Every border file carries a real alpha channel, so it is used as a CSS mask
 * over a colour or gradient rather than as a flat image. That is what makes the
 * frame, banner and boost ring recolourable without redrawing the artwork.
 */

const TEMPLATES = '/assets/templates';
const SYMBOLS = '/assets/symbols';
export const PATTERNS_DIR = '/assets/patterns';

export const MAP_ASSETS = {
  label: '/assets/templates/map_label.png',
  largeFighterPin: '/assets/map/t-rex-pin.svg',
  oneWayArrowhead: '/assets/map/path-arrowhead.png',
  oneWayArrowModifier: '/assets/map/path-arrow-modifier.png',
  oneWayArrowModifierText: '/assets/map/path-arrow-modifier-text.png',
  secretPassageKeyhole: '/assets/map/path-passage-keyhole.png',
  secretPassageRing: '/assets/map/path-passage-ring.png'
} as const;

export const TEMPLATE_ASSETS = {
  /** Outer frame: opaque border, transparent card interior. */
  outerBorder: `${TEMPLATES}/outer_border.png`,
  /**
   * Divider line under the art window, with the boost ring. Only the ring is
   * masked out of it — the bar is a plain rectangle the renderer draws, so the
   * divider can sit wherever the body panel's copy has pushed it.
   */
  innerBorder: `${TEMPLATES}/inner_border.png`,
  /** Name ribbon: outline and solid fill. */
  bannerBorder: `${TEMPLATES}/banner_border.png`,
  bannerFill: `${TEMPLATES}/banner_fill.png`,
  /**
   * The hero action card's own frame and combat ribbon.
   *
   * All three are derived — `tools/hero-card-assets.py` splits them out of the
   * supplied `hero_action_card_border.png`, which paints the frame, the
   * ribbon's head and a leftover boost numeral into one picture. Regenerate
   * rather than hand-editing.
   *
   * The frame is a separate file from `outerBorder` rather than a reuse of it
   * because the supplied art really is different: its bottom right corner
   * takes the same radius as the other three, where the villain frame sweeps
   * out to clear the copies count.
   *
   * There is no file for the ribbon's straight run: it is a rectangle, and the
   * renderer draws it as one so the ribbon can be any length. Only the head
   * and the point have shape.
   */
  heroActionBorder: `${TEMPLATES}/hero_action_frame.png`,
  /** The ribbon's head, chevron foot and all: it takes the symbol's colour. */
  heroCombatBanner: `${TEMPLATES}/hero_combat_banner.png`,
  /** The pennant point, and its outline, at the ribbon's foot. */
  heroRibbonPoint: `${TEMPLATES}/hero_ribbon_point.png`,
  heroRibbonPointEdge: `${TEMPLATES}/hero_ribbon_point_edge.png`,
  /** Disc behind the boost value. */
  boostFill: `${TEMPLATES}/boost_fill.png`,
  /** Stock attack lockup and the silhouette for alternate bonus combat banners. */
  bonusAttackBanner: `${TEMPLATES}/bonus_attack_banner.png`,
  /** Inverse 46px inside-frame arcs, with the 6px chrome seam allowance. */
  tuckCornerLeft: `${TEMPLATES}/tuck_corner_left.svg`,
  tuckCornerRight: `${TEMPLATES}/tuck_corner_right.svg`,
  /** Separator between the halves of a split card, with curved shoulders. */
  splitSeparator: `${TEMPLATES}/split_effect_separator.png`,
  /**
   * Three-band initiative frame: `Initiative Card_border.png` with the band
   * bars and the label separators erased, so the renderer can draw those at
   * whichever band positions the card actually has.
   */
  initiativeBorder: `${TEMPLATES}/initiative_frame.png`,
  /** Rules card frame. */
  rulesBorder: `${TEMPLATES}/rules_border.png`,
  /**
   * The badge on an event card's reverse and on the threat board's nameplate.
   *
   * Two alpha layers — the plate, and whatever is knocked out of it — because
   * that is the shape the publisher's lockup had, and this stands in its
   * footprint until a licensed replacement can go back in. The ink layer is
   * deliberately empty: drop artwork into it and the badge fills again with no
   * other change. See `assets/WHERE_TO_PUT_ASSETS.txt`.
   */
  eventLogo: `${TEMPLATES}/event_logo.png`,
  eventLogoInk: `${TEMPLATES}/event_logo_ink.png`,
  /**
   * A hero's character card, in three pieces per layout.
   *
   * `tools/hero-card-assets.py` splits each supplied frame into its **border**
   * — the pink outline and the bars between the bands — and its **badge** —
   * the health badge behind the START HEALTH number — both colours an author
   * would want to choose, so both are masks; and its **ink**: every tab
   * label and the START HEALTH captions, which are already in the colours
   * they print and are nobody's choice, so they stay a picture. The move
   * arrow and the word MOVE used to live in `ink` too, on the same
   * reasoning — but together they read as the move *value*, not as chrome,
   * so `split_move_ink` pulls both out into `heroCharacterMoveInk`, their
   * own mask, coloured with the digit they sit beside. None of the four
   * overlap.
   *
   * Four layouts, because each supplied frame is one flat picture with
   * nothing in it to switch off: a quote panel, a sidekick's two bands, a
   * 1–2-health swarm frame, and a swarm at 3+ health. `multiLowHealth`
   * starts as a duplicate of `multi`, but has its own source frame so that
   * state can be revised without changing the ordinary stack. Its `border`
   * also had the decorative arc (and its small
   * accent mark) that normally frames a badge erased from it, straight out
   * of the supplied file — a token stack stands in at that health instead,
   * and the arc had nothing left to decorate.
   *
   * `multiHealth`'s `border` and `ink` are both derived, not supplied, from
   * `Hero_Character_Card_Template_frame_multisidekick_multihealth.png` —
   * which (unlike every other supplied template here) has no border-pink or
   * badge-blue of its own for `tools/hero-card-assets.py`'s colour-matched
   * split to run on directly. What it shows in the sidekick's attack row is
   * a mix: the arc and all three dividers there turned out to belong to
   * `border`, not `ink`, on every existing layout too — `hero_character_
   * border_multi.png` already carries two, one on each side of the old
   * (unshifted) "START HEALTH"/badge pair, at roughly 1045 and 1200. Both
   * are erased — the whole card shares one continuous top edge at this
   * row's own height, so the first erase stops short of it rather than
   * cutting a notch out of a line every other band's divider also depends
   * on — and the reference's own divider-arc-divider trio is spliced in at
   * the shifted position, at the same alpha it carries, still tinted
   * through `design.border` like the rest of it. That splice stops at 1461,
   * short of where the card's own rounded corner already resumes, opaque
   * and unchanged, in both files alike — going further would mean erasing
   * real corner geometry and never quite putting all of it back, which is
   * exactly what left the corner square the first time this was tried.
   * Only the shifted "START HEALTH" caption itself is genuinely fixed ink,
   * spliced into a copy of `hero_character_ink_multi.png` the same way.
   * Both splices are scoped to the row's own content columns, so `multi`'s
   * own "ATTACK" label and tab dividers, and the reference file's fallback
   * "SIDEKICK" heading (drawn live from the character's own name everywhere
   * else — baking it in here would double-print it), are left out
   * entirely.
   */
  heroCharacterBorder: {
    quote: `${TEMPLATES}/hero_character_border.png`,
    sidekick: `${TEMPLATES}/hero_character_border_sidekick.png`,
    multiLowHealth: `${TEMPLATES}/hero_character_border_multi_lowhealth.png`,
    multiHealth: `${TEMPLATES}/hero_character_border_multihealth.png`
  },
  /**
   * The hero's own (upper) health badge only — never the sidekick's — the
   * whole shield, its own natural taper included.
   */
  heroCharacterBadge: {
    quote: `${TEMPLATES}/hero_character_badge.png`,
    sidekick: `${TEMPLATES}/hero_character_badge_sidekick.png`,
    multiLowHealth: `${TEMPLATES}/hero_character_badge_multi_lowhealth.png`,
    multiHealth: `${TEMPLATES}/hero_character_badge_multi.png`
  },
  /** A small triangle notched into the badge, printed as its own decorative colour. */
  heroCharacterBadgeAccent: {
    quote: `${TEMPLATES}/hero_character_badge_accent.png`,
    sidekick: `${TEMPLATES}/hero_character_badge_accent_sidekick.png`,
    multiLowHealth: `${TEMPLATES}/hero_character_badge_accent_multi_lowhealth.png`,
    multiHealth: `${TEMPLATES}/hero_character_badge_accent_multi.png`
  },
  heroCharacterInk: {
    quote: `${TEMPLATES}/hero_character_ink.png`,
    sidekick: `${TEMPLATES}/hero_character_ink_sidekick.png`,
    multiLowHealth: `${TEMPLATES}/hero_character_ink_multi_lowhealth.png`,
    multiHealth: `${TEMPLATES}/hero_character_ink_multihealth.png`
  },
  /**
   * The move value's own ink — the double-headed arrow *and* the word MOVE
   * — pulled out of `heroCharacterInk` by `tools/hero-card-assets.py`'s
   * `split_move_ink`, so both can take `design.moveInk` alongside the digit
   * they sit beside. Both together, not the arrow alone: recolouring the
   * move value means recolouring what names it too, not just the number.
   *
   * One file for every layout: the row this sits in does not move or change
   * shape between them, confirmed pixel-for-pixel by the split itself.
   */
  heroCharacterMoveInk: `${TEMPLATES}/hero_character_move_ink.png`,
  /**
   * Each band's own printed words — its rotated tab label, and the START
   * HEALTH caption on the two bands that carry an attack row — pulled out of
   * `heroCharacterInk` by `tools/hero-card-assets.py`'s `split_label_ink` so
   * each band can ink them with `CharacterBandStyle.labelInk`, beside the
   * fill they are read against.
   *
   * Keyed by band, not by layout, because that is how the picker is keyed.
   * `hero` and `ability` are one file apiece: both are pixel-identical in all
   * four ink files, asserted by the split rather than assumed. `sidekick` is
   * not — a 3+ health swarm shifts its caption left to clear the reused badge
   * — so it stays a per-layout record, and `quote` is `null` because that
   * layout prints a quote panel where the sidekick's bands would be and has
   * no labels there at all.
   *
   * What stayed behind in the picture is everything that is not a word: the
   * decorative arcs framing a badge, and the sidekick's own health badge,
   * which is fixed ink rather than a mask on every layout that shows it.
   */
  heroCharacterLabelInk: {
    hero: `${TEMPLATES}/hero_character_label_ink_hero.png`,
    ability: `${TEMPLATES}/hero_character_label_ink_ability.png`,
    sidekick: {
      quote: null,
      sidekick: `${TEMPLATES}/hero_character_label_ink_sidekick.png`,
      multiLowHealth: `${TEMPLATES}/hero_character_label_ink_sidekick.png`,
      multiHealth: `${TEMPLATES}/hero_character_label_ink_sidekick_multihealth.png`
    }
  },
  /**
   * The sidekick band's opening and closing quotation marks, drawn as
   * artwork rather than set as type — the printed template's marks are not
   * in any face this project stands in for, so the app used a browser
   * default serif's own glyphs until this was supplied. One file carries
   * both, already spaced to the quote panel's own width.
   */
  characterCardQuotations: `${TEMPLATES}/character_card_quotations.png`,
  /**
   * The printed back of the initiative deck. A finished image rather than a
   * mask: the initiative deck belongs to the adventure, so unlike a figure's
   * deck there is nothing per-set to compose into it.
   *
   * `adventures_initiative.png` is the one this replaced.
   */
  initiativeCardback: `${TEMPLATES}/initiative_variation.png`,
  /** "MOVE 3" badge for the Right Now band. */
  initiativeMove: `${TEMPLATES}/UMA_initiative_Move3.png`
} as const;

export const CARD_SYMBOLS = {
  attack: `${SYMBOLS}/attack.png`,
  defense: `${SYMBOLS}/defense.png`,
  versatile: `${SYMBOLS}/versatile.png`,
  scheme: `${SYMBOLS}/scheme.png`,
  'hybrid-attack': `${SYMBOLS}/schattack.png`,
  'hybrid-defense': `${SYMBOLS}/schefense.png`,
  'hybrid-versatile': `${SYMBOLS}/schersatile.png`
} as const;

/**
 * Everything that may be inserted into a run of card copy.
 *
 * `CARD_SYMBOLS` deliberately remains the combat types: it also drives
 * value controls, hero ribbons and fixed size/colour tables. The bonus combat
 * badges are inline text tokens, so widening that table
 * would leak it into controls where it has no meaning.
 */
export const TEXT_SYMBOLS = {
  ...CARD_SYMBOLS,
  bonus_attack: `${SYMBOLS}/bonus_attack.png`,
  bonus_defense: `${SYMBOLS}/bonus_defense.png`,
  bonus_versatile: `${SYMBOLS}/bonus_versatile.png`
} as const;

/**
 * Symbols offered beside authored text. Hybrid glyphs remain valid tokens for
 * compatibility, but they identify uncommon card types rather than rules-copy
 * vocabulary and would crowd every ability toolbar.
 */
export const INSERTABLE_TEXT_SYMBOL_NAMES = [
  'attack',
  'defense',
  'versatile',
  'scheme',
  'bonus_attack',
  'bonus_defense',
  'bonus_versatile'
] as const;

/**
 * A figure's attack type, for the character card's attack rows.
 *
 * A different set from `CARD_SYMBOLS`: those name a card's combat *symbol*,
 * these name how a figure attacks, and the character card is the only place
 * that prints them.
 *
 * Each file is the **whole lockup** — the word and its icon drawn together,
 * in the colour that identifies the type — so the renderer places one picture
 * and sets no type at all. That is not a shortcut: the words are letterspaced
 * artwork rather than a face this project has, and an earlier pass that set
 * the word itself and lifted the icon out beside it had to guess at both.
 */
export const ATTACK_TYPE_SYMBOLS = {
  melee: `${SYMBOLS}/melee.png`,
  ranged: `${SYMBOLS}/ranged.png`,
  lunge: `${SYMBOLS}/lunge.png`,
  reach: `${SYMBOLS}/reach.png`,
  large: `${SYMBOLS}/large.png`
} as const;

export type AttackTypeName = keyof typeof ATTACK_TYPE_SYMBOLS;

/**
 * Printed width of each lockup, and how far its ink sits inside the file's
 * left edge.
 *
 * The files do not share a scale. `melee`, `ranged` and `reach` were exported
 * at print size — `ranged` measures 720 × 137 against the 718 × 135 the
 * template draws — while `lunge` and `large` came out about 1.86× that. What
 * *is* common to all five is the word: its caps stand 58 in every file at
 * print size, because on the printed card they are one size set once. So the
 * two oversized files are scaled by their own word rather than by a guessed
 * factor, and the ink inset that scaling leaves is carried here so every
 * lockup still starts on the same line.
 */
export const ATTACK_TYPE_SIZES: Readonly<
  Record<AttackTypeName, { width: number; inset: number }>
> = {
  melee: { width: 653, inset: 0 },
  ranged: { width: 720, inset: 0 },
  reach: { width: 738, inset: 0 },
  lunge: { width: 728, inset: 8 },
  large: { width: 684, inset: 23 }
} as const;

export type CardSymbolName = keyof typeof CARD_SYMBOLS;
export type TextSymbolName = keyof typeof TEXT_SYMBOLS;
export type InsertableTextSymbolName = (typeof INSERTABLE_TEXT_SYMBOL_NAMES)[number];

/**
 * Natural pixel size of each symbol file. They are already drawn at printed
 * size for a 1632px-wide card, so the renderer places them 1:1 rather than
 * stretching them to a common box — an attack burst really is wider and
 * taller than a defense shield.
 */
export const CARD_SYMBOL_SIZES: Readonly<Record<CardSymbolName, { width: number; height: number }>> =
  {
    attack: { width: 167, height: 164 },
    defense: { width: 125, height: 145 },
    versatile: { width: 141, height: 143 },
    scheme: { width: 103, height: 242 },
    'hybrid-attack': { width: 149, height: 244 },
    'hybrid-defense': { width: 125, height: 145 },
    'hybrid-versatile': { width: 157, height: 152 }
  } as const;

export const CARD_SYMBOL_LABELS: Readonly<Record<CardSymbolName, string>> = {
  attack: 'Attack',
  defense: 'Defense',
  versatile: 'Versatile',
  scheme: 'Scheme',
  'hybrid-attack': 'Hybrid Attack',
  'hybrid-defense': 'Hybrid Defense',
  'hybrid-versatile': 'Hybrid Versatile'
} as const;

export const TEXT_SYMBOL_LABELS: Readonly<Record<TextSymbolName, string>> = {
  ...CARD_SYMBOL_LABELS,
  bonus_attack: 'Bonus Attack',
  bonus_defense: 'Bonus Defense',
  bonus_versatile: 'Bonus Versatile'
} as const;

/**
 * Fixed colours for a hero card's combat ribbon: white ink on a background of
 * the symbol's own colour, rather than a coloured icon on the card's body fill
 * — the reverse of how a villain or minion card prints attack and defense.
 *
 * Not part of `CardTheme` and not styleable through the cascade, on purpose.
 * These identify *which symbol this is* — attack is always this red, whatever
 * set it appears in — the same way `CARD_SYMBOLS` and `CARD_SYMBOL_SIZES` are
 * fixed rather than themed. Measured against the printed template, where the
 * ribbon head this example card shows is exactly `versatile`'s colour.
 */
export const CARD_SYMBOL_COLORS: Readonly<Record<CardSymbolName, string>> = {
  attack: '#cf2931',
  defense: '#2c76ac',
  versatile: '#6c4e8d',
  scheme: '#fcbd71',
  'hybrid-attack': '#fc6f38',
  'hybrid-defense': '#44ac2c',
  'hybrid-versatile': '#fe6ee4'
} as const;

export function symbolUrl(name: TextSymbolName): string {
  return TEXT_SYMBOLS[name];
}

export function patternUrl(name: string): string {
  return `${PATTERNS_DIR}/${name}.svg`;
}

/**
 * Every pattern in `public/assets/patterns`. The files are single-colour
 * shapes on transparency, so the renderer masks a colour through them and any
 * pattern can take any colour.
 */
export const PATTERN_NAMES = [
  '4-point-stars', 'anchors-away', 'architect', 'autumn', 'aztec', 'bamboo',
  'bank-note', 'bathroom-floor', 'bevel-circle', 'boxes', 'brick-wall', 'bubbles',
  'cage', 'charlie-brown', 'church-on-sunday', 'circles-and-squares', 'circuit-board',
  'connections', 'cork-screw', 'current', 'curtain', 'cutout', 'death-star',
  'diagonal-lines', 'diagonal-stripes', 'dominos', 'endless-clouds', 'eyes',
  'falling-triangles', 'fancy-rectangles', 'flipped-diamonds', 'floating-cogs',
  'floor-tile', 'formal-invitation', 'glamorous', 'graph-paper', 'groovy',
  'happy-intersection', 'heavy-rain', 'hexagons', 'hideout', 'houndstooth',
  'i-like-food', 'intersecting-circles', 'jigsaw', 'jupiter', 'kiwi', 'leaf',
  'line-in-motion', 'lips', 'lisbon', 'melt', 'moroccan', 'morphing-diamonds',
  'overcast', 'overlapping-circles', 'overlapping-diamonds', 'overlapping-hexagons',
  'parkay-floor', 'piano-man', 'pie-factory', 'pixel-dots', 'plus', 'polka-dots',
  'rails', 'rain', 'random-shapes', 'rounded-plus-connected', 'signal', 'skulls',
  'slanted-stars', 'squares', 'squares-in-squares', 'stamp-collection', 'steel-beams',
  'stripes', 'temple', 'texture', 'tic-tac-toe', 'tiny-checkers', 'topography',
  'volcano-lamp', 'wallpaper', 'wiggle', 'x-equals', 'yyy', 'zig-zag'
] as const;

export type PatternName = (typeof PATTERN_NAMES)[number];

/**
 * Height ÷ width of each pattern tile that is not square. Square tiles are the
 * common case and are left out.
 *
 * An SVG asked for a size that is not its own shape letterboxes rather than
 * stretching — `preserveAspectRatio` defaults to `meet` — so tiling one of
 * these into a square box leaves transparent bands where the pattern should
 * have joined up. Sizing the tile from its real proportions is what closes
 * them.
 */
const PATTERN_ASPECTS: Readonly<Record<string, number>> = {
  'architect': 1.99, 'autumn': 0.272727, 'aztec': 2, 'bamboo': 2, 'bank-note': 0.2,
  'brick-wall': 1.04762, 'cage': 0.8125, 'charlie-brown': 0.6, 'cork-screw': 0.8,
  'current': 0.236842, 'curtain': 0.272727, 'death-star': 1.3125, 'dominos': 0.666667,
  'endless-clouds': 0.5, 'eyes': 0.6, 'falling-triangles': 2, 'fancy-rectangles': 0.8,
  'flipped-diamonds': 1.25, 'formal-invitation': 0.18, 'groovy': 1.66667, 'heavy-rain': 2,
  'hexagons': 1.75, 'kiwi': 1.29412, 'leaf': 0.5, 'lips': 0.821429, 'melt': 0.833333,
  'moroccan': 1.1, 'overlapping-diamonds': 1.33333, 'overlapping-hexagons': 0.8,
  'piano-man': 0.657143, 'rails': 0.5, 'rain': 1.33333, 'signal': 0.571429,
  'stamp-collection': 1.38961, 'steel-beams': 1.38095, 'stripes': 0.025,
  'volcano-lamp': 0.666667, 'wallpaper': 0.190476, 'wiggle': 0.5, 'yyy': 1.6, 'zig-zag': 0.3
};

/** Tile height as a multiple of its width. 1 for a square tile. */
export function patternAspect(name: string | null): number {
  return (name && PATTERN_ASPECTS[name]) || 1;
}

// -- Pattern source, for recolouring rather than masking -------------------

/**
 * A pattern file's own drawing, ready to be recoloured — used by
 * `MapBoard.svelte`'s zone patterns, which paint by string-substituting a
 * colour into the pattern's own markup rather than masking a coloured shape
 * through it. See that file's doc comment above `PATH_GLOW_WIDTH_RATIO`/its
 * zone-pattern section for why: CSS `mask-image` on *SVG* content resolves
 * to luminance masking by default in this browser, which renders a
 * black-shape-on-transparent pattern file as invisible outright.
 */
export interface PatternSource {
  viewBox: string;
  /** Every child of the source `<svg>`, `<title>`/`<desc>` stripped — neither
      prints, and `<title>` would otherwise show as a tooltip on every tile
      once pasted in hundreds of times over. */
  inner: string;
}

/** A parsed SVG whose own vector contents can be placed inside another SVG. */
export type SvgSource = PatternSource;

const resolvedSvgSources = new Map<string, SvgSource | null>();
const svgSourceRequests = new Map<string, Promise<SvgSource | null>>();

/** Synchronous read for an SVG source a caller may already have pre-warmed. */
export function getCachedSvgSource(url: string): SvgSource | null | undefined {
  return resolvedSvgSources.get(url);
}

/**
 * Fetch and parse a static SVG once. Keeping its real paths inline in the
 * board avoids an external `<image>` reference inside the photographed SVG,
 * the same export constraint that led zone patterns to use their source.
 */
export function loadSvgSource(url: string): Promise<SvgSource | null> {
  const cached = resolvedSvgSources.get(url);
  if (cached !== undefined) return Promise.resolve(cached);

  let request = svgSourceRequests.get(url);
  if (!request) {
    request = fetch(url)
      .then((response) => (response.ok ? response.text() : null))
      .then((text) => {
        if (!text) return null;
        const match = text.match(/<svg[^>]*viewBox="([^"]+)"[^>]*>([\s\S]*)<\/svg>/);
        const source = match?.[1] && match[2]
          ? {
              viewBox: match[1],
              inner: match[2].replace(/<(?:title|desc)>[\s\S]*?<\/(?:title|desc)>/g, '')
            }
          : null;
        resolvedSvgSources.set(url, source);
        return source;
      })
      .catch(() => {
        resolvedSvgSources.set(url, null);
        return null;
      });
    svgSourceRequests.set(url, request);
  }
  return request;
}

const resolvedRasterSources = new Map<string, string | null>();
const rasterSourceRequests = new Map<string, Promise<string | null>>();

/** Synchronous read for a raster source a caller may already have pre-warmed. */
export function getCachedRasterSource(url: string): string | null | undefined {
  return resolvedRasterSources.get(url);
}

/**
 * Fetch a static raster once and turn it into a data URL before it enters the
 * board SVG. An external `<image href="/assets/…">` can disappear when the
 * board is itself photographed through an SVG image; a data URL is already
 * self-contained and follows the same proven path as uploaded environment art.
 */
export function loadRasterSource(url: string): Promise<string | null> {
  const cached = resolvedRasterSources.get(url);
  if (cached !== undefined) return Promise.resolve(cached);

  let request = rasterSourceRequests.get(url);
  if (!request) {
    request = fetch(url)
      .then((response) => (response.ok ? response.blob() : null))
      .then((blob) => {
        if (!blob) return null;
        return new Promise<string | null>((resolve) => {
          const reader = new FileReader();
          reader.addEventListener('load', () => {
            resolve(typeof reader.result === 'string' ? reader.result : null);
          });
          reader.addEventListener('error', () => resolve(null));
          reader.readAsDataURL(blob);
        });
      })
      .catch(() => null)
      .then((result) => {
        resolvedRasterSources.set(url, result);
        return result;
      });
    rasterSourceRequests.set(url, request);
  }
  return request;
}

const resolvedRecolouredRasterSources = new Map<string, string | null>();
const recolouredRasterSourceRequests = new Map<string, Promise<string | null>>();

interface RgbColour {
  r: number;
  g: number;
  b: number;
}

function parseHexColour(value: string): RgbColour | null {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  const hex = match?.[1];
  if (!hex) return null;
  const expanded =
    hex.length === 3
      ? `${hex.charAt(0)}${hex.charAt(0)}${hex.charAt(1)}${hex.charAt(1)}${hex.charAt(2)}${hex.charAt(2)}`
      : hex;
  return {
    r: Number.parseInt(expanded.slice(0, 2), 16),
    g: Number.parseInt(expanded.slice(2, 4), 16),
    b: Number.parseInt(expanded.slice(4, 6), 16)
  };
}

type RasterRecolourMode = 'tones' | 'dark-only';

function recolouredRasterKey(
  url: string,
  light: string,
  dark: string,
  mode: RasterRecolourMode
): string {
  return `${url}\u0000${light.toLowerCase()}\u0000${dark.toLowerCase()}\u0000${mode}`;
}

/** Synchronous read for a recoloured raster a caller may already have pre-warmed. */
export function getCachedRecolouredRasterSource(
  url: string,
  light: string,
  dark: string = light,
  mode: RasterRecolourMode = 'tones'
): string | null | undefined {
  return resolvedRecolouredRasterSources.get(recolouredRasterKey(url, light, dark, mode));
}

/**
 * Recolour a greyscale alpha asset without turning it into a CSS/SVG mask.
 * Masks on nested SVG content do not survive the map photograph pipeline (see
 * `MapBoard.svelte`'s zone-pattern notes), while a canvas-produced data URL is
 * self-contained. Source white becomes `light`, source black becomes `dark`,
 * and intermediate antialiasing shades interpolate between them. `dark-only`
 * instead turns source luminance into alpha for an upright ink layer — used to
 * separate the keyhole from the ring/tail that rotates beneath it.
 */
export function loadRecolouredRasterSource(
  url: string,
  light: string,
  dark: string = light,
  mode: RasterRecolourMode = 'tones'
): Promise<string | null> {
  const key = recolouredRasterKey(url, light, dark, mode);
  const cached = resolvedRecolouredRasterSources.get(key);
  if (cached !== undefined) return Promise.resolve(cached);

  let request = recolouredRasterSourceRequests.get(key);
  if (!request) {
    const lightRgb = parseHexColour(light);
    const darkRgb = parseHexColour(dark);
    request = loadRasterSource(url)
      .then(
        (source) =>
          new Promise<string | null>((resolve) => {
            if (!source || !lightRgb || !darkRgb || typeof document === 'undefined') {
              resolve(null);
              return;
            }
            const image = new Image();
            image.addEventListener('load', () => {
              try {
                const canvas = document.createElement('canvas');
                canvas.width = image.naturalWidth;
                canvas.height = image.naturalHeight;
                const context = canvas.getContext('2d');
                if (!context || canvas.width === 0 || canvas.height === 0) {
                  resolve(null);
                  return;
                }
                context.drawImage(image, 0, 0);
                const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
                const pixels = imageData.data;
                for (let offset = 0; offset < pixels.length; offset += 4) {
                  const sourceAlpha = pixels[offset + 3] ?? 0;
                  if (sourceAlpha === 0) continue;
                  const tone =
                    ((pixels[offset] ?? 0) +
                      (pixels[offset + 1] ?? 0) +
                      (pixels[offset + 2] ?? 0)) /
                    (3 * 255);
                  if (mode === 'dark-only') {
                    pixels[offset] = darkRgb.r;
                    pixels[offset + 1] = darkRgb.g;
                    pixels[offset + 2] = darkRgb.b;
                    pixels[offset + 3] = Math.round(sourceAlpha * (1 - tone));
                  } else {
                    pixels[offset] = Math.round(darkRgb.r + (lightRgb.r - darkRgb.r) * tone);
                    pixels[offset + 1] = Math.round(
                      darkRgb.g + (lightRgb.g - darkRgb.g) * tone
                    );
                    pixels[offset + 2] = Math.round(
                      darkRgb.b + (lightRgb.b - darkRgb.b) * tone
                    );
                  }
                }
                context.putImageData(imageData, 0, 0);
                resolve(canvas.toDataURL('image/png'));
              } catch {
                resolve(null);
              }
            });
            image.addEventListener('error', () => resolve(null));
            image.src = source;
          })
      )
      .catch(() => null)
      .then((result) => {
        resolvedRecolouredRasterSources.set(key, result);
        return result;
      });
    recolouredRasterSourceRequests.set(key, request);
  }
  return request;
}

/**
 * Resolved sources, keyed by pattern name — filled in as `loadPatternSource`
 * settles, and readable synchronously via `getCachedPatternSource` from then
 * on. Two maps rather than one: this one is the *synchronous* answer
 * (`undefined` for "never asked"), which is what lets a caller that already
 * knows it has warmed the cache (`photographMapBoard`, see its own doc
 * comment) read a pattern's source on a component's very first render — no
 * `$effect`, no waiting for a promise to settle, both of which cost at least
 * one tick a synchronous export cannot always afford to wait through.
 */
const resolvedPatternSources = new Map<string, PatternSource | null>();
const patternSourceRequests = new Map<string, Promise<PatternSource | null>>();

/** The synchronous read. `undefined` means nothing has asked for this name
    yet — call `loadPatternSource` to start (or join) the fetch. */
export function getCachedPatternSource(name: string): PatternSource | null | undefined {
  return resolvedPatternSources.get(name);
}

/**
 * Fetch and parse one pattern file, once per name — later callers join the
 * same in-flight request rather than re-fetching. Resolves `null` (never
 * throws) for a name that does not exist or a file that does not parse, so
 * a caller only ever has to handle "no pattern drawn", never an error path.
 */
export function loadPatternSource(name: string): Promise<PatternSource | null> {
  const cached = resolvedPatternSources.get(name);
  if (cached !== undefined) return Promise.resolve(cached);

  let request = patternSourceRequests.get(name);
  if (!request) {
    request = fetch(patternUrl(name))
      .then((response) => (response.ok ? response.text() : null))
      .then((text) => {
        if (!text) return null;
        const match = text.match(/<svg[^>]*viewBox="([^"]+)"[^>]*>([\s\S]*)<\/svg>/);
        if (!match) return null;
        const [, viewBox, body] = match;
        if (viewBox === undefined || body === undefined) return null;
        const inner = body.replace(/<title>[\s\S]*?<\/title>/, '').replace(/<desc>[\s\S]*?<\/desc>/, '');
        return { viewBox, inner };
      })
      .catch(() => null)
      .then((result) => {
        resolvedPatternSources.set(name, result);
        return result;
      });
    patternSourceRequests.set(name, request);
  }
  return request;
}
