/**
 * The adventure map: spaces, and the paths between them.
 *
 * ## The one coordinate that matters
 *
 * Everything positional is a fraction of the map's **width**, including `y`.
 * Not of its own axis — of the width, both times. That is what keeps a space
 * circular: store `y` as a fraction of height and a 7.5%-wide space becomes an
 * ellipse the moment the map is not square, and every path meets it at the
 * wrong point.
 *
 * So `x` runs 0..1 and `y` runs 0..(1 / aspect). The board is one unit wide by
 * construction, which is also exactly what `cqw` gives the renderer for free.
 *
 * ## Where the numbers came from
 *
 * Measured off a printed Adventures map (Martian Invader, McMinnville OR) by
 * Hough-detecting its spaces and then profiling each one radially — 42 spaces,
 * radius standard deviation 1.6px on a 124px diameter, so the printed spaces
 * really are one size:
 *
 *   aspect              1.447        (13:9 is 1.444)
 *   space diameter      7.57% of the map's width
 *   the map is          13.2 x 9.1 space-diameters
 *   space outline       2.9% of a space's diameter
 *
 * The 13.2 and 9.1 are almost certainly a designed 13 x 9 — the sample is a
 * photograph of a printed mat and carries a worn edge outside the play area,
 * which is enough to explain the 1.6%. `DEFAULT_SPACE_DIAMETER` therefore takes
 * the *measured* fraction rather than 1/13: it is what was actually read off
 * the board, and a map that disagrees with the artwork behind it is worse than
 * one that disagrees with a round number.
 */
import type { Fill } from '$lib/cards/style';
import { solid } from '$lib/cards/style';
import type { CustomSymbolId } from '$lib/symbols/types';
import type { Artwork } from '$lib/core/artwork';
import { createArtwork } from '$lib/core/artwork';
import type { Id } from '$lib/core/id';
import { createId } from '$lib/core/id';
/* Straight from the geometry module rather than via `renderer/index`, so the
   model does not pull the card faces in behind it — same as `threat/types.ts`. */
import { THREAT_TRACK } from '$lib/renderer/geometry';

export type MapSpaceId = Id<'MapSpace'>;
export type MapPathId = Id<'MapPath'>;
export type MapEnvironmentPieceId = Id<'MapEnvironmentPiece'>;
export type AdventureMapId = Id<'AdventureMap'>;

/** Which side of the rim a start marker sits on. */
export type MapStartSide = 'top' | 'right' | 'bottom' | 'left';

/** Fixed corners available to the printed map identity plate. */
export const MAP_LABEL_CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;
export type MapLabelCorner = (typeof MAP_LABEL_CORNERS)[number];

/** The board shapes that have fixed export dimensions. `custom` is not one. */
export const MAP_PRESETS = ['small', 'medium', 'large'] as const;
export type MapPreset = (typeof MAP_PRESETS)[number];

/**
 * `custom` takes its shape from the attached artwork instead of from a preset
 * — see `MAP_SIZES` below and `AdventureMap.aspect`.
 */
export type MapSize = MapPreset | 'custom';

export const MAP_SIZES_ALL = [...MAP_PRESETS, 'custom'] as const;

/**
 * A board's shape, as one of three named presets — plus `custom`, which is
 * deliberately absent from this table because it has no fixed shape.
 *
 * The presets exist because there is no ruler to hold an arbitrary pixel count
 * to the way `DEFAULT_SPACE_DIAMETER` below is held to the printed sample, so a
 * fixed set of known shapes is what a "size" control can honestly mean. What
 * they cannot do is match a picture: an author who has drawn or commissioned a
 * board arrives with an aspect of their own, and forcing it into 1337 × 866
 * either letterboxes it or stretches it. `custom` is the answer to that — the
 * board takes the artwork's own aspect and the export follows.
 *
 * `width`/`height` are the **exported PNG's own pixel dimensions**, not a
 * physical size — the board's physical printed width is `MAP_WIDTH_MM`,
 * the same for every size so the map still lines up with the threat
 * track sitting above it (see there). Picking a size changes the board's
 * *shape* (its aspect ratio, so `mapHeightMm` prints a different height off
 * the same fixed width) and how many pixels that shape rasterises to; it
 * does not change how wide the board prints.
 */
