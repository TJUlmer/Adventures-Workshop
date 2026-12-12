import type { CardStyleOverride } from '$lib/cards/style';
import type { Card } from '$lib/cards/types';
import type { Character } from '$lib/characters/types';
import type { Artwork } from '$lib/core/artwork';
import type { Id, IsoDateTime } from '$lib/core/id';
import type { Deck } from '$lib/decks/types';
import type { Figure } from '$lib/figures/types';
import type { AdventureMap } from '$lib/map/types';
import type { CustomSymbol } from '$lib/symbols/types';
import type { ThreatTrack } from '$lib/threat/types';
import type { Rulebook } from './rulebooks';
import type { PresentationBox } from './box';

export type SetId = Id<'Set'>;

/**
 * Bumped whenever the persisted shape changes. The importer refuses files it
 * does not know how to migrate rather than silently mangling them.
 *
 * v2 — introduced decks as first-class entities (cards moved from
 *      `characterId` to `deckId`), replaced focal-point art with an artwork
 *      reference plus crop rectangle, and added the style cascade.
 * v3 — cards became template-shaped (action / initiative / rules) to match the
 *      printed Adventures layouts: separate attack and defense values, timed
 *      ability blocks, and a theme built from fills rather than flat colours.
 * v4 — event cards (then called "modifier"); split action cards; per-band
 *      initiative styling, card type text, character assignment and move value.
 * v5 — set-level tools: threat track, figures and box art; character cardbacks.
 * v6 — `modifier` card type and deck kind renamed to `event`. Documents saved
 *      before this still carry the old value; `normalize.ts` maps it.
 * v7 — generated tokens gained a side count and a two-sided flag, and the `hex`
 *      shape became a six-sided `polygon`. Old `hex` tokens map on load; a build
 *      that only knows ≤ v6 would round a polygon token off, so it is refused.
 * v8 — health dials gained a value range, and an event card's reverse heading
 *      gained a placement (offset and rotation). Both fill from the factories on
 *      load, so an older document opens with the stock dial and an unmoved
 *      heading.
 * v9 — every card gained a full-face replacement image, an event card a second
 *      one for its reverse, and the set one for the initiative deck's back. All
 *      default to absent and switched off, so an older document opens composing
 *      exactly what it composed before.
 *
 * v10 — the adventure map: circular spaces, the paths between them, and the
 *      board they are painted on. Absent on an older document, which opens with
 *      the map switched off and empty — a set that never had one is not a set
 *      with a broken one.
 *
 * v11 — placed text gained a rotation, the threat nameplate gained an
 *      uploadable logo, and the map gained placed text of its own plus a
 *      start-position number per space. Every one fills from its factory on
 *      load, so an older document opens with level text, the drawn placeholder
 *      lockup, no map copy and no start markers.
 *
 * v12 — a set copied from a published one records where it came from, as
 *      `origin`. Absent on everything authored from scratch and on every
 *      document written before this, which is exactly right: those sets did
 *      not come from anywhere.
 *
 * v13 — the hero role gained a printed action card (a combat symbol and value
 *      in the ribbon, and who may play it, in place of the attack/defense pair
 *      a villain or minion card carries) and a character card (attack type,
 *      health and special ability the character already had, plus a sidekick
 *      or a flavour quote). Every field fills from its factory on load, so an
 *      older document opens with a plain "attack" ribbon, no sidekick, and no
 *      quote — none of which it had an opinion about before now.
 *
 * v14 — `attackType` gained `lunge`, `reach` and `large` beside `melee` and
 *      `ranged`. A bump for an added enum value rather than an added field,
 *      because `normalizeSet` repairs an unknown attack type by falling back
 *      to `melee` — which is right for a damaged document and wrong for a
 *      newer one, where it would quietly throw the author's choice away.
 *
 * v15 — a hero's character card gained artwork behind each of its three
 *      bands, and `subtitle` became a *shortened name* rather than an epithet
 *      — the action cards' ribbon prints it where the character card prints
 *      the full one. Nothing is lost by the change of meaning: the field was
 *      never drawn on anything.
 *
 * v16 — a hero gained `additionalCards`, further named identities sharing its
 *      roster entry, deck and figures — a duo like Cloak & Dagger, entered as
 *      "+1 character card" rather than as two linked characters — and
 *      `printedName`, the joint label printed when there is more than one. A
 *      hero's sidekick, when it was a single tracked companion rather than a
 *      swarm, is folded into its first additional card on load; a swarm
 *      sidekick is untouched. Absent on an older document, which opens with
 *      no additional cards and its sidekick exactly as it was.
 *
 * v17 — a character card's design gained `replacement`/`useReplacement`, the
 *      same finished-image escape hatch every other printed face already
 *      has, and each additional card gained a `characterCard` of its own —
 *      independent of the primary's, since two identities sharing one deck
 *      do not have to share one look. Absent on an older document, which
 *      opens with every design composed as before and every additional card
 *      matching the primary's own colours, exactly what a shared design was.
 *
 * v18 — an action card's `AbilityBlocks` gained `bonusAbility`, printed last
 *      below After Combat with its own ink (`CardTheme.bonusAbilityInk`)
 *      rather than sharing the timed blocks' colour, since it is not a fourth
 *      timing. `CardTheme` also gained `abilityFontSize`, overriding
 *      `ABILITY.size` in `renderer/geometry.ts` — a temporary dial for
 *      finding the right printed size by eye, not a genuine per-card choice.
 *      Absent on an older document, which opens with no bonus text and the
 *      template's own measured size, exactly as it printed before.
 *
 * v19 — a set gained `customSymbols`: author-uploaded glyphs, usable inline in
 *      ability text and rich text anywhere the built-in combat symbols
 *      are. Absent on an older document, which opens with an empty registry
 *      and no `{{custom:…}}` tokens to resolve, exactly as before.
 *
 * v20 — a character card's design gained `healthBadge` and `healthBadgeAccent`,
 *      the START HEALTH shield's own colour and the small triangle notched
 *      into it, independently of the border's. Absent on an older document,
 *      which opens with both in their printed colours, exactly as before. Unrelated:
 *      every `Artwork` gained an `opacity` adjustment, needing no version of
 *      its own — `adjustments` was already read back key by key with a
 *      default for anything missing, the same way an older document already
 *      opened with no sepia or greyscale applied.
 *
 * v21 — an action card's `AbilityBlocks` gained `bonusIcon`, a larger icon
 *      printed beside the Bonus ability paragraph in its own column rather
 *      than inline with the text. Stored as the same `{{token}}` string an
 *      inline symbol uses, so it resolves through the existing symbol
 *      machinery. Absent on an older document, which opens with no bonus
 *      icon, exactly as it printed before. Unrelated: `CardTheme` gained
 *      `bonusIconSize`, the icon's printed height, needing no version of its
 *      own — a style override was already read back generically and merged
 *      key by key with a default for anything missing (`mergeCardStyle`),
 *      the same way an older document already opened with the icon at its
 *      stock size.
 *
 * `CardTheme` also later gained `customPattern`, a single non-repeating
 * image laid over the body panel alongside the tiled `pattern`. Needs no
 * version bump of its own, for the same reason `bonusIconSize` (v21) and
 * `opacity` (v20) did not — a style override is already read back
 * generically and merged key by key with a default for anything missing.
 *
 * v22 — a character card's design gained `quoteInk`, the colour of the quote
 *      text, its attribution and its quotation marks — previously fixed ink
 *      (cream marks, white text), independently of the border's colour, the
 *      same shape as `healthBadge`/`healthBadgeAccent` (v20). Absent on an
 *      older document, which opens with the quote panel in its printed
 *      colours, exactly as before.
 *
 * v23 — a map's start marker gained `startSide`, which edge of the rim its
 *      diamond sits on, replacing a single hardcoded upper-left corner; and
 *      the map gained `startInk`, the numeral's own colour, replacing an
 *      unwired CSS variable no document had ever set. Absent on an older
 *      document, which opens with every marker at `'top'` and the numeral in
 *      its previous fixed cream — the same colour that variable's fallback
 *      always resolved to, so nothing visibly changes on load.
 *
 * v24 — a character card's design gained `abilityInk` (the special ability's
 *      name, rule and body text, one colour for all three) and `moveInk`
 *      (the move value's own ink, starting with the digit and the arrow
 *      beside it — see v25) — both previously fixed black, independently of
 *      the border's colour, the same shape as `quoteInk` (v22). The arrow
 *      came out of the printed `ink` art into its own mask for this — see
 *      `tools/hero-card-assets.py`'s `split_move_ink` — so it could take a
 *      colour at all. Absent on an older document, which opens with both in
 *      their printed black, exactly as before.
 *
 * v25 — a character card's design gained `healthInk`, the START HEALTH
 *      value's own colour — the hero's own badge and every reused copy of
 *      it (a swarm sidekick's shifted or paired badges) — previously fixed
 *      white, the same shape as `healthBadge`/`healthBadgeAccent` (v20).
 *      Unrelated: `moveInk` (v24) now also covers the word MOVE, which
 *      `split_move_ink` (renamed from `split_move_arrow`) pulls out of
 *      `ink` alongside the arrow rather than leaving fixed — needs no
 *      version bump of its own, since the field already existed and every
 *      document already had an opinion about its colour. Absent on an
 *      older document, `healthInk` opens in its printed white, exactly as
 *      before.
 *
 * v26 — a map gained `size`, one of `MAP_SIZES`' three named board shapes
 *      (`small`/`medium`/`large`), replacing a fixed single default aspect
 *      with an author's own choice — see `map/types.ts`. Setting it also
 *      sets `aspect` to match, but the two are stored separately: an older
 *      document has no `size` and is labelled `large` for it, without
 *      touching whatever `aspect` it already had, so a map already placed
 *      against its own numbers does not shift under its spaces. Absent on
 *      an older document otherwise, which opens exactly as it always
 *      printed.
 *
 * v27 — a map space gained `rotation`, degrees clockwise applied to its
 *      `zones`' own wedges (see `MapBoard.svelte`'s `wedge()`), so a split
 *      space's colours can be turned without moving the space itself.
 *      Absent on an older document, which opens at 0° — the same wedge
 *      layout it always drew. The map itself gained `palette`, colours an
 *      author has explicitly added to the "Colour this space" swatch via
 *      its "+" button, on top of whatever the swatch already finds by
 *      reading the board. Absent on an older document, which opens with an
 *      empty one — nothing it showed before is lost, since that swatch
 *      still reads the board directly regardless.
 *
 * v28 — a set gained `kind`, one of `SET_KINDS`: an *adventure*, which is
 *      everything the app has ever made, or a *heroes set*, a box of
 *      playable figures with no villain to face. The kind only ever hides
 *      what a heroes set has no use for — the villain and minion rosters,
 *      the initiative deck, events, the threat track — and changes which
 *      completeness checks apply; nothing about a card, a character or a
 *      map is stored differently because of it. Absent on an older
 *      document, which opens as `adventure` and is therefore untouched:
 *      every set authored before this existed was an adventure by the only
 *      definition there was.
 *
 * v29 — a generated token gained `lengthMm`, its reach on the Z axis
 *      alongside `diameterMm`'s reach on X — see `models/token.ts`'s
 *      `faceGeometry`. Only a polygon reads it; a circle stays a circle.
 *      Equal reaches is the regular polygon every token used to be forced
 *      into, which for four sides could only ever be a square — unequal is
 *      what makes it a rectangle, or an elongated hexagon, instead. Absent
 *      on an older document, `lengthMm` is repaired to that document's own
 *      `diameterMm`, not the factory default — a token that was regular
 *      before this field existed opens exactly as regular now, whatever its
 *      own size happened to be.
 *
 *      Unrelated, and needing no bump of its own: the health dial's new
 *      two-sided art reads the *existing* `Figure.token.twoSided` field —
 *      present on every figure regardless of kind, but never once consulted
 *      for a dial before now. The fixed dial's atlas compositor still reads
 *      that field; the mesh itself always contains both faces.
 *
 * v32 — an action card gained `showRibbonSymbol`/`ribbonSymbol`: the ribbon's
 *      foot, the strip between the name ribbon's point and the divider, filled
 *      so the two read as one line, with a symbol standing in it. Two added
 *      fields with `false`/`''` defaults, so a v31 document opens with the
 *      foot off and looks exactly as it did — the bump is here because a v32
 *      document opened by a v31 build would silently drop the foot, not
 *      because anything repairs wrongly without it.
 *
 * v31 — `AdventureMap.size` gained a fourth value, `custom`, which takes the
 *      board's aspect from the attached artwork rather than from one of
 *      `MAP_SIZES`' three fixed shapes. An added enum value rather than an
 *      added field, and it needs the bump for the same reason `lunge`/`reach`/
 *      `large` did at v14: `normalizeSet` repairs an unrecognised `size` by
 *      falling back to `large`, which is right for a damaged document and
 *      wrong for a newer one — a v31 custom board opened by a v30 build would
 *      silently lose its shape. Nothing else moved; `aspect` was always stored
 *      separately from `size`, which is what made this expressible at all.
 *
 * v30 — a character card's design gained `quoteScale`, a multiplier on the
 *      printed size of the quote and its attribution together. One number for
 *      both, since they are one piece of copy set at two sizes; the quotation
 *      marks are excluded, being a supplied picture at a measured position.
 *      Absent on an older document, repaired to `1` — the template's own
 *      size, which is exactly what every card authored before this printed.
 *
 * v33 — a rules card gained `landscape`: printed sideways, at
 *      `CARD_FORMATS.rulesLandscape` instead of `.rules`, with its own
 *      geometry (`RULES_LANDSCAPE`) rather than the portrait layout rotated.
 *      Defaults to `false`, so a v32 document opens exactly as it did — the
 *      bump is here because a v33 document opened by a v32 build would
 *      silently print every rules card portrait, heading and body intact but
 *      the chosen orientation lost.
 *
 * v34 — a rules card gained `headingAlign` ('left' | 'center' | 'right'),
 *      applied as the heading band's own text-align. Defaults to `'left'`,
 *      which is what every card printed before this — plain, unset
 *      `text-align` — so the bump is here only because an older build
 *      opening a v34 document would silently drop a chosen centred or
 *      right-aligned heading back to left. The body's own rich text gained
 *      inline colour and per-paragraph alignment in the same change, but
 *      neither needed a bump: both live inside `body`, already a free-form
 *      sanitised HTML string an older build already tolerates — it simply
 *      strips a style declaration it does not recognise, the same graceful
 *      loss any older sanitiser already accepts for markup it predates.
 *
 * v35 — a character's card back gained `frame`, the printed border's own
 *      colour. Meaningful only for a hero's back today — `HeroCardbackFace`
 *      masks it over the template's thin frame line; a villain's or
 *      minion's own template is still a flat overlay this does nothing to.
 *      Defaults to `#f6eada`, the colour already sampled off the template,
 *      so an older document opens looking exactly as it always did. The
 *      bump is here because an older build opening a v35 document would
 *      silently drop a chosen frame colour back to that default — no data
 *      loss, but a visible one.
 *
 * v36 — a generated token gained a third shape, `silhouette`: the piece's
 *      outline traced from the reference image's own alpha channel, so a
 *      cut-out skull becomes a skull-shaped token rather than a disc with a
 *      skull cropped into it. The traced outline is stored on the build as
 *      `outline` (a closed loop of points normalised to the art frame, plus
 *      the key of the picture, zoom and detail it was traced from), beside
 *      `outlineDetail`, how closely the trace follows the edge. Both default
 *      to absent and 1.5, so an older document opens exactly as it did — no
 *      token it holds is a silhouette. The bump is here for the enum value
 *      more than the fields, the same reason v14's `attackType` and v7's
 *      `hex` needed one: a v35 build opening a v36 document repairs an
 *      unrecognised `shape` by falling back to `circle`, which is right for
 *      a damaged document and, here, would silently round a traced piece
 *      off and drop the trace with it.
 *
 * v37 — the adventure map gained two fields for authoring, not for the print:
 *      `spaceOpacity` (board-wide, `0`..`1`, fading every space's own fill so
 *      the artwork underneath can show through) and `MapPath.curve` (how far
 *      a path bows off a straight line, as a fraction of the distance between
 *      its two spaces). Both default to the values that draw exactly what an
 *      older document always drew — `1` (fully opaque) and `0` (straight) —
 *      so nothing already on a board moves or fades. The bump is here for the
 *      same reason v35's frame colour needed one: an older build reading a
 *      newer document would silently drop a non-default value of either back
 *      to that default, which is a visible change to a board an author had
 *      deliberately set up.
 *
 * v38 — the adventure map gained `zoneStyles`: a pattern (built-in or a
 *      custom uploaded tile), keyed by colour rather than by space, so every
 *      wedge painted that colour anywhere on the board — a whole terrain
 *      "zone" in the printed-board sense, not a single space's own `zones`
 *      list — picks it up together. Defaults to `[]`, so an older document
 *      opens with every space exactly as plain-coloured as it already was.
 *      The bump is here for the same reason as v35/v37 above: an older build
 *      reading a newer document would silently drop every zone's pattern.
 *
 * v39 — a map path gained `modifier`, initially `none | oneway`. The one-way
 *      tag prints an attack +1 and gives the otherwise-undirected `from`/`to`
 *      pair a direction while it is active. Defaults to `none`, so every path
 *      in an older document remains the ordinary two-way connection it was.
 *      An older build would silently discard an active tag, so it must refuse
 *      a v39 document rather than changing the rules printed on its board.
 *
 * v40 — v39's single `MapPath.modifier: none | oneway` became two independent
 *      booleans, `oneWay` and `modifier`, producing the four printed states:
 *      ordinary black, black + attack modifier, orange arrow, and orange
 *      arrow + attack modifier. The old `'oneway'` value meant the black tag
 *      and therefore repairs to `oneWay: false, modifier: true`, preserving
 *      every v39 board exactly rather than reinterpreting it as an orange
 *      arrow. `AdventureMap.oneWayColor` stores the measured orange instead
 *      of hardcoding printable colour in the renderer. Older paths default
 *      both toggles off; an older build would lose either active rule.
 *
 * v41 — a path gained `secretPassage` and `secretPassageFade`: paired portal
 *      medallions centred on the two space edges, with their connecting route
 *      fading transparent towards the middle. Secret passage is mutually
 *      exclusive with the orange arrow and combat modifier in the editor.
 *      `AdventureMap.secretPassageColor` stores the measured grey-lilac now
 *      so later hue controls need no renderer shape change. Older paths
 *      default off at the reference fade length; an older build would redraw
 *      an active portal as an ordinary black connection, changing its rules.
 *
 * v42 — secret passages moved off `MapPath` and onto individual spaces as an
 *      optional `{ angle, curve, fade }` marker. Printed portals communicate
 *      their link through matching medallions, not through a line drawn
 *      between them, so each endpoint must be independently placeable and
 *      aimable. Normalisation splits a v41 secret path into one marker on each
 *      endpoint and removes that forced path; older spaces default to no
 *      marker. An older build would discard every marker and cannot read v42.
 *
 * v43 — each `MapSecretPassage` gained its own exact `color` and optional
 *      Symbols-tab `symbolId`. Colour moved off the map-wide field because
 *      independently placed endpoints also need independently reproducible
 *      tints; the measured grey-lilac remains the factory/reset default.
 *      Normalisation carries v42's map-wide tint into every old marker and
 *      defaults the symbol to the supplied keyhole mark. An older build would silently
 *      discard both customisations and cannot read v43.
 *
 * v44 — each `MapPath` gained `largeFighter`, which draws the official
 *      large-fighter restriction pin on that connection. Older paths default
 *      to false. An older build would silently discard the marker and cannot
 *      read v44.
 *
 * v45 — the adventure map gained ordered `environment` pieces: embedded PNG
 *      scene elements positioned above its spaces. Older maps default to an
 *      empty list. An older build would silently discard every placed piece,
 *      so it must refuse a v45 document.
 *
 * v46 — the map's default `pathColor` changed from `#101010` to `#1b1b18`,
 *      matching the fixed black pixels in the refined one-way arrow artwork.
 *      Normalisation updates only that exact former default; any other stored
 *      path colour remains an intentional author value.
 *
 * v47 — each of a hero character card's three bands gained `labelInk`, the
 *      colour of its own printed tab label and START HEALTH caption. Those
 *      words were fixed ink in the template picture until now, so an older
 *      document opens with each band's sampled default — white on the two
 *      navy bands, black on the gold ability panel — and looks exactly as it
 *      always did. The bump exists because an older build cannot render the
 *      choice at all: it has no label masks and its own ink pictures still
 *      carry the words, so a chosen colour would be silently dropped.
 *
 * v48 — a set gained `singleHero`, marking the direct “New Hero” authoring
 *      path. Its document identity follows its one hero instead of carrying a
 *      separate set name, subtitle and description. Older documents default
 *      false, so every existing adventure and heroes box keeps its own
 *      identity exactly as before.
 *
 * v49 — action cards gained `showBoostEffect`/`boostEffect`: an optional
 *      labelled capsule joined to the boost disc. Older cards default to the
 *      effect off with empty copy; an older build would silently discard an
 *      enabled effect, so it cannot read a v49 document.
 *
 * v50 — action cards gained an optional bonus attack: its own title, attack
 *      value and ability copy in a divided lower panel. The built-in text
 *      symbol registry also gained `bonus_attack`. Older cards default the
 *      whole effect off; older builds would discard these fields.
 *
 * v51 — a hero's sidekick gained `subtitle`, the shortened name used on action
 *      card ribbons. Older documents default it blank and therefore keep using
 *      the sidekick's full name; older builds would silently discard it.
 *
 * v52 — a hero character-card design gained `sidekickDisc`, the author-chosen
 *      fill for the small token discs shown by 1–2 HP swarm sidekicks. Older
 *      documents default to the former fixed grey; older builds would silently
 *      discard the chosen fill.
 *
 * v53 — action cards gained an optional tuck-effect reminder, its bottom/right
 *      orientation and independently themed bar/ink colours. Older cards
 *      default the effect off and older builds would discard those choices.
 *
 * v54 — action cards gained an optional upper-right corner badge containing a
 *      symbol or short value, with independently themed background and content
 *      colours plus background opacity. Older cards default the effect off and
 *      older builds would silently discard the badge content and styling.
 *
 * v55 — a hero character-card design gained `abilityScale`, one multiplier for
 *      the Special Ability name and body text. Older designs normalise to the
 *      template's original size; older builds would discard the chosen scale.
 *
 * v56 — action cards gained `boostSymbol`, an optional custom-symbol token that
 *      replaces the number inside the boost disc. Older cards default it blank;
 *      older builds would silently discard the selected symbol.
 *
 * v57 — the adventure map gained `autoLargeFighter`, a map-wide option that
 *      prints the restriction pin on connections whose space centres are more
 *      than 87.5mm apart. It defaults off so every older board keeps exactly
 *      its manually chosen pins; older builds would discard the automatic rule.
 *
 * v58 — the adventure map gained `labelCorner`, placing its title and author
 *      plate in any corner. Older boards default to the requested lower-left;
 *      older builds would discard a chosen corner.
 *
 * v59 — the adventure map gained `showLabel`, allowing its title, UMLabs mark
 *      and author credit to be hidden without discarding their content. Older
 *      boards default on; older builds would discard the visibility choice.
 *
 * v60 — an action-card ability's single `bonusAbility`/`bonusIcon` pair became
 *      an ordered list of up to two Bonus abilities. Each entry may override
 *      its own ink, text size and icon size while inheriting the old card-theme
 *      values when unset. Older documents repair their existing Bonus ability
 *      into the first entry; older builds would discard the second entry and
 *      every per-entry presentation choice. Ordinary ability copy now stays at
 *      its measured template size instead of following `abilityFontSize`, which
 *      remains the inherited Bonus ability text-size default.
 *
 * v61 — each Bonus ability gained `showDivider`, an optional rule immediately
 *      above that paragraph in its own effective ink. Older documents default
 *      it off, preserving their existing composition; older builds would
 *      silently discard the choice.
 *
 * v62 — a hero action card's combat symbol gained the three Scheme/combat
 *      hybrid values. The field itself already existed and normalization reads
 *      the expanded enum; the bump prevents an older build from repairing a
 *      newer hybrid choice to `null` and silently discarding it.
 *
 * v63 — a set gained finished PDF rulebooks. Older sets open with none; older
 *      builds cannot silently discard an attached book on save.
 *
 * v64 — a set gained an optional presentation box for Tabletop Simulator.
 * v65 — the presentation box gained an optional six-face texture image.
 *      Older sets keep their existing flat export until an author adds one.
 *
 * v66 — the set's single `map` became an ordered `maps` array and each map
 *      gained a stable ID. Older documents keep their existing board as the
 *      first entry; older builds would discard every additional map on save.
 *
 * v67 — each map gained a persisted spaces-and-paths visibility setting.
 *      Existing maps remain visible; older builds would discard the choice.
 *
 * v68 — action cards gained ordered full-card artwork overlays for border
 *      breaks. Older cards open with none; older builds would discard them.
 *
 * v69 — artwork transforms gained independent horizontal and vertical stretch.
 *      Existing artwork remains at 100% in both dimensions.
 *
 * v70 — action-card overlays gained four fixed insertion points through the
 *      card composition, preserving the former above-frame position by default.
 *
 * v71 — those insertion points became one freely reorderable stack containing
 *      both uploaded artwork and the four built-in card-element groups. Older
 *      cards are expanded into the same back-to-front order they already drew.
 *
 * v72 — each action-card ability block gained one main text-size value shared
 *      by its untimed, Immediately, During Combat and After Combat paragraphs.
 *      Existing cards retain the measured template size; older builds would
 *      silently discard an author's adjustment.
 *
 * v73 — action cards gained a separate Bonus Attack ability text-size value.
 *      Existing cards retain the measured template size; older builds would
 *      silently discard an author's adjustment.
 *
 * v74 — action cards gained a per-card ribbon-name condensation value. Existing
 *      names retain their natural width; older builds would silently discard
 *      an author's adjustment.
 *
 * v75 — card styles gained independent tiled and custom-image name-ribbon
 *      patterns. Older documents inherit no ribbon pattern; body patterns keep
 *      their existing keys and placement.
 *
 * v76 — character-card designs gained `sidekickCountInk` for the sidekick
 *      quantity text. Older designs retain the template's white count.
 *
 * v77 — drafts gained compact publication fingerprints so Home can distinguish
 *      published work that still matches its latest snapshot from newer edits.
 *
 * Older documents are *repaired*, not rejected — see `sets/normalize.ts`. Only
 * a version newer than this build understands is refused.
 */
