/**
 * The application store.
 *
 * One document is open at a time — a set *is* the file. `$state` is deeply
 * reactive, so editors bind straight into the document for field-level edits
 * and the sidebar, workspace and preview all follow from the same object.
 * The commands here cover the structural changes (create, re-parent, delete)
 * that a form field cannot express.
 *
 * Nothing derived is ever stored: `outline`, `stats` and the resolved preview
 * theme are all `$derived` from the document, so they cannot drift out of sync
 * with it.
 *
 * One rule about mutation: a component may `bind:` into an object it read from
 * the store itself, but anything handed across a component boundary is edited
 * through a command here, addressed by a typed reference rather than by object
 * identity. That keeps shared editors (style, artwork) from mutating props
 * they do not own.
 */
import { createAdventureMap } from '$lib/map/types';
import type { AdventureMap, AdventureMapId } from '$lib/map/types';
import { applyEntries } from '$lib/sets/contribution';
import type { ChangeEntry } from '$lib/sets/contribution';
import { normalizeSet } from '$lib/sets/normalize';
import { syncPublicationFingerprints } from '$lib/sets/publication-fingerprint';
import {
  createCard,
  createCardArtworkLayer,
  createDeceptionCard,
  duplicateCard
} from '$lib/cards/factory';
import type { CardStyleOverride, CardTheme } from '$lib/cards/style';
import { stockTheme } from '$lib/cards/theme';
import { copySymbolAvailable, mergeCopyArtwork, physicalCopyCount } from '$lib/cards/copy-visuals';
import { COPY_STYLE_KEYS } from '$lib/cards/types';
import type { CardCopyStyle, CardCopyVisual, CopyDetailField, CopyStyleKey, CopySymbolSlot } from '$lib/cards/types';
import type { ArtworkInit } from '$lib/core/artwork';
import type {
  Card,
  CardArtworkLayerId,
  CardCompositeLayerId,
  CardId,
  CardType,
  InitiativeBandKey,
  InitiativeBandStyle,
  InitiativeVariant
} from '$lib/cards/types';
import { characterLabel, createCardback, createCharacter } from '$lib/characters/factory';
import type {
  CardbackDesign,
  Character,
  CharacterBandName,
  CharacterCardDesign,
  CharacterId,
  CharacterRole,
  HeroCharacterCardId
} from '$lib/characters/types';
import type {
  ArtAdjustments,
  ArtEffects,
  ArtTransform,
  Artwork,
  CropRect
} from '$lib/core/artwork';
import {
  DEFAULT_ADJUSTMENTS,
  DEFAULT_EFFECTS,
  DEFAULT_TRANSFORM,
  FULL_CROP
} from '$lib/core/artwork';
import type { IsoDateTime } from '$lib/core/id';
import { createId, now } from '$lib/core/id';
import { auth } from '$lib/cloud/auth.svelte';
import { fetchDraftSummary } from '$lib/cloud/drafts';
import { serializeSet } from '$lib/export/json';
import { createConflictCopy } from '$lib/persistence/conflicts';
import { persistenceCoordinator } from '$lib/persistence/coordinator.svelte';
import { draftRollout } from '$lib/persistence/rollout.svelte';
import { loadDraftLibrary } from '$lib/persistence/library';
import type {
  DraftLibraryEntry,
  LibraryAuthority,
  MigrationItemStatus
} from '$lib/persistence/types';
import { createActionDeck, createDeck } from '$lib/decks/factory';
import type { Figure, FigureId, FigureKind } from '$lib/figures/types';
import { createFigure } from '$lib/figures/types';
import type { Rulebook, RulebookId } from '$lib/sets/rulebooks';
import type { CustomSymbol, CustomSymbolId } from '$lib/symbols/types';
import { createCustomSymbol } from '$lib/symbols/types';
import { getLastWriteError, readStorageEstimate } from '$lib/storage/indexeddb';
import {
  deleteSet as deleteSetFromLibrary,
  loadSet as loadSetFromLibrary,
  purgeSet as purgeSetFromLibrary,
  readDraftState,
  rememberLastOpen,
  restoreSet as restoreSetInLibrary,
  saveSet as saveSetToLibrary
} from '$lib/storage/library';
import type {
  ThreatNote,
  ThreatNoteId,
  ThreatSlotId,
  ThreatStepId,
  ThreatTrack
} from '$lib/threat/types';
import {
  canAddThreatSlot,
  canAddThreatStep,
  clampNotePosition,
  createThreatNote,
  createThreatSlot,
  createThreatStep
} from '$lib/threat/types';
import { navigation } from './navigation.svelte';
import type { SetPage } from './navigation.svelte';
import { cardEditorView } from './card-editor-view.svelte';
import { characterEditorView } from './character-editor-view.svelte';
import type { ActionDeckLayout, CardbackSubject, Deck, DeckId, DeckKind } from '$lib/decks/types';
import { supportsDeckLayout } from '$lib/cards/presentation';
import { createEmptySet } from '$lib/sets/factory';
import {
  cardsForCharacter,
  cardsInDeck,
  characterForCard,
  decksForCharacter,
  findCard,
  findCharacter,
  findDeck,
  initiativeDecks as getInitiativeDecks,
  mapsAreEnabled,
  outline as buildOutline,
  resolveStyleForCard,
  resolveDeckCardback,
  inheritedDeckBack,
  rulesDecks as getRulesDecks,
  setStats
} from '$lib/sets/queries';
import type { AdventureSet, SetId, SetKind } from '$lib/sets/types';
import type { Selection } from './selection';
import { SET_SELECTION } from './selection';
import { copyEditSnapshot, EditHistory } from './edit-history';

interface EditContext {
  selection: Selection;
  mapId: AdventureMapId | null;
}

/** Card template a new card in this deck should use. */
function defaultCardType(deck: Deck): CardType {
  if (deck.kind === 'initiative') return 'initiative';
  if (deck.kind === 'rules') return 'rules';
  if (deck.kind === 'event') return 'event';
  return 'action';
}

/** A deck may be renamed or re-owned, but its renderer family cannot change. */
function deckAcceptsCardType(deck: Deck, type: CardType): boolean {
  return defaultCardType(deck) === type;
}

/** Addresses an entity that owns artwork. */
export type EntityRef =
  | { readonly entity: 'card'; readonly id: CardId }
  | { readonly entity: 'cardCopy'; readonly id: CardId; readonly copy: number }
  | {
      readonly entity: 'cardArtworkLayer';
      readonly id: CardId;
      readonly layerId: CardArtworkLayerId;
    }
  | { readonly entity: 'character'; readonly id: CharacterId }
  /**
   * One band of a character card. Addressed by band *name* rather than by
   * index so a layout change cannot re-point somebody's picture. `cardId`
   * picks which sheet — absent means the primary's own, present means one of
   * `additionalCards` — since each identity's design is independent.
   */
  | {
      readonly entity: 'characterBand';
      readonly id: CharacterId;
      readonly band: CharacterBandName;
      readonly cardId?: HeroCharacterCardId;
    }
  /** The threat track's background. The board has one, so it needs no id. */
  | { readonly entity: 'threat' }
  /** A figure's own reference image — a generated token, or an attached model's skin. */
  | { readonly entity: 'figure'; readonly id: FigureId };

/** Addresses one layer of the style cascade. */
export type StyleTarget = EntityRef | { readonly entity: 'set' } | { readonly entity: 'deck'; readonly id: DeckId };
export type CardbackTarget = { readonly entity: 'character'; readonly id: CharacterId } | { readonly entity: 'deck'; readonly id: DeckId };

export class WorkshopStore {
  /** The open document. The single source of truth for everything on screen. */
  adventure = $state<AdventureSet>(createEmptySet());

  /** History stays on this device for this editing session, outside the saved document. */
  #history = new EditHistory<AdventureSet, EditContext>();
  #historyGesture = false;
  #beforeHistoryChange = new Set<() => void>();
  #mapEditActive = false;
  undoCount = $state(0);
  redoCount = $state(0);
  canUndo = $derived(this.undoCount > 0);
  canRedo = $derived(this.redoCount > 0);
  historyRevision = $state(0);
  mapEditingId = $state<AdventureMapId | null>(null);

  selection = $state<Selection>(SET_SELECTION);
  copyQuantityRequest = $state<{ cardId: CardId; quantity: number } | null>(null);

  /** When the document last reached durable storage. `null` = never saved. */
  savedAt = $state<IsoDateTime | null>(null);

  /**
   * Why the last autosave failed, if it did. Embedded artwork can push a set
   * past the browser's storage quota, and silently dropping saves would be the
   * worst possible failure mode for a local-first tool.
   */
  saveError = $state<string | null>(null);

  // -- Derived views ---------------------------------------------------

  /** The whole hierarchy, grouped the way the sidebar renders it. */
  outline = $derived(buildOutline(this.adventure));
  stats = $derived(setStats(this.adventure));
  initiativeDecks = $derived(getInitiativeDecks(this.adventure));
  rulesDecks = $derived(getRulesDecks(this.adventure));

  selectedCard = $derived(
    this.selection.target === 'card' ? findCard(this.adventure, this.selection.id) : null
  );

  selectedDeck = $derived(
    this.selection.target === 'deck' ? findDeck(this.adventure, this.selection.id) : null
  );