export const MAP_SIZES: Readonly<Record<MapPreset, { width: number; height: number }>> = {
  small: { width: 1337, height: 742 },
  medium: { width: 1337, height: 866 },
  large: { width: 1637, height: 1131 }
} as const;

/**
 * Width ÷ height of the `large` preset, 1.4475 — close to but not the same
 * as the 1.447 measured off the printed sample this file's own header
 * describes (13:9, 1.444, is the "designed" reading of that measurement).
 * `large` is a fixed export-pixel choice rather than a re-derivation of
 * that measurement, so the two are allowed to differ by this little; every
 * map's own default follows `large` by construction (see
 * `createAdventureMap`), so there is only one fallback to reason about.
 */
export const DEFAULT_MAP_ASPECT = MAP_SIZES.large.width / MAP_SIZES.large.height;

/**
 * The board's printed width, in millimetres.
 *
 * Taken from the threat track rather than chosen, because on the printed game
 * they are not two components — the track sits along the top of the map and the
 * two are one board. So the map's width is not free: it is the track's, and a
 * map that picked its own would print as a step.
 *
 * Derived rather than copied so the two cannot drift. Nothing renders the
 * combined board yet; this is here now so that adding it later is an addition
 * rather than a migration.
 */
export const MAP_WIDTH_MM = THREAT_TRACK.mm.width;

/** Printed height of the map alone, from its aspect. */
export function mapHeightMm(map: AdventureMap): number {
  return MAP_WIDTH_MM / (map.aspect || DEFAULT_MAP_ASPECT);
}

/** Printed height of map and threat track stacked — the whole playing surface. */
export function boardHeightMm(map: AdventureMap): number {
  return mapHeightMm(map) + THREAT_TRACK.mm.height;
}

/**
 * The exported PNG's own pixel dimensions, for this map's chosen `size`.
 *
 * A preset reads its own row of `MAP_SIZES`. `custom` has no row — it is
 * whatever shape the artwork is — so its height is solved from `aspect` against
 * the widest preset's width: a custom board is the one an author has supplied a
 * picture for, so it is the last one that should be rasterised small.
 *
 * The height is rounded because it is a pixel count. `renderMapImage` derives
 * its own height from `aspect` rather than reading this, so a rounded pixel here
 * and an exact ratio there cannot drift into each other — this number is for
 * telling an author what they will get.
 */
export function mapPrintSize(map: AdventureMap): { width: number; height: number } {
  if (map.size === 'custom') {
    const width = MAP_SIZES.large.width;
    return { width, height: Math.round(width / (map.aspect || DEFAULT_MAP_ASPECT)) };
  }
  const preset = MAP_SIZES[map.size];
  return { width: preset.width, height: preset.height };
}

/** The exported PNG's own pixel width, for this map's chosen `size`. */
export function mapPrintWidth(map: AdventureMap): number {
  return mapPrintSize(map).width;
}

/** Space diameter as a fraction of the map's width. Measured: 0.0757. */
export const DEFAULT_SPACE_DIAMETER = 0.0757;

/**
 * Centre distance beyond which the 68mm T-Rex base cannot bridge two spaces.
 * Deliberately independent of path curvature: occupancy is decided by where
 * the two spaces sit, not by the route artwork drawn between them.
 */
export const LARGE_FIGHTER_CENTRE_THRESHOLD_MM = 87.5;

/** Space outline weight, as a fraction of a space's diameter. Measured: 0.029. */
export const DEFAULT_SPACE_STROKE = 0.029;

/**
 * Path weight, as a fraction of a space's diameter.
 *
 * Heavier than the outline on the printed board, because a path has to read as
 * a route at a glance from across a table while an outline only has to contain
 * a colour.
 */
export const DEFAULT_PATH_WIDTH = 0.055;

