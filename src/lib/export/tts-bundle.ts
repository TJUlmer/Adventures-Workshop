import { cardbackLabel } from '$lib/decks/factory';
/**
 * The Tabletop Simulator export, end to end.
 *
 * `tabletop-simulator.ts` decides what the piles are and writes the object
 * graph; `tts-sheets.ts` draws the images it asks for. This puts the two
 * together and lands the result somewhere TTS can read it, which is the part
 * that decides whether any of it is any use.
 *
 * A TTS save refers to its art by URL and will not read a data URI, so an
 * export is only finished once the images have an address. The author chooses
 * one hosting target, while every renderer and object builder stays shared:
 *
 *   - Online: generated files go to a permanent public host and the downloaded
 *     JSON works for both single-player and multiplayer.
 *   - Local: the existing folder/ZIP flow writes `file://` addresses for one
 *     machine, with a dev server still allowed to land the folder directly.
 */
import { characterLabel } from '$lib/characters/factory';
import { figureLabel, tokenSpecOf } from '$lib/figures/types';
import type { Figure } from '$lib/figures/types';
import {
  HEALTH_DIAL_LUA,
  HEALTH_DIAL_MODEL_PATH,
  HEALTH_DIAL_MODEL_URL,
  HEALTH_DIAL_SAVE_URL,
} from '$lib/figures/health-dial';
import { buildTokenMesh, tokenObj } from '$lib/models/token';
import { readLuaConfig, writeLuaConfig } from '$lib/models/tts';
import { includedMaps } from '$lib/sets/queries';
import type { AdventureSet } from '$lib/sets/types';
import type { Rulebook } from '$lib/sets/rulebooks';
import { photographMapBoard, photographThreatBoard, withCardStage } from './card-stage';
import { BOX_OBJ, defaultBoxTexture } from './tts-box';
import { findExportsFolder, pruneExportsBundle, writeToExportsFolder } from './exports-folder';
import { MAP_WIDTH_MM, mapHeightMm } from '$lib/map/types';
import { shortHash } from '$lib/core/hash';
import { slugify } from './json';
import {
  buildCollectionSave,
  buildTabletopSimulatorSave,
  modelObject,
  placeSavedObjects,
  planTabletopDecks,
  rulebookObject,
  THREAT_CARD_MM
} from './tabletop-simulator';
import type {
  TtsCollectionMember,
  TtsBoxAssets,
  TtsDeckImages,
  TtsMapImage,
  TtsSheet,
  TtsThreatImage
} from './tabletop-simulator';
import { buildTokenArt, resolvedTokenSpec } from './token-model';
import {
  imageCount,
  MAX_SHEET_PIXELS,
  renderDeckSheets,
  renderSharedBack,
  TTS_JPEG_QUALITY
} from './tts-sheets';
import type { ExportResult } from './types';
import { createZip } from './zip';

export interface TtsHostedAsset {
  /** Path under the export's own folder. Forward slashes make the folders. */
  path: string;
  contentType: string;
  bytes: Uint8Array<ArrayBuffer>;
}

export interface TtsUploadProgress {
  done: number;
  total: number;
  uploaded: number;
  reused: number;
}

export interface TtsUploadResult {
  uploaded: number;
  reused: number;
  /** Null while registration waits for a published row that does not exist yet. */
  retention: 'published-current' | 'temporary' | null;
}

/** Supplied by the cloud layer so this exporter stays storage-provider agnostic. */
export interface TtsOnlineAssetHost {
  /** Deterministic before upload, so object URLs can be built during rendering. */
  urlFor(path: string): string;
  /**
   * Resolve only after every referenced file is present at its public URL.
   * `savePath` names which of `assets` is the saved object itself, so a shared
   * copy can be handed to someone who never rendered it.
   */
  upload(
    assets: readonly TtsHostedAsset[],
    onProgress?: (progress: TtsUploadProgress) => void,
    savePath?: string
  ): Promise<TtsUploadResult>;
}

export type TtsHosting =
  | { kind: 'online'; host: TtsOnlineAssetHost }
  | { kind: 'local'; savedObjectsPath: string };

export interface TtsBundleOptions {
  /** Called as images are drawn, so a long export can say where it has got to. */
  onProgress?: (done: number, total: number, label: string) => void;
  hosting: TtsHosting;
  /**
   * Isolate a local evidence run from the author's ordinary bundle. Product
   * exports omit this and keep the set-name-derived folder.
   */
  localBundleName?: string;
}

/**
 * A path exactly as the author typed it, minus one trailing slash or
 * backslash — the form every other piece of text here builds on, so that a
 * path copied from a file manager (which may or may not end in one) reads
 * the same in the instructions whichever way it arrived.
 *
 * `fileUrlFromPath` and `howToImport`'s prose both go through this rather
 * than each stripping the slash their own way, which is what an earlier pass
 * at this got wrong: the *URL* trimmed it and came out correct while the
 * *sentence beside it* concatenated the untrimmed path straight onto `root`,
 * printing a doubled backslash the moment someone's path happened to end in
 * one — invisible in testing with a path that did not, and wrong the first
 * time a real one did.
 */
function trimTrailingSlash(raw: string): string {
  return raw.trim().replace(/[/\\]+$/, '');
}

