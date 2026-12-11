<script lang="ts">
  /**
   * Figures, tokens and other physical components.
   *
   * A set is not just cards — it ships miniatures and markers, and those need
   * tracking too. Models and reference images are stored inside the document
   * for the same reason artwork is: the set has to survive being handed to
   * someone else as one file.
   */
  import { onDestroy } from 'svelte';
  import { characterLabel } from '$lib/characters/factory';
  import { hasArtwork } from '$lib/core/artwork';
  import { readArtworkFile } from '$lib/core/image-import';
  import ImageLinkButton from '$lib/components/workspace/ImageLinkButton.svelte';
  import { saveExport, slugify } from '$lib/export';
  import { BOX_SKIN_HEIGHT, BOX_SKIN_WIDTH } from '$lib/export/tts-box';
  import { createOperationGuard } from '$lib/interaction/operation-guard';
  import type { OperationToken } from '$lib/interaction/operation-guard';
  import {
    buildTokenPreviewMesh,
    exportTokenModel,
    tokenTextureUrl,
    traceTokenSilhouette
  } from '$lib/export/token-model';
  import type { Figure, FigureId, FigureKind } from '$lib/figures/types';
  import {
    FIGURE_KIND_LABELS,
    FIGURE_KINDS,
    figureLabel,
    generatedTokenSpec,
    TOKEN_RIM_COLOR
  } from '$lib/figures/types';
  import { HEALTH_DIAL_MODEL_SIZE_MM, HEALTH_DIAL_RIM } from '$lib/figures/health-dial';
  import type { SkinTemplate } from '$lib/figures/skin-templates';
  import {
    HEALTH_DIAL_SKIN_TWO_SIDED,
    TOKEN_SKIN
  } from '$lib/figures/skin-templates';
  import { isViewableModel, loadMesh } from '$lib/models/load';
  import type { Mesh } from '$lib/models/mesh';
  import type { ModelAnnotation } from '$lib/models/gl';
  import type { TokenShape } from '$lib/models/token';
  import { MAX_OUTLINE_DETAIL, MIN_OUTLINE_DETAIL } from '$lib/models/silhouette';
  import type { TokenOutline } from '$lib/models/silhouette';
  import type { TtsPreviewAsset, TtsSave } from '$lib/models/tts';
  import { applyTtsEdits, parseTtsSave, resolveTtsPreviewAsset } from '$lib/models/tts';
  import type { LoadedTtsPreview } from '$lib/models/tts-preview';
  import {
    clearTtsPreviewCache,
    loadTtsPreview,
    releaseTtsPreview,
    ttsPreviewAssetKey
  } from '$lib/models/tts-preview';
  import {
    MAX_POLYGON_SIDES,
    MIN_POLYGON_SIDES,
    MM_PER_TTS_UNIT,
    TOKEN_SHAPE_LABELS,
    TOKEN_SHAPES,
    tokenFaceAspect
  } from '$lib/models/token';
  import { workshop } from '$lib/state/workshop.svelte';
  import { usesAutomaticBoxArt } from '$lib/sets/box-art';
  import {
    Button,
    ColorInput,
    ConfirmAction,
    EmptyState,
    Icon,
    NumberInput,
    Select,
    Slider,
    Switch,
    TextArea,
    TextInput
  } from '$lib/ui';
  import ModelViewer from './ModelViewer.svelte';
  import {
    figurePreviewKey,
    loadFigurePreview,
    releaseFigurePreview
  } from './figure-preview';
  import type { FigurePreviewModel } from './figure-preview';
  import RulebookLinks from './RulebookLinks.svelte';

  const set = $derived(workshop.adventure);
  const figures = $derived(set.figures);
  const rulebooks = $derived(set.rulebooks);

  let characterFilter = $state('all');
  let sortBy = $state<'original' | 'character' | 'name'>('original');
  let browsingSetId: string | null = null;
  const charactersById = $derived(
    new Map(set.characters.map((character) => [character.id as string, character]))
  );
  const nameOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const sortOptions = [
    { value: 'original', label: 'Original order' },
    { value: 'character', label: 'Character (A–Z)' },
    { value: 'name', label: 'Component name (A–Z)' }
  ] as const;
  const filterOptions = $derived.by(() => {
    const counts = new Map<string, number>();
    for (const figure of figures) {
      const key = assignedCharacterId(figure) ?? 'unassigned';
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [
      { value: 'all', label: 'All characters' },
      { value: 'unassigned', label: `Unassigned (${counts.get('unassigned') ?? 0})` },
      ...set.characters
        .map((character) => ({
          value: character.id as string,
          label: `${characterLabel(character)} (${counts.get(character.id) ?? 0})`,
          name: characterLabel(character)
        }))
        .sort((a, b) => nameOrder.compare(a.name, b.name))
    ];
  });
  const visibleFigures = $derived.by(() => {
    // Filtering and sorting are a view; the authored array also controls exports.
    const visible = figures.filter((figure) => {
      const ownerId = assignedCharacterId(figure);
      return characterFilter === 'all' ||
        (characterFilter === 'unassigned' ? ownerId === null : ownerId === characterFilter);
    });
    if (sortBy === 'original') return visible;
    return visible.sort((a, b) => {
      if (sortBy === 'character') {
        const aOwner = ownerName(a);
        const bOwner = ownerName(b);
        const byOwner = Number(aOwner === null) - Number(bOwner === null) ||
          nameOrder.compare(aOwner ?? '', bOwner ?? '');
        if (byOwner !== 0) return byOwner;
      }
      return nameOrder.compare(figureLabel(a, ownerName(a)), figureLabel(b, ownerName(b)));
    });
  });

  function assignedCharacterId(figure: Figure): Figure['characterId'] {
    // Removing a character can leave its old ID on a component.
    return figure.characterId && charactersById.has(figure.characterId) ? figure.characterId : null;
  }

  $effect(() => {
    if (browsingSetId !== set.id) {
      browsingSetId = set.id;
      characterFilter = 'all';
      sortBy = 'original';
    } else if (characterFilter !== 'all' && characterFilter !== 'unassigned' &&
      !charactersById.has(characterFilter)) {
      characterFilter = 'all';
    }
  });

  let refInputs: Record<string, HTMLInputElement | null> = $state({});
  let modelInputs: Record<string, HTMLInputElement | null> = $state({});
  let error = $state<string | null>(null);
  let boxSkinInput: HTMLInputElement | null = $state(null);
  let addingRulebook = $state(false);
  let openedRulebookSetId = $state<string | null>(null);
  const showRulebooks = $derived(openedRulebookSetId === set.id);
  const uploadOperations = createOperationGuard();
  let uploadFeedback = 0;
  let observedUploadScope: object | null = null;

  function uploadIsCurrent(operation: OperationToken): boolean {
    return uploadOperations.isCurrent(operation, set.id, set);
  }

  function supersedeUpload(targetKey: string): void {
    const scope = set;
    uploadOperations.supersede({ setId: scope.id, targetKey, scope });
    uploadFeedback += 1;
    error = null;
  }

  $effect(() => {
    const scope = set;
    if (observedUploadScope === null) {
      observedUploadScope = scope;
      return;
    }
    if (scope === observedUploadScope) return;
    observedUploadScope = scope;
    uploadFeedback += 1;
    addingRulebook = false;
    error = null;
  });

  async function pickBoxSkin(event: Event): Promise<void> {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    await importBoxSkin(file);
  }

  /** Shared by Attach skin and From link, so a linked picture takes the same checks. */
  async function importBoxSkin(file: File): Promise<void> {
    const scope = set;
    const operation = uploadOperations.begin({
      setId: scope.id,
      targetKey: 'set:box-skin',
      scope,
      label: file.name
    });
    const feedback = ++uploadFeedback;
    error = null;
    if (!['image/png', 'image/jpeg'].includes(file.type)) {
      error = 'Export the PSD as a PNG or JPEG before attaching it.';
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      error = 'Keep the flattened box skin under 20 MB.';
      return;
    }
    const url = URL.createObjectURL(file);
    try {
      const dimensions = await new Promise<{ width: number; height: number }>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
        image.onerror = () => reject(new Error('Could not read the box skin image.'));
        image.src = url;
      });
      if (!uploadIsCurrent(operation)) return;
      if (dimensions.width !== BOX_SKIN_WIDTH || dimensions.height !== BOX_SKIN_HEIGHT) {
        throw new Error(`The box skin must be ${BOX_SKIN_WIDTH} × ${BOX_SKIN_HEIGHT} pixels. Export the PSD at its original size.`);
      }
      const source = await readAsDataUrl(file);
      if (!uploadIsCurrent(operation)) return;
      workshop.setBoxSkin({ source, label: operation.context.label });
    } catch (cause) {
      if (feedback !== uploadFeedback || !uploadIsCurrent(operation)) return;
      error = cause instanceof Error ? cause.message : 'Could not attach the box skin.';
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function addRulebooks(event: Event): Promise<void> {
    const input = event.currentTarget as HTMLInputElement;
    const files = [...(input.files ?? [])];
    input.value = '';
    if (files.length === 0) return;
    const scope = set;
    const operation = uploadOperations.begin({
      setId: scope.id,
      targetKey: 'set:rulebooks:add',
      scope
    });
    const feedback = ++uploadFeedback;
    error = null;
    addingRulebook = true;
    try {
      const imported: { name: string; source: string; size: number }[] = [];
      for (const file of files) {
        const signature = new TextDecoder().decode((await file.slice(0, 5).arrayBuffer()));
        if (!uploadIsCurrent(operation)) return;
        if (signature !== '%PDF-') throw new Error(`${file.name} is not a PDF file.`);
        const source = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
          reader.readAsDataURL(new Blob([file], { type: 'application/pdf' }));
        });
        if (!uploadIsCurrent(operation)) return;
        imported.push({ name: file.name.replace(/\.pdf$/i, ''), source, size: file.size });
      }
      if (!uploadIsCurrent(operation)) return;
      for (const book of imported) workshop.addRulebook(book.name, book.source, book.size);
    } catch (cause) {
      if (feedback !== uploadFeedback || !uploadIsCurrent(operation)) return;
      error = cause instanceof Error ? cause.message : 'Could not attach the PDF.';
    } finally {
      if (uploadIsCurrent(operation)) addingRulebook = false;
    }
  }

  const characterOptions = $derived([
    { value: '', label: 'Not tied to a character' },
    ...set.characters.map((character) => ({
      value: character.id as string,
      label: characterLabel(character)
    }))
  ]);

  const kindSegments = FIGURE_KINDS.map((kind) => ({
    value: kind,
    label: FIGURE_KIND_LABELS[kind]
  }));

  /**
   * The header's second row of "add" buttons — every kind except `token`,
   * which the header's own token presets (below) already cover. `token`
   * stays a choice in `kindSegments` above wherever a *figure* picks its own
   * kind (the per-row `Select`) — only the blank quick-add button is gone.
   */
  const plainKindSegments = kindSegments.filter((kind) => kind.value !== 'token');

  /** For the mesh a model file carries — never an image, so never shrunk. */
  function readAsDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Could not read that file.'));
      reader.readAsDataURL(file);
    });
  }

  async function pickReference(
    id: FigureId,
    event: Event & { currentTarget: HTMLInputElement }
  ): Promise<void> {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    await importReference(id, file);
  }

  /** Shared by the file picker and From link, so a linked picture takes the same path. */
  async function importReference(id: FigureId, file: File): Promise<void> {
    const scope = set;
    const operation = uploadOperations.begin({
      setId: scope.id,
      targetKey: `figure:${id}:reference`,
      scope,
      figureId: id,
      label: file.name
    });
    const feedback = ++uploadFeedback;
    error = null;
    try {
      const source = await readArtworkFile(file);
      if (
        !uploadIsCurrent(operation) ||
        !figures.some((figure) => figure.id === operation.context.figureId)
      ) return;
      workshop.editFigure(operation.context.figureId, (figure) => {
        figure.reference.source = source;
        figure.reference.label = operation.context.label;
      });
    } catch (cause) {
      if (
        feedback !== uploadFeedback ||
        !uploadIsCurrent(operation) ||
        !figures.some((figure) => figure.id === operation.context.figureId)
      ) return;
      error = cause instanceof Error ? cause.message : 'Could not read that file.';
    }
  }

  async function pickModel(
    id: FigureId,
    event: Event & { currentTarget: HTMLInputElement }
  ): Promise<void> {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;

    const scope = set;
    const operation = uploadOperations.begin({
      setId: scope.id,
      targetKey: `figure:${id}:model`,
      scope,
      figureId: id,
      name: file.name,
      size: file.size
    });
    const feedback = ++uploadFeedback;

    // Models get big fast; warn rather than silently blowing the storage quota.
    if (file.size > 8 * 1024 * 1024) {
      error = `${file.name} is ${(file.size / 1024 / 1024).toFixed(1)} MB — too large to embed. Keep models under 8 MB.`;
      return;
    }

    error = null;
    try {
      const source = await readAsDataUrl(file);
      if (
        !uploadIsCurrent(operation) ||
        !figures.some((figure) => figure.id === operation.context.figureId)
      ) return;
      workshop.editFigure(operation.context.figureId, (figure) => {
        figure.model = {
          name: operation.context.name,
          source,
          size: operation.context.size
        };
      });
    } catch (cause) {
      if (
        feedback !== uploadFeedback ||
        !uploadIsCurrent(operation) ||
        !figures.some((figure) => figure.id === operation.context.figureId)
      ) return;
      error = cause instanceof Error ? cause.message : 'Could not read that file.';
    }
  }

  function formatSize(bytes: number): string {
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  function add(kind: FigureKind): Figure {
    const figure = workshop.addFigure(kind);
    const character = charactersById.get(characterFilter);
    if (character) {
      workshop.editFigure(figure.id, (entry) => (entry.characterId = character.id));
    }
    return figure;
  }

  /**
   * Fixed-spec presets, for the components most sets need one of and would
   * otherwise mean dialling the same handful of numbers in by hand every
   * time. Same `Figure`/`TokenBuild` shape as anything else added through
   * `add()` above — a preset only pre-fills the token fields, it does not
   * introduce a new kind of figure.
   */
  function addSidekickToken(): void {
    const figure = add('token');
    workshop.editFigure(figure.id, (f) => {
      f.name = 'Sidekick token';
      // `lengthMm` set alongside `diameterMm` on every preset here — leaving
      // it at whatever `createTokenBuild()` defaults to would quietly make
      // an oval rather than the round token this preset promises.
      f.token.diameterMm = 25;
      f.token.lengthMm = 25;
      f.token.thicknessMm = 3;
    });
  }

  function addMinionToken(): void {
    const figure = add('token');
    workshop.editFigure(figure.id, (f) => {
      f.name = 'Minion token';
      f.token.shape = 'polygon';
      f.token.sides = 6;
      f.token.diameterMm = 25;
      f.token.lengthMm = 25;
      f.token.thicknessMm = 3;
    });
  }

  function addThreatTrackToken(): void {
    const figure = add('token');
    workshop.editFigure(figure.id, (f) => {
      f.name = 'Threat track token';
      f.token.shape = 'polygon';
      f.token.sides = 6;
      f.token.diameterMm = 15;
      f.token.lengthMm = 15;
      f.token.thicknessMm = 2;
      // Distinct from the generic rim default — a threat token reads as
      // "threat" on sight rather than needing its label read.
      f.token.rimColor = '#9E0000';
    });
  }

  // -- previews -----------------------------------------------------------

  const shapeOptions = TOKEN_SHAPES.map((shape) => ({
    value: shape,
    label: TOKEN_SHAPE_LABELS[shape]
  }));

  interface Preview {
    mesh: Mesh;
    texture: string | null;
    millimetresPerUnit: number | null;
    annotations?: readonly ModelAnnotation[];
    approximateScale?: boolean;
  }

  /**
   * Loaded models, keyed by figure. Held outside the document because a parsed
   * mesh is derived from the file and a great deal larger than it — the set
   * stores the bytes, not the triangles.
   */
  let loaded = $state<Record<string, Preview>>({});
  let loading = $state<Record<string, boolean>>({});
  let exportingId = $state<string | null>(null);
  let dialPreviews = $state<Record<string, FigurePreviewModel>>({});
  const dialPreviewKeys: Record<string, string> = {};
  const dialPreviewRuns: Record<string, number> = {};
  let dialPreviewDestroyed = false;

  /**
   * A generated token is rebuilt whenever its dimensions change, which is what
   * makes the controls feel like they are shaping something rather than filling
   * in a form. An attached model is parsed once and kept.
   */
  const previews = $derived.by(() => {
    const built: Record<string, Preview> = {};
    for (const figure of figures) {
      const spec = generatedTokenSpec(figure);
      if (!spec) continue;
      built[figure.id] = {
        mesh: buildTokenPreviewMesh(figure, spec),
        texture: tokenTextures[figure.id] ?? null,
        millimetresPerUnit: MM_PER_TTS_UNIT
      };
    }
    return built;
  });

  /**
   * A generated piece carries its own baked texture; an attached model wears the
   * reference image straight, read live so swapping the picture reskins it
   * without reloading the mesh.
   */
  function preview(figure: Figure): Preview | null {
    if (figure.kind === 'dial') return dialPreviews[figure.id] ?? null;
    const fromTts = ttsPreviews[figure.id];
    if (fromTts) return fromTts;
    const token = previews[figure.id];
    if (token) return token;
    const model = loaded[figure.id];
    if (model) {
      return {
        mesh: model.mesh,
        texture: figure.reference.source ?? null,
        millimetresPerUnit: model.millimetresPerUnit
      };
    }
    return null;
  }

  /** The fixed dial is an asynchronously loaded OBJ rather than a generated token. */
  $effect(() => {
    const active = new Set<string>();
    for (const figure of figures) {
      if (figure.kind !== 'dial') continue;
      active.add(figure.id);
      const key = figurePreviewKey(figure);
      if (!key || dialPreviewKeys[figure.id] === key) continue;

      dialPreviewKeys[figure.id] = key;
      const run = (dialPreviewRuns[figure.id] ?? 0) + 1;
      dialPreviewRuns[figure.id] = run;
      void loadFigurePreview(figure)
        .then((loadedPreview) => {
          if (
            !loadedPreview ||
            dialPreviewDestroyed ||
            dialPreviewRuns[figure.id] !== run ||
            dialPreviewKeys[figure.id] !== key
          ) {
            releaseFigurePreview(loadedPreview);
            return;
          }
          // Keep the viewer mounted while the next colour choice is being painted.
          const previous = dialPreviews[figure.id] ?? null;
          dialPreviews[figure.id] = loadedPreview;
          releaseFigurePreview(previous);
        })
        .catch((cause: unknown) => {
          if (!dialPreviewDestroyed && dialPreviewRuns[figure.id] === run) {
            error = cause instanceof Error ? cause.message : 'Could not read the health dial.';
          }
        });
    }

    for (const id of Object.keys(dialPreviewKeys)) {
      if (active.has(id)) continue;
      dialPreviewRuns[id] = (dialPreviewRuns[id] ?? 0) + 1;
      releaseFigurePreview(dialPreviews[id] ?? null);
      delete dialPreviews[id];
      delete dialPreviewKeys[id];
    }
  });

  /** Token textures, drawn off the reference image and cached per figure. */
  let tokenTextures = $state<Record<string, string>>({});

  $effect(() => {
    for (const figure of figures) {
      const spec = generatedTokenSpec(figure);
      if (!spec) continue;
      /* Reading these is what makes a change to any of them rebuild the texture.
         `kind` is in there because a dial takes the app's rim rather than the
         figure's, so becoming one changes the texture without changing a field.

         The aspect belongs here too, and did not before: `tokenArtLayout` now
         shapes the art region to the piece's own face, so the texture depends
         on Width and Length as well as on the picture. Left out, resizing a
         piece rebuilt the *mesh* against a texture still cut for the old
         shape — which is indistinguishable from the resize doing nothing at
         all, and is exactly what a stale cache key looks like from outside. */
      const key = [
        figure.kind,
        figure.reference.source ?? '',
        figure.token.rimColor,
        figure.token.twoSided,
        figure.reference.transform.scale,
        tokenFaceAspect(spec).toFixed(4),
        figure.kind === 'dial' ? figure.dialRange.max : ''
      ].join('|');
      if (textureKeys[figure.id] === key) continue;
      textureKeys[figure.id] = key;

      // Only a dial needs an image — everything else always has *some*
      // texture now, an image or a flat fill of its rim colour.
      if (figure.kind === 'dial' && !figure.reference.source) {
        delete tokenTextures[figure.id];
        continue;
      }
      void tokenTextureUrl(figure).then((url) => {
        if (url) tokenTextures[figure.id] = url;
      });
    }
  });

  /**
   * Whether a shape's traced outline nearly fills its own frame edge to
   * edge — the tell for "this picture has no transparent background," the
   * single most likely first-run confusion (a photo, or a PNG that was
   * never cut out). Not a failure: the trace succeeded, honestly, at
   * tracing a rectangle.
   */
  function looksLikeFullFrame(outline: TokenOutline): boolean {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < outline.points.length; i += 2) {
      const x = outline.points[i] as number;
      const z = outline.points[i + 1] as number;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    return maxX - minX > 1.9 && maxZ - minZ > 1.9;
  }

  /** Whether a figure's silhouette is being (re)traced right now — the
      previous outline, if any, stays in the document and on screen while
      this is true, so the preview never blanks to a circle mid-retrace. */
  let tracingOutline = $state<Record<string, boolean>>({});
  const outlineTriggerKeys: Record<string, string> = {};
  const outlineTimers: Record<string, ReturnType<typeof setTimeout>> = {};
  const outlineRunTokens: Record<string, number> = {};

  /**
   * Debounced ~250ms — long enough that a Detail-slider drag fires the
   * trace once at the end rather than on every tick, short enough that a
   * single change still feels immediate. A monotonic run token per figure
   * discards a trace that resolves after a newer one was already started,
   * which a fast drag can cause (a small image finishing after a large one
   * queued just before it).
   */
  $effect(() => {
    for (const figure of figures) {
      if (figure.token.shape !== 'silhouette' || !figure.token.enabled) continue;
      if (!hasArtwork(figure.reference)) continue;
      const spec = generatedTokenSpec(figure);
      if (!spec) continue;

      const trigger = [
        figure.reference.source ?? '',
        figure.reference.transform.scale,
        figure.token.twoSided,
        figure.token.outlineDetail,
        tokenFaceAspect(spec).toFixed(4)
      ].join('|');
      if (outlineTriggerKeys[figure.id] === trigger) continue;
      outlineTriggerKeys[figure.id] = trigger;

      const figureId = figure.id;
      tracingOutline[figureId] = true;
      const runToken = (outlineRunTokens[figureId] ?? 0) + 1;
      outlineRunTokens[figureId] = runToken;

      const existing = outlineTimers[figureId];
      if (existing) clearTimeout(existing);
      outlineTimers[figureId] = setTimeout(() => {
        void traceTokenSilhouette(figure, spec).then((outline) => {
          if (outlineRunTokens[figureId] !== runToken) return; // superseded
          tracingOutline[figureId] = false;
          workshop.editFigure(figureId, (f) => {
            f.token.outline = outline;
          });
        });
      }, 250);
    }
  });

  const textureKeys: Record<string, string> = {};

  /** Parse an attached model the first time it is on screen, and keep it. */
  $effect(() => {
    for (const figure of figures) {
      if (loaded[figure.id] || loading[figure.id]) continue;

      const model = figure.model;
      if (!model?.source || !isViewableModel(model.name)) continue;
      const source = { name: model.name, url: model.source };

      loading[figure.id] = true;
      void loadMesh(source.name, source.url)
        .then((mesh) => {
          // Standalone STL/OBJ files do not declare their physical unit.
          loaded[figure.id] = { mesh, texture: null, millimetresPerUnit: null };
        })
        .catch((cause: unknown) => {
          error = cause instanceof Error ? cause.message : 'Could not read that model.';
        })
        .finally(() => {
          delete loading[figure.id];
        });
    }
  });

  /** Kind-driven visibility. A dial is a fixed component; the rest are built. */
  const isDial = (figure: Figure): boolean => figure.kind === 'dial';
  /**
   * What `diameterMm` is called, which now depends on whether there is a
   * second dimension beside it. "Across the flats" was accurate but
   * unspecific the moment a polygon gained a *second* flat-to-flat distance
   * (`lengthMm`, on the other axis) to tell it apart from — "Width" and
   * "Length" name which one each field actually is.
   */
  const sidesLabel = (figure: Figure): string =>
    figure.token.shape === 'circle' ? 'Diameter' : 'Width';

  /** The assigned character's name, for the dial's default name. */
  function ownerName(figure: Figure): string | null {
    const character = figure.characterId ? charactersById.get(figure.characterId) : undefined;
    return character ? characterLabel(character) : null;
  }

  /** What the name will fall back to — a dial names itself after its figure. */
  function namePlaceholder(figure: Figure): string {
    const owner = ownerName(figure);
    if (figure.kind === 'dial' && owner) return `${owner}'s health dial`;
    return FIGURE_KIND_LABELS[figure.kind];
  }

  /**
   * What the picture is *for*, which differs by kind: a dial wears it on its
   * face, a sculpted figure is skinned with it, and everything else is working
   * from it.
   */
  function imageLabel(figure: Figure): string {
    if (figure.kind === 'dial') return 'Dial face';
    if (figure.kind === 'figure') return 'Model texture';
    return 'Reference image';
  }

  // -- Tabletop Simulator objects -----------------------------------------

  let ttsInputs: Record<string, HTMLInputElement | null> = $state({});

  /**
   * Parsed saves, keyed by figure. Held outside the document for the same
   * reason meshes are: the set stores the file, and this is a reading of it.
   */
  let tts = $state<Record<string, TtsSave>>({});
  const ttsKeys: Record<string, string> = {};
  let ttsPreviews = $state<Record<string, LoadedTtsPreview>>({});
  let ttsPreviewLoading = $state<Record<string, boolean>>({});
  let ttsPreviewErrors = $state<Record<string, string>>({});
  const ttsPreviewRuns: Record<string, number> = {};
  let ttsPreviewDestroyed = false;

  function ttsAsset(save: TtsSave): TtsPreviewAsset | null {
    return resolveTtsPreviewAsset(save.object);
  }

  /** Release browser-only assets whenever the attached save stops naming the
      preview they came from. The stored JSON itself is untouched. */
  function clearTtsPreview(id: string, evictAsset: TtsPreviewAsset | null = null): void {
    ttsPreviewRuns[id] = (ttsPreviewRuns[id] ?? 0) + 1;
    releaseTtsPreview(ttsPreviews[id] ?? null);
    if (evictAsset) clearTtsPreviewCache(evictAsset);
    delete ttsPreviews[id];
    delete ttsPreviewLoading[id];
    delete ttsPreviewErrors[id];
  }

  async function requestTtsPreview(figure: Figure): Promise<void> {
    const save = tts[figure.id];
    const asset = save ? ttsAsset(save) : null;
    if (!asset) return;

    const refreshing = Boolean(ttsPreviewErrors[figure.id] || ttsPreviews[figure.id]);
    if (refreshing) clearTtsPreviewCache(asset);

    const previous = ttsPreviews[figure.id];
    if (previous) releaseTtsPreview(previous);
    delete ttsPreviews[figure.id];
    delete ttsPreviewErrors[figure.id];

    const key = ttsPreviewAssetKey(asset);
    const run = (ttsPreviewRuns[figure.id] ?? 0) + 1;
    ttsPreviewRuns[figure.id] = run;
    ttsPreviewLoading[figure.id] = true;

    try {
      const loadedPreview = await loadTtsPreview(asset);
      const currentSave = tts[figure.id];
      const currentAsset = currentSave ? ttsAsset(currentSave) : null;
      if (
        ttsPreviewDestroyed ||
        ttsPreviewRuns[figure.id] !== run ||
        !currentAsset ||
        ttsPreviewAssetKey(currentAsset) !== key
      ) {
        releaseTtsPreview(loadedPreview);
        return;
      }
      ttsPreviews[figure.id] = loadedPreview;
    } catch (cause) {
      if (!ttsPreviewDestroyed && ttsPreviewRuns[figure.id] === run) {
        ttsPreviewErrors[figure.id] =
          cause instanceof Error ? cause.message : 'The TTS preview could not be loaded.';
      }
    } finally {
      if (!ttsPreviewDestroyed && ttsPreviewRuns[figure.id] === run) {
        delete ttsPreviewLoading[figure.id];
      }
    }
  }

  function removeBoxSkin(): void {
    supersedeUpload('set:box-skin');
    workshop.setBoxSkin(null);
  }

  function removeReference(id: FigureId): void {
    supersedeUpload(`figure:${id}:reference`);
    workshop.editFigure(id, (figure) => {
      figure.reference.source = null;
      figure.reference.label = '';
    });
  }

  function removeModel(id: FigureId): void {
    supersedeUpload(`figure:${id}:model`);
    workshop.editFigure(id, (figure) => (figure.model = null));
  }

  $effect(() => {
    for (const figure of figures) {
      const save = figure.ttsSave;
      if (!save?.source) {
        delete tts[figure.id];
        delete ttsKeys[figure.id];
        continue;
      }
      if (ttsKeys[figure.id] === save.source) continue;
      const previousSave = tts[figure.id];
      clearTtsPreview(figure.id, previousSave ? ttsAsset(previousSave) : null);
      ttsKeys[figure.id] = save.source;
      try {
        tts[figure.id] = parseTtsSave(atob(save.source.split(',')[1] ?? ''));
      } catch (cause) {
        error = cause instanceof Error ? cause.message : 'Could not read that file.';
        delete tts[figure.id];
      }
    }
  });

  async function pickTts(
    id: FigureId,
    event: Event & { currentTarget: HTMLInputElement }
  ): Promise<void> {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;

    const scope = set;
    const operation = uploadOperations.begin({
      setId: scope.id,
      targetKey: `figure:${id}:tts`,
      scope,
      figureId: id,
      name: file.name,
      size: file.size
    });
    const feedback = ++uploadFeedback;
    error = null;
    try {
      const text = await file.text();
      if (
        !uploadIsCurrent(operation) ||
        !figures.some((figure) => figure.id === operation.context.figureId)
      ) return;
      // Parsed first, so a file that is not one of these never reaches the set.
      parseTtsSave(text);
      const previousSave = tts[operation.context.figureId];
      clearTtsPreview(
        operation.context.figureId,
        previousSave ? ttsAsset(previousSave) : null
      );
      workshop.editFigure(operation.context.figureId, (figure) => {
        figure.ttsSave = {
          name: operation.context.name,
          source: `data:application/json;base64,${btoa(unescape(encodeURIComponent(text)))}`,
          size: operation.context.size
        };
      });
    } catch (cause) {
      if (
        feedback !== uploadFeedback ||
        !uploadIsCurrent(operation) ||
        !figures.some((figure) => figure.id === operation.context.figureId)
      ) return;
      error = cause instanceof Error ? cause.message : 'Could not read that file.';
    }
  }

  /** Edits go to the parsed copy and straight back into the stored file. */
  function editTts(id: string, mutate: (object: TtsSave['object']) => void): void {
    const save = tts[id];
    if (!save) return;
    const before = ttsAsset(save);
    const beforeKey = before ? ttsPreviewAssetKey(before) : null;
    mutate(save.object);
    const after = ttsAsset(save);
    const afterKey = after ? ttsPreviewAssetKey(after) : null;
    if (beforeKey !== afterKey) clearTtsPreview(id, before);
    const text = applyTtsEdits(save);
    const encoded = `data:application/json;base64,${btoa(unescape(encodeURIComponent(text)))}`;
    ttsKeys[id] = encoded;
    workshop.editFigure(id as FigureId, (figure) => {
      if (figure.ttsSave) figure.ttsSave = { ...figure.ttsSave, source: encoded, size: text.length };
    });
  }

  function saveTts(figure: Figure): void {
    const save = tts[figure.id];
    if (!save) return;
    saveExport({
      filename: figure.ttsSave?.name || `${slugify(figureLabel(figure), 'object')}.json`,
      mimeType: 'application/json',
      blob: new Blob([applyTtsEdits(save)], { type: 'application/json' })
    });
  }

  function removeTts(id: FigureId): void {
    supersedeUpload(`figure:${id}:tts`);
    const save = tts[id];
    clearTtsPreview(id, save ? ttsAsset(save) : null);
    workshop.editFigure(id, (figure) => (figure.ttsSave = null));
  }

  function removeFigure(figure: Figure): void {
    supersedeUpload(`figure:${figure.id}:reference`);
    supersedeUpload(`figure:${figure.id}:model`);
    supersedeUpload(`figure:${figure.id}:tts`);
    const save = tts[figure.id];
    clearTtsPreview(figure.id, save ? ttsAsset(save) : null);
    workshop.removeFigure(figure.id);
  }

  async function exportToken(figure: Figure): Promise<void> {
    exportingId = figure.id;
    error = null;
    try {
      saveExport(await exportTokenModel(figure));
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not build the model.';
    } finally {
      exportingId = null;
    }
  }

  onDestroy(() => {
    uploadOperations.invalidate();
    dialPreviewDestroyed = true;
    for (const id of Object.keys(dialPreviewRuns)) {
      dialPreviewRuns[id] = (dialPreviewRuns[id] ?? 0) + 1;
    }
    for (const dialPreview of Object.values(dialPreviews)) releaseFigurePreview(dialPreview);
    ttsPreviewDestroyed = true;
    for (const id of Object.keys(ttsPreviewRuns)) {
      ttsPreviewRuns[id] = (ttsPreviewRuns[id] ?? 0) + 1;
    }
    for (const loadedPreview of Object.values(ttsPreviews)) releaseTtsPreview(loadedPreview);
    for (const save of Object.values(tts)) {
      const asset = ttsAsset(save);
      if (asset) clearTtsPreviewCache(asset);
    }
  });
</script>

<!--
  A skin template, offered where the component that wears it is configured.
  Opened in a new tab because it leaves the app — the one place this otherwise
  offline thing reaches out, and a link rather than a fetch so it stays the
  author's choice.
-->
{#snippet skinLink(template: SkinTemplate, note: string)}
  <p class="hint">
    {note}
    <a class="skin-link" href={template.url} target="_blank" rel="noreferrer noopener">
      <Icon name="download" size={12} />
      {template.label}
    </a>
  </p>
{/snippet}

<div class="page scroll-y">
  <header class="head">
    <div>
      <span class="eyebrow">Set tool</span>
      <h1 class="title">Components</h1>
      <p class="lede">Miniatures, tokens, rulebooks and anything else that goes in the box.</p>
    </div>

    <div class="head-actions">
      <!--
        Presets first, and on their own row — these are specific tokens with
        their dimensions already decided, not another choice of kind, so they
        read as a distinct group rather than three more entries in the row
        below.
      -->
      <div class="action-row">
        <Button size="sm" onclick={addSidekickToken}>
          <Icon name="plus" size={13} />
          Sidekick token
        </Button>
        <Button size="sm" onclick={addMinionToken}>
          <Icon name="plus" size={13} />
          Minion token
        </Button>
        <Button size="sm" onclick={addThreatTrackToken}>
          <Icon name="plus" size={13} />
          Threat track token
        </Button>
      </div>

      <!--
        `token` itself is not here — every preset above already is one, so a
        blank one is one click from any of them (turn its dimensions down to
        whatever is wanted) rather than needing its own button too.
      -->
      <div class="action-row">
        {#each plainKindSegments as kind (kind.value)}
          <Button size="sm" onclick={() => add(kind.value)}>
            <Icon name="plus" size={13} />
            {kind.label}
          </Button>
        {/each}
        <Button size="sm" disabled={set.box.enabled} onclick={() => workshop.setBoxEnabled(true)}>
          <Icon name="plus" size={13} />
          Box
        </Button>
        <Button size="sm" disabled={showRulebooks || rulebooks.length > 0} onclick={() => (openedRulebookSetId = set.id)}>
          <Icon name="plus" size={13} />
          PDF
        </Button>
      </div>
    </div>
  </header>

  <div class="component-layout" class:with-tools={figures.length > 0}>
  {#if figures.length > 0}
    <section class="component-tools" aria-labelledby="component-tools-title">
      <div class="component-tools-heading">
        <h2 id="component-tools-title"><Icon name="search" size={18} /> Filter & sort</h2>
        <p class="component-count" role="status">Showing {visibleFigures.length} of {figures.length} components</p>
      </div>
      <div class="component-tool-fields">
        <label class="component-filter field">
          <span class="field-label">Filter by character</span>
          <Select value={characterFilter} options={filterOptions} onchange={(value) => (characterFilter = value)} />
        </label>
        <label class="component-sort field">
          <span class="field-label">Sort by</span>
          <Select value={sortBy} options={sortOptions} onchange={(value) => (sortBy = value)} />
        </label>
        {#if characterFilter !== 'all'}
          <Button size="sm" onclick={() => (characterFilter = 'all')}>Show all</Button>
        {/if}
      </div>
    </section>
  {/if}

  <div class="component-content">
  {#if error}<p class="error">{error}</p>{/if}

  {#if set.box.enabled}
    <section class="presentation-box">
      <Icon name="box" size={28} />
      <div>
        <h2>Presentation box</h2>
        <p>This rectangular box houses all the set’s cards, boards, pieces and rulebook PDFs in Tabletop Simulator. It is purely for presentation and does not affect gameplay.</p>
        <p class="hint">When exported, open the box in TTS to take out its contents.</p>
        <div class="box-skin">
          <p class="box-skin-title">Box skin</p>
          <p class="hint">The PSD marks the front, four sides and back. Hide its Guides layer, then export a {BOX_SKIN_WIDTH} × {BOX_SKIN_HEIGHT} PNG or JPEG to attach here.</p>
          <div class="box-skin-actions">
            <a class="skin-link" href="https://drive.google.com/file/d/1OjlXKhatBE12FXfv8B3GctTHFQxGl-p9/view?usp=sharing" target="_blank" rel="noreferrer noopener">
              <Icon name="download" size={12} />
              Open PSD template
            </a>
            <a class="skin-link" href="/assets/templates/box_skin_guide.png" target="_blank" rel="noreferrer noopener">Preview layout</a>
            <input bind:this={boxSkinInput} class="sr-only" type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg" onchange={pickBoxSkin} />
            <Button size="sm" onclick={() => boxSkinInput?.click()}>{set.box.skin ? 'Replace skin' : 'Attach skin'}</Button>
            <ImageLinkButton accept="image/png,image/jpeg,.png,.jpg,.jpeg" onimport={importBoxSkin} />
            {#if set.box.skin}
              <ConfirmAction
                label="Remove box skin"
                confirmText="Confirm remove"
                size="sm"
                onconfirm={removeBoxSkin}
              >
                Remove skin
              </ConfirmAction>
            {/if}
          </div>
          {#if set.box.skin}
            <p class="hint">Using {set.box.skin.label} on all six faces.</p>
          {:else}
            <p class="hint">{set.boxArt.source || usesAutomaticBoxArt(set) ? 'With no skin attached, the TTS export uses the set’s box art from Settings on the front and leaves the four sides and back plain.' : 'With no skin or box art in Settings, the TTS export leaves the entire box plain.'}</p>
          {/if}
        </div>
      </div>
      <Button size="sm" onclick={() => workshop.setBoxEnabled(false)}>Remove box</Button>
    </section>
  {/if}

  {#if showRulebooks || rulebooks.length > 0}
    <section class="rulebooks">
      <div class="rulebook-heading">
        <div>
          <h2>Rulebook PDFs</h2>
          <p class="hint">Attach finished rulebooks for readers and Tabletop Simulator.</p>
        </div>
        <label class="rulebook-upload">
          <Icon name="plus" size={13} />
          {addingRulebook ? 'Adding…' : 'Add PDF'}
          <input type="file" accept=".pdf,application/pdf" multiple disabled={addingRulebook} onchange={addRulebooks} />
        </label>
      </div>
      {#if rulebooks.length > 0}
        <ul class="rulebook-list">
          {#each rulebooks as book (book.id)}
            <li class="rulebook-row">
              <label class="field">
                <span class="field-label">Name</span>
                <TextInput value={book.name} oninput={(event) => workshop.editRulebook(book.id, (entry) => (entry.name = event.currentTarget.value))} />
              </label>
              <span class="rulebook-size">{(book.size / 1024 / 1024).toFixed(1)} MB</span>
              <span class="rulebook-links"><RulebookLinks {book} /></span>
              <ConfirmAction
                label="Remove {book.name}"
                variant="ghost"
                size="sm"
                iconOnly
                onconfirm={() => workshop.removeRulebook(book.id)}
              >
                <Icon name="trash" size={13} />
              </ConfirmAction>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="hint">No rulebook PDF attached yet.</p>
      {/if}
    </section>
  {/if}

  {#if figures.length === 0}
    <EmptyState
      icon="users"
      title="No figures or tokens listed"
      description="Track the miniatures and tokens your adventure needs, with reference art and model files."
    >
      {#snippet actions()}
        <Button variant="primary" onclick={() => add('figure')}>
          <Icon name="plus" size={13} />
          Add a figure
        </Button>
      {/snippet}
    </EmptyState>
  {:else if visibleFigures.length === 0}
    <EmptyState
      compact
      icon="users"
      title="No matching components"
      description="Choose another character or show all components."
    >
      {#snippet actions()}
        <Button size="sm" onclick={() => (characterFilter = 'all')}>Show all components</Button>
      {/snippet}
    </EmptyState>
  {:else}
    <ul class="list">
      {#each visibleFigures as figure (figure.id)}
        <li class="figure">
          <input
            bind:this={refInputs[figure.id]}
            class="sr-only"
            type="file"
            accept="image/*"
            onchange={(event) => pickReference(figure.id, event)}
          />
          <input
            bind:this={modelInputs[figure.id]}
            class="sr-only"
            type="file"
            accept=".stl,.obj,.3mf,.ply,model/*"
            onchange={(event) => pickModel(figure.id, event)}
          />
          <input
            bind:this={ttsInputs[figure.id]}
            class="sr-only"
            type="file"
            accept=".json,application/json"
            onchange={(event) => pickTts(figure.id, event)}
          />

          <button
            type="button"
            class="thumb"
            class:empty={!hasArtwork(figure.reference)}
            title="Choose reference art"
            onclick={() => refInputs[figure.id]?.click()}
          >
            {#if hasArtwork(figure.reference) && figure.reference.source}
              <img src={figure.reference.source} alt="" />
            {:else}
              <Icon name="image" size={18} />
            {/if}
          </button>

          <div class="fields">
            <div class="row">
              <TextInput
                value={figure.name}
                placeholder={namePlaceholder(figure)}
                oninput={(event) =>
                  workshop.editFigure(figure.id, (f) => (f.name = event.currentTarget.value))}
              />

              <Select
                value={figure.kind}
                options={kindSegments}
                onchange={(kind) =>
                  workshop.editFigure(figure.id, (f) => (f.kind = kind as FigureKind))}
              />

              <NumberInput
                value={figure.quantity}
                min={1}
                max={40}
                onchange={(quantity) =>
                  workshop.editFigure(figure.id, (f) => (f.quantity = quantity))}
              />
            </div>

            <div class="row single">
              <Select
                value={figure.characterId ?? ''}
                options={characterOptions}
                onchange={(next) =>
                  workshop.editFigure(
                    figure.id,
                    (f) => (f.characterId = next === '' ? null : (next as never))
                  )}
              />
            </div>

            <!--
              The sources a component is made from, each labelled with what it is
              for so the three are not a row of near-identical buttons. A health
              dial supplies its own model and script, so it is only ever a face.
            -->
            <div class="sources">
              <div class="source">
                <span class="source-label">{imageLabel(figure)}</span>
                {#if hasArtwork(figure.reference)}
                  <span class="source-value" title={figure.reference.label || imageLabel(figure)}>
                    {figure.reference.label || imageLabel(figure)}
                  </span>
                  <button
                    type="button"
                    class="ghost"
                    title="Replace image"
                    aria-label="Replace image"
                    onclick={() => refInputs[figure.id]?.click()}
                  >
                    <Icon name="upload" size={12} />
                  </button>
                  <ImageLinkButton
                    iconOnly
                    variant="ghost"
                    accept="image/*"
                    onimport={(file) => importReference(figure.id, file)}
                  />
                  <ConfirmAction
                    label="Remove {imageLabel(figure)}"
                    variant="ghost"
                    size="sm"
                    iconOnly
                    onconfirm={() => removeReference(figure.id)}
                  >
                    <Icon name="minus" size={12} />
                  </ConfirmAction>
                {:else}
                  <button
                    type="button"
                    class="ghost wide"
                    onclick={() => refInputs[figure.id]?.click()}
                  >
                    <Icon name="image" size={12} />
                    {isDial(figure) ? 'Attach the dial face' : 'Attach an image'}
                  </button>
                  <ImageLinkButton
                    iconOnly
                    variant="ghost"
                    accept="image/*"
                    onimport={(file) => importReference(figure.id, file)}
                  />
                {/if}
              </div>

              <!--
                A build turns a token into a generated prism, so its model and
                TTS-save controls would only compete with it — they show only
                when the build is off. A dial has neither; it is its own model.
              -->
              {#if !isDial(figure) && !figure.token.enabled}
                <!-- A sculpt to print or drop into Tabletop Simulator. -->
                <div class="source">
                  <span class="source-label">3D model</span>
                  {#if figure.model}
                    <span class="source-value" title={figure.model.name}>{figure.model.name}</span>
                    <span class="model-size numeric">{formatSize(figure.model.size)}</span>
                    <ConfirmAction
                      label="Remove 3D model from {figureLabel(figure)}"
                      variant="ghost"
                      size="sm"
                      iconOnly
                      onconfirm={() => removeModel(figure.id)}
                    >
                      <Icon name="minus" size={12} />
                    </ConfirmAction>
                  {:else}
                    <button
                      type="button"
                      class="ghost wide"
                      onclick={() => modelInputs[figure.id]?.click()}
                    >
                      <Icon name="upload" size={12} />
                      Attach an STL or OBJ
                    </button>
                  {/if}
                </div>

                <!--
                  A ready-made Tabletop Simulator object, kept whole and edited in
                  the few places that decide what the component *is*. Its settings
                  appear below once attached. See `models/tts.ts`.
                -->
                <div class="source">
                  <span class="source-label">TTS object</span>
                  {#if figure.ttsSave}
                    <span class="source-value" title={figure.ttsSave.name}>{figure.ttsSave.name}</span>
                    <span class="model-size numeric">{formatSize(figure.ttsSave.size)}</span>
                    <ConfirmAction
                      label="Remove Tabletop Simulator object from {figureLabel(figure)}"
                      variant="ghost"
                      size="sm"
                      iconOnly
                      onconfirm={() => removeTts(figure.id)}
                    >
                      <Icon name="minus" size={12} />
                    </ConfirmAction>
                  {:else}
                    <button type="button" class="ghost wide" onclick={() => ttsInputs[figure.id]?.click()}>
                      <Icon name="upload" size={12} />
                      Attach a .json save
                    </button>
                  {/if}
                </div>
              {/if}
            </div>

            {#if isDial(figure)}
              <!--
                The dial's settings beside the instructions that come with it:
                its starting health is the author's, the instructions are the
                component's own and are the same on every dial.
              -->
              <div class="notes">
                <div class="note-block">
                  <label class="field">
                    <span class="block-title">Starting health</span>
                    <NumberInput
                      ariaLabel="Starting health"
                      prominent
                      value={figure.dialRange.max}
                      min={1}
                      max={99}
                      onchange={(max) =>
                        workshop.editFigure(figure.id, (f) => (f.dialRange.max = max))}
                    />
                  </label>

                  <p class="hint">
                    The dial and its controls are built in — it counts from
                    0 to {figure.dialRange.max} and starts full.
                  </p>
                </div>

                <div class="note-stack">
                  <div class="note-block">
                    <span class="block-title">On the table</span>
                    <p class="hint">
                      The portrait disc is {HEALTH_DIAL_MODEL_SIZE_MM.width.toFixed(1)}mm
                      wide; the complete component, including its controls, is
                      {' '}{HEALTH_DIAL_MODEL_SIZE_MM.length.toFixed(1)}mm long. Click
                      the right panel to gain health, the left panel to lose it, and
                      the RESET tab to return to full. Alt-clicking either panel also
                      resets it.
                    </p>
                  </div>

                  <div class="note-block">
                    <span class="block-title">Credit</span>
                    <p class="hint">Health Dial created by Jack North.</p>
                  </div>
                </div>

                <div class="note-block">
                  <span class="block-title">Face art</span>

                  <div class="field" role="group" aria-label="Dial face colour">
                    <span class="field-label">Face colour</span>
                    <ColorInput
                      value={figure.token.rimColor === HEALTH_DIAL_RIM
                        ? undefined
                        : figure.token.rimColor}
                      inherited={HEALTH_DIAL_RIM}
                      origin="the stock dial"
                      onchange={(color) =>
                        workshop.editFigure(
                          figure.id,
                          (f) => (f.token.rimColor = color ?? HEALTH_DIAL_RIM)
                        )}
                    />
                    <p class="hint">Fills both faces when no artwork is attached.</p>
                  </div>

                  <Switch
                    label="Two-sided art"
                    hint="Use separate front and back artwork, or attach a flattened copy of the complete dial-skin PSD. Off, one picture is repeated on both faces."
                    checked={figure.token.twoSided}
                    onchange={(twoSided) =>
                      workshop.editFigure(figure.id, (f) => (f.token.twoSided = twoSided))}
                  />

                  {#if figure.token.twoSided}
                    <p class="hint">
                      The new template is a 1024 × 2048 portrait atlas: front face
                      above, back face below, with the counter and reset textures in
                      the centre. Hide its Guides layer before exporting a flattened
                      PNG. Existing horizontal front|back images remain supported.
                    </p>
                  {:else}
                    <p class="hint">
                      One picture, shown the same on the front and the back. Turn on
                      two-sided art to paint the disc's two faces separately.
                    </p>
                  {/if}

                  {@render skinLink(HEALTH_DIAL_SKIN_TWO_SIDED, 'Use this to paint the complete two-sided dial skin.')}
                </div>
              </div>
            {/if}

            <!--
              A token built here from the picture: a flat prism the reference art
              wraps onto. A miniature or a piece with a sculpt turns this off and
              attaches a model instead; a token and a game piece start with it on.
              Hidden for a dial, which is its own fixed model.
            -->
            {#if !isDial(figure)}
              <div class="build">
                <Switch
                  label="Build a token from the image"
                  hint="A flat disc or polygon carrying the reference art, for the table or for Tabletop Simulator."
                  checked={figure.token.enabled}
                  onchange={(enabled) =>
                    workshop.editFigure(figure.id, (f) => (f.token.enabled = enabled))}
                />

                {#if figure.token.enabled}
                  <p class="hint">
                    Circle and Polygon are regular shapes.
                    <strong>Silhouette</strong> traces the piece's outline straight
                    from the picture's own transparency — a sword, a skull, anything
                    irregular — so the token isn't stuck being round or
                    straight-sided.
                  </p>

                  <div class="token-fields">
                    <label class="field">
                      <span class="field-label">Shape</span>
                      <Select
                        value={figure.token.shape}
                        options={shapeOptions}
                        onchange={(shape) =>
                          workshop.editFigure(
                            figure.id,
                            (f) => (f.token.shape = shape as TokenShape)
                          )}
                      />
                    </label>

                    {#if figure.token.shape === 'polygon'}
                      <label class="field">
                        <span class="field-label">Sides</span>
                        <NumberInput
                          value={figure.token.sides}
                          min={MIN_POLYGON_SIDES}
                          max={MAX_POLYGON_SIDES}
                          onchange={(sides) =>
                            workshop.editFigure(figure.id, (f) => (f.token.sides = sides))}
                        />
                      </label>
                    {/if}

                    <label class="field">
                      <span class="field-label">{sidesLabel(figure)}</span>
                      <NumberInput
                        value={figure.token.diameterMm}
                        min={5}
                        max={200}
                        onchange={(mm) =>
                          workshop.editFigure(figure.id, (f) => (f.token.diameterMm = mm))}
                      />
                    </label>

                    <!--
                      A polygon's second axis, so 5 and 6 sides are not the only
                      way to get something other than a circle out of this — a
                      4-sided polygon at equal Width and Length is a square,
                      because a *regular* polygon is the only kind the shape
                      picker above can make on its own; unequal is what turns
                      that square into a rectangle, and does the same to any
                      other side count (an elongated hexagon, say). Circle has
                      no equivalent field: there is no elliptical token, only a
                      round one. A silhouette reads this too — it is the frame
                      the picture is traced and fitted into, not a shape of its
                      own, so leaving it square is what keeps a wide cut-out
                      from coming out narrower than Width says.
                    -->
                    {#if figure.token.shape !== 'circle'}
                      <label class="field">
                        <span class="field-label">Length</span>
                        <NumberInput
                          value={figure.token.lengthMm}
                          min={5}
                          max={200}
                          onchange={(mm) =>
                            workshop.editFigure(figure.id, (f) => (f.token.lengthMm = mm))}
                        />
                      </label>
                    {/if}

                    <label class="field">
                      <span class="field-label">Thickness</span>
                      <NumberInput
                        value={figure.token.thicknessMm}
                        min={1}
                        max={30}
                        onchange={(mm) =>
                          workshop.editFigure(figure.id, (f) => (f.token.thicknessMm = mm))}
                      />
                    </label>

                    <!--
                      Shown whenever there is no image to make `twoSided`
                      meaningful — without art the whole piece is this one
                      colour, so the control that reaches it must stay
                      reachable regardless of that switch.
                    -->
                    {#if !figure.token.twoSided || !hasArtwork(figure.reference)}
                      <label class="field">
                        <span class="field-label">
                          {hasArtwork(figure.reference) ? 'Rim' : 'Colour'}
                        </span>
                        <ColorInput
                          value={figure.token.rimColor === TOKEN_RIM_COLOR
                            ? undefined
                            : figure.token.rimColor}
                          inherited={TOKEN_RIM_COLOR}
                          origin="the stock rim"
                          onchange={(color) =>
                            workshop.editFigure(
                              figure.id,
                              (f) => (f.token.rimColor = color ?? TOKEN_RIM_COLOR)
                            )}
                        />
                      </label>
                    {/if}

                    <!--
                      Reuses `ArtworkPanel`'s own Scale bounds (0.2..4, neutral
                      1) for the same reason it reuses `ArtTransform.scale`
                      itself: one field, one set of bounds, wherever an author
                      turns it. Shown for two-sided art too, now that
                      `buildTwoSidedTexture` fits rather than stretches a
                      source that is not already 2:1 — the same zoom-past-fit
                      this already does for one-sided art.
                    -->
                    {#if hasArtwork(figure.reference)}
                      <div class="field">
                        <Slider
                          label="Zoom"
                          value={figure.reference.transform.scale}
                          min={0.2}
                          max={4}
                          step={0.01}
                          neutral={1}
                          format={(value) => `${Math.round(value * 100)}%`}
                          onchange={(scale) =>
                            workshop.setTransform({ entity: 'figure', id: figure.id }, { scale })}
                        />
                      </div>
                    {/if}

                    <!--
                      Lower (toward the left) follows the picture's edge more
                      closely, at more points — the right value is
                      image-dependent (a hard-edged logo wants little
                      smoothing, a feathered painting wants more), so this is
                      the knob an author with a fussy trace actually has.
                    -->
                    {#if figure.token.shape === 'silhouette'}
                      <div class="field">
                        <Slider
                          label="Outline detail"
                          value={figure.token.outlineDetail}
                          min={MIN_OUTLINE_DETAIL}
                          max={MAX_OUTLINE_DETAIL}
                          step={0.25}
                          neutral={1.5}
                          format={(value) => value.toFixed(2)}
                          onchange={(detail) =>
                            workshop.editFigure(figure.id, (f) => (f.token.outlineDetail = detail))}
                        />
                      </div>
                    {/if}
                  </div>

                  {#if figure.token.shape === 'silhouette'}
                    <p class="hint">
                      {#if !hasArtwork(figure.reference)}
                        A silhouette is traced from the picture's transparency. Attach a cut-out
                        PNG.
                      {:else if tracingOutline[figure.id]}
                        Tracing the outline…
                      {:else if figure.token.outline}
                        {#if looksLikeFullFrame(figure.token.outline)}
                          This picture has no transparent background — the token will be a
                          rectangle. Use a PNG with the background cut out.
                        {:else}
                          Outline: {figure.token.outline.points.length / 2} points.
                        {/if}
                      {:else}
                        Could not trace this picture's outline — try a cleaner cut-out.
                      {/if}
                    </p>
                  {/if}

                  <Switch
                    label="Two-sided art"
                    hint="The image is two faces side by side — front on the left, back on the right — wrapped one to each side. Off, the one picture is shown on both."
                    checked={figure.token.twoSided}
                    onchange={(twoSided) =>
                      workshop.editFigure(figure.id, (f) => (f.token.twoSided = twoSided))}
                  />

                  <div class="notes">
                    <div class="note-block">
                      <span class="block-title">This piece</span>
                      <p class="hint">
                        {#if figure.token.shape === 'circle'}
                          Circle,
                        {:else if figure.token.shape === 'polygon'}
                          {figure.token.sides}-sided polygon,
                        {:else}
                          Silhouette traced from the image,
                        {/if}
                        {#if figure.token.shape !== 'circle' && figure.token.lengthMm !== figure.token.diameterMm}
                          {figure.token.diameterMm}mm wide by {figure.token.lengthMm}mm long
                        {:else}
                          {figure.token.diameterMm}mm across
                        {/if}
                        and {figure.token.thicknessMm}mm thick. Exports as an OBJ, its
                        material and a texture, with a note on importing it.
                      </p>
                    </div>

                    <div class="note-block">
                      <span class="block-title">Painting it</span>
                      {#if !hasArtwork(figure.reference)}
                        <p class="hint">
                          No image attached, so every face and the edge export as one
                          plain fill of the colour above — a marker that needs no
                          picture to render correctly in Tabletop Simulator. Attach an
                          image to put art on it instead.
                        </p>
                      {:else if figure.token.shape === 'silhouette'}
                        <p class="hint">
                          The traced outline cuts away everything the picture did not
                          reach, so the rim colour above only ever shows on the piece's
                          own edge — never the face.
                          {#if figure.token.twoSided}
                            Two-sided art still splits left (front) and right (back), the
                            same as any other piece — the traced outline itself always
                            comes from the front half.
                          {/if}
                        </p>
                      {:else if figure.token.twoSided}
                        <p class="hint">
                          The image is read as two squares side by side — the left one
                          goes on top, the right on the underside — and the pixel at the
                          dead centre is what paints the piece's edge.
                        </p>
                        {@render skinLink(TOKEN_SKIN, 'The template has all three marked.')}
                      {:else}
                        <p class="hint">
                          One square, the piece's outline inscribed in it, shown on both
                          faces. The rim colour above fills the edge. Turn on two-sided
                          art to give the underside its own picture.
                        </p>
                        {@render skinLink(TOKEN_SKIN, 'The two-sided template, for when you do.')}
                      {/if}
                    </div>
                  </div>

                  <div class="build-actions">
                    <Button
                      size="sm"
                      disabled={exportingId === figure.id}
                      onclick={() => exportToken(figure)}
                    >
                      <Icon name="download" size={13} />
                      {exportingId === figure.id ? 'Building…' : 'Export model'}
                    </Button>
                    {#if !hasArtwork(figure.reference)}
                      <span class="hint">
                        No image attached — exports as a solid fill of the colour below.
                      </span>
                    {/if}
                  </div>
                {/if}
              </div>
            {/if}
          </div>

          <ConfirmAction
            label="Remove {figureLabel(figure)}"
            variant="ghost"
            size="sm"
            iconOnly
            onconfirm={() => removeFigure(figure)}
          >
            <Icon name="trash" size={13} />
          </ConfirmAction>

          {#if figure.ttsSave}
            {@const save = tts[figure.id]}
            {#if save}
            {@const asset = ttsAsset(save)}
            <div class="tts">
              <div class="tts-head">
                <span class="tts-kind">{save.object.kind.replace(/_/g, ' ')}</span>
                {#if save.objectCount > 1}
                  <span class="hint">
                    {save.objectCount} objects in the file — the first is the one shown.
                  </span>
                {/if}
                <div class="tts-actions">
                  {#if asset}
                    <Button
                      size="sm"
                      disabled={Boolean(ttsPreviewLoading[figure.id])}
                      onclick={() => requestTtsPreview(figure)}
                    >
                      <Icon name="eye" size={13} />
                      {ttsPreviewLoading[figure.id]
                        ? 'Loading…'
                        : ttsPreviewErrors[figure.id]
                          ? 'Retry preview'
                          : ttsPreviews[figure.id]
                            ? 'Reload preview'
                            : 'Load preview'}
                    </Button>
                  {/if}
                  <Button size="sm" onclick={() => saveTts(figure)}>
                    <Icon name="download" size={13} />
                    Save JSON
                  </Button>
                </div>
              </div>

              <div class="token-fields">
                <label class="field">
                  <span class="field-label">Name in game</span>
                  <TextInput
                    value={save.object.nickname}
                    oninput={(event) => editTts(figure.id, (o) => (o.nickname = event.currentTarget.value))}
                  />
                </label>
                <label class="field">
                  <span class="field-label">Description</span>
                  <TextInput
                    value={save.object.description}
                    oninput={(event) =>
                      editTts(figure.id, (o) => (o.description = event.currentTarget.value))}
                  />
                </label>
              </div>

              <!--
                The model and its skin are hosted, not embedded — Tabletop
                Simulator fetches them by URL. Point them at your own uploads
                and the component is yours.
              -->
              {#if asset?.type === 'obj'}
                <div class="token-fields">
                  <label class="field">
                    <span class="field-label">Model URL</span>
                    <TextInput
                      value={save.object.meshUrl}
                      oninput={(event) =>
                        editTts(figure.id, (o) => (o.meshUrl = event.currentTarget.value))}
                    />
                  </label>
                  <label class="field">
                    <span class="field-label">Texture URL</span>
                    <TextInput
                      value={save.object.diffuseUrl}
                      oninput={(event) =>
                        editTts(figure.id, (o) => (o.diffuseUrl = event.currentTarget.value))}
                    />
                  </label>
                </div>
                <p class="hint">
                  Load preview fetches these hosted files for this editing session only.
                </p>
              {:else if asset?.type === 'token'}
                <div class="source">
                  <span class="source-label">Token image</span>
                  <span class="source-value" title={asset.imageUrl}>
                    {asset.imageUrl || 'No image URL in this object'}
                  </span>
                </div>
                <p class="hint">
                  The preview approximates the Custom Token outline from that image.
                </p>
              {:else}
                <p class="hint">
                  This object has no Custom Model OBJ or Custom Token image the browser can draw.
                </p>
              {/if}

              {#if asset}
                <p class="hint">
                  Loading it contacts the asset host named in the JSON. Lua and scripted controls
                  render only in Tabletop Simulator.
                </p>
              {/if}

              {#if ttsPreviewErrors[figure.id]}
                <p class="tts-preview-status failed" role="alert">
                  {ttsPreviewErrors[figure.id]}
                </p>
              {:else if ttsPreviews[figure.id]?.warning}
                <p class="tts-preview-status" role="status">
                  {ttsPreviews[figure.id]?.warning}
                </p>
              {/if}

              {#if save.object.config.length > 0}
                <span class="field-label">Script settings</span>
                <div class="token-fields">
                  {#each save.object.config as entry, index (entry.key)}
                    <label class="field">
                      <span class="field-label">{entry.key.replace(/_/g, ' ').toLowerCase()}</span>
                      {#if typeof entry.value === 'boolean'}
                        <Switch
                          label={entry.key}
                          checked={entry.value}
                          onchange={(next) =>
                            editTts(figure.id, (o) => {
                              const target = o.config[index];
                              if (target) target.value = next;
                            })}
                        />
                      {:else if typeof entry.value === 'number'}
                        <NumberInput
                          value={entry.value}
                          min={-9999}
                          max={9999}
                          onchange={(next) =>
                            editTts(figure.id, (o) => {
                              const target = o.config[index];
                              if (target) target.value = next;
                            })}
                        />
                      {:else}
                        <TextInput
                          value={entry.value}
                          oninput={(event) => {
                            const next = event.currentTarget.value;
                            editTts(figure.id, (o) => {
                              const target = o.config[index];
                              if (target) target.value = next;
                            });
                          }}
                        />
                      {/if}
                    </label>
                  {/each}
                </div>
              {/if}
            </div>
            {/if}
          {/if}

          {#if preview(figure)}
            {@const shown = preview(figure)}
            <div class="preview">
              <ModelViewer
                mesh={shown?.mesh ?? null}
                texture={shown?.texture ?? null}
                annotations={shown?.annotations ?? []}
                millimetresPerUnit={shown?.millimetresPerUnit ?? null}
                approximateScale={shown?.approximateScale ?? false}
              />
            </div>
          {:else if figure.model && !isViewableModel(figure.model.name)}
            <p class="preview-note">
              {figure.model.name} is stored with the set, but only STL and OBJ can be shown here.
            </p>
          {/if}

          <!-- Notes sit below the preview, out of the way of what the piece is. -->
          {#if !isDial(figure)}
            <div class="notes-row">
              <TextArea
                value={figure.notes}
                rows={2}
                placeholder="Sculpt notes, base size, print settings…"
                oninput={(event) =>
                  workshop.editFigure(figure.id, (f) => (f.notes = event.currentTarget.value))}
              />
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
  </div>
  </div>
</div>

<style>
  .presentation-box {
    display: flex;
    align-items: flex-start;
    gap: var(--space-4);
    max-width: 880px;
    padding: var(--space-5);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-lg);
    background: var(--surface-base);
  }

  .presentation-box > div { flex: 1 1 auto; min-width: 0; }
  .presentation-box h2 { margin: 0 0 var(--space-2); font-size: var(--text-lg); }
  .presentation-box p { margin: 0 0 var(--space-2); font-size: var(--text-sm); color: var(--text-secondary); }
  .presentation-box .hint { font-size: var(--text-xs); color: var(--text-muted); }
  .box-skin { margin-top: var(--space-4); }
  .box-skin .box-skin-title { margin-bottom: var(--space-1); font-weight: var(--weight-semibold); color: var(--text-primary); }
  .box-skin-actions { display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-3); margin-block: var(--space-2); }
  .box-skin-actions .skin-link { margin-top: 0; }
  .rulebooks {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    max-width: 880px;
    padding: var(--space-5);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-lg);
    background: var(--surface-base);
  }

  .rulebook-heading,
  .rulebook-row,
  .rulebook-links {
    display: flex;
    align-items: center;
    gap: var(--space-4);
  }

  .rulebook-heading { justify-content: space-between; }
  .rulebook-heading h2 { margin: 0; font-size: var(--text-lg); }
  .rulebook-heading p { margin: var(--space-1) 0 0; }
  .rulebook-upload {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    cursor: pointer;
    white-space: nowrap;
    color: var(--text-accent, var(--text-secondary));
  }
  .rulebook-upload:focus-within { border-radius: var(--radius-sm); box-shadow: var(--focus-ring); }
  .rulebook-upload input { position: absolute; width: 1px; height: 1px; opacity: 0; }
  .rulebook-list { display: flex; flex-direction: column; gap: var(--space-3); margin: 0; padding: 0; list-style: none; }
  .rulebook-row { flex-wrap: wrap; padding-top: var(--space-3); border-top: 1px solid var(--border-subtle); }
  .rulebook-row .field { flex: 1 1 220px; }
  .rulebook-size { font-size: var(--text-xs); color: var(--text-muted); }
  .rulebook-links { font-size: var(--text-sm); }
  .page {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    padding: var(--space-7) var(--space-8) var(--space-10);
  }

  .head {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: var(--space-5);
  }

  .head-actions {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: var(--space-2);
  }

  .action-row {
    display: flex;
    gap: var(--space-2);
  }

  .eyebrow {
    font-size: var(--text-2xs);
    font-weight: var(--weight-semibold);
    letter-spacing: var(--tracking-caps);
    text-transform: uppercase;
    color: var(--text-muted);
  }

  .title {
    font-family: var(--font-display);
    font-size: var(--text-2xl);
    font-weight: var(--weight-semibold);
    letter-spacing: var(--tracking-tight);
    color: var(--text-primary);
  }

  .lede {
    font-size: var(--text-sm);
    color: var(--text-muted);
  }

  .error {
    font-size: var(--text-xs);
    color: var(--danger);
  }

  .component-layout {
    display: grid;
    flex: none;
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
    gap: var(--space-5);
  }

  .component-content {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    min-width: 0;
  }

  .component-tools {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: var(--space-4);
    max-width: 880px;
    padding: var(--space-5);
    border: 1px solid var(--border-accent);
    border-inline-start: 4px solid var(--accent);
    border-radius: var(--radius-lg);
    background: color-mix(in oklab, var(--accent) 8%, var(--surface-raised));
    box-shadow: var(--shadow-md);
  }

  .component-tools-heading {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2) var(--space-4);
  }

  .component-tools-heading h2 {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: 0;
    font-size: var(--text-md);
    font-weight: var(--weight-semibold);
    color: var(--text-primary);
  }

  .component-tools-heading :global(.icon) {
    color: var(--text-accent);
  }

  .component-tool-fields {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: var(--space-3);
  }

  .component-tool-fields .field-label {
    font-size: var(--text-sm);
    font-weight: var(--weight-semibold);
    color: var(--text-secondary);
  }

  .component-tool-fields :global(select) {
    min-height: var(--touch-target);
    font-size: var(--text-base);
    background: var(--surface-raised);
  }

  .component-tool-fields :global(.btn) {
    min-height: var(--touch-target);
  }

  .component-filter {
    flex: 2 1 200px;
    min-width: 0;
  }

  .component-sort {
    flex: 1 1 180px;
    min-width: 0;
  }

  .component-count {
    margin: 0;
    padding: var(--space-1) var(--space-3);
    border: 1px solid var(--border-accent);
    border-radius: var(--radius-full);
    background: var(--surface-raised);
    font-size: var(--text-sm);
    color: var(--text-secondary);
  }

  .list {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    max-width: 880px;
  }

  /*
   * Three columns for the row, and the preview spans all of them underneath —
   * a model wants the width, and putting it in a fourth column would squeeze
   * the fields it is meant to be read alongside.
   */
  .figure {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: start;
    gap: var(--space-4);
    padding: var(--space-4);
    border-radius: var(--radius-lg);
    background: var(--surface-base);
    border: 1px solid var(--border-subtle);
  }

  .preview,
  .preview-note,
  .notes-row {
    grid-column: 1 / -1;
  }

  .preview-note {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
  }

  /* -- building a token -------------------------------------------------- */
  .build {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding-top: var(--space-3);
    border-top: 1px solid var(--border-subtle);
  }

  .token-fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
    gap: var(--space-3);
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 0;
  }

  .field-label {
    font-size: var(--text-xs);
    color: var(--text-tertiary);
  }

  /* -- health dial: its settings, and what it comes with ----------------- */
  .notes {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: var(--space-3);
    align-items: start;
  }

  .note-block {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-3);
    border-radius: var(--radius-md);
    background: var(--surface-inset);
    border: 1px solid var(--border-subtle);
  }

  .note-stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }

  .block-title {
    font-size: var(--text-2xs);
    letter-spacing: var(--tracking-caps);
    text-transform: uppercase;
    color: var(--text-tertiary);
  }

  /* Sits on its own line under the copy it belongs to, not run into it. */
  .skin-link {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    margin-top: var(--space-1);
    color: var(--text-accent, var(--text-secondary));
    text-decoration: none;
    border-bottom: 1px solid currentColor;
  }

  .skin-link:hover {
    color: var(--text-primary);
  }

  /* -- a Tabletop Simulator object --------------------------------------- */
  .tts {
    grid-column: 1 / -1;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-4);
    border-radius: var(--radius-md);
    background: var(--surface-inset);
    border: 1px solid var(--border-subtle);
  }

  .tts-head {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }

  .tts-kind {
    font-size: var(--text-xs);
    letter-spacing: var(--tracking-caps);
    text-transform: uppercase;
    color: var(--text-secondary);
  }

  .tts-actions {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }

  .tts-preview-status {
    margin: 0;
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-sm);
    background: var(--surface-base);
    color: var(--warning);
    font-size: var(--text-xs);
  }

  .tts-preview-status.failed {
    color: var(--danger);
  }

  .build-actions {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    flex-wrap: wrap;
  }

  .hint {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
    line-height: var(--leading-normal);
  }

  .thumb {
    display: grid;
    place-items: center;
    width: 72px;
    height: 72px;
    border-radius: var(--radius-md);
    overflow: hidden;
    background: var(--surface-inset);
    border: 1px solid var(--border-default);
    color: var(--text-muted);
  }

  .thumb.empty {
    border-style: dashed;
  }

  .thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .fields {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 0;
  }

  .row {
    display: grid;
    grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-2);
  }

  .row.single {
    grid-template-columns: minmax(0, 1fr);
  }

  /* -- sources: image, model, TTS object --------------------------------- */
  .sources {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .source {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    height: 32px;
    padding-inline: var(--space-2);
    border-radius: var(--radius-sm);
    background: var(--surface-inset);
    border: 1px solid var(--border-default);
  }

  /* The fixed leading word that says what this source is for. */
  .source-label {
    flex: 0 0 5.5rem;
    font-size: var(--text-2xs);
    letter-spacing: var(--tracking-wide);
    text-transform: uppercase;
    color: var(--text-tertiary);
  }

  .source-value {
    flex: 1 1 auto;
    min-width: 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .model-size {
    font-size: var(--text-2xs);
    color: var(--text-muted);
  }

  .ghost {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-1);
    height: 22px;
    padding-inline: var(--space-2);
    border-radius: var(--radius-xs);
    font-size: var(--text-2xs);
    color: var(--text-muted);
    transition:
      background-color var(--duration-fast) var(--ease-out),
      color var(--duration-fast) var(--ease-out);
  }

  .ghost.wide {
    width: 100%;
  }

  /* Beside a source label, the attach button takes the rest of the row. */
  .source .ghost.wide {
    flex: 1 1 auto;
    width: auto;
  }

  .ghost:hover {
    background: var(--surface-hover);
    color: var(--text-primary);
  }

  /* A top-sticking toolbar would keep obscuring the long component editors. */
  @container home (min-width: 1160px) {
    .component-layout.with-tools {
      grid-template-columns: minmax(0, 1fr) 280px;
    }

    .with-tools .component-tools {
      grid-column: 2;
      grid-row: 1;
      position: sticky;
      top: 0;
      min-width: 0;
    }

    .with-tools .component-content {
      grid-column: 1;
      grid-row: 1;
    }

    .component-tool-fields {
      flex-direction: column;
      align-items: stretch;
    }

    .component-filter,
    .component-sort {
      flex: none;
    }
  }

  @media (max-width: 760px) {
    .page {
      padding-inline: var(--space-5);
    }

    .head {
      flex-direction: column;
      align-items: stretch;
    }

    .head-actions {
      align-items: stretch;
    }

    .action-row {
      flex-wrap: wrap;
    }
  }

  @media (max-width: 640px) {
    .component-tools {
      padding: var(--space-4);
    }

    .presentation-box {
      flex-direction: column;
      padding: var(--space-4);
    }

    .presentation-box > :global(.btn) {
      align-self: flex-start;
    }

    .rulebooks {
      padding: var(--space-4);
    }

    .rulebook-heading {
      flex-direction: column;
      align-items: flex-start;
    }

    .rulebook-row .field {
      flex-basis: 100%;
    }

    .rulebook-links {
      flex-wrap: wrap;
    }

    /* The fixed thumbnail and remove target otherwise leave the form no usable width. */
    .figure {
      grid-template-columns: auto minmax(0, 1fr);
      gap: var(--space-3);
      padding: var(--space-3);
    }

    .thumb {
      grid-column: 1;
      grid-row: 1;
    }

    .fields {
      grid-column: 1 / -1;
      grid-row: 2;
    }

    .figure > :global(.btn) {
      grid-column: 2;
      grid-row: 1;
      justify-self: end;
    }

    .row {
      grid-template-columns: minmax(0, 1fr);
      align-items: stretch;
    }

    .notes {
      grid-template-columns: minmax(0, 1fr);
    }

    .source {
      height: auto;
      flex-wrap: wrap;
      padding-block: var(--space-2);
    }

    .source-label {
      flex: 1 0 100%;
    }

    .tts {
      padding: var(--space-3);
    }

    .tts-head {
      align-items: flex-start;
      flex-wrap: wrap;
    }

    .tts-actions {
      width: 100%;
      margin-left: 0;
      flex-wrap: wrap;
    }
  }

  @media (hover: none), (any-pointer: coarse) {
    .source {
      height: auto;
      min-height: calc(var(--touch-target) + 2px);
    }

    .ghost {
      min-width: var(--touch-target);
      min-height: var(--touch-target);
    }

    .rulebook-upload,
    .skin-link,
    .rulebook-links :global(a) {
      min-height: var(--touch-target);
    }

    .rulebook-upload,
    .rulebook-links :global(a) {
      padding-inline: var(--space-2);
    }

    .rulebook-links :global(a) {
      display: inline-flex;
      align-items: center;
    }
  }

</style>