/** Portion of a secret-passage tail occupied by its visible fade. */
export const DEFAULT_SECRET_PASSAGE_FADE = 0.45;
/** Median of the grey-lilac stroke in the supplied secret-passage crop. */
export const DEFAULT_SECRET_PASSAGE_COLOR = '#c6ccee';

/**
 * One visual endpoint of a secret passage, owned by a space rather than a
 * connection. Official boards use matching medallions to communicate the
 * gameplay link even when the spaces are nowhere near each other, so forcing
 * the two marks to share path geometry removes exactly the placement freedom
 * the printed treatment relies on.
 */
export interface MapSecretPassage {
  /** Degrees clockwise from three o'clock; locates the medallion on the rim. */
  angle: number;
  /** -1..1. Bends the fading tail left or right after it leaves the space. */
  curve: number;
  /** 0..1 of the available tail length; smaller disappears sooner. */
  fade: number;
  /** Per-marker tint, visible as an exact hex value in the editor. */
  color: string;
  /** Uploaded Symbols-tab glyph, or `null` for the supplied keyhole mark. */
  symbolId: CustomSymbolId | null;
}

export function createMapSecretPassage(): MapSecretPassage {
  return {
    angle: -90,
    curve: 0,
    fade: DEFAULT_SECRET_PASSAGE_FADE,
    color: DEFAULT_SECRET_PASSAGE_COLOR,
    symbolId: null
  };
}

/**
 * A space on the map.
 *
 * `zones` is a list rather than a single fill, and that is the printed board's
 * doing: a space that sits on the border of two areas is drawn as a circle cut
 * into wedges, one per area. Two, three and four-way splits all appear on the
 * sample. One entry is the ordinary case and draws a plain disc, so the list
 * costs nothing until it is needed.
 */
export interface MapSpace {
  readonly id: MapSpaceId;
  /** Fraction of the map's width. */
  x: number;
  /** Also a fraction of the map's **width** — see the note at the top. */
  y: number;
  /** One fill per wedge, clockwise from twelve o'clock. Never empty. */
  zones: Fill[];
  /** Outline colour, or `null` to take the board's. */
  stroke: string | null;
  /**
   * A number or letter printed inside the space. Empty for most of them.
   */
  label: string;
  /**
   * Which player starts here, 1–5, or `null` for an ordinary space.
   *
   * Drawn as a small diamond sitting *on* the rim rather than inside the
   * circle, which is where the printed board puts it — inside would compete
   * with the space's own colour and with `label`, and the whole point of the
   * marker is that it reads from across the table without obscuring the space.
   */
  start: number | null;
  /**
   * Which side of the rim the marker sits on. Only meaningful while `start`
   * is set. A start space can fall on any edge of the board, so this is
   * per-space rather than a single map-wide direction.
   */
  startSide: MapStartSide;
  /**
   * Degrees clockwise, applied to `zones`' own wedges before they are drawn
   * — see `MapBoard.svelte`'s `wedge()`. `label`/`start`'s own diamond are
   * unaffected: a rotated space still reads its number upright and still
   * starts its marker from the side it was told to, only the coloured split
   * itself turns. Meaningless (and hidden in the editor) while `zones` is a
   * single plain fill, since a circle has no seam to turn.
   */
  rotation: number;
  /** Independent visual portal endpoint, or `null` for an ordinary space. */
  secretPassage: MapSecretPassage | null;
  /** Author's note. Never printed. */
  notes: string;
}