/**
 * A filesystem path, as the `file://` address Tabletop Simulator actually
 * wants — which turned out not to be a URL at all in the sense either
 * `encodeURI` or Node's own `pathToFileURL` produce, and cost a real, failed
 * import to learn.
 *
 * `FaceURL`/`DiffuseURL`/`MeshURL` are read straight into an OS file call
 * without being decoded first — TTS does not treat `file:///` as the start
 * of a URI whose `%20` means a space and whose `/` means "next folder"
 * regardless of platform; it treats whatever follows as the literal path,
 * backslashes and spaces included. So the correct transformation from a
 * typed path to what TTS wants is closer to *none at all* than to proper URI
 * encoding: this only ever strips the one trailing separator and prepends
 * `file:///` (or `file://` + the path's own leading `/` on a Unix path,
 * which already supplies one of the three).
 *
 * This is also why `urlFor`, below, cannot simply join every path onto this
 * with `/` the way a real URL would be joined — the segments it appends are
 * always `/`-separated internally (`models/health-dial.obj`), and gluing
 * that straight onto a `\`-separated Windows path would read to TTS as one
 * long filename containing a literal slash, not as a folder split. See
 * `exportTabletopSimulator`'s own construction of `urlFor` for the join.
 */
function fileUrlFromPath(raw: string): string {
  const trimmed = trimTrailingSlash(raw);
  const rooted = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return `file://${rooted}`;
}

/**
 * Append a relative path onto a `file:///`-wrapped raw OS path, in whichever
 * separator that path itself already uses.
 *
 * Every relative path this app builds internally (`models/health-dial.obj`,
 * `sheets/…`) is `/`-separated, because that is the one separator that means
 * the same thing in a ZIP entry, on every OS, and in a real URL — it is only
 * once it lands next to a *raw* Windows path, which `fileUrlFromPath` and the
 * dev server's own answer both are, that gluing it on with a bare `/` stops
 * being correct: Tabletop Simulator does not decode this address, so a `/`
 * next to `\`-separated segments reads as one filename containing a literal
 * slash rather than as another folder down. Converting the relative path's
 * own separators to match is what keeps every segment, typed and generated
 * alike, in the one form the whole path is being read as.
 */
function joinFileUrl(base: string, relative: string): string {
  const sep = base.includes('\\') ? '\\' : '/';
  return `${base}${sep}${relative.split('/').join(sep)}`;
}

export interface TtsBundleResult {
  hosting: TtsHosting['kind'];
  /** Absolute folder the files landed in, when the dev server wrote them. */
  directory: string | null;
  /** The archive, when nothing could write to disk. */
  download: ExportResult | null;
  fileCount: number;
  /** Superseded files cleared out of the bundle folder. Zero for a ZIP. */
  removedCount: number;
  /** Things the author will want to know, none of which stopped the export. */
  warnings: string[];
  /** Online files newly written versus already present under the same hash. */
  uploadedCount: number;
  reusedCount: number;
  retention: TtsUploadResult['retention'] | null;
}

const encoder = new TextEncoder();

async function bytesOf(blob: Blob): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Write an asset, named after its own contents.
 *
 * Tabletop Simulator caches textures **by URL**. Re-export a set with new
 * artwork under the same filename and TTS keeps drawing the old bitmap — the
 * save points at the right path, the file on disk is correct, and the table
 * shows a previous version with nothing to say it is stale. Renaming the file
 * when its bytes change is the only thing that cache reliably respects.
 *
 * The name is also a free de-duplicator: an identical image under the same base
 * hashes to the same path, so a shared card back is written once rather than
 * once per pile. Reused rather than suffixed, because a matching name here
 * *means* matching bytes.
 *
 * The cost is that superseded files stay in the bundle folder — the exporter
 * writes, it does not delete. Clearing the folder between exports is the tidy
 * habit; leaving them costs disk and nothing else.
 */
async function writeBytes(
  files: TtsHostedAsset[],
  taken: Set<string>,
  base: string,
  extension: string,
  contentType: string,
  bytes: Uint8Array<ArrayBuffer>
): Promise<string> {
  const hash = await shortHash(bytes);
  const path = `${base}-${hash}.${extension}`;
  if (taken.has(path)) return path;

  /* Deduped by *content*, not by name. The hash is already the last thing in
     every path, so an identical picture written under a different base is
     findable by its tail alone — no second index to keep in step with `taken`.
     Matching on the whole path is what the first version did, which meant the
     dedup only ever fired when two piles happened to share a base as well as
     their bytes. Measured on a two-member box: three byte-identical
     character-card backs written three times over, once per pile — and the
     same fault, unnoticed, in the single-set export whenever two of one
     author's piles shared a back. Safe to return the earlier path because the
     bytes are the same bytes: the URL a card ends up pointing at addresses the
     identical image. */
  const tail = `-${hash}.${extension}`;
  for (const existing of taken) if (existing.endsWith(tail)) return existing;

  taken.add(path);
  files.push({ path, contentType, bytes });
  return path;
}

/** The same, for the blobs the renderers hand back. */
async function writeAsset(
  files: TtsHostedAsset[],
  taken: Set<string>,
  base: string,
  extension: string,
  blob: Blob
): Promise<string> {
  const contentType = blob.type || (extension === 'png' ? 'image/png' : 'application/octet-stream');
  return writeBytes(files, taken, base, extension, contentType, await bytesOf(blob));
}

function imageExtension(blob: Blob): 'jpg' | 'png' {
  return blob.type === 'image/jpeg' ? 'jpg' : 'png';
}

async function rulebookFor(
  book: Rulebook,
  base: string,
  index: number,
  urlFor: (path: string) => string,
  files: TtsHostedAsset[],
  taken: Set<string>
): Promise<object> {
  const response = await fetch(book.source);
  if (!response.ok) throw new Error(`Could not read ${book.name}.`);
  const pdf = new Blob([await response.blob()], { type: 'application/pdf' });
  const path = await writeAsset(files, taken, base, 'pdf', pdf);
  return rulebookObject(book.name, urlFor(path), index);
}