/** v78 — decks gained sparse card-back and card-style overrides. */
/** v82 preserves independent sidekicks on additional hero character cards. */
/** v83 stores the master map switch independently of individual boards. */
/** v84 adds defense and versatile variants for bonus combat effects. */
/** v85 adds rich-text special abilities on hero character cards. */
/** v87 adds more deck layouts, including per-card text panels and tracks. */
export const SET_SCHEMA_VERSION = 87;

/**
 * What a set is for.
 *
 * `adventure` is the original and stays the default everywhere — a villain,
 * its minions, the threat track it advances along and the board it is fought
 * on. `heroes` is a box of playable figures on their own: no antagonist, and
 * so no initiative deck driving one, no events and no threat track.
 *
 * A map belongs to *both*, deliberately. Heroes need somewhere to fight each
 * other, which is why `MAP_SIZES` offers boards smaller than an adventure's.
 */
export const SET_KINDS = ['adventure', 'heroes'] as const;
export type SetKind = (typeof SET_KINDS)[number];

export interface SetKindMeta {
  readonly label: string;
  readonly /** One line for a chooser. Says what the box *is*. */ summary: string;
  /** What the app does differently. Written for someone who has never seen it. */
  readonly detail: string;
  readonly icon: string;
}

export const SET_KIND_META: Readonly<Record<SetKind, SetKindMeta>> = {
  adventure: {
    label: 'Adventure',
    summary: 'Heroes face a villain and its minions.',
    detail:
      'The full box: heroes, a villain, minions, an initiative deck that drives ' +
      'the villain’s turn, event cards, a threat track and a map.',
    icon: 'skull'
  },
  heroes: {
    label: 'Heroes set',
    summary: 'A box of heroes, with no villain to face.',
    detail:
      'Just heroes and their cards — plus rule cards and a map if you want them. ' +
      'Villains, minions, the initiative deck, events and the threat track are ' +
      'hidden, because a heroes set has nothing to use them for.',
    icon: 'users'
  }
} as const;