/**
 * A pattern laid over every wedge painted a given colour, board-wide.
 *
 * **"Zone" here means something different from `MapSpace.zones`.** A
 * space's own `zones` is that one space's wedges — up to four fills meeting
 * at its centre. This is the opposite grouping: every wedge *anywhere on
 * the board*, on any space, that happens to share one colour — "all the
 * green spaces" — because that is what the printed board's own terrain
 * regions actually are, and what an author reaches for when they say
 * "recolour the water zone." A split space's individual wedges therefore
 * belong to whichever colour zone each one's own fill matches, same as an
 * unsplit space's single wedge does — nothing here needs to know which
 * spaces are split; it only ever matches by colour.
 *
 * Keyed by `color` rather than holding a list of space/wedge references,
 * for the same reason `usedColors`' own "repick one to change it
 * everywhere" swatch in `MapEditor.svelte` already works this way: the
 * zone *is* the colour, not a set of members that could drift out of sync
 * with it. Sparse — a colour with no entry here has no pattern, same as
 * every other "absent means default" surface in this app. `recolor()`
 * carries a zone's entry over to the new colour when an author repicks it
 * from the "Colours used" swatch, or the pattern would silently orphan
 * itself under a colour nothing on the board uses any more.
 */
export interface MapZoneStyle {
  /** Matched case-insensitively against a wedge's own `Fill.color`. */
  color: string;
  /** Built-in pattern file stem (`renderer/assets.ts`'s `PATTERN_NAMES`), or
      `null` for no pattern *or* for a custom one — see `customSource`. */
  patternName: string | null;
  /** Tint applied to `patternName`'s shape. Ignored once `customSource` is
      set — an author's own picture keeps its own colours, the same
      convention `cards/style.ts`'s `CustomPatternStyle` already follows. */
  patternColor: string;
  /**
   * An author-uploaded tile, as a data URL, or `null` while `patternName`
   * (or nothing) is active. Unlike a card's own `CustomPatternStyle`, this
   * *tiles* rather than sitting once — a zone is scattered across however
   * many wedges share its colour, not one card's one body panel, so "one
   * picture, centred" has nothing sensible to centre against. Tiling is
   * also why this needs no position/rotation fields the card version has:
   * a repeating tile has no single placement to speak of.
   */
  customSource: string | null;
  /** Original file name, so a missing `customSource` stays identifiable. */
  customLabel: string;
  /** 0..1. Shared by whichever of `patternName`/`customSource` is active. */
  opacity: number;
  /** Tile size multiplier. 1 = the pattern's/picture's own natural size. */
  scale: number;
}

/** A zone with no pattern — the state a colour starts in before an author
    gives it one. */
export function createMapZoneStyle(color: string): MapZoneStyle {
  return {
    color,
    patternName: null,
    patternColor: '#ffffff',
    customSource: null,
    customLabel: '',
    opacity: 0.12,
    scale: 1
  };
}

/**
 * A route between two spaces.
 *
 * Ordinary paths are undirected: the printed board draws one line and a figure
 * moves along it either way. Stored as one pair, so the editor has to guard
 * against adding the same link twice — see `pathExists`.
 *
 * `from` → `to` becomes meaningful while either printed option below is on:
 * it is where the orange arrow points, and where either form of attack +1
 * applies. Keeping that direction on the existing endpoints rather than
 * duplicating it inside each option means reversing both together is one
 * endpoint swap, while a plain path still carries no direction authors have
 * to reason about.
 */
export interface MapPath {
  readonly id: MapPathId;
  from: MapSpaceId;
  to: MapSpaceId;
  /**
   * How far the path bows away from a straight line, as a fraction of the
   * distance between its two spaces — `0` is straight, positive bows one way
   * (clockwise from `from` to `to`) and negative the other. A fraction of the
   * distance rather than a fixed amount so two spaces close together and two
   * far apart both get the same *shape* of arc from the same value, and a
   * space dragged closer or further away does not silently flatten or
   * exaggerate a curve nobody touched.
  */
  curve: number;
  /** Replace the ordinary black route with the printed orange arrow route. */
  oneWay: boolean;
  /** Add attack +1: black pointed tag normally, orange lozenge on `oneWay`. */
  modifier: boolean;
  /** Mark this connection with the printed large-fighter restriction pin. */
  largeFighter: boolean;
}

export type MapNoteId = Id<'MapNote'>;

/**
 * Free copy placed by hand on the board — a region name, a rules reminder.
 *
 * Deliberately the same shape as `ThreatNote`, down to the field names: the
 * two are the same idea on two boards, and an author who has learnt one has
 * learnt the other. Positions follow the map's own convention — fractions of
 * the **width**, both axes — rather than the threat board's 0..1 of each side,
 * because a note has to stay put relative to the spaces around it.
 */