async function writePresentationBox(
  set: AdventureSet,
  urlFor: (path: string) => string,
  files: TtsHostedAsset[],
  taken: Set<string>
): Promise<TtsBoxAssets> {
  const meshPath = await writeBytes(
    files, taken, 'box/presentation-box', 'obj', 'model/obj', encoder.encode(BOX_OBJ)
  );
  const skin = set.box.skin;
  const texture = skin
    ? await (await fetch(skin.source)).blob()
    : await defaultBoxTexture(set);
  const extension = skin?.source.startsWith('data:image/jpeg;') ? 'jpg' : 'png';
  const texturePath = await writeAsset(files, taken, 'box/box-skin', extension, texture);
  return { meshUrl: urlFor(meshPath), textureUrl: urlFor(texturePath) };
}

/** Read the ObjectStates out of a saved-object file, or `null` if it has none. */
async function readObjectStates(url: string): Promise<unknown[] | null> {
  try {
    const raw = (await (await fetch(url)).text()).replace(/^﻿/, '');
    const parsed: unknown = JSON.parse(raw);
    const states =
      typeof parsed === 'object' && parsed !== null
        ? (parsed as Record<string, unknown>)['ObjectStates']
        : null;
    return Array.isArray(states) && states.length > 0 ? states : null;
  } catch {
    return null;
  }
}

/**
 * A saved object can carry dependencies the workshop never received — its JSON
 * names a local texture or mesh, but contains none of that file's bytes. Those
 * references cannot be made multiplayer-ready by uploading the JSON itself, so
 * find them before an online export claims the whole object is portable.
 */