  selectedCharacter = $derived(
    this.selection.target === 'character' ? findCharacter(this.adventure, this.selection.id) : null
  );

  /**
   * What the preview renders: the selected card, or the first card a selected
   * character owns, so the panel is not blank while editing a figure.
   */
  previewCard = $derived.by((): Card | null => {
    if (this.selectedCard) return this.selectedCard;
    if (this.selectedDeck) return cardsInDeck(this.adventure, this.selectedDeck.id)[0] ?? null;
    const character = this.selectedCharacter;
    if (!character) return null;
    return cardsForCharacter(this.adventure, character.id)[0] ?? null;
  });

  /** The figure the previewed card belongs to, for its name ribbon. */
  previewCharacter = $derived(
    this.previewCard ? characterForCard(this.adventure, this.previewCard) : null
  );

  /** The previewed card's look, with the full cascade already flattened. */
  previewTheme: CardTheme = $derived(
    this.previewCard ? resolveStyleForCard(this.adventure, this.previewCard) : stockTheme()
  );

  // -- Reads ------------------------------------------------------------

  decksFor(characterId: CharacterId): Deck[] {
    return decksForCharacter(this.adventure, characterId);
  }

  cardsIn(deckId: DeckId): Card[] {
    return cardsInDeck(this.adventure, deckId);
  }

  // -- Library ----------------------------------------------------------
  //
  // Every command here is async now — `storage/library.ts` moved from
  // `localStorage` to IndexedDB, which has no synchronous API to have kept
  // any of this on. Nothing outside this class reads a return value from
  // `createSet`/`openSet`/`duplicateSet`/`removeSet`/`closeSet` today, so a
  // caller that does not need to wait on one uses `void`, same as any other
  // fire-and-forget write in the app. `saveNow` is the exception: its boolean
  // is what the title bar's flash message reads, so that one is worth
  // awaiting.

  /** Lightweight Home rows composed from cloud summaries and local cache metadata. */
  library = $state<DraftLibraryEntry[]>([]);
  /** Recently Deleted — split out here rather than filtered per-reader, so
      Home's shelf and its Recently Deleted section can never disagree about
      which bucket a row is in. */
  deletedLibrary = $state<DraftLibraryEntry[]>([]);
  libraryLoading = $state(true);
  libraryReady = $state(false);
  libraryAuthority = $state<LibraryAuthority>('local');
  libraryError = $state<string | null>(null);
  libraryActionError = $state<string | null>(null);
  migrationDismissed = $state(false);
  migrationRunning = $state(false);
  migrationDone = $state(0);
  migrationTotal = $state(0);
  migrationStatus = $state<Map<SetId, MigrationItemStatus>>(new Map());
  migrationCandidates = $derived(this.library.filter((entry) => entry.migrationCandidate));
  conflictResolutionBusy = $state(false);
  conflictResolutionError = $state<string | null>(null);

  #libraryRequest = 0;
  #libraryOwnerId: string | null = null;
  #conflictCopyIds = new Map<SetId, SetId>();

  async refreshLibrary(): Promise<void> {
    const request = ++this.#libraryRequest;
    this.libraryLoading = true;
    const snapshot = await loadDraftLibrary();
    if (request !== this.#libraryRequest) return;

    if (snapshot.ownerId !== this.#libraryOwnerId) {
      this.#libraryOwnerId = snapshot.ownerId;
      this.migrationDismissed = false;
      this.migrationStatus = new Map();
    }
    this.library = snapshot.active;
    this.deletedLibrary = snapshot.deleted;
    this.libraryAuthority = snapshot.authority;
    this.libraryError = snapshot.error;
    this.libraryLoading = false;
    this.libraryReady = true;
  }

  dismissMigration(): void {
    this.migrationDismissed = true;
  }

  #setMigrationStatus(id: SetId, status: MigrationItemStatus): void {
    this.migrationStatus = new Map(this.migrationStatus).set(id, status);
  }