export interface MapNote {
  readonly id: MapNoteId;
  text: string;
  /** Fraction of the map's width. */
  x: number;
  /** Also a fraction of the map's **width** — see the note at the top. */
  y: number;
  /** Type size, as a percentage of the map's width. */
  size: number;
  /** Turn, in degrees clockwise. 0 is level. */
  rotation: number;
  color: string;
}

export function createMapNote(text = ''): MapNote {
  return {
    id: createId<MapNoteId>('mapnote'),
    text,
    x: 0.4,
    y: 0.1,
    size: 2.2,
    rotation: 0,
    color: '#f5f2ec'
  };
}

/**
 * A transparent scene element painted above every space. Array order is its
 * z-order: the first piece is furthest back and the last is furthest forward.
 * Keeping the original aspect avoids decoding a potentially large data URL on
 * every render merely to decide its height.
 */
export interface MapEnvironmentPiece {
  readonly id: MapEnvironmentPieceId;
  /** Embedded data URL. Environment pieces travel with the set document. */
  source: string;
  /** Original file name, also editable as the layer's human-readable name. */
  label: string;
  /** Centre, in the map's width-based coordinate system. */
  x: number;
  y: number;
  /** Displayed width as a fraction of the map width. */
  width: number;
  /** Natural source width ÷ height. Always positive. */
  aspect: number;
  rotation: number;
  opacity: number;
}

export function createMapEnvironmentPiece(
  source: string,
  label: string,
  aspect = 1,
  x = 0.5,
  y = 0.3
): MapEnvironmentPiece {
  return {
    id: createId<MapEnvironmentPieceId>('mapenv'),
    source,
    label,
    x,
    y,
    width: 0.18,
    aspect: aspect > 0 ? aspect : 1,
    rotation: 0,
    opacity: 1
  };
}

export interface AdventureMap {
  readonly id: AdventureMapId;
  /** Include this board in publishing and exports when the set's maps are on. */
  enabled: boolean;
  name: string;
  /** Whether spaces, paths and their attached gameplay markers are printed. */
  showSpacesAndPaths: boolean;
  /** Whether the printed map identity plate is visible. */
  showLabel: boolean;
  /** Corner occupied by the printed title and author plate. */
  labelCorner: MapLabelCorner;
  /**
   * Which of `MAP_SIZES` this board is exported at, or `custom`. Setting it
   * also sets `aspect` to match — see `size`'s own picker in
   * `MapEditor.svelte` — but the two are stored separately rather than
   * `aspect` being derived at read time, so a document written before `size`
   * existed keeps the exact `aspect` it always had (see `sets/normalize.ts`)
   * instead of being snapped to whichever preset happens to read closest.
   *
   * That separation is what makes `custom` possible at all: on `custom` there
   * is no preset to derive from, and `aspect` is simply the attached artwork's
   * own — measured once when the picture is imported or when `custom` is
   * chosen, never at render time.
   */
  size: MapSize;
  /**
   * Width ÷ height.
   *
   * On a preset this is the preset's ratio and the artwork behind it should
   * match, or it letterboxes. On `custom` the relationship is the other way
   * round: this *follows* the artwork, so it cannot letterbox.
   */
  aspect: number;
  /** The painted board. Everything else is drawn over it. */
  artwork: Artwork;
  /** Shown where the artwork does not reach, and behind a map with none. */
  background: Fill;
  /** Diameter as a fraction of the map's width — one size for every space. */
  spaceDiameter: number;
  /** Automatically mark paths whose centres exceed the large-fighter reach. */
  autoLargeFighter: boolean;
  /**
   * Opacity every space's own fill is drawn at, `0`..`1` — one control for
   * the whole board rather than a slider per space. A space's colour is what
   * marks its terrain, not a picture to fade in and out on its own; letting
   * the artwork show through underneath is a board-wide look, the same way
   * `spaceDiameter` is one size for every space rather than a per-space
   * setting. Does not touch the outline, the label or a start marker, which
   * all stay fully opaque so the board reads clearly at any setting.
   */
  spaceOpacity: number;
  spaceStroke: string;
  /**
   * Not part of `palette`/the "colours used" swatch, on purpose: that
   * swatch used to include this by simply reading it off the board like
   * every space's own fill, and the very first time it happened to land on
   * the same default as `spaceStroke`, repicking "the space outline"
   * silently recoloured every path too — the two had been folded into one
   * swatch entry because they shared a value, not because an author asked
   * to change them together. Its own picker sits beside "Behind the
   * artwork" instead, so recolouring paths is always a deliberate,
   * separate choice.
   */
  pathColor: string;
  /** Fill of the printed one-way arrow path; its outline remains `pathColor`. */
  oneWayColor: string;
  /** Colour of the numeral printed on a start marker's diamond. */
  startInk: string;
  /**
   * Colours an author has explicitly added to the "Colour this space"
   * swatch, over and above whatever `usedColors` (in `MapEditor.svelte`)
   * already finds by reading the board — the "+" swatch appends here. Kept
   * even once nothing on the board uses them any more: adding one is a
   * deliberate choice to keep it on hand, not a record of the board's
   * current state the way `usedColors` is, so nothing here prunes it back.
   */
  palette: string[];
  spaces: MapSpace[];
  paths: MapPath[];
  /** Free copy, placed by hand anywhere on the board. */
  notes: MapNote[];
  /** Transparent scene layers painted above spaces, back-to-front. */
  environment: MapEnvironmentPiece[];
  /** One entry per colour an author has given a pattern to — see
      `MapZoneStyle`'s own doc comment for why this is keyed by colour
      rather than holding a list of member spaces. */
  zoneStyles: MapZoneStyle[];
}