/**
 * Where a set was copied from, if it was copied.
 *
 * Recorded once, when the copy is taken, and never rewritten — this describes
 * an *event*, not a relationship, so it stays true after the original is
 * renamed, withdrawn or deleted. Two things it deliberately is not: a live
 * link (the original may be gone, and the copy must still open), and a grant
 * of any kind (nothing about a fork is enforced by it).
 *
 * `revision` is the load-bearing field. It is the merge base for offering
 * changes back, and it is only obtainable here: publishing overwrites, so the
 * document a fork started from stops existing the moment its original is
 * published again. See `fingerprint` for the rest of that argument.
 */
export interface SetOrigin {
  /** The share token copied from. The handle a person can still follow. */
  slug: string;
  /** The published row's id — what a contribution will be addressed to. */
  setId: string;
  /** The revision copied. The merge base. */
  revision: number;
  /** The author's display name at the time. A credit, never an authority. */
  authorName: string;
  copiedAt: IsoDateTime;
  /**
   * A content hash per entity id, as things stood at the moment of copying.
   *
   * This is how a change offered back can tell "I changed this" from "the
   * owner changed this" without keeping a second copy of the whole document —
   * see `sets/fingerprint.ts`. Optional because a reader must never assume it
   * is there: a fork taken by a future build that drops it, or a hand-edited
   * document, is still a valid fork.
   */
  fingerprint?: Record<string, string>;
}