function localAssetReferences(value: unknown): string[] {
  const found = new Set<string>();
  const isLocal = (text: string): boolean =>
    /^(?:file:\/{2,3}|[a-z]:[\\/]|\\\\|PASTE_THE_FOLDER_URL_HERE)/i.test(text.trim());

  const walk = (node: unknown): void => {
    if (typeof node === 'string') {
      if (isLocal(node)) found.add(node);
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (node && typeof node === 'object') {
      for (const item of Object.values(node)) walk(item);
    }
  };

  walk(value);
  return [...found];
}

/**
 * The fixed dial mesh, written once however many health dials a set contains.
 * Its OBJ always carries both atlas faces; art mode changes only the texture.
 */
async function dialMeshUrl(
  _twoSided: boolean,
  urlFor: (path: string) => string,
  files: TtsHostedAsset[],
  taken: Set<string>
): Promise<string> {
  const response = await fetch(HEALTH_DIAL_MODEL_URL);
  if (!response.ok) throw new Error('The built-in health dial mesh could not be read.');
  const bytes = new Uint8Array(await response.arrayBuffer());

  /* TTS caches by URL, so hash even this fixed file. A later mesh correction
     then receives a new address rather than continuing to draw stale geometry. */
  const path = await writeBytes(
    files,
    taken,
    HEALTH_DIAL_MODEL_PATH.replace(/\.obj$/i, ''),
    'obj',
    'model/obj',
    bytes
  );
  return urlFor(path);
}

function componentQuantity(figure: Figure): number {
  return Number.isFinite(figure.quantity) ? Math.max(1, Math.trunc(figure.quantity)) : 1;
}

/**
 * The health dial: the app's own saved object, wearing the author's face.
 *
 * The counter script and material come from the sanitized shipped template;
 * export fills in the bundled fixed OBJ and a complete portrait atlas. What
 * the author brings is the face treatment and range.
 */
async function dialObjects(
  figure: Figure,
  name: string,
  index: number,
  urlFor: (path: string) => string,
  files: TtsHostedAsset[],
  taken: Set<string>,
  warnings: string[]
): Promise<object[]> {
  const states = await readObjectStates(HEALTH_DIAL_SAVE_URL);
  if (!states) {
    warnings.push(`${name}: the health dial template could not be read.`);
    return [];
  }

  const meshUrl = await dialMeshUrl(figure.token.twoSided, urlFor, files, taken);

  /* Always emit an atlas. With no attached art it is a neutral skin, which is
     still a usable counter and never falls back to a stale texture in TTS. */
  const texturePath = await writeAsset(
    files, taken, `models/${slugify(name, 'dial')}`, 'png', await buildTokenArt(figure, 512)
  );
  const diffuseUrl = urlFor(texturePath);

  return placeSavedObjects(states, index, componentQuantity(figure)).map((state) => {
    const dial: Record<string, unknown> = { ...(state as Record<string, unknown>), Nickname: name };

    const mesh = dial['CustomMesh'];
    if (typeof mesh === 'object' && mesh !== null) {
      dial['CustomMesh'] = {
        ...(mesh as Record<string, unknown>),
        MeshURL: meshUrl,
        DiffuseURL: diffuseUrl
      };
    }

    /* The dial's range lives in its script's `CONFIG` table. Read the entries,
       set the two that matter, and write them back in place — the same in-place
       edit `models/tts.ts` does, so nothing else in the Lua is disturbed. */
    const config = readLuaConfig(HEALTH_DIAL_LUA);
    const set = (key: string, value: number): void => {
      const entry = config.find((candidate) => candidate.key === key);
      if (entry) entry.value = value;
    };
    set('MIN_VALUE', 0);
    set('MAX_VALUE', figure.dialRange.max);
    set('VALUE', figure.dialRange.max);
    dial['LuaScript'] = writeLuaConfig(HEALTH_DIAL_LUA, config);

    return dial;
  });
}

/**
 * Everything a figure contributes to the table.
 *
 * In precedence order, because they are answers to the same question and only
 * one can be right: a health dial is the app's own fixed component; a saved
 * object the author attached is a finished TTS component; a generated token is
 * next; an attached mesh last. An STL is skipped with a note — TTS loads OBJ,
 * and silently dropping the model would look like the export had lost it.
 */
async function componentFor(
  figure: Figure,
  ownerName: string | null,
  index: number,
  urlFor: (path: string) => string,
  files: TtsHostedAsset[],
  taken: Set<string>,
  warnings: string[],
  online: boolean
): Promise<object[]> {
  const name = figureLabel(figure, ownerName);

  if (figure.kind === 'dial') {
    return dialObjects(figure, name, index, urlFor, files, taken, warnings);
  }

  const slug = slugify(name, 'component');

  if (figure.ttsSave?.source) {
    try {
      const text = await (await fetch(figure.ttsSave.source)).text();
      const parsed: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
      const states =
        typeof parsed === 'object' && parsed !== null
          ? (parsed as Record<string, unknown>)['ObjectStates']
          : null;

      if (Array.isArray(states) && states.length > 0) {
        const localReferences = online ? localAssetReferences(states) : [];
        if (localReferences.length > 0) {
          warnings.push(
            `${name}: its imported TTS object still contains ${localReferences.length} local ` +
              `${localReferences.length === 1 ? 'asset reference' : 'asset references'}. ` +
              'Those files were not attached to this set, so other players may not see them; ' +
              'open the object in TTS and use Cloud Manager → Upload All.'
          );
        }
        return placeSavedObjects(states, index, componentQuantity(figure));
      }
      warnings.push(`${name}: its Tabletop Simulator file holds no objects.`);
    } catch {
      warnings.push(`${name}: its Tabletop Simulator file could not be read.`);
    }
  }

  /*
   * No `&& figure.reference.source` guard here — `buildTokenArt` already
   * falls back to a flat fill of the token's rim colour when there is no
   * reference image (see `token-model.ts`), so a plain marker with a colour
   * and no picture still gets a properly textured `Custom_Model` rather than
   * silently falling through to the "attached mesh" branch below and being
   * skipped for having neither a model nor an image.
   */
  if (figure.token.enabled) {
    const spec = await resolvedTokenSpec(figure, tokenSpecOf(figure.token));
    const mesh = buildTokenMesh(spec);
    const meshPath = await writeBytes(
      files,
      taken,
      `models/${slug}`,
      'obj',
      'model/obj',
      encoder.encode(tokenObj(mesh, slug))
    );
    const texturePath = await writeAsset(
      files, taken, `models/${slug}`, 'png', await buildTokenArt(figure, 512)
    );

    return placeSavedObjects(
      [
        modelObject(
          {
            nickname: name,
            description: figure.notes,
            meshUrl: urlFor(meshPath),
            diffuseUrl: urlFor(texturePath),
            convex: spec.shape !== 'silhouette'
          },
          0
        )
      ],
      index,
      componentQuantity(figure)
    );
  }

  const model = figure.model;
  if (!model?.source) return [];

  if (!model.name.toLowerCase().endsWith('.obj')) {
    warnings.push(`${name}: ${model.name} is not an OBJ, so Tabletop Simulator cannot load it.`);
    return [];
  }

  const meshPath = await writeAsset(
    files, taken, `models/${slug}`, 'obj', await (await fetch(model.source)).blob()
  );

  let diffuseUrl = '';
  if (figure.reference.source) {
    const texturePath = await writeAsset(
      files, taken, `models/${slug}`, 'png', await (await fetch(figure.reference.source)).blob()
    );
    diffuseUrl = urlFor(texturePath);
  } else {
    warnings.push(`${name}: no reference image, so its model arrives untextured.`);
  }

  return placeSavedObjects(
    [
      modelObject(
        { nickname: name, description: figure.notes, meshUrl: urlFor(meshPath), diffuseUrl },
        0
      )
    ],
    index,
    componentQuantity(figure)
  );
}

/**
 * Where a local-only export landed, and what is still owed before TTS can read
 * it — one of two states, in the order they are preferred.
 *
 *  1. `directory` — a dev server wrote the files for real, to a real path on
 *     disk. Nothing about the images is left to do.
 *  2. `savedObjectsPath` — no dev server, but the author has told the
 *     workshop where their Saved Objects folder is (see
 *     `storage/settings.ts`), so the URLs baked into the JSON already point
 *     there. The archive still has to be extracted and placed, but nothing
 *     in it has to be *edited*.
 */
/**
 * Where the files have to end up, and how to get them there.
 *
 * Extracted so the single-set and whole-box instructions cannot drift into
 * wording the one rule two different ways — see the note inside.
 */
function placementAdvice(
  root: string,
  info: { directory: string | null; savedObjectsPath: string },
  boxed = false
): { placement: string; installing: string } {
  /*
   * One rule regardless of which local state applies, and it is
   * worth having only one: **the whole `${root}` folder — the .json beside
   * models/, sheets/ and the rest — belongs inside Saved Objects, not just
   * the .json on its own.** Every image in it is addressed relative to that
   * folder, so splitting it up (say, leaving the pictures wherever a zip
   * happened to land while only the .json moves) works only for as long as
   * that other location is never tidied, renamed or cleared — which
   * Downloads folders do not reliably promise. One habit, always right, is
   * easier to keep than "it depends which export path you happened to get."
   */
  let placement: string;
  let installing: string;
  const arrival = boxed
    ? 'The presentation box appears. Open it to take out the set contents.'
    : 'Everything appears at once, laid out in a row.';

  if (info.directory) {
    placement = `The files are already on disk, here:

  ${info.directory}

The save refers to them by that full path, so it works as it stands — moving
the folder anywhere else would break it. Leave it where it is.`;
    installing = `In short: move the whole folder above — not just the .json inside it —
into your Saved Objects folder. Nothing to unzip; it is already unpacked.

  1. Move (or copy) that whole folder into:
     Documents/My Games/Tabletop Simulator/Saves/Saved Objects/
  2. In TTS: Objects → Saved Objects → spawn it once.
     ${arrival}`;
  } else {
    /*
     * Trimmed once, here, and read from nowhere else — every mention of this
     * path below (and the URL `base` computed from the same raw setting up
     * in `exportTabletopSimulator`) has to agree on where it ends, or a path
     * that happened to arrive with a trailing separator prints one sentence
     * that is right and another sitting right next to it that is not.
     */
    const savedObjectsPath = trimTrailingSlash(info.savedObjectsPath);
    // Whichever kind of slash is already in the typed path, rather than
    // assuming Windows — the app is not.
    const slash = savedObjectsPath.includes('\\') ? '\\' : '/';

    placement = `Every FaceURL and BackURL already points at:

  ${savedObjectsPath}${slash}${root}

— the Saved Objects folder set in the workshop's export panel — so nothing in
this JSON needs editing. It only has to end up where the URLs already expect
it, which is what "Installing it" below does.`;
    installing = `In short: unzip this archive, then copy the entire unzipped folder into
your Saved Objects folder. Not the .zip itself, and not just the .json —
the whole folder, including its asset folders.

  1. Extract this archive. Unzipping tools that create a folder named after
     the zip do the right thing here for free — this one is named
     "${root}", which is also the name the folder needs once it lands
     in step 2.
  2. Put that folder — the one holding the .json, not the .zip itself —
     directly inside:
     ${savedObjectsPath}
  3. In TTS: Objects → Saved Objects → spawn it once.
     ${arrival}`;
  }

  return { placement, installing };
}

function howToImport(
  set: AdventureSet,
  root: string,
  info: { directory: string | null; savedObjectsPath: string }
): string {
  const { placement, installing } = placementAdvice(root, info, set.box.enabled);

  const decks = planTabletopDecks(set);
  const piles = decks
    .map((plan) => {
      const count = plan.cards.length;
      return `  ${plan.nickname} — ${count} ${count === 1 ? 'card' : 'cards'}, ${plan.format.label}`;
    })
    .join('\n');
  const componentCount = set.figures.reduce(
    (count, figure) => count + componentQuantity(figure),
    0
  );

  return `Tabletop Simulator import — ${set.name}
${'='.repeat(30 + set.name.length)}

What is in the save
-------------------
${set.box.enabled
    ? 'One Saved Object: a rectangular presentation box containing the set contents:'
    : 'One Saved Object holding everything as objects laid out on the table:'}

${piles || '  (no cards yet)'}
${set.threat.enabled ? '  The threat track, as a single wide card.\n' : ''}${
    componentCount > 0
      ? `  ${componentCount} ${componentCount === 1 ? 'component' : 'components'}, behind the piles.\n`
      : ''
  }${set.rulebooks.length > 0
    ? `  ${set.rulebooks.length} ${set.rulebooks.length === 1 ? 'rulebook PDF' : 'rulebook PDFs'}, as Custom PDF objects.\n`
    : ''}
One pile per figure, rather than one pile of everything: an Adventures figure's
cards are authored in separate decks but played as one. Initiative and event
cards are their own piles because they are a different size — Tabletop
Simulator lays a deck out as a single sheet of one cell size, so a pile can only
ever hold one card format.

Sizes are set by each object's Transform rather than by image resolution, which
TTS mostly ignores. A poker card is scale 1; a mini-euro initiative card is
44/63 across and 67/88 down, so it arrives the right size *and* the right shape.

Where the images are
--------------------
${placement}

Installing it
-------------
${installing}

Making this local export multiplayer-ready later
-------------------------------------------------
In TTS, open Upload → Cloud Manager and choose Upload All (the black up arrow).
Wait for the local and cached assets to finish uploading, then save the object
again. TTS rewrites those asset sources to its Steam Cloud so other players can
download them; saving afterwards is what keeps the rewritten URLs.

Running the workshop from its own dev server
----------------------------------------------
"npm run dev", then open the app at the address it prints instead of wherever
you normally do. While that page is open, an export writes straight to a real
folder on disk and needs neither the Saved Objects setting above nor any
editing — see the app's own README for what a dev server is, if that is new.

Notes
-----
  Card quantities are expanded: a card with ×3 is three cards in the pile.
  A pile over 70 cards is split across several sheets and is still one pile.
  Each card carries its ID from the workshop in GMNotes, which players do not
  see — that is how a later export can tell what it is looking at.

Generated by Unmatched Labs.
`;
}

/** What a set's saved object is called when it is downloaded. */
export function ttsSaveFilename(set: AdventureSet): string {
  return `${slugify(set.name, 'adventure-set')}.json`;
}

export async function exportTabletopSimulator(
  set: AdventureSet,
  options: TtsBundleOptions
): Promise<TtsBundleResult> {
  const root = options.hosting.kind === 'local' && options.localBundleName
    ? slugify(options.localBundleName, 'adventure-set-tts')
    : `${slugify(set.name, 'adventure-set')}-tts`;
  const online = options.hosting.kind === 'online';
  /* A development server is a local-output convenience. It must never win
     over an explicit online choice and quietly put file URLs in a save that
     was promised to work for the rest of the table. */
  const folder = online ? null : await findExportsFolder();
  const savedObjectsPath =
    options.hosting.kind === 'local' ? options.hosting.savedObjectsPath.trim() : '';
  if (!online && !savedObjectsPath) {
    throw new Error('A Tabletop Simulator Saved Objects folder is required for local hosting.');
  }

  let urlFor: (path: string) => string;
  if (options.hosting.kind === 'online') {
    urlFor = options.hosting.host.urlFor;
  } else {
    const rawRoot = folder?.url ?? fileUrlFromPath(savedObjectsPath);
    const base = joinFileUrl(rawRoot, root);
    urlFor = (path) => joinFileUrl(base, path);
  }

  /* JSON and instructions are added only for the local archive. Until then
     this is exactly the list the online host must make publicly available. */
  const files: TtsHostedAsset[] = [];
  const taken = new Set<string>();
  const warnings: string[] = [];

  const plans = planTabletopDecks(set);
  const enabledMaps = includedMaps(set);
  const total = plans.reduce((count, plan) => count + imageCount(plan), 0) +
    (set.threat.enabled ? 1 : 0) + enabledMaps.length;
  let done = 0;

  const decks: TtsDeckImages[] = [];

  await withCardStage(async (photograph) => {
    for (const plan of plans) {
      const context = {
        set,
        photograph,
        onImage: () => {
          done += 1;
          options.onProgress?.(done, total, plan.nickname);
        }
      };

      const rendered = await renderDeckSheets(plan, context);
      const cell = rendered[0]?.grid ?? { cellWidth: 512, cellHeight: 715 };
      const shared = await renderSharedBack(plan, context, {
        width: cell.cellWidth,
        height: cell.cellHeight
      });

      let sharedUrl = '';
      if (shared) {
        const path = await writeAsset(
          files, taken, `sheets/${plan.id}-back`, imageExtension(shared), shared
        );
        sharedUrl = urlFor(path);
      }

      const sheets: TtsSheet[] = [];
      for (const [page, sheet] of rendered.entries()) {
        /* Numbered only when there is more than one, so the common case is a
           file named after the pile and nothing else. */
        const stem = rendered.length > 1 ? `sheets/${plan.id}-${page + 1}` : `sheets/${plan.id}`;

        const facePath = await writeAsset(files, taken, stem, 'jpg', sheet.face);

        let backUrl = sharedUrl;
        if (sheet.back) {
          const backPath = await writeAsset(
            files, taken, `${stem}-back`, imageExtension(sheet.back), sheet.back
          );
          backUrl = urlFor(backPath);
        }

        sheets.push({
          faceUrl: urlFor(facePath),
          backUrl,
          uniqueBack: sheet.back !== null,
          columns: sheet.grid.columns,
          rows: sheet.grid.rows,
          cards: sheet.cards,
          slots: sheet.slots
        });
      }

      decks.push({ plan, sheets });
    }
  });

  let threat: TtsThreatImage | null = null;
  if (set.threat.enabled) {
    /* The printed strip is 5846px across. TTS accepts up to 4096, but a 3072px
       hosted derivative keeps table detail while avoiding unused resolution. */
    const board = await photographThreatBoard(set, {
      width: MAX_SHEET_PIXELS,
      mimeType: 'image/jpeg',
      quality: TTS_JPEG_QUALITY
    });
    done += 1;
    options.onProgress?.(done, total, 'Threat track');

    if (board) {
      const path = await writeAsset(
        files, taken, `threat/${slugify(set.name, 'adventure-set')}-threat-track`, 'jpg', board
      );
      threat = { url: urlFor(path), mm: THREAT_CARD_MM };
    }
  }

  const maps: TtsMapImage[] = [];
  for (const [index, map] of enabledMaps.entries()) {
    /* Same deliberate 3072px hosted ceiling as the threat strip. */
    const board = await photographMapBoard(map, {
      width: MAX_SHEET_PIXELS,
      customSymbols: set.customSymbols,
      setName: set.name,
      authorName: set.meta.author,
      mimeType: 'image/jpeg',
      quality: TTS_JPEG_QUALITY
    });
    done += 1;
    const mapName = map.name.trim() || (enabledMaps.length === 1 ? 'Map' : `Map ${index + 1}`);
    options.onProgress?.(done, total, mapName);

    if (board) {
      const path = await writeAsset(
        files,
        taken,
        `map/${slugify(set.name, 'adventure-set')}-${slugify(mapName, `map-${index + 1}`)}`,
        'jpg',
        board
      );
      maps.push({
        url: urlFor(path),
        name: mapName,
        spaceCount: map.spaces.length,
        pathCount: map.paths.length,
        /* Height from the aspect the author set, so the card is scaled to the
           board's real proportions rather than to the image's rounded pixels. */
        mm: { width: MAP_WIDTH_MM, height: mapHeightMm(map) }
      });
    }
  }

  const components: object[] = [];
  for (const figure of set.figures) {
    const owner = figure.characterId
      ? set.characters.find((character) => character.id === figure.characterId)
      : null;
    const ownerName = owner ? characterLabel(owner) : null;
    components.push(
      ...(await componentFor(
        figure,
        ownerName,
        components.length,
        urlFor,
        files,
        taken,
        warnings,
        online
      ))
    );
  }
  for (const book of set.rulebooks) {
    components.push(await rulebookFor(
      book,
      `rulebooks/${slugify(book.name, 'rulebook')}`,
      components.length,
      urlFor,
      files,
      taken
    ));
  }

  const box = set.box.enabled ? await writePresentationBox(set, urlFor, files, taken) : null;

  const saveName = ttsSaveFilename(set);
  const saveText = buildTabletopSimulatorSave({ set, decks, threat, maps, components, box });

  if (options.hosting.kind === 'online') {
    /* Hosted beside its images, and named for its contents like them, so a
       published revision's copy can be handed to every later visitor without
       anyone rendering or uploading it again. */
    const savePath = await writeBytes(
      files, taken, `save/${slugify(set.name, 'adventure-set')}`, 'json', 'application/json',
      encoder.encode(saveText)
    );
    const uploaded = await options.hosting.host.upload(files, (progress) => {
      options.onProgress?.(progress.done, progress.total, 'Uploading assets');
    }, savePath);

    return {
      hosting: 'online',
      directory: null,
      removedCount: 0,
      download: {
        filename: saveName,
        mimeType: 'application/json',
        blob: new Blob([saveText], { type: 'application/json' })
      },
      fileCount: files.length,
      warnings,
      uploadedCount: uploaded.uploaded,
      reusedCount: uploaded.reused,
      retention: uploaded.retention
    };
  }

  files.push({
    path: saveName,
    contentType: 'application/json',
    bytes: encoder.encode(saveText)
  });

  const directory = folder ? `${folder.directory}\\${root}` : null;
  files.push({
    path: 'HOW_TO_IMPORT.txt',
    contentType: 'text/plain',
    bytes: encoder.encode(howToImport(set, root, { directory, savedObjectsPath }))
  });

  if (folder) {
    for (const file of files) await writeToExportsFolder(`${root}/${file.path}`, file.bytes);

    /* Only now that every file is on disk: the folder holds a superseded copy
       of each image whose contents changed, because they are named after those
       contents so TTS cannot cache a stale one. Pruning last means a failed
       export leaves the previous good one intact. */
    const removed = await pruneExportsBundle(root, files.map((file) => file.path));

    return {
      hosting: 'local',
      directory,
      download: null,
      fileCount: files.length,
      removedCount: removed,
      warnings,
      uploadedCount: 0,
      reusedCount: 0,
      retention: null
    };
  }

  return {
    hosting: 'local',
    directory: null,
    removedCount: 0,
    download: {
      filename: `${root}.zip`,
      mimeType: 'application/zip',
      /*
       * No `${root}/` prefix on the entries, deliberately — the archive's own
       * *name* already is `${root}.zip`, and an unzip tool that creates a
       * folder to extract into (Windows' "Extract All", macOS's Archive
       * Utility — the default on both platforms) names that folder after the
       * archive. Entries also prefixed with the same name would double it:
       * `${root}/${root}/…`, one folder for the tool's own wrapping and one
       * baked into the zip, indistinguishable from each other and both
       * carrying the very folder name the import instructions tell someone
       * to look for — which is exactly the "off by one level" this produced
       * before. Writing entries at the zip's own root means the *one*
       * wrapping folder most tools create for free is already correctly
       * named and already holds everything at the right depth.
       */
      blob: createZip(files)
    },
    fileCount: files.length,
    warnings,
    uploadedCount: 0,
    reusedCount: 0,
    retention: null
  };
}

/** Named for the export UI, which lists what a run produced. */
export function tabletopDeckSummary(set: AdventureSet): string[] {
  return planTabletopDecks(set).map(
    (plan) => `${plan.nickname} (${plan.cards.length}${plan.back.kind === 'character' ? `, ${cardbackLabel(plan.back.character)} back` : ''})`
  );
}

// -- A whole collection, as one box ---------------------------------------

/** One member of a collection, ready to render into a shared bundle. */
export interface BoxMember {
  /** Whose deck it is, for the pile nicknames and the row it sits in. */
  author: string;
  set: AdventureSet;
}

export interface BoxBundleOptions extends TtsBundleOptions {
  /** The collection's own name, which names the save and its folder. */
  name: string;
  subtitle?: string;
}

/**
 * Every deck in a collection, as one Tabletop Simulator save.
 *
 * Lands the same three ways `exportTabletopSimulator` does — an online host, a
 * dev-server folder, or an archive addressed at a typed Saved Objects path —
 * because a box has exactly the single set's problem: TTS reads art by URL and
 * will not take a data URI.
 *
 * What differs is only what goes in, and deliberately little:
 *
 *   * **One `files`/`taken` accumulator across every member.** This is what
 *     makes `writeAsset`'s content-hash naming pay across creators: a card
 *     back two of them happen to share is written once for the whole box
 *     rather than once per deck, and two different backs can never collide.
 *   * **One card stage** for the lot, rather than paying its setup per member.
 *   * **No threat track and no map.** Every member is a heroes set — enforced
 *     by `combinableProblem` before this is called — so there is no board to
 *     draw and no question of whose it would be.
 *
 * The object graphs are joined by `buildCollectionSave`, never the documents.
 * See its own note, and *the finding that shapes the export* in
 * `COLLECTIONS.md`.
 */
export async function exportCollectionBundle(
  members: readonly BoxMember[],
  options: BoxBundleOptions
): Promise<TtsBundleResult> {
  const root = `${slugify(options.name, 'collection')}-tts`;
  const online = options.hosting.kind === 'online';
  const folder = online ? null : await findExportsFolder();
  const savedObjectsPath =
    options.hosting.kind === 'local' ? options.hosting.savedObjectsPath.trim() : '';
  if (!online && !savedObjectsPath) {
    throw new Error('A Tabletop Simulator Saved Objects folder is required for local hosting.');
  }

  let urlFor: (path: string) => string;
  if (options.hosting.kind === 'online') {
    urlFor = options.hosting.host.urlFor;
  } else {
    const rawRoot = folder?.url ?? fileUrlFromPath(savedObjectsPath);
    const base = joinFileUrl(rawRoot, root);
    urlFor = (path) => joinFileUrl(base, path);
  }

  const files: TtsHostedAsset[] = [];
  const taken = new Set<string>();
  const warnings: string[] = [];

  const plansByMember = members.map((member) => planTabletopDecks(member.set));
  const total = plansByMember.reduce(
    (count, plans) => count + plans.reduce((n, plan) => n + imageCount(plan), 0),
    0
  );
  let done = 0;

  const built: TtsCollectionMember[] = [];

  await withCardStage(async (photograph) => {
    for (const [memberIndex, member] of members.entries()) {
      const plans = plansByMember[memberIndex] ?? [];
      const decks: TtsDeckImages[] = [];
      for (const plan of plans) {
        const context = {
          set: member.set,
          photograph,
          onImage: () => {
            done += 1;
            options.onProgress?.(done, total, `${member.author} — ${plan.nickname}`);
          }
        };

        const rendered = await renderDeckSheets(plan, context);
        const cell = rendered[0]?.grid ?? { cellWidth: 512, cellHeight: 715 };
        const shared = await renderSharedBack(plan, context, {
          width: cell.cellWidth,
          height: cell.cellHeight
        });

        let sharedUrl = '';
        if (shared) {
          const path = await writeAsset(
            files, taken, `sheets/${plan.id}-back`, imageExtension(shared), shared
          );
          sharedUrl = urlFor(path);
        }

        const sheets: TtsSheet[] = [];
        for (const [page, sheet] of rendered.entries()) {
          /* Not namespaced per creator, because `plan.id` already names the
             pile after the character it belongs to, and two creators' piles of
             the same name are told apart by their own content hash. An author
             prefix was tried and bought nothing a reader of the folder does
             not already get. */
          const stem = `sheets/${plan.id}${rendered.length > 1 ? `-${page + 1}` : ''}`;
          const facePath = await writeAsset(files, taken, stem, 'jpg', sheet.face);

          let backUrl = sharedUrl;
          if (sheet.back) {
            const backPath = await writeAsset(
              files, taken, `${stem}-back`, imageExtension(sheet.back), sheet.back
            );
            backUrl = urlFor(backPath);
          }

          sheets.push({
            faceUrl: urlFor(facePath),
            backUrl,
            uniqueBack: sheet.back !== null,
            columns: sheet.grid.columns,
            rows: sheet.grid.rows,
            cards: sheet.cards,
            slots: sheet.slots
          });
        }

        decks.push({ plan, sheets });
      }

      const components: object[] = [];
      for (const figure of member.set.figures) {
        const owner = figure.characterId
          ? member.set.characters.find((character) => character.id === figure.characterId)
          : null;
        const ownerName = owner ? characterLabel(owner) : null;
        components.push(
          ...(await componentFor(
            figure,
            ownerName,
            components.length,
            urlFor,
            files,
            taken,
            warnings,
            online
          ))
        );
      }
      for (const book of member.set.rulebooks) {
        components.push(await rulebookFor(
          book,
          `rulebooks/${slugify(member.set.name, 'set')}/${slugify(book.name, 'rulebook')}`,
          components.length,
          urlFor,
          files,
          taken
        ));
      }

      const box = member.set.box.enabled
        ? await writePresentationBox(member.set, urlFor, files, taken)
        : null;
      built.push({ author: member.author, set: member.set, decks, components, box });
    }
  });

  const saveName = `${slugify(options.name, 'collection')}.json`;
  const saveText = buildCollectionSave({
    name: options.name,
    subtitle: options.subtitle ?? '',
    members: built
  });

  if (options.hosting.kind === 'online') {
    const uploaded = await options.hosting.host.upload(files, (progress) => {
      options.onProgress?.(progress.done, progress.total, 'Uploading assets');
    });

    return {
      hosting: 'online',
      directory: null,
      removedCount: 0,
      download: {
        filename: saveName,
        mimeType: 'application/json',
        blob: new Blob([saveText], { type: 'application/json' })
      },
      fileCount: files.length + 1,
      warnings,
      uploadedCount: uploaded.uploaded,
      reusedCount: uploaded.reused,
      retention: uploaded.retention
    };
  }

  files.push({ path: saveName, contentType: 'application/json', bytes: encoder.encode(saveText) });

  const directory = folder ? `${folder.directory}\\${root}` : null;
  files.push({
    path: 'HOW_TO_IMPORT.txt',
    contentType: 'text/plain',
    bytes: encoder.encode(howToImportBox(options.name, built, root, { directory, savedObjectsPath }))
  });

  if (folder) {
    for (const file of files) await writeToExportsFolder(`${root}/${file.path}`, file.bytes);
    const removed = await pruneExportsBundle(root, files.map((file) => file.path));
    return {
      hosting: 'local',
      directory,
      download: null,
      fileCount: files.length,
      removedCount: removed,
      warnings,
      uploadedCount: 0,
      reusedCount: 0,
      retention: null
    };
  }

  return {
    hosting: 'local',
    directory: null,
    removedCount: 0,
    download: {
      filename: `${root}.zip`,
      mimeType: 'application/zip',
      blob: createZip(files)
    },
    fileCount: files.length,
    warnings,
    uploadedCount: 0,
    reusedCount: 0,
    retention: null
  };
}

/**
 * The box's own instructions.
 *
 * Shares `placementAdvice` with the single-set version, so the one rule that
 * matters — move the *whole folder* into Saved Objects, not just the .json —
 * cannot come to be worded two different ways in two files.
 */
function howToImportBox(
  name: string,
  members: readonly TtsCollectionMember[],
  root: string,
  info: { directory: string | null; savedObjectsPath: string }
): string {
  const { placement, installing } = placementAdvice(root, info);

  const rows = members
    .map((member) => {
      const piles = member.decks.length;
      return `  ${member.author} — ${piles} ${piles === 1 ? 'pile' : 'piles'}`;
    })
    .join('\n');

  const creators = new Set(members.map((member) => member.author)).size;
  const boxed = members.some((member) => member.box !== null);

  return `Tabletop Simulator import — ${name}
${'='.repeat(30 + name.length)}

What is in the save
-------------------
One Saved Object holding every deck in the collection, in a row per creator
receding away from you. ${boxed ? 'Sets with a presentation box arrive inside that box; other sets arrive as loose objects.' : 'Each set arrives as loose objects.'}

${rows || '  (no decks yet)'}

${members.length} ${members.length === 1 ? 'deck' : 'decks'} by ${creators} ${
    creators === 1 ? 'creator' : 'creators'
  }.
Each was drawn from its own author's published set, under that author's own
styling — nothing here is re-themed to match anything else, because a
collection gathers finished decks rather than remaking them.

Every pile's name carries its creator, so whose is whose reads from the table
without picking anything up.

Where the images are
--------------------
${placement}

Installing it
-------------
${installing}

Notes
-----
  Card quantities are expanded: a card with ×3 is three cards in the pile.
  A pile over 70 cards is split across several sheets and is still one pile.
  Identical artwork is stored once however many decks use it, including
  across creators, so the folder is no larger than it has to be.

Generated by Unmatched Labs.
`;
}