export function createMapSpace(x: number, y: number, fill?: Fill): MapSpace {
  return {
    id: createId<MapSpaceId>('space'),
    x,
    y,
    zones: [fill ?? solid('#cfd3d6')],
    stroke: null,
    label: '',
    start: null,
    startSide: 'top',
    rotation: 0,
    secretPassage: null,
    notes: ''
  };
}

export function createMapPath(from: MapSpaceId, to: MapSpaceId): MapPath {
  return {
    id: createId<MapPathId>('path'),
    from,
    to,
    curve: 0,
    oneWay: false,
    modifier: false,
    largeFighter: false
  };
}

export function createAdventureMap(enabled = false, name = ''): AdventureMap {
  return {
    id: createId<AdventureMapId>('map'),
    enabled,
    name,
    showSpacesAndPaths: true,
    showLabel: true,
    labelCorner: 'bottom-left',
    size: 'large',
    aspect: DEFAULT_MAP_ASPECT,
    artwork: createArtwork(),
    background: solid('#2c2a26'),
    spaceDiameter: DEFAULT_SPACE_DIAMETER,
    autoLargeFighter: false,
    spaceOpacity: 1,
    spaceStroke: '#101010',
    /* Matches the fixed black pixels in the refined one-way PNG pieces. */
    pathColor: '#1b1b18',
    /* Median/mode of the orange pixels in all three Marmoreal arrow crops. */
    oneWayColor: '#fa5c13',
    startInk: '#f5f2ec',
    palette: [],
    spaces: [],
    paths: [],
    notes: [],
    environment: [],
    zoneStyles: []
  };
}

/** Height of the board in the same unit `x` and `y` use — fractions of width. */
export function mapHeight(map: AdventureMap): number {
  return 1 / (map.aspect || DEFAULT_MAP_ASPECT);
}

export function findSpace(map: AdventureMap, id: MapSpaceId | null): MapSpace | null {
  if (id === null) return null;
  return map.spaces.find((space) => space.id === id) ?? null;
}

/** Undirected, so a link is a duplicate whichever end it was drawn from. */
export function pathExists(map: AdventureMap, from: MapSpaceId, to: MapSpaceId): boolean {
  return map.paths.some(
    (path) =>
      (path.from === from && path.to === to) || (path.from === to && path.to === from)
  );
}