export interface SetMeta {
  author: string;
  description: string;
  readonly createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
  /**
   * Private draft bookkeeping for Home's publication shelves.
   *
   * `current` is derived before every save. `published` records the matching
   * value only after that scope successfully publishes. Keeping both in the
   * draft makes the answer portable across devices without fetching public
   * documents or treating the publication as the editable source.
   */
  publication: PublicationSync;
}

export interface PublicationSync {
  current: Record<string, string>;
  published: Record<string, string>;
}

/**
 * The whole document, and the only thing that gets saved or exported.
 *
 * Characters, decks and cards are kept as flat arrays rather than nested
 * trees, related by ID:
 *
 *   Set ─┬─ characters
 *        ├─ decks   (ownerId → Character, or null for the adventure itself)
 *        └─ cards   (deckId  → Deck)
 *
 * Re-parenting anything is then a one-field edit, every grouping the UI shows
 * is derived rather than duplicated, and the whole document is plain JSON —
 * no Maps, Sets or Dates to reconstruct on load.
 */
export interface AdventureSet {
  readonly id: SetId;
  readonly schemaVersion: number;
  /**
   * Whether this is an adventure or a box of heroes. See `SET_KINDS`.
   *
   * Presentation and completeness only — it hides sections a heroes set has
   * no use for and changes which checks `assessSet` applies. Nothing is stored
   * differently because of it, which is what makes switching back and forth
   * lossless: everything a hidden section held is still in the document.
   */
  kind: SetKind;
  /** A standalone hero whose document identity is the hero's own identity. */
  singleHero: boolean;
  name: string;
  subtitle: string;
  meta: SetMeta;
  /** Look overrides applied to every card in the set, under each card's own. */
  style: CardStyleOverride;
  characters: Character[];
  decks: Deck[];
  cards: Card[];
  /** The villain's threat track, if the adventure uses one. */
  threat: ThreatTrack;
  /** The boards this set may be played on. At least one disabled entry exists. */
  /** An absent master setting inherits the inclusion state of legacy boards. */
  mapsEnabled?: boolean;
  maps: AdventureMap[];
  /** Miniatures, tokens and other physical components. */
  figures: Figure[];
  /** Finished PDF rulebooks included with this set. */
  rulebooks: Rulebook[];
  /** Optional presentation bag in Tabletop Simulator, not a game piece. */
  box: PresentationBox;
  /** Author-uploaded glyphs, insertable inline in ability text and rich text. */
  customSymbols: CustomSymbol[];
  /** Box art, shown on the set's home page. */
  boxArt: Artwork;
  /**
   * A finished image standing in for the printed initiative deck back.
   *
   * Set-wide rather than per card, because that is what the back is: the
   * initiative deck belongs to the adventure and every card in it shows the
   * same reverse. A character's deck back lives on the character for the same
   * reason — one back, wherever the thing it backs is owned.
   */
  initiativeBack: Artwork;
  useInitiativeBack: boolean;
  /** Where this set was copied from. `null` for anything authored here. */
  origin: SetOrigin | null;
}

/** A deck with its cards resolved, as the sidebar and stats want them. */
export interface DeckEntry {
  deck: Deck;
  cards: Card[];
  /** Physical cards once quantities are counted. */
  printCount: number;
}

/** A character with its non-initiative decks resolved. */
export interface CharacterEntry {
  character: Character;
  decks: DeckEntry[];
  cardCount: number;
  printCount: number;
}

/**
 * The set grouped the way the sidebar presents it. Every deck appears exactly
 * once: initiative decks are collected under `initiative` whoever owns them,
 * and a deck whose owner was deleted lands in `loose`.
 */
export interface SetOutline {
  /** Shown first — a hero is who the set is played *as*, the rest is who it is played against. */
  heroes: CharacterEntry[];
  /** Any number in an adventure; empty for a box of heroes. */
  villains: CharacterEntry[];
  minions: CharacterEntry[];
  /** Sidekicks, shown only when the role is in use. Not offered yet — see `SELECTABLE_ROLES`. */
  others: CharacterEntry[];
  initiative: DeckEntry[];
  rules: DeckEntry[];
  events: DeckEntry[];
  loose: DeckEntry[];
}