  /** Copy one existing local set online without removing its IndexedDB copy. */
  async migrateSet(id: SetId): Promise<boolean> {
    const entry = this.library.find((candidate) => candidate.id === id);
    if (!entry?.migrationCandidate) return false;
    if (!auth.signedIn || auth.isAnonymous || !draftRollout.enabled || this.libraryAuthority !== 'cloud') {
      this.#setMigrationStatus(id, {
        kind: 'error',
        message: 'Connect with a permanent account before moving this set online.'
      });
      return false;
    }

    this.#setMigrationStatus(id, { kind: 'uploading', message: null });
    try {
      // Re-check immediately before opting the local document into cloud.
      // A browser opened since the shelf loaded may have created this id.
      const existing = await fetchDraftSummary(id);
      if (existing) {
        this.#setMigrationStatus(id, {
          kind: 'conflict',
          message: 'A different online draft already uses this set id.'
        });
        await this.refreshLibrary();
        return false;
      }

      const set = await loadSetFromLibrary(id);
      if (!set) throw new Error('The local set could not be read.');
      if (!(await persistenceCoordinator.enableCloud(id))) {
        throw new Error('This device could not record the migration safely.');
      }
      if (!(await persistenceCoordinator.flush(set, serializeSet(set)))) {
        throw new Error('The local copy could not be saved before upload.');
      }

      const [state, summary] = await Promise.all([readDraftState(id), fetchDraftSummary(id)]);
      if (
        !state ||
        state.pending ||
        state.cloudRevision === null ||
        !summary ||
        summary.revision !== state.cloudRevision
      ) {
        throw new Error('The set is safe on this device, but its online save is still pending.');
      }

      this.#setMigrationStatus(id, { kind: 'saved', message: null });
      await this.refreshLibrary();
      return true;
    } catch (cause) {
      this.#setMigrationStatus(id, {
        kind: persistenceCoordinator.status.kind === 'conflict' ? 'conflict' : 'error',
        message: cause instanceof Error ? cause.message : 'Could not move this set online.'
      });
      await this.refreshLibrary();
      return false;
    }
  }

  async migrateAll(): Promise<void> {
    if (this.migrationRunning) return;
    const ids = this.migrationCandidates.map((entry) => entry.id);
    this.migrationRunning = true;
    this.migrationDone = 0;
    this.migrationTotal = ids.length;
    try {
      for (const id of ids) {
        await this.migrateSet(id);
        this.migrationDone += 1;
      }
    } finally {
      this.migrationRunning = false;
      await this.refreshLibrary();
    }
  }

  async resolveConflictWithCloud(): Promise<boolean> {
    const conflict = persistenceCoordinator.conflict;
    if (!conflict || conflict.localId !== this.adventure.id || this.conflictResolutionBusy) {
      return false;
    }

    this.conflictResolutionBusy = true;
    this.conflictResolutionError = null;
    try {
      const loaded = await persistenceCoordinator.resolveConflictWithCloud(conflict.localId);
      this.load(loaded.set);
      this.markSaved(loaded.set.meta.updatedAt);
      this.#conflictCopyIds.delete(conflict.localId);
      await this.refreshLibrary();
      return true;
    } catch (cause) {
      this.conflictResolutionError =
        cause instanceof Error ? cause.message : 'Could not use the online version.';
      return false;
    } finally {
      this.conflictResolutionBusy = false;
    }
  }

  async resolveConflictWithLocal(): Promise<boolean> {
    const conflict = persistenceCoordinator.conflict;
    if (!conflict || conflict.localId !== this.adventure.id || this.conflictResolutionBusy) {
      return false;
    }

    this.conflictResolutionBusy = true;
    this.conflictResolutionError = null;
    try {
      const local = structuredClone($state.snapshot(this.adventure));
      if (!(await persistenceCoordinator.resolveConflictWithLocal(local))) {
        throw new Error('This device could not save the conflict decision.');
      }
      if (persistenceCoordinator.conflict?.localId === conflict.localId) {
        throw new Error('The online draft changed again. Review the newer conflict before saving.');
      }
      this.markSaved();
      this.#conflictCopyIds.delete(conflict.localId);
      await this.refreshLibrary();
      return true;
    } catch (cause) {
      this.conflictResolutionError =
        cause instanceof Error ? cause.message : 'Could not keep this device’s version.';
      return false;
    } finally {
      this.conflictResolutionBusy = false;
    }
  }

  async resolveConflictKeepBoth(): Promise<boolean> {
    const conflict = persistenceCoordinator.conflict;
    if (!conflict || conflict.localId !== this.adventure.id || this.conflictResolutionBusy) {
      return false;
    }

    this.conflictResolutionBusy = true;
    this.conflictResolutionError = null;
    let copyStored = false;
    try {
      // Fetch first while both originals are still untouched. Once the local
      // copy is safely online, this complete version can replace the cache
      // without a second network gap between the two halves of the choice.
      const remote = await persistenceCoordinator.fetchConflictCloud(conflict.localId);
      const rememberedId = this.#conflictCopyIds.get(conflict.localId);
      let copy = rememberedId ? await loadSetFromLibrary(rememberedId) : null;
      if (!copy) {
        copy = createConflictCopy(structuredClone($state.snapshot(this.adventure)));
      }

      // Upload the copy in the background without making its queue the active
      // editor queue. The original conflict must stay visible and stopped
      // until both halves of this decision are safely complete.
      if (!(await this.#storeNewSet(copy, false))) {
        throw new Error('The device version could not be saved as a separate copy.');
      }
      copyStored = true;
      this.#conflictCopyIds.set(conflict.localId, copy.id);

      const copyState = await readDraftState(copy.id);
      if (!copyState || copyState.pending || copyState.cloudRevision === null) {
        throw new Error(
          'The conflict copy is safe on this device and still uploading. The original is unchanged.'
        );
      }

      await persistenceCoordinator.acceptConflictCloud(remote);
      this.#conflictCopyIds.delete(conflict.localId);
      this.load(remote.set);
      this.markSaved(remote.set.meta.updatedAt);
      await this.refreshLibrary();
      return true;
    } catch (cause) {
      this.conflictResolutionError =
        cause instanceof Error ? cause.message : 'Could not preserve both versions.';
      if (copyStored) await this.refreshLibrary();
      return false;
    } finally {
      this.conflictResolutionBusy = false;
    }
  }

  /** Return to the shelf without restarting the conflicted save queue. */
  async deferConflict(): Promise<void> {
    const conflict = persistenceCoordinator.conflict;
    if (!conflict || this.conflictResolutionBusy) return;
    persistenceCoordinator.deactivate(conflict.localId);
    this.conflictResolutionError = null;
    await rememberLastOpen(null);
    await this.refreshLibrary();
    navigation.openHome();
  }

  async #storeNewSet(set: AdventureSet, makeActive = true): Promise<boolean> {
    if (auth.signedIn && !auth.isAnonymous && draftRollout.enabled) {
      if (!(await persistenceCoordinator.enableCloud(set.id))) return false;
      return persistenceCoordinator.flush(set, serializeSet(set), makeActive);
    }
    return saveSetToLibrary(set);
  }

  /** Add an imported or forked document without opening it. */
  async addSet(set: AdventureSet): Promise<boolean> {
    this.libraryActionError = null;
    if (!(await this.#storeNewSet(set))) {
      this.libraryActionError = 'Could not save this set. Export it to keep a copy.';
      return false;
    }
    await this.refreshLibrary();
    return true;
  }

  /**
   * Persist a complete replacement before exposing it to the reactive editor.
   *
   * The caller has already downloaded and hydrated the published snapshot.
   * Keeping the old document active until this write succeeds means a failed
   * download, asset fetch, or IndexedDB write cannot leave a half-updated copy.
   */
  async replaceOpenSet(set: AdventureSet): Promise<boolean> {
    this.libraryActionError = null;
    if (set.id !== this.adventure.id) {
      this.libraryActionError = 'The open set changed before the update could be saved.';
      return false;
    }

    if (!(await persistenceCoordinator.flush(set, serializeSet(set)))) {
      this.libraryActionError = 'Could not save the updated copy. Your current copy was not changed.';
      return false;
    }

    this.load(set);
    this.markSaved(set.meta.updatedAt);
    await this.refreshLibrary();
    return true;
  }

  /**
   * Create a set, put it in the library, and open it.
   *
   * `name` defaults to undefined rather than to a string, so `createEmptySet`
   * gets to name it after the kind — "Untitled Heroes" for a heroes set. A
   * default written here would silently call every new heroes set an
   * adventure.
   */
  async createSet(name?: string, kind: SetKind = 'adventure'): Promise<AdventureSet> {
    const set = createEmptySet({ ...(name === undefined ? {} : { name }), kind });
    await this.addSet(set);
    await rememberLastOpen(set.id);
    this.load(set);
    navigation.openSet('home');
    return set;
  }

  /**
   * Start at the thing the author asked to build, not at an empty box around
   * it. The document is still a heroes set underneath, so every existing
   * antagonist-free workspace rule applies without a parallel code path.
   */
  async createSingleHero(): Promise<AdventureSet> {
    const set = createEmptySet({ singleHero: true });
    const hero = createCharacter('hero');
    set.characters.push(hero);
    set.decks.push(createActionDeck(hero.id));
    set.name = characterLabel(hero);

    await saveSetToLibrary(set);
    await this.refreshLibrary();
    await rememberLastOpen(set.id);
    this.load(set);
    this.selectCharacter(hero.id);
    return set;
  }

  async #openDocument(id: SetId, arrive: () => void): Promise<boolean> {
    const previousId = navigation.inSet ? this.adventure.id : null;
    if (previousId && previousId !== id && !(await this.saveNow())) return false;
    const opened = await persistenceCoordinator.open(id);
    if (!opened) {
      if (previousId) persistenceCoordinator.activate(previousId);
      return false;
    }
    await rememberLastOpen(id);
    // Install the set and its destination together. Browser history observes the
    // pair, so opening a card cannot leave an intermediate set-home entry.
    this.load(opened.set);
    this.markSaved(opened.set.meta.updatedAt);
    arrive();
    return true;
  }

  async openSet(id: SetId): Promise<boolean> {
    return this.#openDocument(id, () => navigation.openSet('home'));
  }

  /**
   * Open a set and land straight on one of its characters, rather than on
   * Home — the library's "browse by character" list exists so an author who
   * remembers a character but not which box they are in can jump straight to
   * editing them, and landing on Home would mean one more click to get there
   * anyway. `selectCharacter` already navigates to the editor on its own, so
   * this only has to sequence the two.
   */
  async openCharacter(setId: SetId, characterId: CharacterId): Promise<boolean> {
    return this.#openDocument(setId, () => this.selectCharacter(characterId));
  }

  /**
   * Open a set and land on a specific page rather than Home — same shape as
   * `openCharacter`, for the library's own attention strip: "3 contributions
   * waiting" wants to land on Contributions, not on Home with one more click
   * to get there.
   */
  async openSetPage(id: SetId, page: SetPage): Promise<boolean> {
    return this.#openDocument(id, () => navigation.go(page));
  }

  async closeSet(): Promise<void> {
    await this.refreshLibrary();
    await rememberLastOpen(null);
    navigation.openHome();
  }

  async removeSet(id: SetId): Promise<void> {
    this.libraryActionError = null;
    if (this.adventure.id === id && navigation.inSet && !(await this.saveNow())) return;
    const entry = this.library.find((candidate) => candidate.id === id);
    if (!entry) return;
    try {
      if (entry.availability === 'conflict') {
        throw new Error('Resolve this set’s cloud conflict before deleting it.');
      }
      let revision = entry.cloudRevision;
      if (entry.availability === 'pending' && entry.cached) {
        const set = await loadSetFromLibrary(id);
        if (set) await persistenceCoordinator.flush(set, serializeSet(set));
        const state = await readDraftState(id);
        if (state?.pending) throw new Error('Wait for the pending cloud save before deleting.');
        revision = state?.cloudRevision ?? revision;
      }
      if (revision !== null) {
        const result = await persistenceCoordinator.softDelete(id, revision);
        if (result.outcome !== 'deleted') {
          throw new Error(
            result.outcome === 'conflict'
              ? 'The cloud draft changed in another browser. Nothing was deleted.'
              : 'The cloud draft could not be deleted.'
          );
        }
      } else {
        persistenceCoordinator.pause(id);
      }
      if (entry.cached) await deleteSetFromLibrary(id);
      await this.refreshLibrary();
      if (this.adventure.id === id) await this.closeSet();
    } catch (cause) {
      this.libraryActionError = cause instanceof Error ? cause.message : 'Could not delete this set.';
    }
  }

  /** Bring a soft-deleted set back onto the shelf. */
  async restoreSet(id: SetId): Promise<void> {
    this.libraryActionError = null;
    const entry = this.deletedLibrary.find((candidate) => candidate.id === id);
    if (!entry) return;
    try {
      if (entry.availability === 'conflict') {
        throw new Error('Resolve this set’s cloud conflict before restoring it.');
      }
      if (entry.cloudRevision !== null) {
        const result = await persistenceCoordinator.restore(id, entry.cloudRevision);
        if (result.outcome !== 'restored') {
          throw new Error(
            result.outcome === 'conflict'
              ? 'The cloud draft changed in another browser. Nothing was restored.'
              : 'The cloud draft could not be restored.'
          );
        }
      }
      if (entry.cached) await restoreSetInLibrary(id);
      await this.refreshLibrary();
    } catch (cause) {
      this.libraryActionError = cause instanceof Error ? cause.message : 'Could not restore this set.';
    }
  }

  /** The point of no return — actually erases the set and its row. */
  async purgeSet(id: SetId): Promise<void> {
    this.libraryActionError = null;
    const entry = this.deletedLibrary.find((candidate) => candidate.id === id);
    if (!entry) return;
    try {
      if (entry.availability === 'conflict') {
        throw new Error('Resolve this set’s cloud conflict before deleting it forever.');
      }
      if (entry.cloudRevision !== null) {
        const result = await persistenceCoordinator.purge(id, entry.cloudRevision);
        if (result.outcome !== 'purged' && result.outcome !== 'not_found') {
          throw new Error(
            result.outcome === 'conflict'
              ? 'The cloud draft changed in another browser. Nothing was deleted.'
              : 'The cloud draft could not be deleted forever.'
          );
        }
      } else {
        persistenceCoordinator.forget(id);
      }
      if (entry.cached) await purgeSetFromLibrary(id);
      await this.refreshLibrary();
    } catch (cause) {
      this.libraryActionError =
        cause instanceof Error ? cause.message : 'Could not delete this set forever.';
    }
  }

  /** Copy a set under a new identity — the Save As of a local-first tool. */
  async duplicateSet(id: SetId): Promise<void> {
    const source =
      id === this.adventure.id
        ? this.adventure
        : (await persistenceCoordinator.open(id))?.set ?? null;
    if (!source) return;

    const copy: AdventureSet = {
      ...structuredClone($state.snapshot(source)),
      id: createId<SetId>('set'),
      name: `${source.name} (copy)`
    };
    copy.meta.updatedAt = now();
    await this.addSet(copy);
  }

  // -- Document ---------------------------------------------------------

  load(set: AdventureSet): void {
    this.adventure = set;
    this.copyQuantityRequest = null;
    this.selection = SET_SELECTION;
    cardEditorView.tab = 'content';
    characterEditorView.tab = 'identity';
    this.mapEditingId = set.maps[0]?.id ?? null;
    this.syncSingleHeroName();
    this.#resetHistory();
    persistenceCoordinator.activate(set.id);
  }

  #editContext(): EditContext {
    return { selection: { ...this.selection }, mapId: this.mapEditingId };
  }

  #resetHistory(): void {
    this.#historyGesture = false;
    this.#mapEditActive = false;
    this.#history.reset($state.snapshot(this.adventure), this.#editContext());
    this.#syncHistoryCounts();
    this.historyRevision += 1;
  }

  #syncHistoryCounts(): void {
    this.undoCount = this.#history.undoCount;
    this.redoCount = this.#history.redoCount;
  }

  /** The autosave observer also sees direct bindings, not only store commands. */
  recordHistory(snapshot: AdventureSet, group: object | null = null): void {
    if (this.#historyGesture) return;
    this.#history.record(snapshot, this.#editContext(), group);
    this.#syncHistoryCounts();
  }

  updateHistoryContext(): void {
    this.#history.updateContext($state.snapshot(this.adventure), this.#editContext());
  }

  /** Capture a drag once, rather than one step for every pointer movement. */
  beginHistoryGesture(): void {
    if (this.#historyGesture) return;
    this.recordHistory($state.snapshot(this.adventure));
    this.#history.breakGroup();
    this.#historyGesture = true;
  }

  endHistoryGesture(): void {
    if (!this.#historyGesture) return;
    this.#historyGesture = false;
    this.recordHistory($state.snapshot(this.adventure));
    this.#history.breakGroup();
  }

  onBeforeHistoryChange(callback: () => void): () => void {
    this.#beforeHistoryChange.add(callback);
    return () => { this.#beforeHistoryChange.delete(callback); };
  }

  undo(): boolean {
    for (const callback of this.#beforeHistoryChange) callback();
    this.endHistoryGesture();
    this.syncSingleHeroName();
    this.recordHistory($state.snapshot(this.adventure));
    const previous = this.#history.undo();
    if (!previous) return false;
    this.#restoreEdit(previous.value, previous.context);
    return true;
  }

  redo(): boolean {
    for (const callback of this.#beforeHistoryChange) callback();
    this.endHistoryGesture();
    this.syncSingleHeroName();
    this.recordHistory($state.snapshot(this.adventure));
    const next = this.#history.redo();
    if (!next) return false;
    this.#restoreEdit(next.value, next.context);
    return true;
  }

  #restoreEdit(set: AdventureSet, context: EditContext): void {
    this.#mapEditActive = false;
    this.adventure = copyEditSnapshot(set);
    this.selection = context.selection;
    if (this.selection.target === 'card' && !findCard(this.adventure, this.selection.id) ||
        this.selection.target === 'character' && !findCharacter(this.adventure, this.selection.id) ||
        this.selection.target === 'deck' && !findDeck(this.adventure, this.selection.id)) {
      this.selection = SET_SELECTION;
    }
    this.mapEditingId = this.adventure.maps.some((map) => map.id === context.mapId)
      ? context.mapId : this.adventure.maps[0]?.id ?? null;
    this.touch();
    this.#syncHistoryCounts();
    // Canvas selections and in-flight map imports must follow the restored document.
    this.historyRevision += 1;
  }

  markSaved(at: IsoDateTime = now()): void {
    this.savedAt = at;
    this.saveError = null;
  }

  markSaveFailed(reason: string): void {
    this.saveError = reason;
  }

  /**
   * Write the document now instead of waiting for autosave.
   *
   * Autosave is debounced and can fail — a full quota is the usual reason, and
   * embedded artwork makes that reachable. Reporting it in the status bar is
   * not much use without a way to try again, which is what this is.
   */
  async saveNow(): Promise<boolean> {
    this.syncSingleHeroName();
    syncPublicationFingerprints(this.adventure);
    const set = structuredClone($state.snapshot(this.adventure));
    const json = serializeSet(this.adventure);
    if (await persistenceCoordinator.flush(set, json)) {
      this.markSaved();
      await this.refreshLibrary();
      return true;
    }

    // `idbPut`'s own boolean can't distinguish a genuinely full quota from a
    // blocked database, a browser policy, or anything else a transaction can
    // abort for — `getLastWriteError` reads the real `DOMException` the
    // write actually failed with, and `readStorageEstimate` says whether
    // usage was anywhere near quota when it happened. Neither changes what
    // the status bar says (asserting a cause the code can't confirm is worse
    // than a plain one), but both go to the console, because a report of
    // "storage is full" that survived the IndexedDB migration needs a real
    // cause behind it before it can be fixed rather than guessed at again.
    const error = getLastWriteError();
    const estimate = await readStorageEstimate();
    console.error('[workshop] Save failed.', {
      error,
      usageBytes: estimate?.usageBytes ?? null,
      quotaBytes: estimate?.quotaBytes ?? null
    });

    const quotaExceeded = error?.name === 'QuotaExceededError';
    this.markSaveFailed(
      quotaExceeded
        ? 'Could not save — storage is full. Export the set to keep your work.'
        : 'Could not save. Export the set to keep your work.'
    );
    return false;
  }

  private touch(): void {
    this.adventure.meta.updatedAt = now();
  }

  /**
   * A standalone hero has no second identity to keep in sync. This runs before
   * every autosave (and explicit save), so direct field bindings and accepted
   * contributions both converge on the same document title.
   */
  syncSingleHeroName(): void {
    if (!this.adventure.singleHero) return;
    const heroes = this.adventure.characters.filter((character) => character.role === 'hero');

    /* Keep the creation mode while a second hero is present. Settings exposes
       the box identity for that interval, but deleting back to one hero must
       be able to recover the standalone behaviour without guessing whether an
       ordinary Heroes Set merely happens to contain one hero. */
    if (heroes.length > 1) return;

    const name = heroes[0] ? characterLabel(heroes[0]) : 'Untitled hero';
    if (this.adventure.name !== name) this.adventure.name = name;
  }

  // -- Selection --------------------------------------------------------

  select(selection: Selection): void {
    this.selection = selection;
  }

  /** Selecting always means "take me to the editor" — that is what it is for. */
  selectSet(): void {
    // A fresh object is also the view-event signal. On a phone, tapping Set
    // details while the hierarchy is visible must reveal Edit even when the
    // set was already the selected subject.
    this.selection = { target: 'set' };
    navigation.go('editor');
  }

  /** Selecting always means "take me to the editor" — that is what it is for. */
  selectCharacter(id: CharacterId, tab?: string): void {
    if (tab !== undefined || this.selectedCharacter?.id !== id || navigation.page !== 'editor') {
      characterEditorView.open(findCharacter(this.adventure, id), tab);
    }
    this.selection = { target: 'character', id };
    navigation.go('editor');
  }

  selectDeck(id: DeckId): void {
    this.selection = { target: 'deck', id };
    navigation.go('editor');
  }

  selectCard(id: CardId, copy = 0): void {
    if (copy > 0 || this.selection.target !== 'card' || navigation.page !== 'editor') cardEditorView.tab = 'content';
    this.selection = { target: 'card', id, ...(copy > 0 ? { copy } : {}) };
    navigation.go('editor');
  }

  // -- Contributions ----------------------------------------------------

  /**
   * Fold accepted changes from someone else into the open set.
   *
   * Normalised on the way in, and that is not belt-and-braces: every value in
   * an entry arrived as JSON from another person's browser, so this is the same
   * boundary a file import crosses and it gets the same repair pass. Without it
   * a missing field would reach the renderer as `undefined` and throw inside
   * Svelte's effect graph, which also stops *later* updates painting — so the
   * damage would show up somewhere else entirely.
   *
   * The `id` is pinned across the merge. `applyEntries` cannot change it, but
   * a hand-made payload could carry a whole set's worth of keys, and a document
   * that quietly became a different set would take its library row with it.
   */
  applyContribution(entries: readonly ChangeEntry[]): void {
    const merged = applyEntries($state.snapshot(this.adventure), entries);
    this.adventure = normalizeSet({ ...merged, id: this.adventure.id });
    /* An accepted contribution is an external change. Local history must not
       silently undo the document half of an already accepted proposal. */
    this.touch();
    this.#resetHistory();
  }

  // -- Threat track -----------------------------------------------------

  editThreat(mutate: (track: ThreatTrack) => void): void {
    mutate(this.adventure.threat);
    this.touch();
  }

  /**
   * Mutate the map and mark the document dirty.
   *
   * Same shape as `editThreat`, and for the same reason: `touch()` is private,
   * so a component that mutated the document directly would be relying on the
   * autosave effect noticing — which it would, but the save timestamp and the
   * dirty flag would not move, and the status bar would quietly lie.
   */
  editMap(mutate: (map: AdventureMap) => void): void {
    // Preserve an interrupted drag as its own action before another control edits.
    if (this.#mapEditActive) this.commitMapEdit();
    const map =
      this.adventure.maps.find((entry) => entry.id === this.mapEditingId) ??
      this.adventure.maps[0];
    if (!map) return;
    this.mapEditingId = map.id;
    mutate(map);
    this.touch();
  }

  setMapsEnabled(enabled: boolean): void {
    const set = this.adventure;
    if (set.mapsEnabled === enabled) return;
    if (this.#mapEditActive) this.commitMapEdit();
    const first = set.maps[0];
    if (enabled && set.mapsEnabled === undefined && set.maps.length === 1 && first) {
      // A new set already has a blank first board to start from.
      first.enabled = true;
    }
    set.mapsEnabled = enabled;
    this.touch();
  }

  setMapIncluded(included: boolean): void {
    const enabled = mapsAreEnabled(this.adventure);
    this.editMap((map) => {
      // Excluding the last board from publishing should leave it open for editing.
      this.adventure.mapsEnabled ??= enabled;
      map.enabled = included;
    });
  }

  /** Add a blank, enabled board and make the whole operation undoable. */
  addMap(): AdventureMapId {
    const map = createAdventureMap(true, `Map ${this.adventure.maps.length + 1}`);
    this.adventure.maps.push(map);
    this.mapEditingId = map.id;
    this.touch();
    return map.id;
  }

  /** Remove one board, while preserving the invariant that a set always has one. */
  removeMap(mapId: AdventureMapId): boolean {
    if (this.adventure.maps.length <= 1) return false;
    const index = this.adventure.maps.findIndex((map) => map.id === mapId);
    if (index < 0) return false;
    this.adventure.maps.splice(index, 1);
    if (this.mapEditingId === mapId) {
      this.mapEditingId = this.adventure.maps[Math.min(index, this.adventure.maps.length - 1)]?.id ?? null;
    }
    this.touch();
    return true;
  }

  /** Choose which board the singleton map editor's existing commands target. */
  selectMapForEditing(mapId: AdventureMapId): void {
    if (this.adventure.maps.some((map) => map.id === mapId)) this.mapEditingId = mapId;
  }

  /** Begin one pointer gesture whose live movement mutates the map directly. */
  beginMapEdit(): void {
    this.beginHistoryGesture();
    this.#mapEditActive = true;
  }

  /** Finish a pointer gesture as one undoable edit. */
  commitMapEdit(): void {
    if (!this.#mapEditActive) return;
    this.#mapEditActive = false;
    this.touch();
    this.endHistoryGesture();
  }

  /** The pointer session has already restored its starting geometry. */
  cancelMapEdit(): void {
    this.#mapEditActive = false;
    this.endHistoryGesture();
  }

  /**
   * Add a space, unless the printed rail is full.
   *
   * Refused here as well as disabled in the UI: a space is a fixed printed
   * size, so the rail holding a fixed number of them is a rule about the board
   * rather than a hint about the button.
   */
  addThreatStep(value = 1): boolean {
    if (!canAddThreatStep(this.adventure.threat)) return false;
    this.adventure.threat.steps.push(createThreatStep(value));
    this.touch();
    return true;
  }

  removeThreatStep(id: ThreatStepId): void {
    this.adventure.threat.steps = this.adventure.threat.steps.filter((step) => step.id !== id);
    this.touch();
  }

  addThreatSlot(): boolean {
    if (!canAddThreatSlot(this.adventure.threat)) return false;
    this.adventure.threat.slots.push(createThreatSlot());
    this.touch();
    return true;
  }

  removeThreatSlot(id: ThreatSlotId): void {
    this.adventure.threat.slots = this.adventure.threat.slots.filter((slot) => slot.id !== id);
    this.touch();
  }

  addThreatNote(): ThreatNote {
    const note = createThreatNote();
    this.adventure.threat.notes.push(note);
    this.touch();
    return note;
  }

  removeThreatNote(id: ThreatNoteId): void {
    this.adventure.threat.notes = this.adventure.threat.notes.filter((note) => note.id !== id);
    this.touch();
  }

  /**
   * Dragging a note is a stream of moves, not a single edit, so it does not go
   * through `editThreat` — that would stamp the document on every pointer
   * event. The position is written straight through and `touch` is left to the
   * end of the drag.
   */
  moveThreatNote(id: ThreatNoteId, x: number, y: number): void {
    const note = this.adventure.threat.notes.find((entry) => entry.id === id);
    if (!note) return;
    const at = clampNotePosition(x, y);
    note.x = at.x;
    note.y = at.y;
  }

  // -- Figures ----------------------------------------------------------

  addFigure(kind: FigureKind = 'figure'): Figure {
    const figure = createFigure(kind);
    this.adventure.figures.push(figure);
    this.touch();
    return figure;
  }

  removeFigure(id: FigureId): void {
    this.adventure.figures = this.adventure.figures.filter((figure) => figure.id !== id);
    this.touch();
  }

  editFigure(id: FigureId, mutate: (figure: Figure) => void): void {
    const figure = this.adventure.figures.find((candidate) => candidate.id === id);
    if (!figure) return;
    mutate(figure);
    figure.updatedAt = now();
    this.touch();
  }

  // -- Rulebook PDFs ----------------------------------------------------

  addRulebook(name: string, source: string, size: number): void {
    this.adventure.rulebooks.push({ id: createId<RulebookId>('book'), name, source, size });
    this.touch();
  }

  editRulebook(id: RulebookId, mutate: (book: Rulebook) => void): void {
    const book = this.adventure.rulebooks.find((entry) => entry.id === id);
    if (!book) return;
    mutate(book);
    this.touch();
  }

  removeRulebook(id: RulebookId): void {
    this.adventure.rulebooks = this.adventure.rulebooks.filter((book) => book.id !== id);
    this.touch();
  }

  setBoxEnabled(enabled: boolean): void {
    if (this.adventure.box.enabled === enabled) return;
    this.adventure.box.enabled = enabled;
    this.touch();
  }

  setBoxSkin(skin: AdventureSet['box']['skin']): void {
    this.adventure.box.skin = skin;
    this.touch();
  }

  // -- Custom symbols -----------------------------------------------------

  addCustomSymbol(): CustomSymbol {
    const symbol = createCustomSymbol();
    this.adventure.customSymbols.push(symbol);
    this.touch();
    return symbol;
  }

  removeCustomSymbol(id: CustomSymbolId): void {
    this.adventure.customSymbols = this.adventure.customSymbols.filter(
      (symbol) => symbol.id !== id
    );
    this.touch();
  }

  editCustomSymbol(id: CustomSymbolId, mutate: (symbol: CustomSymbol) => void): void {
    const symbol = this.adventure.customSymbols.find((candidate) => candidate.id === id);
    if (!symbol) return;
    mutate(symbol);
    symbol.updatedAt = now();
    this.touch();
  }

  // -- What kind of set this is -----------------------------------------

  /** True while the open set is a box of heroes rather than an adventure. */
  readonly isHeroesSet = $derived(this.adventure.kind === 'heroes');

  /**
   * Why switching to a heroes set is not allowed, or `null` when it is.
   *
   * A heroes set hides the villain and minion rosters, so a set holding either
   * would hide characters the author cannot then reach — invisible, but still
   * in the document, still exported, still counted. Refusing is the honest
   * answer; silently hiding them is the one that produces bug reports.
   *
   * Returns the *reason*, not a boolean, because the caller has to say what is
   * in the way and how much of it. "You can't do that" is not an explanation.
   */
  heroesSetBlockedBy(): string | null {
    const villains = this.adventure.characters.filter((c) => c.role === 'villain').length;
    const minions = this.adventure.characters.filter((c) => c.role === 'minion').length;
    if (villains === 0 && minions === 0) return null;

    const parts: string[] = [];
    if (villains > 0) parts.push(`${villains} villain${villains === 1 ? '' : 's'}`);
    if (minions > 0) parts.push(`${minions} minion${minions === 1 ? '' : 's'}`);

    return (
      `This set has ${parts.join(' and ')}. A heroes set has nowhere to show ` +
      `${parts.length > 1 ? 'them' : 'that'}, so ${parts.length > 1 ? 'they' : 'it'} would ` +
      'stay in the set without being editable. Delete or move ' +
      `${parts.length > 1 ? 'them' : 'it'} first, then switch.`
    );
  }

  /**
   * Change what kind of set this is.
   *
   * Answers whether it happened rather than throwing — the caller is a control
   * that has to explain a refusal, not recover from an error. Switching *to*
   * an adventure is always allowed: it only ever reveals sections, and an
   * empty villain roster is exactly what a new adventure starts with.
   */
  setKind(kind: SetKind): boolean {
    if (kind === this.adventure.kind) return true;
    if (kind === 'heroes' && this.heroesSetBlockedBy() !== null) return false;

    this.adventure.kind = kind;
    if (kind === 'adventure') this.adventure.singleHero = false;
    /*
     * A hidden page must not stay open under it — `SetNav` drops the tab, but
     * dropping a tab does not move whoever is standing on it, and they would
     * be left on a page with no way back to it.
     *
     * Unreachable today: this is only called from Settings, so the open page
     * is always `settings`. Kept because it costs a comparison and the thing
     * it guards against is the kind of gap a later deep link or shortcut opens
     * without anyone thinking about this function.
     */
    if (kind === 'heroes' && navigation.page === 'threat') navigation.go('home');
    this.touch();
    return true;
  }

  // -- Characters -------------------------------------------------------

  /**
   * Villains have no count limit in an adventure. Heroes sets exclude them
   * because their sidebar has nowhere to display or edit antagonists.
   */
  canAddVillain(): boolean {
    return !this.isHeroesSet;
  }

  /** Adds the figure and the action deck it will need. */
  addCharacter(role: CharacterRole): Character | null {
    if (role === 'villain' && !this.canAddVillain()) return null;
    /* Refused rather than hidden. A heroes set draws no minion roster, so one
       added here would exist with nowhere to edit it — see `setKind`. */
    if (role === 'minion' && this.isHeroesSet) return null;

    const character = createCharacter(role);
    this.adventure.characters.push(character);
    this.adventure.decks.push(createActionDeck(character.id));
    this.selectCharacter(character.id);
    this.touch();
    return character;
  }

  /**
   * Removes the figure only. Its decks outlive it as unowned decks rather than
   * taking the author's cards down with them.
   */
  removeCharacter(id: CharacterId): void {
    this.adventure.characters = this.adventure.characters.filter(
      (character) => character.id !== id
    );
    for (const deck of this.adventure.decks) {
      if (deck.ownerId === id) deck.ownerId = null;
    }
    if (this.selection.target === 'character' && this.selection.id === id) {
      this.selectSet();
    }
    this.touch();
  }

  // -- Decks ------------------------------------------------------------

  addDeck(kind: DeckKind, ownerId: CharacterId | null = null): Deck {
    const deck = createDeck(kind, { ownerId });
    this.adventure.decks.push(deck);
    this.touch();
    return deck;
  }

  setDeckLayout(id: DeckId, patch: ActionDeckLayout): void {
    const deck = findDeck(this.adventure, id);
    if (!deck || !supportsDeckLayout(deck)) return;
    deck.layout = { ...deck.layout, ...patch };
    deck.updatedAt = now();
    this.touch();
  }

  /**
   * Re-owner a deck — chiefly for `rules`/`event`, which `SET_LEVEL_KINDS`
   * (`sets/queries.ts`) always collects into the set-wide Rules/Events
   * groups regardless of `ownerId`. That grouping is deliberate (most rules
   * cards genuinely are set-wide reference material) and this does not
   * change it; what it fixes is that `ownerId` had no way to be *set* at
   * all once a deck existed, so a rules deck that only ever made sense for
   * one character — Forgotten Pantheons' two Maui-only rules cards, say —
   * had no way to travel with a scoped export of just that character
   * (`sets/scope.ts`'s `heroSlice` already reads `decksForCharacter`
   * correctly; it was only ever missing an owner to read).
   */
  setDeckOwner(id: DeckId, ownerId: CharacterId | null): void {
    const deck = findDeck(this.adventure, id);
    if (!deck) return;
    deck.ownerId = ownerId;
    deck.updatedAt = now();
    this.touch();
  }

  /** Deleting a deck deletes the cards in it — they have nowhere else to live. */
  removeDeck(id: DeckId): void {
    const removed = new Set(this.cardsIn(id).map((card) => card.id));
    this.adventure.decks = this.adventure.decks.filter((deck) => deck.id !== id);
    this.adventure.cards = this.adventure.cards.filter((card) => card.deckId !== id);
    if ((this.selection.target === 'card' && removed.has(this.selection.id)) ||
        (this.selection.target === 'deck' && this.selection.id === id)) {
      this.selectSet();
    }
    this.touch();
  }

  /** A set-level deck of the given kind, created on first use. */
  ensureDeck(kind: DeckKind): Deck {
    const existing = this.adventure.decks.find(
      (deck) => deck.kind === kind && deck.ownerId === null
    );
    return existing ?? this.addDeck(kind);
  }

  /**
   * A deck of the given kind owned by a specific character — `ensureDeck`'s
   * counterpart for the owned case, created on first use rather than assumed
   * to already exist.
   *
   * What actually closes the loop on assigning a rules or event card to one
   * character: the data model and scoped export already respected a deck's
   * `ownerId` regardless of kind, and `DeckRow` already let an author flip
   * the owner of a deck that exists — but every rules/event deck is born
   * unowned (`ensureDeck`, above), and nothing ever created a second one, so
   * there was never anything *to* reassign a single card into. `setCardOwner`
   * is what an author actually reaches for; this is the deck it needs.
   */
  ensureOwnedDeck(kind: DeckKind, ownerId: CharacterId): Deck {
    const existing = this.adventure.decks.find(
      (deck) => deck.kind === kind && deck.ownerId === ownerId
    );
    return existing ?? this.addDeck(kind, ownerId);
  }

  /**
   * Move a single rules or event card to a character's own deck of that
   * kind — creating it if this is the first card assigned to them — or back
   * to the shared, set-level deck for `ownerId: null`. `RulesCardContent`'s
   * "Deck" field is the one place this is reachable from.
   */
  setCardOwner(id: CardId, ownerId: CharacterId | null): void {
    const card = findCard(this.adventure, id);
    if (!card || (card.type !== 'rules' && card.type !== 'event')) return;
    const deck =
      ownerId === null
        ? this.ensureDeck(card.type)
        : this.ensureOwnedDeck(card.type, ownerId);
    this.moveCard(id, deck.id);
  }

  // -- Cards ------------------------------------------------------------

  addCard(deckId: DeckId, type?: CardType): Card | null {
    const deck = findDeck(this.adventure, deckId);
    if (!deck) return null;

    const cardType = type ?? defaultCardType(deck);
    if (!deckAcceptsCardType(deck, cardType)) return null;
    const card = createCard(cardType, deck.id);
    this.adventure.cards.push(card);
    this.selectCard(card.id);
    this.touch();
    return card;
  }

  /**
   * Add to the set-level initiative deck, creating the deck if needed.
   *
   * The two variants are different enough at birth to be worth separating: a
   * character card acts, so it prints a move badge; an effect card resolves,
   * so it does not. Setting that here means the sidebar's two entry points
   * each land on a card that is already right rather than one to be corrected.
   */
  addInitiativeCard(variant: InitiativeVariant = 'card'): Card | null {
    const card = this.addCard(this.ensureDeck('initiative').id, 'initiative');
    if (card?.type === 'initiative') {
      card.variant = variant;
      card.showMove = variant === 'card';
      if (variant === 'card') card.moveValue = 3;
      this.touch();
    }
    return card;
  }

  /** Add to the set-level rules deck, creating the deck if needed. */
  addRulesCard(): Card | null {
    return this.addCard(this.ensureDeck('rules').id, 'rules');
  }

  /** Add to the set-level event deck, creating the deck if needed. */
  addEventCard(): Card | null {
    return this.addCard(this.ensureDeck('event').id, 'event');
  }

  /**
   * Add a Deception card, unassigned.
   *
   * Every villain and minion deck wants one, and which deck this one is for is
   * the author's call — so it lands in the unowned action deck and waits there
   * rather than guessing at a figure. Its Deck field is how it is claimed.
   */
  addDeceptionCard(): Card {
    const card = createDeceptionCard(this.ensureDeck('action').id);
    this.adventure.cards.push(card);
    this.selectCard(card.id);
    this.touch();
    return card;
  }

  removeCard(id: CardId): void {
    this.adventure.cards = this.adventure.cards.filter((card) => card.id !== id);
    if (this.selection.target === 'card' && this.selection.id === id) {
      this.selectSet();
    }
    this.touch();
  }

  duplicateCard(id: CardId): Card | null {
    const card = findCard(this.adventure, id);
    if (!card) return null;
    const index = this.adventure.cards.indexOf(card);
    const copy = duplicateCard(card);
    this.adventure.cards.splice(index + 1, 0, copy);
    this.selectCard(copy.id);
    this.touch();
    return copy;
  }

  moveCard(id: CardId, deckId: DeckId): void {
    const card = findCard(this.adventure, id);
    const deck = findDeck(this.adventure, deckId);
    if (!card || !deck || !deckAcceptsCardType(deck, card.type)) return;
    this.editCard(id, (card) => {
      card.deckId = deckId;
    });
  }

  /**
   * Drop `id` next to `targetId`, adopting the target's deck.
   *
   * Order within a deck is order within the flat `cards` array, so a reorder is
   * a splice: pull the card out, then put it back beside its target. Adopting
   * the deck means one gesture both reorders and re-parents.
   */
  reorderCard(id: CardId, targetId: CardId, side: 'before' | 'after'): void {
    if (id === targetId) return;

    const cards = this.adventure.cards;
    const from = cards.findIndex((card) => card.id === id);
    const moving = cards[from];
    if (from === -1 || !moving) return;

    const target = cards.find((card) => card.id === targetId);
    if (!target) return;

    const deckId = target.deckId;
    const deck = findDeck(this.adventure, deckId);
    if (!deck || !deckAcceptsCardType(deck, moving.type)) return;
    cards.splice(from, 1);

    // Recompute after the removal — the target may have shifted down one.
    const to = cards.findIndex((card) => card.id === targetId);
    if (to === -1) {
      cards.splice(from, 0, moving);
      return;
    }

    moving.deckId = deckId;
    moving.updatedAt = now();
    cards.splice(side === 'before' ? to : to + 1, 0, moving);
    this.touch();
  }

  /** Drop onto a deck rather than a card: append to the end of that deck. */
  reorderCardIntoDeck(id: CardId, deckId: DeckId): void {
    const cards = this.adventure.cards;
    const from = cards.findIndex((card) => card.id === id);
    const moving = cards[from];
    const deck = findDeck(this.adventure, deckId);
    if (from === -1 || !moving || !deck || !deckAcceptsCardType(deck, moving.type)) return;

    cards.splice(from, 1);
    moving.deckId = deckId;
    moving.updatedAt = now();

    // After the last card of the destination deck, or at the end if it is empty.
    let insertAt = cards.length;
    for (let index = cards.length - 1; index >= 0; index -= 1) {
      if (cards[index]?.deckId === deckId) {
        insertAt = index + 1;
        break;
      }
    }
    cards.splice(insertAt, 0, moving);
    this.touch();
  }

  cardbackSubjectFor(target: CardbackTarget): CardbackSubject | null {
    if (target.entity === 'character') return findCharacter(this.adventure, target.id);
    const deck = findDeck(this.adventure, target.id);
    return deck ? resolveDeckCardback(this.adventure, deck) : null;
  }

  cardbackParentFor(target: CardbackTarget): CardbackDesign {
    if (target.entity === 'character') return createCardback(findCharacter(this.adventure, target.id)?.role ?? 'minion');
    const deck = findDeck(this.adventure, target.id);
    return deck ? inheritedDeckBack(this.adventure, deck) : createCardback('minion');
  }

  setDeckCardbackField<TKey extends keyof CardbackDesign>(id: DeckId, key: TKey, value: CardbackDesign[TKey] | undefined): void {
    const deck = findDeck(this.adventure, id);
    if (!deck) return;
    if (value === undefined) {
      if (deck.cardback) delete deck.cardback[key];
    } else {
      deck.cardback ??= {};
      deck.cardback[key] = value;
    }
    if (Object.keys(deck.cardback ?? {}).length === 0) delete deck.cardback;
    deck.updatedAt = now();
    this.touch();
  }

  clearDeckCardback(id: DeckId): void {
    const deck = findDeck(this.adventure, id);
    if (!deck) return;
    delete deck.cardback;
    deck.updatedAt = now();
    this.touch();
  }

  /** Edit a character's deck back. A command, for the same reason as bands. */
  editCardback(id: CharacterId, mutate: (design: CardbackDesign) => void): void {
    const character = findCharacter(this.adventure, id);
    if (!character) return;
    mutate(character.cardback);
    character.updatedAt = now();
    this.touch();
  }

  /** `cardId` absent edits the primary's own design; present edits that one additional card's. */
  editCharacterCard(
    id: CharacterId,
    mutate: (design: CharacterCardDesign) => void,
    cardId?: HeroCharacterCardId
  ): void {
    const character = findCharacter(this.adventure, id);
    const design = this.characterCardDesignFor(id, cardId);
    if (!character || !design) return;
    mutate(design);
    character.updatedAt = now();
    this.touch();
  }

  /**
   * Edit one band of an initiative card. A command rather than a bound object
   * because the bands panel is a shared child component.
   */
  editBand(
    id: CardId,
    band: InitiativeBandKey,
    mutate: (style: InitiativeBandStyle) => void
  ): void {
    this.editCard(id, (card) => {
      if (card.type === 'initiative') mutate(card.bands[band]);
    });
  }

  /** Edit a card through a mutator, keeping `updatedAt` honest. */
  editCard(id: CardId, mutate: (card: Card) => void): void {
    const card = findCard(this.adventure, id);
    if (!card) return;
    mutate(card);
    card.updatedAt = now();
    this.touch();
  }

  // -- Artwork ----------------------------------------------------------

  private copyVisual(id: CardId, copy: number, create = false): CardCopyVisual | null {
    const card = findCard(this.adventure, id);
    if (card?.type !== 'action' || !Number.isInteger(copy) || copy < 1 || copy > physicalCopyCount(card)) return null;
    let visual = card.copyVisuals.find((entry) => entry.copy === copy);
    if (!visual && create) {
      visual = { copy };
      card.copyVisuals.push(visual);
    }
    return visual ?? null;
  }

  private pruneCopyVisual(id: CardId): void {
    const card = findCard(this.adventure, id);
    if (card?.type !== 'action') return;
    for (const visual of card.copyVisuals) {
      if (visual.artwork && !Object.keys(visual.artwork).length) delete visual.artwork;
      if (visual.symbols && !Object.keys(visual.symbols).length) delete visual.symbols;
      if (visual.style && !Object.keys(visual.style).length) delete visual.style;
    }
    card.copyVisuals = card.copyVisuals.filter((visual) =>
      !!(visual.artwork && Object.keys(visual.artwork).length) ||
      !!(visual.symbols && Object.keys(visual.symbols).length) ||
      !!visual.style || visual.boostSymbol !== undefined || visual.ribbonSymbol !== undefined ||
      visual.boost !== undefined || visual.tuckEffect !== undefined || visual.cornerBadge !== undefined).sort((a, b) => a.copy - b.copy);
    card.updatedAt = now();
    this.touch();
  }

  private patchCopyArtwork(ref: Extract<EntityRef, { entity: 'cardCopy' }>, patch: ArtworkInit): void {
    const visual = this.copyVisual(ref.id, ref.copy, true);
    if (!visual) return;
    const previous = visual.artwork ?? {};
    visual.artwork = { ...previous, ...patch };
    for (const group of ['crop', 'transform', 'adjustments', 'effects'] as const) {
      if (patch[group]) Object.assign(visual.artwork, { [group]: { ...previous[group], ...patch[group] } });
    }
    this.pruneCopyVisual(ref.id);
  }

  resetCopyVisual(id: CardId, copy: number, part: 'artwork' | 'all' = 'all'): void {
    const visual = this.copyVisual(id, copy);
    if (!visual) return;
    delete visual.artwork;
    if (part === 'all') {
      delete visual.symbols;
      delete visual.style;
      delete visual.boostSymbol;
      delete visual.ribbonSymbol;
      delete visual.boost;
      delete visual.tuckEffect;
      delete visual.cornerBadge;
    }
    this.pruneCopyVisual(id);
  }

  setCopySymbol(id: CardId, copy: number, slot: CopySymbolSlot, symbol: CustomSymbolId | null): void {
    const card = findCard(this.adventure, id);
    if (card?.type !== 'action' || (symbol && !copySymbolAvailable(card, slot))) return;
    const visual = this.copyVisual(id, copy, symbol !== null);
    if (!visual) return;
    visual.symbols ??= {};
    if (symbol) visual.symbols[slot] = symbol;
    else delete visual.symbols[slot];
    if (slot === 'cornerBadge') delete visual.cornerBadge;
    else delete visual[slot];
    this.pruneCopyVisual(id);
  }

  setCopyDetail<K extends CopyDetailField>(id: CardId, copy: number, field: K, value: CardCopyVisual[K]): void {
    const visual = this.copyVisual(id, copy, value !== undefined);
    if (!visual) return;
    if (value === undefined) delete visual[field];
    else visual[field] = value;
    // The badge's text field also inserts icons; it supersedes the older icon-only override.
    if (field === 'cornerBadge' && visual.symbols) delete visual.symbols.cornerBadge;
    if (field === 'boostSymbol' && visual.symbols) delete visual.symbols.boostSymbol;
    if (field === 'ribbonSymbol' && visual.symbols) delete visual.symbols.ribbonSymbol;
    this.pruneCopyVisual(id);
  }

  setCopyStyle<K extends CopyStyleKey>(id: CardId, copy: number, key: K, value: CardCopyStyle[K]): void {
    if (!(COPY_STYLE_KEYS as readonly string[]).includes(key)) return;
    const visual = this.copyVisual(id, copy, value !== undefined);
    if (!visual) return;
    if (value === undefined) {
      if (visual.style) delete visual.style[key];
    } else {
      visual.style ??= {};
      visual.style[key] = value;
    }
    this.pruneCopyVisual(id);
  }

  /** A reduction that removes custom visuals needs an explicit keep selection. */
  setCardQuantity(id: CardId, quantity: number, keep?: readonly number[]): boolean {
    const card = findCard(this.adventure, id);
    if (!card || !Number.isFinite(quantity)) return false;
    quantity = Math.max(1, Math.trunc(quantity));
    const count = physicalCopyCount(card);
    if (card.type === 'action') {
      if (quantity < count && !keep && card.copyVisuals.some((visual) => visual.copy > quantity)) return false;
      const retained = keep ?? Array.from({ length: Math.min(count, quantity) }, (_, index) => index + 1);
      if (keep && (quantity >= count || retained.length !== quantity || new Set(retained).size !== quantity ||
          retained.some((copy) => !Number.isInteger(copy) || copy < 1 || copy > count))) return false;
      card.copyVisuals = card.copyVisuals.flatMap((visual) => {
        const index = retained.indexOf(visual.copy);
        return index < 0 ? [] : [{ ...visual, copy: index + 1 }];
      });
      if (this.selection.target === 'card' && this.selection.id === id && this.selection.copy) {
        const index = retained.indexOf(this.selection.copy);
        this.selection = { target: 'card', id, ...(index >= 0 ? { copy: index + 1 } : {}) };
      }
    }
    card.quantity = quantity;
    card.updatedAt = now();
    this.touch();
    return true;
  }

  requestCardQuantity(id: CardId, quantity: number): void {
    if (this.setCardQuantity(id, quantity)) return;
    this.copyQuantityRequest = { cardId: id, quantity };
    this.selectCard(id);
  }

  /**
   * The character-card design a character or one of its `additionalCards`
   * owns — `cardId` absent means the primary's own, present means that
   * specific additional card's. `null` when either half of the address is
   * stale (character deleted, or that card removed).
   */
  characterCardDesignFor(id: CharacterId, cardId?: HeroCharacterCardId): CharacterCardDesign | null {
    const character = findCharacter(this.adventure, id);
    if (!character) return null;
    if (!cardId) return character.characterCard;
    return character.additionalCards.find((card) => card.id === cardId)?.characterCard ?? null;
  }

  /** The artwork block a ref points at, or `null` if the ref is stale. */
  artworkFor(ref: EntityRef): Artwork | null {
    if (ref.entity === 'cardCopy') {
      const card = findCard(this.adventure, ref.id);
      if (card?.type !== 'action' || !Number.isInteger(ref.copy) || ref.copy < 1 || ref.copy > physicalCopyCount(card)) return null;
      return mergeCopyArtwork(card.artwork, this.copyVisual(ref.id, ref.copy)?.artwork);
    }
    if (ref.entity === 'threat') return this.adventure.threat.background;
    if (ref.entity === 'cardArtworkLayer') {
      const card = findCard(this.adventure, ref.id);
      if (!card || card.type !== 'action') return null;
      return card.artworkLayers.find((layer) => layer.id === ref.layerId)?.artwork ?? null;
    }
    if (ref.entity === 'characterBand') {
      return this.characterCardDesignFor(ref.id, ref.cardId)?.[ref.band].artwork ?? null;
    }
    if (ref.entity === 'figure') {
      return this.adventure.figures.find((figure) => figure.id === ref.id)?.reference ?? null;
    }
    const owner =
      ref.entity === 'card'
        ? findCard(this.adventure, ref.id)
        : findCharacter(this.adventure, ref.id);
    return owner ? owner.artwork : null;
  }

  addCardArtworkLayer(id: CardId): CardArtworkLayerId | null {
    const card = findCard(this.adventure, id);
    if (!card || card.type !== 'action') return null;
    const layer = createCardArtworkLayer();
    card.artworkLayers.push(layer);
    card.layerOrder.push(layer.id);
    this.touch();
    return layer.id;
  }

  removeCardArtworkLayer(id: CardId, layerId: CardArtworkLayerId): void {
    const card = findCard(this.adventure, id);
    if (!card || card.type !== 'action') return;
    const index = card.artworkLayers.findIndex((layer) => layer.id === layerId);
    if (index < 0) return;
    card.artworkLayers.splice(index, 1);
    const orderIndex = card.layerOrder.indexOf(layerId);
    if (orderIndex >= 0) card.layerOrder.splice(orderIndex, 1);
    this.touch();
  }

  moveCardCompositeLayer(
    id: CardId,
    layerId: CardCompositeLayerId,
    direction: -1 | 1
  ): void {
    const card = findCard(this.adventure, id);
    if (!card || card.type !== 'action') return;
    const index = card.layerOrder.indexOf(layerId);
    const nextIndex = index + direction;
    if (index < 0 || nextIndex < 0 || nextIndex >= card.layerOrder.length) return;
    [card.layerOrder[index], card.layerOrder[nextIndex]] = [
      card.layerOrder[nextIndex]!,
      card.layerOrder[index]!
    ];
    this.touch();
  }

  /** Attach a local image. Passing `null` detaches it and resets placement. */
  setArtworkSource(ref: EntityRef, source: string | null, label = ''): void {
    if (ref.entity === 'cardCopy') {
      this.patchCopyArtwork(ref, { source, label: source === null ? '' : label,
        crop: { ...FULL_CROP }, transform: { ...DEFAULT_TRANSFORM } });
      return;
    }
    const artwork = this.artworkFor(ref);
    if (!artwork) return;
    artwork.source = source;
    artwork.label = source === null ? '' : label;
    artwork.crop = { ...FULL_CROP };
    artwork.transform = { ...DEFAULT_TRANSFORM };
    this.touch();
  }

  setCrop(ref: EntityRef, patch: Partial<CropRect>): void {
    if (ref.entity === 'cardCopy') { this.patchCopyArtwork(ref, { crop: patch }); return; }
    const artwork = this.artworkFor(ref);
    if (!artwork) return;
    artwork.crop = { ...artwork.crop, ...patch };
    this.touch();
  }

  setTransform(ref: EntityRef, patch: Partial<ArtTransform>): void {
    if (ref.entity === 'cardCopy') { this.patchCopyArtwork(ref, { transform: patch }); return; }
    const artwork = this.artworkFor(ref);
    if (!artwork) return;
    artwork.transform = { ...artwork.transform, ...patch };
    this.touch();
  }

  setAdjustments(ref: EntityRef, patch: Partial<ArtAdjustments>): void {
    if (ref.entity === 'cardCopy') { this.patchCopyArtwork(ref, { adjustments: patch }); return; }
    const artwork = this.artworkFor(ref);
    if (!artwork) return;
    artwork.adjustments = { ...artwork.adjustments, ...patch };
    this.touch();
  }

  setEffects(ref: EntityRef, patch: Partial<ArtEffects>): void {
    if (ref.entity === 'cardCopy') { this.patchCopyArtwork(ref, { effects: patch }); return; }
    const artwork = this.artworkFor(ref);
    if (!artwork) return;
    artwork.effects = { ...artwork.effects, ...patch };
    this.touch();
  }

  /** Reset one aspect of the artwork without disturbing the others. */
  resetArtwork(ref: EntityRef, part: 'crop' | 'transform' | 'adjustments' | 'effects'): void {
    if (ref.entity === 'cardCopy') {
      const visual = this.copyVisual(ref.id, ref.copy);
      if (visual?.artwork) delete visual.artwork[part];
      this.pruneCopyVisual(ref.id);
      return;
    }
    const artwork = this.artworkFor(ref);
    if (!artwork) return;
    switch (part) {
      case 'crop':
        artwork.crop = { ...FULL_CROP };
        break;
      case 'transform':
        artwork.transform = { ...DEFAULT_TRANSFORM };
        break;
      case 'adjustments':
        artwork.adjustments = { ...DEFAULT_ADJUSTMENTS };
        break;
      case 'effects':
        artwork.effects = { ...DEFAULT_EFFECTS };
        break;
    }
    this.touch();
  }

  // -- Style ------------------------------------------------------------

  /**
   * The override object for one layer of the cascade.
   *
   * The threat board has artwork but no card style, so it has no layer here —
   * it is not part of the cascade at all. A figure is the same: it is not a
   * card, so there is no style layer to look up.
   */
  styleFor(target: StyleTarget): CardStyleOverride | null {
    if (target.entity === 'set') return this.adventure.style;
    if (
      target.entity === 'threat' ||
      target.entity === 'figure' ||
      target.entity === 'cardCopy' ||
      target.entity === 'cardArtworkLayer'
    ) {
      return null;
    }
    if (target.entity === 'card') return findCard(this.adventure, target.id)?.style ?? null;
    if (target.entity === 'deck') return findDeck(this.adventure, target.id)?.style ?? null;
    return findCharacter(this.adventure, target.id)?.style ?? null;
  }

  /**
   * Set or clear one key on one layer. `undefined` deletes the key so the
   * value inherits from the layer above again.
   */
  setStyle<TKey extends keyof CardTheme>(
    target: StyleTarget,
    key: TKey,
    value: CardTheme[TKey] | undefined
  ): void {
    if (target.entity === 'deck') {
      const deck = findDeck(this.adventure, target.id);
      if (!deck) return;
      if (value === undefined) {
        if (deck.style) delete deck.style[key];
      } else {
        deck.style ??= {};
        deck.style[key] = value;
      }
      if (Object.keys(deck.style ?? {}).length === 0) delete deck.style;
      deck.updatedAt = now();
      this.touch();
      return;
    }
    const layer = this.styleFor(target);
    if (!layer) return;
    if (value === undefined) delete layer[key];
    else layer[key] = value;
    this.touch();
  }

  /** Drop every override on a layer, returning it to what it inherits. */
  clearStyle(target: StyleTarget): void {
    if (target.entity === 'deck') {
      const deck = findDeck(this.adventure, target.id);
      if (!deck) return;
      delete deck.style;
      deck.updatedAt = now();
      this.touch();
      return;
    }
    const layer = this.styleFor(target);
    if (!layer) return;
    for (const key of Object.keys(layer)) {
      delete layer[key as keyof CardTheme];
    }
    this.touch();
  }
}

/** The app-wide instance. Components import this directly. */
export const workshop = new WorkshopStore();