/** The path between two spaces, from either end — undirected, like `pathExists`. */
export function findPath(map: AdventureMap, from: MapSpaceId, to: MapSpaceId): MapPath | null {
  return (
    map.paths.find(
      (path) =>
        (path.from === from && path.to === to) || (path.from === to && path.to === from)
    ) ?? null
  );
}

/** Physical centre distance, with both axes stored in map-width units. */
export function pathCentreDistanceMm(map: AdventureMap, path: MapPath): number | null {
  const from = findSpace(map, path.from);
  const to = findSpace(map, path.to);
  if (!from || !to) return null;
  return Math.hypot(to.x - from.x, to.y - from.y) * MAP_WIDTH_MM;
}

/** Whether the map-wide rule, rather than a manual choice, marks this path. */
export function isAutoLargeFighterPath(map: AdventureMap, path: MapPath): boolean {
  if (!map.autoLargeFighter) return false;
  const distance = pathCentreDistanceMm(map, path);
  return distance !== null && distance > LARGE_FIGHTER_CENTRE_THRESHOLD_MM;
}

/** The printed result: an author's explicit pin plus any automatic long path. */
export function showsLargeFighterMarker(map: AdventureMap, path: MapPath): boolean {
  return path.largeFighter || isAutoLargeFighterPath(map, path);
}

/** Every space a given one connects to. Drives the editor's selection readout. */
export function neighbours(map: AdventureMap, id: MapSpaceId): MapSpaceId[] {
  const found: MapSpaceId[] = [];
  for (const path of map.paths) {
    if (path.from === id) found.push(path.to);
    else if (path.to === id) found.push(path.from);
  }
  return found;
}

/**
 * Spaces nothing connects to.
 *
 * A map is a graph before it is a picture, and an unreachable space is the one
 * error that looks completely fine — it draws exactly like every other space.
 * Surfacing it is cheaper than playtesting it.
 */
export function orphanSpaces(map: AdventureMap): MapSpace[] {
  const linked = new Set<MapSpaceId>();
  for (const path of map.paths) {
    linked.add(path.from);
    linked.add(path.to);
  }
  return map.spaces.filter((space) => !linked.has(space.id));
}

/**
 * A colour zone's own style, or `null` if that colour has never had a
 * pattern set. Case-insensitive, matching `MapEditor.svelte`'s `recolor()`
 * — a colour picked once and one typed by hand can differ only in letter
 * case and still be the same colour to look at.
 */
export function zoneStyleFor(map: AdventureMap, color: string): MapZoneStyle | null {
  const key = color.toLowerCase();
  return map.zoneStyles.find((zone) => zone.color.toLowerCase() === key) ?? null;
}

/**
 * Every distinct wedge colour on the board — "zone" in the sense
 * `MapZoneStyle` means it, not `MapSpace.zones` — with how many wedges
 * (across every space, split or not) use each one.
 *
 * First-seen order, same convention `MapEditor.svelte`'s own `usedColors`
 * follows, so a zone's position in the list does not reshuffle as an author
 * works. Deliberately independent of `zoneStyles`: a colour with no pattern
 * yet is still a zone an author can select and give one to, and a
 * `zoneStyles` entry whose colour nothing on the board uses any more
 * (an author repainted every space that had it) is deliberately *not*
 * listed here — a stale pattern nobody can see stays out of the way rather
 * than cluttering a list of zones that still exist, the same restraint
 * `AdventureMap.palette` explicitly does *not* take with plain colours.
 */
export function spaceZoneColors(map: AdventureMap): { color: string; count: number }[] {
  const order: string[] = [];
  const counts = new Map<string, number>();
  for (const space of map.spaces) {
    for (const zone of space.zones) {
      const key = zone.color.toLowerCase();
      if (!counts.has(key)) {
        order.push(zone.color);
        counts.set(key, 0);
      }
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return order.map((color) => ({ color, count: counts.get(color.toLowerCase()) ?? 0 }));
}
