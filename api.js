// The API surface, pure (D24): everything the local server and the browser
// build both need to answer "/api/*"-shaped requests, with no Node import and
// no filesystem of its own. `serve.ts` wraps this in HTTP; `sim/web/boot.ts`
// wraps it in a browser store and hangs it off `window.SIM_API`. Either host
// hands `createApi` a `Store` -- everything that needs a disk goes through it,
// so the same rules run byte-for-byte on both (D1, D12).
//
// `handle(method, path, body)` returns `{ status, data }` rather than writing
// to a response: it has no HTTP object to write to, and a browser call has no
// real status code either, so callers on both sides read `status` uniformly.
import { callProblem, isHero } from './engine/encounter/called.js?v=mye1qhee';
import {
  active, apply, attacksPerAction, attackOptions, byId, canAffordUse, checkObjectAttack,
  cloneEncounter, coverFor, deserializeEncounter, escapableConditions, getLegalActions, openingRoutes, shelterOf,
  inOperatingReach, inRange, living, movementField, objectivesView, objectProfile, occupancy,
  hiddenZones, omensView, opportunityThreats, reachOf, wavesView, workZones, ReactionPause, serializeEncounter, summary, swings,
} from './engine/encounter.js?v=mye1qhee';
                                                                                                                              
import { averageOf, damageMultiplier, effectiveAc, COVER_AC, partsOf, previewAttack } from './engine/attack.js?v=mye1qhee';
import { MASTERY_TEXT } from './engine/mastery.js?v=mye1qhee';
import { charmReady, numbersFor } from './engine/magic.js?v=mye1qhee';
import { spentLoading } from './engine/encounter/attacks.js?v=mye1qhee';
import { auraOf } from './engine/auras.js?v=mye1qhee';
import { mustDo, orderText } from './engine/encounter/orders.js?v=mye1qhee';
import { followsUp } from './engine/encounter/strike-back.js?v=mye1qhee';
import {
  TERRAIN, bodyCover, bodySees, canStopAt, costMap, distance, groundDistance, idx, pathTo,
  laddersOf, sightCell, speedOf,
} from './engine/grid.js?v=mye1qhee';
import { blastCells, chainOf, willBreak, wouldCatch } from './engine/encounter/blasts.js?v=mye1qhee';
import { spellOddsAt, thingById, thingOdds, thingSpellProblem, thingWeaponProblem } from './engine/encounter/things.js?v=mye1qhee';
import { objectAsCombatant } from './engine/encounter/shared.js?v=mye1qhee';
import { foreseen } from './engine/encounter/shove.js?v=mye1qhee';
import { riseCost } from './engine/encounter/company.js?v=mye1qhee';
import { SHOVES, canGiveUpAttack, shoveOdds, shoveProblem, weaves } from './engine/encounter/unarmed.js?v=mye1qhee';
import { shelterFrom } from './engine/encounter/shared.js?v=mye1qhee';
import { takes } from './engine/encounter/sure.js?v=mye1qhee';
                                             
import { hideProblem } from './engine/encounter/hiding.js?v=mye1qhee';
import { SWAPS, trickDc, tricksOf } from './engine/encounter/tricks.js?v=mye1qhee';
import { sneakKey } from './engine/encounter/targeting.js?v=mye1qhee';
import { areaCells, creaturesIn, previewSaveEffect, saveFailChance } from './engine/saves.js?v=mye1qhee';
import { alterLimit, alterSpell, altersFor, hastenedBy, markTargets, pointsLeft, slotTrades } from './engine/alters.js?v=mye1qhee';
import { armed, armLength, defensesOf, effectOf, flySpeed, keepsUp, ruleOf, typeOf } from './engine/effects.js?v=mye1qhee';
import { canCome, teleportProblem } from './engine/encounter/movement.js?v=mye1qhee';
import { occupiedCells } from './engine/grid.js?v=mye1qhee';
import { asPosts, goesRound, standingOn, wallPlan, without } from './engine/encounter/walls.js?v=mye1qhee';
import { choiceSets } from './engine/encounter/stances.js?v=mye1qhee';
import { landingChance, poolOf, strikesLeft, strikesNow } from './engine/encounter/strikes.js?v=mye1qhee';
import { under } from './engine/traits.js?v=mye1qhee';
import { effectProblem } from './engine/encounter/effects.js?v=mye1qhee';
import { roundsForDuration } from './engine/zones.js?v=mye1qhee';
import { art, characterOptions, content, mapKeys, monster, rawMap, usePacks, spellHere } from './engine/content.js?v=mye1qhee';
import { beastSprite, calledSprite, spriteFor, typeKeyFor } from './engine/art.js?v=mye1qhee';
import { formCard } from './engine/forms.js?v=mye1qhee';
import { shapeProblem, usualShape } from './engine/encounter/shapes.js?v=mye1qhee';
import {
  ABILITY_KEY, areaOf, castable, damageOf, dealsItsOwnDamage, healingFor, isHealing, pushOf,
  beamsOf, honedFor, saveEffectFor, slotsRemaining, spellData, spellProfile, targetCountFor, touches, typedFor,
} from './engine/spells.js?v=mye1qhee';
import { lentTo } from './engine/again.js?v=mye1qhee';
import { attackerOf, newlyIn, swingAt, thingOf } from './engine/encounter/lasting.js?v=mye1qhee';
import { areaRangeProblem, castLevelFor, creatureTargetProblem, preserveLife, unsculpted, zoneCells } from './engine/encounter/spellcasting.js?v=mye1qhee';
import { asksAttackRoll, capitalize, formatDice, spellSummaryFor } from './engine/spell-summary.js?v=mye1qhee';
import { describe as describeConditions } from './engine/conditions.js?v=mye1qhee';
import {
  beginEncounter, currentPlan, DEFAULT_PLANS, deserializeRun, finishEncounter,
  longRest, partyAlive, serializeRun, shortRest, startRun, takeFrom,
} from './engine/campaign.js?v=mye1qhee';
                                                               
import { decide } from './ai/policy.js?v=mye1qhee';
import { characterSheet, monsterStatBlock } from './engine/sheet.js?v=mye1qhee';
import { prepare, spellbookFor } from './engine/spellbook.js?v=mye1qhee';
import {
  MAX_LEVEL, POINT_BUY, STANDARD_ARRAY,
  decisions, draftMods, errorsOf, finalAbilities, maxSpellLevel,
  pointBuySpent, toCharacterDef, validate as validateDraft, warningsOf,
} from './engine/build.js?v=mye1qhee';
                                                        
import { withOrigin } from './engine/feats.js?v=mye1qhee';
import { tradesWith } from './engine/encounter/trade.js?v=mye1qhee';
import { deriveCharacter } from './engine/character.js?v=mye1qhee';
                                                              
import { packsGone } from './engine/campaign-state.js?v=mye1qhee';
import { addOwnPack, removeOwnPack } from './engine/own-pack.js?v=mye1qhee';
import { createCampaignRoutes, spriteOf } from './campaign-api.js?v=mye1qhee';

/** Spec §4.4: a party is four to six characters. */
const PARTY_MAX = 6;

// ------------------------------------------------------------------- store
/**
 * Everything a host reads or writes on disk to answer these routes: the
 * encounter catalogue, the dialogue lines, and the party rosters (D65) --
 * `party.json`, read and written by the builder and the spellbook, and
 * `party-level10.json`, read only. `sim/store-node.ts` implements this with
 * `node:fs`; the browser build implements it from fetched JSON plus a
 * localStorage overlay for writes (`sim/web/store-browser.ts`).
 */
                                
              
               
                       
                    
 

                            
                    
                       
 

                        
                                                                               
                                   
                                                                              
                               
                                                                             
                                          
     
                                                                              
                                                                              
                                                                              
                                                                        
     
                                                                               
                                                                               
                                      
     
                                                                             
                                                                            
                                                                             
                                                                 
     
                                                 
     
                                                                                
                                                                       
     
                                 
                                     
 

// ------------------------------------------------------------------- shapes
const ok = (data         , status = 200) => ({ status, data });
const fail = (message        , status = 400) => ({ status, data: { error: message } });

/** Rounds an aimed spell would linger for, or 0 when nothing stays behind. */
function lingerRounds(sp     )                {
  const rounds = roundsForDuration(sp.duration);
  if (rounds === 0) return 0;
  if (!sp.concentration && rounds === null) return 0;
  return sp.concentration ? null : rounds;
}

/**
 * The engine's own rule for when a reaction fires, in one line, for the row
 * that explains why it is never offered from the list (stage 3). Anything
 * not named here still reads as a reaction; it just says so more plainly.
 */
const REACTION_TRIGGER                         = {
  Shield: 'cast automatically when it turns a hit into a miss',
  Counterspell: 'cast automatically against a spell within 60 ft',
};

/** The setting travels with every request rather than living on the server (D75): a UI preference, not encounter state. */
                                           
const reactionModeOf = (b     )               =>
  (b?.reactionMode === 'off' || b?.reactionMode === 'ask') ? b.reactionMode : 'auto';

export function createApi(store       ) {
  // ----------------------------------------------------------------- state
  // One run and, while a fight is on, one encounter. Everything else is
  // derived. Closed over per `createApi` call, so tests can hold several
  // independent instances at once.
  let run      = startRun({ seed: 20240920 });
  let encounter                   = null;
  let lastOutcome                                                   = null;
  /**
   * D75: the one step Ask mode is in the middle of, once its copy-replay has
   * found something a party reactor needs to answer. Nothing has been applied
   * to `encounter` yet -- `intent` still waits, `answers` holds every ask this
   * step has already settled, and `ask` is the one still open. `/api/reaction`
   * is the only route that consumes this.
   */
  let pending   
                   
                                         
                     
                      
                    
           = null;

  // ------------------------------------------------------------- campaign
  // There are two tables: Skirmish's (a run, D7) and the campaign's. The four
  // variables above are the one being played at; the other's wait in `away`.
                                       
  let where        = 'skirmish';
  let away                                                                                                             = null;

  function sit(at       )       {
    if (where === at) return;
    const mine = { run, encounter, lastOutcome, pending };
    ({ run, encounter, lastOutcome, pending } = away ?? { run, encounter: null, lastOutcome: null, pending: null });
    away = mine;
    where = at;
  }

  const adventure = createCampaignRoutes({
    fight: () => { sit('campaign'); return encounter; },
    set(fight, nextRun) {
      sit('campaign');
      encounter = fight;
      if (nextRun) run = nextRun;
      lastOutcome = null;
      pending = null;
    },
    view: () => (pending ? { ...view(encounter ), pendingReaction: pending.ask } : view(encounter )),
  });
  /** The desktop game's own slot, opened the first time anything asks about a campaign. */
  let slotRead = false;
  function openSlot()       {
    if (slotRead) return;
    slotRead = true;
    const saved = store.readCampaign?.();
    if (!saved || adventure.campaign) return;
    const at = where;
    try { adventure.load(saved); } catch (err     ) { console.warn('the saved campaign could not be read:', err.message); }
    sit(at);
  }
  function keepSlot()       {
    if (store.writeCampaign && where === 'campaign' && adventure.campaign) store.writeCampaign(adventure.save() );
  }

  // ------------------------------------------------------------- snapshot
  // Everything this closure holds, as one JSON string: `run` (already plain,
  // via `serializeRun`), `encounter` (via `serializeEncounter`, D-web), and
  // `lastOutcome` (plain already). `pending` is the one extra wrinkle a plain
  // encounter snapshot does not have to think about: `intent` and `ask` are
  // already plain data, and the only non-JSON-shaped thing in it is
  // `answers`, a `Map<string, ReactionAnswer>`, written out as an array of
  // entries like every other Map here. Restoring this puts a reloaded page
  // back on the exact same round, turn and (if one was open) reaction prompt.
  const API_SNAPSHOT_SCHEMA_VERSION = 1;

  const pendingOut = (p                ) => (p ? {
    intent: p.intent, answers: [...p.answers.entries()], ask: p.ask, isAiStep: p.isAiStep, actorId: p.actorId,
  } : null);
  // A question about a power that is gone is not asked again: whoever it was about simply has their turn.
  const pendingIn = (raw     )                 => (raw && !(raw.intent?.spell && !spellHere(String(raw.intent.spell))) ? {
    intent: raw.intent          ,
    answers: new Map                        (raw.answers),
    ask: raw.ask               ,
    isAiStep: Boolean(raw.isAiStep),
    actorId: String(raw.actorId),
  } : null);

  /** Skirmish's table keeps the names it always had; a campaign is a part of its own beside it. */
  function snapshot()         {
    const at = where;
    sit('campaign');
    const campaign = adventure.campaign && { save: JSON.parse(adventure.save() ), pending: pendingOut(pending) };
    sit('skirmish');
    const text = JSON.stringify({
      where: at,
      campaign,
      schemaVersion: API_SNAPSHOT_SCHEMA_VERSION,
      run: JSON.parse(serializeRun(run)),
      encounter: encounter ? JSON.parse(serializeEncounter(encounter)) : null,
      lastOutcome,
      pending: pendingOut(pending),
    });
    sit(at);
    return text;
  }

  /** Throws on an unsupported `schemaVersion`; leaves all state untouched if it does. */
  function restore(s        )       {
    const raw = JSON.parse(s);
    if (raw.schemaVersion !== API_SNAPSHOT_SCHEMA_VERSION) {
      throw new Error(`api snapshot schemaVersion ${raw.schemaVersion} is not supported `
        + `(this build reads ${API_SNAPSHOT_SCHEMA_VERSION})`);
    }
    const nextRun = deserializeRun(JSON.stringify(raw.run));
    const nextEncounter = raw.encounter ? deserializeEncounter(JSON.stringify(raw.encounter)) : null;
    // The two halves were written separately; the run's party is the one in the fight.
    if (nextEncounter) takeFrom(nextRun, nextEncounter);
    const nextPending = pendingIn(raw.pending);

    // Nothing is assigned until every piece has parsed cleanly, so a corrupt
    // or partial snapshot cannot leave the API half-restored.
    const at = where;
    sit('campaign');
    if (raw.campaign) {
      // Throws before it changes anything, so a bad campaign is refused with the rest.
      try { adventure.load(JSON.stringify(raw.campaign.save)); } catch (err) { sit(at); throw err; }
      pending = pendingIn(raw.campaign.pending);
    }
    sit('skirmish');
    run = nextRun;
    encounter = nextEncounter;
    lastOutcome = raw.lastOutcome ?? null;
    pending = nextPending;
    sit(raw.where === 'campaign' && raw.campaign ? 'campaign' : 'skirmish');
  }

  /** No policy at all (Auto, today's behaviour), always-decline (Off), or one answering from a settled map and asking about anything else (Ask). */
  function policyFor(mode              , answers                              )                             {
    if (mode === 'auto') return undefined;
    if (mode === 'off') return () => 'decline';
    return ask => answers?.get(ask.key ?? ask.reactorId) ?? 'ask';
  }

  /**
   * Replay `intent` on a throwaway copy of the real encounter (D15's
   * determinism is what makes the replay trustworthy) to find the next ask
   * this step has not already settled. Nothing about the copy survives this
   * call either way -- it is discarded whether or not it throws.
   */
  function detectAsk(intent        , answers                             )                     {
    const copy = cloneEncounter(encounter );
    copy.reactionPolicy = policyFor('ask', answers);
    try {
      apply(copy, intent);
      return null;
    } catch (err) {
      if (err instanceof ReactionPause) return err.ask;
      throw err;
    }
  }

  /** Apply `intent` to the REAL encounter, exactly once, with every ask this step needed already settled. */
  function applyForReal(intent        , mode              , answers                              )       {
    const e = encounter ;
    e.reactionPolicy = policyFor(mode, answers);
    try { apply(e, intent); } finally { e.reactionPolicy = undefined; }
  }

  /**
   * Route one intent (a player's `/api/act`, or the one intent an AI decision
   * produces) through the reaction mode (D75). In Ask mode it replays on a
   * copy first; if that replay still finds something unanswered, nothing is
   * applied for real and the ask is returned instead, with the intent parked
   * in `pending` for `/api/reaction` to finish once a player answers.
   * Otherwise the intent is applied to the real encounter exactly once, here.
   */
  function runIntent(intent        , mode              , actorId        , isAiStep         )                     {
    if (mode === 'ask') {
      const answers = new Map                        ();
      const ask = detectAsk(intent, answers);
      if (ask) { pending = { intent, answers, ask, isAiStep, actorId }; return ask; }
    }
    applyForReal(intent, mode);
    return null;
  }

  /**
   * What `/api/ai-step` returns once its one intent has actually been applied
   * for real -- whether that happened immediately or only after `/api/reaction`
   * settled every ask it raised. Shared so both paths build the same shape.
   */
  /** The overwatch strikes at somebody's last move, for the screen to play: they stand just before it in the log. */
  function overwatchShots(e           , moverId        ) {
    const last = e.log.findLastIndex(l => l.kind === 'move' && l.actor === moverId), shots = [];
    for (let i = last - 1; i >= 0 && e.log[i].kind !== 'move' && e.log[i].kind !== 'turn' && e.log[i].kind !== 'end'; i--) {
      const l = e.log[i], d = l.detail       ;
      if (d?.watch && d.target === moverId) shots.unshift({ actorId: l.actor, targetId: moverId, ranged: d.ranged, actionName: d.watch, hit: d.hit, damage: d.damage });
    }
    return shots;
  }

  /** Overwatch strikes at reinforcements as they ran in, for the screen to play. */
  const strikesAt = (e           , a                                   ) => (a.log ? e.log.slice(...a.log) : []).flatMap(l => {
    const d = l.detail       ;
    return d?.watch ? [{ actorId: l.actor, targetId: d.target, ranged: d.ranged, actionName: d.watch, hit: d.hit, damage: d.damage }] : [];
  });

  /** A hero's turn, and one they may play themselves: not while somebody else decides for them (orders.ts). */
  const playersTurn = (e           )          => active(e).side === 'party' && !mustDo(e, active(e));

  function finishAiStep(e           , actorId        , d                    ) {
    const actor = byId(e, actorId);
    if (d.intent.type === 'end' || actor.hp <= 0) {
      if (!e.over && e.turn.id === actor.id) apply(e, { type: 'end' });
    }
    const acted = {
      actorId: actor.id,
      type: d.intent.type,
      targetId: (d.intent       ).targetId ?? null,
      actionName: (d.intent       ).actionName ?? null,
      ranged: rangedIntent(e, actor, d.intent),
      school: d.intent.type === 'cast'
        ? (() => { try { return spellData((d.intent       ).spell).school; } catch { return null; } })()
        : null,
      ...(d.intent.type === 'move' ? moveDetail(e, actor.id) : {}),
      // Who was on overwatch and struck it on the way (D113).
      ...(d.intent.type === 'move' ? { shots: overwatchShots(e, actor.id) } : {}),
    };
    return { acted, done: e.over || playersTurn(e) };
  }

  function ensureEncounter()            {
    if (!encounter && !run.finished && currentPlan(run)) encounter = beginEncounter(run);
    return encounter ;
  }

  /**
   * D87: an object's own art, through the same manifest a creature's sprite
   * comes from (D23) -- an exact id, then a slug of its name, then a shared
   * `type:object` fallback -- so a ballista drawn later (Phase C's own token
   * brief work) needs no UI change to pick it up. No object art exists yet
   * (the design doc's own "the owner produces the art alongside the build"),
   * so this resolves to `null` today and the board draws the placeholder
   * plate every time; that is the fallback this is written to have.
   */
  function objectSpriteRef(o                              ) {
    const manifest = art();
    if (!manifest) return null;
    const slug = o.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    const sheet = manifest.sheets[o.id] ?? manifest.sheets[slug] ?? manifest.sheets['type:object'];
    return sheet ? { key: o.id, via: 'exact'         , ...sheet } : null;
  }

  /** Resolve a combatant's sprite through D23's fallback chain, engine-side. */
  function spriteRef(c     ) {
    const beast = c.shape ? beastSprite(c.shape, c.footprint) : c.called ? calledSprite(c) : null;
    if (beast) return { key: beast.key, via: beast.via, ...beast.sheet };
    let monsterType                    ;
    try { monsterType = monster(c.sourceKey)?.type; } catch { monsterType = undefined; }
    const borrowed = isHero(c) && where === 'campaign' ? adventure.sheet(c.sourceKey)?.look : null;
    if (borrowed && 'sprite' in borrowed) return { via: 'exact', ...spriteOf(borrowed) };
    const s = spriteFor(c, typeKeyFor(c, monsterType));
    return s ? { key: s.key, via: s.via, ...s.sheet } : null;
  }

  /**
   * `e` is omitted for the run's own party roster between encounters
   * (`runView`): there is no live turn state to ask there, so Dodging and a
   * spent reaction both default to false rather than throwing on a null
   * encounter.
   */
  const conditionLine = (c     )         => {
    if (c.hp > 0) return describeConditions(c);
    return !isHero(c) || c.deathSaves?.dead ? 'Dead' : 'Down';
  };
  function combatantView(c     , e            ) {
    return {
      id: c.id, name: c.name, side: c.side, hp: c.hp, maxHp: c.maxHp, ac: effectiveAc(c),
      temporaryHp: c.temporaryHp,
      position: c.position, aiProfile: c.aiProfile,
      identity: c.identity ?? null,
      level: c.level ?? null,
      baseName: (() => {
        if (isHero(c)) return c.name;
        try { return monster(c.sourceKey)?.name ?? c.name; } catch { return c.name; }
      })(),
      characterKey: isHero(c) ? c.sourceKey : null,
      // A called creature only borrows a monster's picture, and its sheet would be wrong.
      monsterKey: isHero(c) || c.called ? null : c.sourceKey,
      ...(c.called?.gone ? { gone: true } : {}),
      /** Called here by somebody, whose it is. */
      called: c.called?.by ?? null,
      /** Why it is not acting for itself, if it is not. */
      ordered: orderText(c),
      /** What they give their side by standing near, and the ground it covers. */
      aura: (() => {
        const a = e && c.position ? auraOf(c) : null;
        return a && { ...a, cells: areaCells(e .map, { shape: 'emanation', size: a.feet }, sightCell(c)) };
      })(),
      reach: reachOf(c),
      size: c.size,
      footprint: c.footprint,
      /** D80: 0 on the ground, 1 hovering (~15 ft up). */
      band: c.band,
      /** D88: whether this creature has a fly speed at all, for the always-on lift/bob. */
      flies: Boolean(c.speed && flySpeed(c)),
      sprite: spriteRef(c),
      /** The weapon a 3D figure starts the fight holding: the first attack on its sheet. */
      wields: c.actions.find((a     ) => a.kind === 'attack')?.name ?? null,
      /** For the one line a creature gets when it is looked at (D105): how far it goes, and its first attack. */
      speed: e ? speedOf(c, e.zones, e.map) : c.speed?.walk ?? null,
      strikes: (() => {
        const a = c.actions.find((x     ) => x.kind === 'attack');
        const p = a?.attacks?.[0];
        return p ? { name: (p.name ?? a.name).replace(/ attack$/i, ''), ...spanOf([...p.damage, ...(p.extra ?? [])]) } : null;
      })(),
      conditions: (c.conditions ?? []).map((x     ) => x.name),
      conditionText: conditionLine(c),
      heals: c.regeneration && c.hp > 0 ? { ...c.regeneration, stopped: Boolean(c.seared) } : null,
      deathSaves: c.deathSaves && c.hp <= 0 ? c.deathSaves : null,
      slots: c.spellSlots ? slotsRemaining(c) : null,
      maxSlots: c.spellSlots ?? null,
      hitDice: c.hitDice ?? null,
      concentration: c.concentration?.spell ?? null,
      concentrationSchool: c.concentration?.school ?? null,
      boons: [...(c.shape ? [`${c.shape.name} form`] : []), ...(c.boons ?? []).map((b     ) => b.spell)],
      legendaryResistances: c.legendaryResistances || null,
      unimplemented: c.actions.filter((a     ) => a.kind === 'prose').map((a     ) => a.name),
      dodging: e ? e.turnFlags.dodging.has(c.id) : false,
      watching: e?.watching?.includes(c.id) ?? false,
      reactionUsed: e ? e.reactionsUsed.has(c.id) : false,
      /** D115: what it has taken cover behind, for a figure to press up against or kneel at. */
      shelter: e ? shelterOf(e, c) : null,
    };
  }

  const finite = (n        ) => (Number.isFinite(n) ? n : null);
  const terrainView = () => Object.fromEntries(
    Object.entries(TERRAIN).map(([glyph, t]) => [glyph, {
      name: t.name,
      height: t.height,
      cost: finite(t.cost),
      blocksSight: t.blocksSight,
      cover: t.cover,
      coverAc: finite(COVER_AC[t.cover]),
      obscures: Boolean(t.obscures),
    }]),
  );

  /**
   * What one spell would do to one creature (D52). Every branch goes through
   * the same oracle the cast itself uses, so the odds shown and the odds
   * rolled cannot drift apart.
   */
  /** What a push would do besides moving somebody, and who would shrug it off (D116, D117). */
  function pushNote(e           , caster     , target     , feet                    , item         )                                          {
    if (!feet || !caster.position || !target.position || target.side === caster.side) return null;
    if (item && target.legendaryResistances) return null;
    const f = foreseen(e, caster.position, target, feet);
    return f.swept ? { helps: true, text: 'Over the edge!' } : f.fell ? { helps: true, text: `Falls ${f.fell} ft` } : null;
  }

  /** A spell's own dice, as they stand on a blow just landed: doubled by a critical, and more on some creatures. */
  function diceNow(e           , caster     , sp     , castAt        ) {
    const dice = damageOf(sp, castAt, caster), rule = ruleOf(sp.name), hit = rule?.strike ? e.turn.struck : undefined;
    if (!hit || e.turn.id !== caster.id) return dice;
    const t = e.combatants.find(c => c.id === hit.id), more = t && rule .strikeMore?.against.includes(typeOf(t)) ? rule .strikeMore.count : 0;
    return dice.map(d => ({ ...d, count: (d.count + more) * (hit.crit ? 2 : 1) }));
  }

  function spellOutcome(e           , caster     , sp     , target     , castAt        ) {
    let dice = dealsItsOwnDamage(sp) ? diceNow(e, caster, sp, castAt) : [];
    const rule = ruleOf(sp.name);
    if (rule?.chooses) dice = typedFor(sp, caster, dice, target);
    const more = rule?.strikeMore?.against.includes(typeOf(target)) ? rule.strikeMore.count : 0;
    // On the blow that has just landed there is nothing left to roll for (`diceNow` counts these).
    if (rule?.strike && rule.strike !== true) return { kind: 'auto'         , chance: 100, expected: Number(dice.reduce((n, d) => n + averageOf(d) * damageMultiplier(d.type, defensesOf(target)), 0).toFixed(1)) };
    if (more) dice = dice.map(d => ({ ...d, count: d.count + more }));

    if (asksAttackRoll(sp, caster)) {
      const profile = (rule?.swings ? swingAt(e, caster, sp, target) : null) ?? spellProfile(sp, caster, dice);
      const opts = attackOptions(e, attackerOf(e, caster, sp, target), target, profile);
      const o = previewAttack(caster, target, profile, opts);
      return {
        kind: 'attack'         ,
        chance: Math.round(o.hitChance * 100),
        expected: Number(o.expectedDamage.toFixed(1)),
        cover: o.targetAc > target.ac ? o.targetAc - target.ac : 0,
        reasons: opts.reasons ?? [],
        mode: o.mode,
        targetAc: o.targetAc,
      };
    }

    const effect = saveEffectFor(sp, caster, castAt);
    if (effect?.sure) {
      const name = effect.conditions?.[0]?.name, push = pushOf(sp), can = name ? takes(target, name) : 'yes';
      const refuses = (name || push || sp.swaps) && target.legendaryResistances ? target.legendaryResistances : 0;
      const over = pushNote(e, caster, target, push?.from === 'middle' ? undefined : push?.feet, true);
      return {
        kind: 'sure'         , chance: 100, expected: Number(previewSaveEffect(effect, target).toFixed(1)), refuses,
        notes: [...(refuses ? [{ helps: false, text: `Shrugs off ${refuses} more` }] : []),
          ...(can === 'braced' || can === 'immune' ? [{ helps: false, text: can === 'braced' ? 'Braced: not again yet' : `Cannot be ${name}` }] : []), ...(over ? [over] : [])],
      };
    }
    if (effect) {
      // An area's cover counts from where it lands, which nobody has picked yet.
      const behind = areaOf(sp) || !caster.position ? 0 : shelterFrom(e, sightCell(caster), target, sp.name);
      const eased = Boolean(effect.eased) || Boolean(rule?.bigAdvantage) && ['large', 'huge', 'gargantuan'].includes(target.size);
      return {
        kind: 'save'         ,
        chance: Math.round(saveFailChance(target, effect.ability, effect.dc, behind, [], eased, effect.hindered === target.id) * 100),
        expected: Number(previewSaveEffect(effect, target, behind).toFixed(1)),
        dc: effect.dc,
        ability: effect.ability,
        onSuccess: effect.onSuccess ?? 'half',
      };
    }

    const average = dice.reduce((sum, d) => sum + averageOf(d), 0);
    return { kind: 'auto'         , chance: 100, expected: Number(average.toFixed(1)) };
  }

  /** A spell as the options picked for it make it (alters.ts), or as it is if they cannot be used. */
  const alteredAs = (e           , c     , sp     , names           )      => {
    const as = alterSpell(c, sp, names, e.turn.id === c.id ? e.turn : undefined, foesOf(e, c));
    return 's' in as ? as.s : sp;
  };
  const foesOf = (e           , c     ) => living(e).filter(t => t.side !== c.side);

  /** Why a class's own power has nobody to work on just now. */
  function nobodyFor(e           , actor     , sp     )                {
    if (sp && effectOf(sp.name)?.strike && !(e.turn.struck && e.turn.id === actor.id)) return 'follows a melee weapon hit';
    if (sp && effectOf(sp.name)?.bonded && !e.turn.struck?.bonded) return 'follows a hit with the weapon you are bonded to';
    if (sp?.shapes === 'beast' && !usualShape(e, actor)) return 'no room here for any shape you know';
    if (sp?.preserves) return preserveLife(e, actor).length ? null : 'nobody near is below half';
    const near = sp?.only && (areaOf(sp)?.size ?? sp.range);
    return near && !living(e).some(t => t.side !== actor.side && t.position && touches(sp, t) && creatureDistance(actor, t, e.map) <= near) ? `no ${sp.only} within ${near} ft` : null;
  }

  /** What can be set off or brought down on purpose, just now (D120). */
  const thingsOf = (e           ) => e.objects.filter(o => thingById(e, o.id));

  /** One spell against one of them; null when it could never do anything to it. */
  function thingSpellRow(e           , caster     , sp     , obj     , castAt        ) {
    if (obj.wall && obj.hp == null && ruleOf(sp.name)?.unmakes) {
      const no = thingSpellProblem(e, caster, sp, castAt, obj);
      return { thing: true, side: 'object', targetId: obj.id, enabled: !no, reason: no ?? undefined, kind: 'auto'         , chance: 100, expected: 1, onHit: 0, cover: 0, reasons: [] };
    }
    const o = spellOddsAt(e, caster, sp, castAt, obj);
    if (!o || !willBreak(obj, damageOf(sp, castAt, caster))) return null;
    const reason = thingSpellProblem(e, caster, sp, castAt, obj);
    return {
      thing: true, side: 'object', targetId: obj.id, enabled: !reason, reason: reason ?? undefined, kind: o.hitChance === 100 && !sp.attackRoll ? 'auto'          : 'attack'         ,
      chance: o.hitChance, expected: o.goes, onHit: o.onHit, cover: o.cover, reasons: o.reasons,
    };
  }

  /** The same, with whether that creature can be picked at all; an area is checked at its square instead (D78). */
  function spellRow(e           , caster     , sp     , target     , castAt        ) {
    const reason = sp.area ? null : creatureTargetProblem(e, caster, sp, target)
      ?? (effectOf(sp.name) ? effectProblem(e, caster, sp, { type: 'cast', spell: sp.name, targetId: target.id }) : null);
    return { targetId: target.id, enabled: !reason, reason: reason ?? undefined, ...spellOutcome(e, caster, sp, target, castAt) };
  }

  /** The least and the most a set of dice can come to, for the card's "5–12" (D105). */
  function spanOf(dice                          )                                              {
    if (!dice?.length) return { low: null, high: null };
    const sum = (f                    ) => Math.max(0, dice.reduce((s, d) => s + f(d), 0));
    return { low: sum(d => d.count + (d.bonus ?? 0)), high: sum(d => (d.count + (d.bursts ?? 0)) * d.die + (d.bonus ?? 0)) };
  }

  /** "V, S, M (a ball of bat guano and sulfur)", from the bundle's own components. */
  function componentsText(sp     )                {
    const c = sp?.components;
    if (!c) return null;
    const parts = [
      c.verbal ? 'V' : null,
      c.somatic ? 'S' : null,
      c.material ? `M${c.materialDetail ? ` (${c.materialDetail})` : ''}` : null,
    ].filter(Boolean);
    return parts.length ? parts.join(', ') : null;
  }

  /**
   * One option per slot level a levelled spell could be cast at, from the
   * spell's own level up to the caster's highest slot.
   */
  function slotOptionsFor(e           , actor     , s     , sp     )                                                                                                                                                                                                                                    {
    if (sp?.bySlot || sp?.makes) return slotTrades(actor, sp).map(({ level, points }) => ({ level, left: points, max: points, dice: '', targets: 1, low: null, high: null, note: `${sp.makes ? '−' : '+'}${points}` }));
    if (!sp || s.level === 0 || !actor.spellSlots?.length || s.item?.only || s.moving) return null;
    const left = slotsRemaining(actor), free = charmReady(actor, s.name);
    const out                                                                                                                                      = [];
    for (let lvl = s.level; lvl <= actor.spellSlots.length; lvl++) {
      // All of a Warlock's slots are of one level.
      if (!actor.spellSlots[lvl - 1] && !(free && lvl === s.level)) continue;
      const dice = dealsItsOwnDamage(sp) ? diceNow(e, actor, sp, lvl)
        : isHealing(sp) ? healingFor(sp, lvl, actor)
          : [];
      out.push({
        level: lvl, ...(free && lvl === s.level ? { free: true          } : {}), left: left[lvl - 1] ?? 0, max: actor.spellSlots[lvl - 1] ?? 0,
        dice: formatDice(dice) ?? '', targets: targetCountFor(sp, lvl, actor), ...spanOf(dice),
      });
    }
    return out;
  }

  /**
   * D89: the cover each visible enemy would grant the mover at a hypothetical
   * square `at` -- what a locked move preview shows, so the shields at the
   * destination are the same read-only question every other preview asks
   * (D71), not a second copy of the cover maths for a point nobody stands on
   * yet.
   */
  function coverShieldsAt(e           , mover     , at                          ) {
    const occ = occupancy(e);
    return living(e, 'enemy').filter(t => t.position).map(t => ({
      enemyId: t.id, enemyName: t.name,
      cover: bodyCover(e.map, t        , { position: at, footprint: mover.footprint }, occ, e.objects),
    }));
  }

  /** The route a creature just walked, off the move it logged (D52). */
  function moveDetail(e           , actorId        ) {
    const entry = [...e.log].reverse().find(l => l.actor === actorId && l.kind === 'move');
    const detail = entry?.detail       ;
    if (!detail?.path) return {};
    return { from: detail.from, path: detail.path, cost: detail.cost };
  }

  /** Whether this blow is thrown or swung (D52). */
  function throwsAt(actor     , target     , profile     )          {
    if (profile?.attackType === 'ranged') return true;
    if (profile?.attackType !== 'melee_or_ranged') return false;
    if (!actor?.position || !target?.position) return false;
    return distance(actor.position, target.position) > armLength(actor, profile);
  }

  /**
   * What may be chosen with this attack (D129): why a choice is off, and the odds with
   * each that is not, alone or with what it goes with. The page only picks one of these.
   */
  function choicesFor(e           , actor     , target     , p     ) {
    if (!actor.choices?.length) return {};
    const { off, sets } = choiceSets(e, actor, p), ways                      = {}, lands                      = {};
    for (const set of sets) {
      // What only happens once it hits changes none of the odds: how likely it is to take, and its price.
      const x = set[0];
      if (x.lands) {
        lands[x.name] = {
          save: x.lands.save ?? null, chance: Math.round(landingChance(actor, target, x) * 100), cost: x.pool ? `${x.cost ?? 1} ${x.pool}` : null,
          ...(x.lands.push ? { push: pushNote(e, actor, target, x.lands.push, true) } : {}),
        };
        continue;
      }
      const chosen = { ...p, chosen: set }, opts = attackOptions(e, actor, target, chosen), last = set.at(-1) ;
      if (last.dice && !opts.blow) { off[last.name] = 'not at Disadvantage'; continue; }
      const o = previewAttack(actor, target, chosen, opts);
      ways[set.map(x => x.name).join('+')] = {
        hitChance: Math.round(o.hitChance * 100), expected: Number(o.expectedDamage.toFixed(1)), onHit: Number(o.averageOnHit.toFixed(1)),
        mode: o.mode, reasons: opts.reasons ?? [], ...spanOf(partsOf(actor, chosen, opts)),
        ...(last.push ? { push: pushNote(e, actor, target, last.push, false) } : {}),
      };
    }
    return { choices: { off, ways, lands } };
  }

  /** One of their attacks as it is, and as part of each thing a Bonus Action can still make of it (D129). */
  const waysOf = (e           , actor     , p     )        => (p.unarmed ? [p, ...strikesNow(e, actor).map(x => ({ ...p, by: x.name }))] : [p]);

  function rangedIntent(e           , actor     , intent     )          {
    if (intent.type === 'cast') {
      try { const sp = spellData(intent.spell); return !(sp.range != null && sp.range <= 5); }
      catch { return true; }
    }
    if (intent.type !== 'attack') return false;
    const action = actor.actions?.find((a     ) => a.name === intent.actionName);
    const profile = action?.attacks?.[intent.profileIndex ?? 0] ?? action?.attacks?.[0];
    const thing = e.objects.find(o => o.id === intent.targetId);
    return throwsAt(actor, thing ? objectAsCombatant(thing) : intent.targetId ? byId(e, intent.targetId) : null, profile);
  }

  function view(e           ) {
    return where === 'campaign' ? { ...fightView(e), phase: 'fight' } : fightView(e);
  }

  function fightView(e           ) {
    const actor = active(e);
    const isPlayerTurn = !e.over && playersTurn(e);
    const field = isPlayerTurn ? movementField(e, actor.id) : null;

    const targets = isPlayerTurn
      ? living(e, 'enemy').flatMap(t =>
        actor.actions
          .filter(a => a.kind === 'attack')
          .flatMap(a => (a.attacks ?? []).flatMap((q, i) => waysOf(e, actor, q).map(p => {
            const range = inRange(e, actor, t, p);
            const opts = range.can ? attackOptions(e, actor, t, p) : null;
            const o = opts ? previewAttack(actor, t, p, opts) : null;
            return {
              ...(opts ? choicesFor(e, actor, t, p) : {}),
              targetId: t.id,
              targetName: t.name,
              actionName: a.name,
              profileIndex: i,
              // Made with the Bonus Action, as part of this (Flurry of Blows).
              by: p.by,
              weapon: p.name ?? a.name,
              ranged: throwsAt(actor, t, p),
              enabled: p.by ? range.can : range.can && !spentLoading(e, actor, p) && (e.turn.attacksRemaining > 0 || !e.turn.actionUsed || Boolean(e.turn.extra) || followsUp(e, actor, t, p)),
              // One more, and none of the Attack action's (Horde Breaker).
              follows: (range.can && followsUp(e, actor, t, p)) || undefined,
              reason: !range.can ? range.why : p.by ? undefined : spentLoading(e, actor, p) ? spentLoading(e, actor, p)  : e.turn.went && e.turn.actionUsed && !e.turn.extra && !(e.turn.attacksRemaining > 0) && !followsUp(e, actor, t, p) ? 'not again now' : undefined,
              hitChance: o ? Math.round(o.hitChance * 100) : null,
              // Not every weapon of theirs has as many attacks (Thirsting Blade).
              swings: attacksPerAction(actor, p),
              push: range.can ? pushNote(e, actor, t, p.rider?.push ?? (p.mastery === 'Push' ? 10 : undefined), Boolean(p.rider?.push)) : null,
              expected: o ? Number(o.expectedDamage.toFixed(1)) : null,
              onHit: o ? Number(o.averageOnHit.toFixed(1)) : null,
              ...spanOf(partsOf(actor, armed(actor, p), opts ?? {})),
              // Dice a Cunning Strike can be paid from.
              sneaks: opts?.extra?.some(x => x.key === sneakKey(actor)) || undefined,
              mode: o?.mode ?? 'normal',
              cover: o && o.targetAc > t.ac ? o.targetAc - t.ac : 0,
              reasons: opts?.reasons ?? [],
              mastery: p.mastery ?? null,
              masteryText: p.mastery ? MASTERY_TEXT[p.mastery] : null,
            };
          }))))
      : [];

    // D124: a shove in place of an attack, on whoever is close enough. No hit and no damage, so `expected` is 0.
    const shoves = isPlayerTurn && canGiveUpAttack(e)
      ? living(e, 'enemy').flatMap(t => SHOVES.flatMap(how => {
        const why = shoveProblem(e, actor, t, how), { ability, dc, chance } = shoveOdds(actor, t);
        if (why === 'out of reach' || why === 'not there') return [];
        return [{
          targetId: t.id, targetName: t.name, shove: how, kind: 'save', ability, dc, enabled: !why, reason: why ?? undefined,
          hitChance: Math.round(chance * 100), expected: 0, onHit: 0, cover: 0,
          push: how === 'push' ? pushNote(e, actor, t, 5, false) : null,
          reasons: t.legendaryResistances ? [`shrugs off ${t.legendaryResistances} more`] : [],
        }];
      }))
      : [];

    // D120: the same rows for a powder keg, a rope, a bale of straw. `expected` is the chance it goes.
    const thingTargets = isPlayerTurn
      ? thingsOf(e).flatMap(obj => actor.actions.filter(a => a.kind === 'attack').flatMap(a => (a.attacks ?? []).flatMap((p, i) => {
        if (!willBreak(obj, [...p.damage, ...p.extra])) return [];
        const why = thingWeaponProblem(e, actor, p, obj);
        // A wall is many squares: only those in reach are worth a word.
        if (why && obj.wall) return [];
        const o = why ? null : thingOdds(e, actor, obj, p), spent = spentLoading(e, actor, p);
        return [{
          thing: true, targetId: obj.id, targetName: obj.name, actionName: a.name, profileIndex: i, weapon: p.name ?? a.name,
          ranged: throwsAt(actor, objectAsCombatant(obj), p),
          enabled: !why && !spent && (e.turn.attacksRemaining > 0 || !e.turn.actionUsed),
          reason: why ?? (spent ? 'needs a whole action to load again' : undefined),
          hitChance: o?.hitChance ?? null, expected: o?.goes ?? null, onHit: o?.onHit ?? null, cover: o?.cover ?? 0, reasons: o?.reasons ?? [],
          ...spanOf(partsOf(actor, armed(actor, p), {})),
        }];
      })))
      : [];

    const spells = isPlayerTurn && (actor.spells?.length || actor.cantrips?.length || lentTo(actor).length)
      ? castable(actor, e.turn).map(s => {
        let sp      = null;
        try { sp = spellData(s.name); } catch { sp = null; }

        // With the action spent, an option that makes it a Bonus Action may still pay for it.
        const fast = sp && !s.reason && s.supported ? hastenedBy(actor, sp, e.turn) : null;
        const turnBlocked = fast ? false : s.cost === 'reaction' ? true
          : s.cost === 'bonus' ? e.turn.bonusUsed
            : s.cost === 'free' ? Boolean(sp?.surges) && (!e.turn.actionUsed || e.turn.attacksRemaining > 0)
              : (e.turn.actionUsed && !weaves(e, actor, sp, s.cost)) || Boolean(nobodyFor(e, actor, sp));
        const reason = s.reason === 'reaction'
          ? (REACTION_TRIGGER[s.name] ?? (ruleOf(s.name)?.answers ? ruleOf(s.name) .card : undefined) ?? 'cast automatically by the engine, when it applies')
          : s.reason ?? (s.cost === 'bonus' && !turnBlocked ? nobodyFor(e, actor, sp) ?? undefined : undefined) ?? (turnBlocked
            ? (s.cost === 'bonus' ? 'bonus action already spent' : s.cost === 'free' ? 'use your action first'
              : nobodyFor(e, actor, sp) && !e.turn.actionUsed ? nobodyFor(e, actor, sp)  : 'action already spent')
            : undefined);

        const save = sp?.save ? (ABILITY_KEY[String(sp.save).toLowerCase()] ?? null) : null;
        const description = Array.isArray(sp?.description) ? sp.description.join(' ') : (sp?.description ?? '');

        return {
          name: s.name,
          level: s.level,
          school: s.school,
          castAt: s.castAt,
          item: s.item ?? null,
          /** On already, and this would only keep it going (Rage). */
          on: keepsUp(actor, s.name),
          moving: Boolean(s.moving),
          /** The words it can be cast with, one of them picked on the card. */
          ...(ruleOf(s.name)?.words ? { words: Object.entries(ruleOf(s.name) .words ).map(([name, w]) => ({ name, card: w.card })) } : {}),
          /** The shapes they know, as the words of a spell are: those there is room for come first. */
          ...(sp?.shapes === 'beast' ? { words: (actor.forms ?? []).map(name => ({ name, card: formCard(monster(name)), off: shapeProblem(e, actor, name) })).sort((a, b) => Number(Boolean(a.off)) - Number(Boolean(b.off))) } : {}),
          /** Several attack rolls, shared out among those picked; and how far each hit can push, if the caster likes. */
          ...(sp && beamsOf(sp, s.castAt, actor.level) ? { beams: true, push: honedFor(sp, actor).push } : {}),
          /** Somebody beside them can come along. */
          ...(ruleOf(s.name)?.teleports?.friend ? { friends: canCome(e, actor).map(t => ({ id: t.id, name: t.name })) } : {}),
          /** A wall is drawn, not aimed: how long, and what can be chosen about it. */
          ...(ruleOf(s.name)?.wall ? { wall: { feet: ruleOf(s.name) .wall .squares * 5, straight: Boolean(ruleOf(s.name) .wall .straight), ring: Boolean(ruleOf(s.name) .wall .ring), sides: Boolean(ruleOf(s.name) .wall .near ?? ruleOf(s.name) .wall .solid) } } : {}),
          recharges: Boolean(sp?.recharges),
          /** Cast on the blow that has just landed. */
          strike: Boolean(ruleOf(s.name)?.strike),
          /** Hit points out of a pool, as many as the player says, and what ending a condition takes of it. */
          ...(ruleOf(s.name)?.tends ? { tends: { left: s.item?.left ?? 0, cost: ruleOf(s.name) .tends .lifts, lifts: ruleOf(s.name) .lifts ?? [] } } : {}),
          /** Ways to alter it (alters.ts), and the one it needs to be cast at all now. */
          ...(sp && actor.alters && s.supported ? { alters: altersFor(actor, sp, e.turn, foesOf(e, actor)) } : {}),
          ...(fast ? { fast: fast.name } : {}),
          concentration: s.concentration,
          healing: s.healing ?? false,
          targetCount: s.targetCount ?? 1,
          needsTarget: s.needsTarget,
          area: s.area,
          selfCentred: Boolean(s.selfCentred),
          range: s.range,
          rangeText: s.rangeText,
          cost: s.cost,
          castingTime: s.castingTime,
          supported: s.supported,
          summary: sp ? spellSummaryFor(sp, actor, s.castAt) : '',
          duration: sp?.duration ? capitalize(sp.duration) : null,
          components: componentsText(sp),
          save,
          attack: sp ? asksAttackRoll(sp, actor) : false,
          damageTypes: sp?.damageTypes ?? [],
          description,
          higherLevel: sp?.higherLevel ?? null,
          /** What a cantrip's dice can come to; a levelled spell says it per slot. */
          ...(!sp || (s.level && !s.item?.only) ? { low: null, high: null }
            : dealsItsOwnDamage(sp) ? spanOf(damageOf(sp, s.level, actor)) : s.item?.only && isHealing(sp) ? spanOf(healingFor(sp, s.level, actor)) : { low: null, high: null }),
          slotOptions: slotOptionsFor(e, actor, s, sp),
          enabled: !reason,
          reason,
        };
      })
      : [];

    const spellTargets = isPlayerTurn
      ? spells.filter(s => s.enabled).flatMap(s => {
        let sp;
        try { sp = spellData(s.name); } catch { return []; }
        return living(e, 'enemy').filter(t => touches(sp, t)).map(t => ({ spell: s.name, ...spellRow(e, actor, sp, t, s.castAt) }));
      })
      : [];

    const thingSpells = isPlayerTurn
      ? spells.filter(s => s.enabled && !s.area).flatMap(s => {
        let sp     ;
        try { sp = spellData(s.name); } catch { return []; }
        return thingsOf(e).flatMap(obj => { const row = thingSpellRow(e, actor, sp, obj, s.castAt); return row ? [{ spell: s.name, ...row }] : []; });
      })
      : [];

    const saveActions = isPlayerTurn
      ? actor.actions
          .filter(a => a.kind === 'save')
          .map(a => ({
            name: a.name,
            dc: a.save?.dc,
            ability: a.save?.ability,
            area: a.targets?.area ?? null,
            enabled: a.available !== false && (a.usesLeft ?? 1) > 0 && !e.turn.actionUsed,
            reason: a.available === false ? 'not recharged'
              : (a.usesLeft ?? 1) <= 0 ? 'no uses left'
                : e.turn.actionUsed ? 'action already spent' : undefined,
          }))
      : [];

    // D76: only ever non-empty for a condition this build recorded a DC for.
    const escapeActions = isPlayerTurn
      ? escapableConditions(actor).map(esc => ({
        condition: esc.name,
        name: esc.spell ? `Escape the ${esc.spell}` : `Escape ${esc.name}`,
        dc: esc.dc,
        abilities: esc.abilities,
        enabled: !e.turn.actionUsed,
        reason: e.turn.actionUsed ? 'action already spent' : undefined,
      }))
      : [];

    const weapons = isPlayerTurn
      ? actor.actions
          .filter(a => a.kind === 'attack')
          .flatMap(a => (a.attacks ?? []).map((p     , i        ) => ({
            actionName: a.name,
            profileIndex: i,
            name: p.name ?? a.name,
            toHit: p.toHit,
            damage: [...p.damage, ...p.extra]
              .map((d     ) => `${formatDice([d])}${d.type ? ` ${d.type}` : ''}`)
              .join(' + '),
            attackType: p.attackType,
            reach: p.reach ?? null,
            range: p.range ?? null,
            longRange: p.longRange ?? null,
            mastery: p.mastery ?? null,
            masteryText: p.mastery ? MASTERY_TEXT[p.mastery] : null,
          })))
      : [];

    // D87: usable objects for the acting creature, with range and odds via
    // the existing preview path -- so the Attack list can show "Ballista
    // (use): +6 to hit, 3d10 piercing, 120/480 ft" beside the creature's own
    // weapons. Every object with a `use.attack` is listed, not only the ones
    // already in operating reach (`operableObjects`, still what
    // `getLegalActions` offers as a real intent) -- one out of reach still
    // gets a row, so the design doc's "out of reach: the row says how far to
    // go" has something to say it on.
    const objectUses = isPlayerTurn && actor.position
      ? e.objects.filter(o => !o.broken && o.use?.attack).flatMap(object => {
        const profile = objectProfile(object);
        const inReach = inOperatingReach(e.map, actor, object);
        const dist = groundDistance(e.map, actor.position , actor.footprint, object.position, object.footprint);
        return living(e, 'enemy').map(t => {
          const range = inReach ? checkObjectAttack(e, object, t) : {
            can: false,
            why: `move within ${object.use .reach} ft to use it (${dist} ft away)`,
          };
          const o = range.can ? previewAttack(actor, t, profile) : null;
          const affordable = canAffordUse(e, object.use .cost);
          return {
            objectId: object.id,
            objectName: object.name,
            targetId: t.id,
            targetName: t.name,
            toHit: profile.toHit,
            // "3d10 piercing", matching the weapon rows beside it (and the
            // design doc's own literal example) rather than bare dice.
            damage: profile.damage.map(d => `${formatDice([d])}${d.type ? ` ${d.type}` : ''}`).join(' + '),
            ...spanOf(profile.damage),
            onHit: o ? Number(o.averageOnHit.toFixed(1)) : null,
            range: profile.range,
            longRange: profile.longRange,
            cost: object.use .cost,
            inReach,
            enabled: range.can && affordable,
            reason: !range.can ? range.why : (affordable ? undefined : 'nothing left to use it with'),
            hitChance: o ? Math.round(o.hitChance * 100) : null,
            expected: o ? Number(o.expectedDamage.toFixed(1)) : null,
          };
        });
      })
      : [];

    // D87: pickup/drop for the Other list, straight off `getLegalActions` --
    // the same list `apply()` itself would accept an intent from, so the
    // label, `enabled` and `reason` can never disagree with what a commit
    // actually does (D12). `cost` is display-only text `getLegalActions`
    // does not carry itself: drop is always free (2024's own rule), and
    // pickup is the free object interaction until this turn has already
    // spent it, then the action.
    const itemActions = isPlayerTurn
      ? getLegalActions(e, actor.id)
        .filter(a => a.intent.type === 'pickup' || a.intent.type === 'drop')
        .map(a => {
          const type = a.intent.type                     ;
          const itemId = (a.intent                      ).itemId;
          return {
            type, itemId, itemName: e.items.find(i => i.id === itemId)?.name ?? '',
            label: a.label, enabled: a.enabled, reason: a.reason,
            cost: type === 'drop' ? 'free' : (e.turn.objectInteractionUsed ? 'action' : 'free interaction'),
          };
        })
      : [];

    // D89: the cover each visible enemy would grant the acting creature
    // against it, from the engine's own `coverFor` -- the same oracle a
    // ranged attack's own advantage/disadvantage already reads (D71). The
    // move preview reports the same shape for a locked destination, below.
    const coverShields = isPlayerTurn && actor.position
      ? living(e, 'enemy').filter(t => t.position).map(t => ({
        enemyId: t.id, enemyName: t.name, cover: coverFor(e, t, actor),
      }))
      : [];

    return {
      map: {
        key: e.map.key, name: e.map.name, width: e.map.width, height: e.map.height,
        // The ground without the walls a spell raised: those are drawn as what they are.
        cells: without(e, () => true).map.cells,
        levels: e.map.levels ?? null,
        backdrop: e.map.backdrop ?? null,
        theme3d: e.map.theme3d ?? null,
        ladders: laddersOf(e.map),
        legend: Object.fromEntries(Object.entries(TERRAIN).map(([g, t]) => [g, t.name])),
      },
      spells,
      saveActions,
      escapeActions,
      weapons,
      objectUses,
      itemActions,
      coverShields,
      /** D85: the scripted pre-battle intro, in order; empty when there is none. */
      intro: e.intro,
      /** Who may change places in the order before anybody acts, and with whom (Alert, D129). */
      trades: (e.trades ?? []).map(id => byId(e, id)).map(c => ({ id: c.id, name: c.name, at: c.initiative, with: tradesWith(e, c).map(x => ({ id: x.id, name: x.name, at: x.initiative })) })),
      /** D115: how everybody runs in to their places; only until somebody has done something. */
      opening: e.round === 1 && e.log.every(l => l.kind === 'initiative' || l.kind === 'turn') ? openingRoutes(e) : [],
      objectives: objectivesView(e),
      objects: e.objects.map(o => ({
        id: o.id, name: o.name, position: o.position, footprint: o.footprint,
        hp: o.hp ?? null, maxHp: o.maxHp ?? null, ac: o.ac ?? null, blocks: o.blocks, broken: o.broken,
        // D101: how far it reaches when it goes off, so a tap on it can light those squares.
        blast: o.blast ? { cells: o.broken ? [] : [...new Set(chainOf(e, o).flatMap(x => blastCells(e, x)))], at: o.blast.at ?? null, radius: o.blast.radius, dc: o.blast.dc, save: o.blast.save, damage: o.blast.damage.map(d => `${formatDice([d])} ${d.type}`).join(' + ') } : null,
        // D120: whom it would catch if it went now, with whatever it sets off.
        caught: (o.blast || o.holds) && !o.broken ? wouldCatch(e, o).map(t => t.id) : [],
        // D109: the squares that come down with it.
        holds: o.holds ?? null,
        wall: o.wall?.look ?? null,
        usable: Boolean(o.use?.attack),
        sprite: objectSpriteRef(o),
        // D87: the object's own use, self-contained -- so the inspect card can
        // show "Use: +6 to hit, 3d10 piercing, 120/480 ft" for a ballista with
        // nobody standing at it and no turn in progress, rather than only
        // while it happens to be listed for the acting creature (`objectUses`,
        // above, stays the per-target odds list the Attack section reads).
        use: o.use ? {
          cost: o.use.cost, reach: o.use.reach,
          attack: o.use.attack ? {
            toHit: o.use.attack.toHit,
            damage: o.use.attack.damage.map(d => `${formatDice([d])}${d.type ? ` ${d.type}` : ''}`).join(' + '),
            range: o.use.attack.range, longRange: o.use.attack.longRange ?? null,
            hitsFlyers: Boolean(o.use.attack.hitsFlyers),
          } : null,
        } : null,
      })),
      items: e.items.map(i => ({ id: i.id, name: i.name, position: i.position, carrierId: i.carrierId })),
      markerZones: e.markerZones.filter(z => !hiddenZones(e).has(z.id)).map(z => ({ id: z.id, name: z.name, cells: z.cells, work: workZones(e).has(z.id) })),
      /** D117: where reinforcements will come in next round. D118: what a boss has marked. And who has just run in. */
      waves: wavesView(e),
      omens: omensView(e),
      arrived: e.arrived ? { round: e.arrived.round, boss: Boolean(e.arrived.boss), runs: e.arrived.runs, shots: strikesAt(e, e.arrived) } : null,
      finale: e.finale ?? null,
      attacksPerAction: isPlayerTurn ? attacksPerAction(actor) : null,
      round: e.round,
      over: e.over,
      winner: e.winner,
      activeId: actor.id,
      isPlayerTurn,
      turn: {
        movementRemaining: e.turn.movementRemaining,
        // Haste's action counts as one still to use (D129).
        actionUsed: e.turn.actionUsed && !e.turn.extra,
        // Only that one is left: an attack, a Dash, Disengage or Hide.
        extraOnly: Boolean(e.turn.actionUsed && e.turn.extra),
        attacksRemaining: e.turn.attacksRemaining || Number(targets.some(t => 'follows' in t && t.follows)),
        bonusUsed: e.turn.bonusUsed,
        dodging: e.turn.dodging,
        disengaged: e.turn.disengaged,
        reactionUsed: e.reactionsUsed.has(actor.id),
      },
      /** Whom they have just hit, while something may still be cast on that blow. */
      struck: isPlayerTurn && e.turn.struck && spells.some(s => s.strike && s.enabled) ? { targetId: e.turn.struck.id, critical: e.turn.struck.crit } : null,
      order: e.order.filter(id => !byId(e, id).called?.gone).map(id => {
        const c = byId(e, id);
        return {
          id: c.id, name: c.name, initiative: c.initiative, side: c.side,
          hp: c.hp, maxHp: c.maxHp,
          conditionText: conditionLine(c),
        };
      }),
      combatants: e.combatants.map(c => combatantView(c, e)),
      reachable: field?.cells ?? [],
      movement: field ? { origin: field.origin, from: field.from, cost: field.cost, ...(field.leap.some(n => n !== -1) ? { leap: field.leap } : {}) } : null,
      targets,
      spellTargets,
      thingTargets,
      shoves,
      thingSpells,
      lastArea: e.lastArea,
      zones: e.zones.map(z => ({
        id: z.id,
        spell: z.spell,
        casterName: z.casterName,
        side: z.side,
        cells: z.cells,
        aura: Boolean(z.anchorId),
        /** What stands there for a spell, how wide, and where. */
        thing: z.thing ? { ...z.thing, at: z.at } : null,
        burning: Boolean(z.burning),
        rubble: Boolean(z.rubble),
        wall: z.wall ?? null,
        hot: z.hot ?? [],
        trigger: z.trigger,
        exempt: z.exempt,
        roundsLeft: z.roundsLeft,
        concentration: z.concentration,
        ongoingEffect: z.ongoingEffect,
      })),
      canDash: isPlayerTurn && (!e.turn.actionUsed || Boolean(e.turn.extra)),
      canWatch: isPlayerTurn && !e.turn.actionUsed && !(e.turn.attacksRemaining > 0) && swings(actor).length > 0,
      // Cunning Action and Steady Aim (D112): null for somebody without them.
      // `hides` is a rogue's; `free` is a Dash right after another Bonus Action (Fleet Step).
      cunning: isPlayerTurn && (actor.features?.cunning || actor.features?.nimble) ? { ready: !e.turn.bonusUsed, hides: Boolean(actor.features.cunning), free: Boolean(e.turn.fleet) } : null,
      // Strikes a Bonus Action makes, those that can be made now: how many, how many are left of those begun, and the price.
      strikes: isPlayerTurn && actor.strikes ? strikesNow(e, actor).map(x => {
        const left = strikesLeft(e, actor, x.name), pool = x.pool && poolOf(actor, x.pool);
        return { name: x.name, card: x.card, count: x.count, left, pool: pool && !left ? `${x.cost ?? 1} of ${pool.left} ${x.pool}` : null };
      }) : null,
      // Hiding, Cunning Strike and Tactical Master (D128).
      hide: isPlayerTurn && (actor.features?.cunning || actor.skills?.stealth) ? { why: hideProblem(e, actor) } : null,
      /** What they can alter a spell with, how many at once, and the points for it (alters.ts). */
      alters: isPlayerTurn && actor.alters ? { label: actor.alters[0].of, limit: alterLimit(actor), pool: actor.alters[0].pool, left: pointsLeft(actor, actor.alters[0].pool) } : null,
      tricks: isPlayerTurn && actor.features?.tricks ? { most: actor.features.tricks, dc: trickDc(actor), list: tricksOf(actor) } : null,
      choices: isPlayerTurn && actor.choices?.length ? actor.choices.map(x => ({ name: x.name, of: x.of, with: x.with ?? null, card: x.card, on: under(actor, x.name) })) : null,
      swaps: isPlayerTurn && actor.features?.masterful ? SWAPS.map(name => ({ name, text: MASTERY_TEXT[name] })) : null,
      aim: isPlayerTurn && actor.features?.aims ? { ready: !e.turn.bonusUsed && !e.turn.moved, moved: Boolean(e.turn.moved), aimed: Boolean(e.turn.aimed) } : null,
      canStand: isPlayerTurn && (actor.conditions ?? []).some((x     ) => x.name === 'prone'),
      standCost: isPlayerTurn && (actor.conditions ?? []).some((x     ) => x.name === 'prone')
        ? riseCost(e, actor) : null,
      dashGain: isPlayerTurn ? speedOf(actor, e.zones, e.map) : null,
      tile: art()?.tile ?? 32,
      terrain: terrainView(),
      log: e.log.slice(-250),
      /** How many lines came before those. */
      logFrom: Math.max(0, e.log.length - 250),
      summary: summary(e),
      run: runView(),
    };
  }

  /** The run wrapped around the fight: progress, rests, party state (D7). */
  function runView() {
    const plan = currentPlan(run);
    return {
      seed: run.seed,
      index: run.index,
      total: run.plans.length,
      plan: plan ? { label: plan.label ?? plan.enemies, enemies: plan.enemies, mapKey: plan.mapKey } : null,
      plans: run.plans.map((p, i) => ({
        label: p.label ?? p.enemies,
        enemies: p.enemies,
        mapKey: p.mapKey,
        state: i < run.index ? (run.history[i]?.winner === 'party' ? 'cleared' : 'lost')
          : i === run.index ? 'current' : 'ahead',
      })),
      finished: run.finished,
      rests: run.rests,
      cleared: run.history.filter(h => h.winner === 'party').length,
      alive: partyAlive(run).length,
      // A campaign's run stays as it was when the fight began, so the fight has the living numbers.
      party: (where === 'campaign' && encounter ? encounter.combatants.filter(c => isHero(c)) : run.party).map(c => combatantView(c)),
      lastOutcome: encounter?.over
        ? { winner: encounter.winner, rounds: encounter.round }
        : lastOutcome,
      betweenEncounters: encounter === null || Boolean(encounter?.over),
    };
  }

  // ------------------------------------------------------------- the routes
  async function handle(method        , path        , reqBody          )                                             {
    const reply = await answer(method, path, reqBody);
    if (method === 'POST' && reply.status < 400) keepSlot();
    return reply;
  }

  async function answer(method        , path        , reqBody          )                                             {
    try {
      // A campaign is played with the packs it was begun with, one that is being put together with those switched on,
      // and a single battle with the open rules.
      const theirs = /^\/api\/(campaign|mission|rewards|shop|library|hire|party)\//.test(path);
      if (theirs) openSlot();
      const wanted = (reqBody       )?.packs;
      usePacks(/^\/api\/campaign\/(setup|preview|new)$/.test(path) ? (Array.isArray(wanted) ? wanted.map(String) : []) : theirs || where === 'campaign' ? adventure.packs : []);
      // ---------------------------------------------------------- campaign
      /** What the title screen can offer, without starting anything. */
      if (path === '/api/home') {
        openSlot();
        const c = adventure.campaign;
        const table = where === 'skirmish' ? { run, encounter } : away;
        return ok({
          where,
          campaign: c && { level: c.level, gold: c.gold, party: c.party.map(k => adventure.sheet(k) .def.name), onMission: Boolean(c.active), packsGone: packsGone(c) },
          skirmish: { fighting: Boolean(table?.encounter && !table.encounter.over && table.encounter.log.length > 0) },
        });
      }
      // Their own pack file (own-pack.ts). It is read here, by the engine on this device, and goes nowhere else.
      if (path === '/api/packs/own' && method === 'POST') {
        const read = addOwnPack((reqBody       )?.text);
        return ok(read.ok ? { key: read.pack.key, name: read.pack.name, notYet: read.notYet } : { problems: read.problems });
      }
      if (path === '/api/packs/remove' && method === 'POST') return ok({ removed: removeOwnPack((reqBody       )?.key) });
      if (path === '/api/home/skirmish' && method === 'POST') { sit('skirmish'); return ok({ where }); }
      if (theirs) {
        // Sit down before answering, since the answer shows the table. Looking at what a new campaign could be is not a visit.
        const at = where;
        if (adventure.campaign && !/\/(setup|people|preview|new|load)$/.test(path)) sit('campaign');
        const reply = adventure.handle(method, path, reqBody);
        if (!reply || reply.status >= 400) sit(at);
        return reply ?? fail(`not found: ${method} ${path}`, 404);
      }
      // Skirmish's own controls end a campaign visit; the campaign waits as it was.
      if (path.startsWith('/api/run/')) sit('skirmish');

      if (path === '/api/state') {
        if (where === 'campaign') return adventure.view();
        const e = ensureEncounter();
        if (!e) return ok({ run: runView(), noEncounter: true });
        // D75: a client that reloads (or opens a second tab) mid-pause has no
        // other way to find out a reaction is waiting on it -- `pending` lives
        // only here, in server memory, tied to nothing the client kept. This
        // is also why `pending` survives losing the request that opened it:
        // as long as the client eventually asks (a fresh `/api/state`, on
        // load or otherwise), the same ask is still there to answer.
        return ok(pending ? { ...view(e), pendingReaction: pending.ask } : view(e));
      }

      // -------------------------------------------------------------- run
      if (path === '/api/run/new' && method === 'POST') {
        const b = (reqBody ?? {})       ;
        const plans                              = Array.isArray(b.plans) && b.plans.length
          ? b.plans
          : undefined;
        const known = new Set(mapKeys());
        const missing = (plans ?? []).map(p => p.mapKey).filter(k => !known.has(k));
        if (missing.length) return fail(`no such map: ${missing.join(', ')}`, 400);

        run = startRun({
          seed: Number(b.seed ?? Math.floor(Math.random() * 1e9)),
          plans: plans ?? DEFAULT_PLANS,
          roster: await store.rosterFor(b.roster),
        });
        encounter = null;
        lastOutcome = null;
        pending = null;
        const e = ensureEncounter();
        return ok(view(e));
      }

      if (path === '/api/run/next' && method === 'POST') {
        if (encounter && encounter.over) {
          lastOutcome = finishEncounter(run, encounter);
          encounter = null;
          pending = null;
        }
        const e = ensureEncounter();
        return ok(e ? view(e) : { run: runView(), noEncounter: true });
      }

      if (path === '/api/run/rest' && method === 'POST') {
        const b = (reqBody ?? {})       ;
        if (encounter && encounter.over) { lastOutcome = finishEncounter(run, encounter); encounter = null; }
        if (encounter) return fail('cannot rest during a fight', 400);

        const rest = b.kind === 'long' ? longRest(run) : shortRest(run);
        return ok({ rest, run: runView() });
      }

      if (path === '/api/run/save') {
        return ok({ filename: `run-seed-${run.seed}.json`, data: JSON.parse(serializeRun(run)) });
      }

      if (path === '/api/run/load' && method === 'POST') {
        const b = (reqBody ?? {})       ;
        try {
          run = deserializeRun(JSON.stringify(b.data ?? b));
          encounter = null;
          lastOutcome = null;
          pending = null;
          const e = ensureEncounter();
          return ok(e ? view(e) : { run: runView(), noEncounter: true });
        } catch (err     ) {
          return fail(`could not load that save: ${err.message}`, 400);
        }
      }

      // -------------------------------------------------------- encounter
      if (path === '/api/act' && method === 'POST') {
        if (!encounter) return fail('no encounter', 400);
        if (pending) return fail('a reaction is pending; answer it first', 409);
        const b = (reqBody ?? {})       ;
        if (b.type === 'move' && b.to && goesRound(encounter, active(encounter), b.to)) b.round = true;
        const ask = runIntent(b          , reactionModeOf(b), active(encounter).id, false);
        if (ask) return ok({ ...view(encounter), pendingReaction: ask });
        return ok(view(encounter));
      }

      // A party reaction the copy-replay found (D75): apply exactly one
      // answer to the ask `pending` is currently holding, then look for the
      // next one before the same step is finally applied for real.
      if (path === '/api/reaction' && method === 'POST') {
        if (!pending || !encounter) return fail('no reaction pending', 400);
        const b = (reqBody ?? {})       ;
        const at = /^at:(\d+)$/.exec(String(b.choice)), cell = at && Number(at[1]);
        if (at && !pending.ask.cells?.includes(cell )) return fail('it does not reach that square', 400);
        const choice                 = b.choice === 'decline' ? 'decline' : at ? `at:${cell }` : 'cast';
        pending.answers.set(pending.ask.key ?? pending.ask.reactorId, choice);

        const nextAsk = detectAsk(pending.intent, pending.answers);
        if (nextAsk) {
          pending.ask = nextAsk;
          return ok({ ...view(encounter), pendingReaction: nextAsk });
        }

        const { intent, answers, isAiStep, actorId } = pending;
        pending = null;
        applyForReal(intent, 'ask', answers);
        const e = encounter;
        if (!isAiStep) return ok(view(e));
        const { acted, done } = finishAiStep(e, actorId, { intent });
        return ok({ ...view(e), acted, done });
      }

      if (path === '/api/move-preview' && method === 'POST') {
        if (!encounter) return fail('no encounter', 400);
        const e = encounter;
        const actor = active(e);
        const empty = {
          ok: false, cost: null, remaining: e.turn.movementRemaining, path: [], provokes: [],
          coverShields: []                                                           ,
        };
        if (e.over || !actor.position || !playersTurn(e)) {
          return ok({ ...empty, reason: 'not your turn' });
        }

        const q = reqBody                                    ;
        // Round a wall that harms where there is a way round, as the walk itself will go.
        const occ = occupancy(goesRound(e, actor, q.to) ? { ...e, objects: [...e.objects, ...asPosts(e, actor)] } : e);
        const cm = costMap(e.map, actor.position, e.turn.movementRemaining, actor, occ, e.zones);
        const targetIdx = idx(e.map, q.to.x, q.to.y);
        const cost = cm.cost[targetIdx];
        if (!Number.isFinite(cost)) return ok({ ...empty, reason: 'cannot reach that square' });
        if (!canStopAt(e.map, q.to, actor.footprint, occ, actor.id)) {
          return ok({ ...empty, reason: 'cannot stop there; the space is occupied' });
        }

        const path2 = pathTo(e.map, cm, targetIdx);
        const threats = opportunityThreats(e, actor, actor.position, path2);
        return ok({
          ok: true,
          cost,
          remaining: e.turn.movementRemaining - cost,
          path: path2,
          provokes: threats.map(t => ({ id: t.id, name: t.name })),
          through: [...new Set(e.zones.filter(z => z.wall && z.effect && ((z.trigger.onEnter && path2.some(p => z.cells.includes(idx(e.map, p.x, p.y))))
            || (z.trigger.onTurnEnd && z.hot?.includes(targetIdx)))).map(z => z.spell))],
          coverShields: coverShieldsAt(e, actor, q.to),
        });
      }

      if (path === '/api/ai-step' && method === 'POST') {
        if (!encounter) return fail('no encounter', 400);
        if (pending) return fail('a reaction is pending; answer it first', 409);
        const e = encounter;
        const actor = active(e);
        if (e.over || playersTurn(e)) return ok({ ...view(e), done: true });

        const d = decide(e, actor.id);
        if (d.intent.type !== 'end') {
          e.log.push({
            round: e.round, actor: actor.id, actorName: actor.name, kind: 'note',
            // For bug reports and tuning; the log on screen leaves `quiet` lines out (D105).
            detail: { quiet: true },
            text: `  ↳ ${actor.name} (${actor.aiProfile}): ${d.rationale}`
              + (d.alternatives.length ? `  [also considered ${d.alternatives.map(a => `${a.label} ${a.score}`).join('; ')}]` : ''),
          });
        }
        const mark = () => JSON.stringify([e.turn, actor.position, actor.band, actor.hp, actor.slotsUsed, Object.values(actor.charms ?? {}).map((x     ) => x.left)]);
        const before = mark();
        const ask = runIntent(d.intent, reactionModeOf((reqBody ?? {})       ), actor.id, true);
        if (ask) return ok({ ...view(e), pendingReaction: ask });

        // The AI should never propose what the engine refuses (D66). If it does,
        // it would ask for the same thing for ever and the game would freeze, so
        // a turn that spent nothing is over (D97).
        if (!e.over && e.turn.id === actor.id && mark() === before) apply(e, { type: 'end' });

        const { acted, done } = finishAiStep(e, actor.id, d);
        return ok({ ...view(e), acted, done });
      }

      if (path === '/api/aim' && method === 'POST') {
        const e = ensureEncounter();
        const q = reqBody                                                                                                                                                                ;
        const caster = active(e);
        let sp     ;
        try { sp = alteredAs(e, caster, spellData(q.spell), q.alter); } catch { return fail('unknown spell', 400); }

        const area = areaOf(sp);
        const jump = ruleOf(sp.name)?.teleports;
        if (jump) {
          const plan = teleportProblem(e, caster, sp, q.at, q.with), at = (p                          ) => p.y * e.map.width + p.x;
          return ok({
            cells: [...occupiedCells(e.map, q.at, caster.footprint), ...(plan.beside ? [at(plan.beside)] : [])], caught: [], inRange: !plan.why, reason: plan.why,
            // It may be tried where the place is full, and hurts.
            ...(plan.taken ? { warn: `Taken: ${formatDice([{ ...jump.taken , bonus: 0 }])} ${jump.taken .type}, and nobody goes` } : {}),
          });
        }
        if (ruleOf(sp.name)?.calls) {
          const plan = callProblem(e, caster, sp.name, sp.range, q.at, q.word);
          return ok({ cells: plan.at ? occupiedCells(e.map, plan.at, plan.body .footprint) : [], caught: [], inRange: !plan.why, reason: plan.why });
        }
        const wall = ruleOf(sp.name)?.wall;
        if (wall) {
          const plan = wallPlan(e, caster, sp, q), on = standingOn(e, plan.cells);
          return ok({
            cells: plan.cells, hot: plan.hot, inRange: !plan.why, reason: plan.why, feet: q.ring ? wall.ring  * 20 : 5 * (Math.max(-1, ...plan.step) + 1),
            caught: on.filter(t => t.hp > 0 || wall.solid).map(t => ({ id: t.id, name: t.name, side: t.side })), pushes: Boolean(wall.solid),
          });
        }
        if (!area) return ok({ cells: [], caught: [] });

        const aura = area.shape === 'emanation';
        const directional = area.shape === 'cone' || area.shape === 'line';
        const from = aura ? sightCell(caster)
          : directional ? sightCell(caster) : q.at;
        const cells = areaCells(e.map, area, from, q.at);
        // Something moved hurts only whom it moves onto, and what is put down only whom it takes as it appears.
        const ground = ruleOf(sp.name)?.zone, all = ground?.thing ? (ground.on?.includes('appear') ? living(e) : []) : living(e);
        const inside = (sp.moves ? newlyIn(e, caster, sp, q.at).filter(() => Boolean(thingOf(e, caster, sp.of )?.trigger.onSweep || sp.rams)) : unsculpted(caster, sp, castLevelFor(caster, sp) ?? sp.level, creaturesIn(e.map, cells, all))
          .filter(t => t.id !== caster.id || ground?.everybody)
          .filter(t => !aura || t.side !== caster.side));
        // Who is spared, and who saves at Disadvantage, before anything is spent.
        const marked = markTargets(caster, sp, inside), marks = marked.altered;
        const caught = inside.map(t => ({
          id: t.id, name: t.name, side: t.side, ...(marks?.spared?.includes(t.id) ? { spared: true } : {}),
          ...(marks?.hindered === t.id ? { harder: true, chance: spellOutcome(e, caster, marked, t, castLevelFor(caster, sp) ?? sp.level).chance } : {}),
        }));

        // D120: what it would set off, which hurts people the area itself does not reach.
        const dice = dealsItsOwnDamage(sp) ? damageOf(sp, castLevelFor(caster, sp) ?? sp.level, caster) : [], on = new Set(cells);
        const things = thingsOf(e).filter(o => willBreak(o, dice) && on.has(o.position.y * e.map.width + o.position.x)).map(o => o.id);

        // D30's "spell range is still not enforced" gap, closed as D78: an
        // aura and a directional cone/line have no point to check -- the
        // caster's own position is the origin either way -- so only a
        // point-aimed area (a sphere, cube or cylinder) can ever be out of
        // range. Measured exactly the way `doCast` measures it, so the view
        // never disagrees with what a commit would do (D71).
        let inRange = true;
        let reason                    ;
        if (sp.of && !aura && !directional) {
          reason = areaRangeProblem(e, caster, sp, q.at) ?? undefined;
          inRange = !reason;
        } else if (!aura && !directional && caster.position && sp.range != null && sp.range > 0) {
          const d = groundDistance(e.map, caster.position, caster.footprint, q.at, 1);
          if (d > sp.range) {
            inRange = false;
            reason = `Out of range: ${d} ft, range ${sp.range} ft.`;
          } else if (!bodySees(e.map, caster        , { position: q.at, footprint: 1 }, e.objects)) {
            inRange = false;
            reason = 'No line of sight to that point.';
          }
        }
        const zoned = ruleOf(sp.name)?.zone, no = zoned && inRange ? areaRangeProblem(e, caster, sp, q.at) : null;
        if (no) { inRange = false; reason = no; }
        return ok({ cells: zoned ? zoneCells(e, sp, cells) : cells, caught, things, lingers: ruleOf(sp.name)?.again && !zoned ? 0 : lingerRounds(sp), inRange, reason });
      }

      if (path === '/api/spell-preview' && method === 'POST') {
        const e = ensureEncounter();
        const q = reqBody                                                                              ;
        const caster = active(e);
        let sp     ;
        try { sp = alteredAs(e, caster, spellData(q.spell), q.alter); } catch { return fail('unknown spell', 400); }

        const known = castable(caster).find(s => s.name === sp.name);
        const castAt = q.castAt ?? known?.castAt ?? sp.level, picked = (q.targetIds ?? []).flatMap(id => e.combatants.find(t => t.id === id) ?? []);
        // A healing spell exists to pick up the fallen, so they are asked about too.
        const targets = e.combatants
          .filter(t => t.id !== caster.id && (t.hp > 0 || (t.side === caster.side && !t.deathSaves?.dead)))
          // In an area, who saves at Disadvantage depends on where it lands (/api/aim); of several picked it is the first.
          .map(t => ({ side: t.side, ...spellRow(e, caster, areaOf(sp) ? sp : markTargets(caster, sp, [...picked, t]), t, castAt), ...(sp.altered && dealsItsOwnDamage(sp) ? spanOf(damageOf(sp, castAt, caster)) : {}) }));
        return ok([...targets, ...thingsOf(e).flatMap(o => thingSpellRow(e, caster, sp, o, castAt) ?? [])]);
      }

      if (path === '/api/maps') {
        return ok(mapKeys().map(k => {
          const raw = rawMap(k);
          return { key: k, name: raw.name, backdrop: Boolean(raw.backdrop), ...(raw.retired ? { retired: true } : {}) };
        }));
      }

      if (path === '/api/rosters') {
        return ok({ rosters: await store.listRosters() });
      }

      if (path === '/api/encounters') {
        return ok(await store.readEncounters());
      }

      if (path === '/api/dialogue') {
        return ok(await store.readDialogue());
      }

      // ------------------------------------------------- character builder
      if (path === '/api/builder/options') {
        const o = characterOptions();
        return ok({
          classes: o.classes,
          species: o.species,
          backgrounds: o.backgrounds,
          skills: o.skills,
          abilityMethods: o.abilityMethods,
          maxLevel: MAX_LEVEL,
          standardArray: STANDARD_ARRAY,
          pointBuy: POINT_BUY,
          armor: content().equipment.armor.map((a     ) => ({
            key: a.key, name: a.name, category: a.category, acDisplay: a.ac_display,
          })),
          weapons: content().equipment.weapons.map((w     ) => ({
            key: w.key,
            name: w.name,
            simple: !!w.is_simple,
            ranged: w.range > 0,
            damage: w.damage_dice,
            properties: (w.properties ?? []).map((p     ) => p.property?.name).filter(Boolean),
          })),
        });
      }

      if (path === '/api/builder/preview' && method === 'POST') {
        const draft = reqBody                  ;
        const issues = validateDraft(draft);
        const errors = errorsOf(issues);

        let derived          = null;
        if (!errors.length) {
          try { derived = deriveCharacter(toCharacterDef(draft)); } catch { derived = null; }
        }

        return ok({
          decisions: decisions(draft),
          errors,
          warnings: warningsOf(issues),
          abilities: finalAbilities(draft),
          mods: draftMods(draft),
          pointBuySpent: pointBuySpent(draft.baseAbilities),
          maxSpellLevel: maxSpellLevel(draft),
          complete: errors.length === 0,
          derived,
        });
      }

      if (path === '/api/builder/save' && method === 'POST') {
        const draft = reqBody                  ;
        const errors = errorsOf(validateDraft(draft));
        if (errors.length) return { status: 400, data: { error: 'the character is not legal yet', errors } };
        return await handleBuilderSave(draft);
      }

      if (path.startsWith('/api/spellbook/')) {
        const key = decodeURIComponent(path.slice('/api/spellbook/'.length));
        const own = where === 'campaign' ? adventure.sheet(key) : null;
        if (own) {
          if (method !== 'POST') return ok(spellbookFor(own.def));
          const r = adventure.prepare(key, reqBody       );
          return r.ok ? ok({ saved: key, book: spellbookFor(adventure.sheet(key) .def) }) : fail(r.reasons[0], 400);
        }
        const roster = await store.readPartyDefs();
        const def = roster.characters.find((c     ) => c.key === key);
        if (!def) return fail(`no party member with key ${key}`, 404);

        if (method !== 'POST') return ok(spellbookFor(def));

        const wanted = reqBody                                                ;
        const { def: next, errors } = prepare(def, wanted);
        if (errors.length) return fail(errors[0], 400);

        roster.characters[roster.characters.indexOf(def)] = next;
        await store.writePartyDefs(roster);
        return ok({ saved: key, book: spellbookFor(next) });
      }

      if (path.startsWith('/api/sheet/')) {
        const key = decodeURIComponent(path.slice('/api/sheet/'.length));
        const own = where === 'campaign' ? adventure.sheet(key) : null;
        if (own) {
          const sheet = characterSheet(own.def), token = spriteOf(own.look);
          return ok(token ? { ...sheet, token: { via: 'exact', ...token } } : sheet);
        }
        const roster = await store.readPartyDefs();
        const def = roster.characters.find((c     ) => c.key === key);
        if (!def) return fail(`no character called ${JSON.stringify(key)}`, 404);
        return ok(characterSheet(def));
      }

      if (path.startsWith('/api/statblock/')) {
        const key = decodeURIComponent(path.slice('/api/statblock/'.length));
        try {
          return ok(monsterStatBlock(key));
        } catch (err     ) {
          return fail(err.message, 404);
        }
      }

      if (path === '/api/builder/party') {
        const roster = await store.readPartyDefs();
        return ok(roster.characters.map((c     ) => ({
          key: c.key, name: c.name, class: c.class, subclass: c.subclass, level: c.level,
        })));
      }

      return fail(`not found: ${method} ${path}`, 404);
    } catch (err     ) {
      return { status: 500, data: { error: err.message, stack: err.stack } };
    }
  }

  /**
   * Writes `sim/content/party.json` through the store, which is the same
   * file the pregens live in -- so a save is a real edit to the player's
   * roster, not a scratch copy. §4.4 caps the party at six.
   */
  async function handleBuilderSave(draft                ) {
    let def     ;
    try { def = withOrigin(toCharacterDef(draft)); }
    catch (err     ) { return fail(err.message, 400); }

    const roster = await store.readPartyDefs();
    const at = roster.characters.findIndex((c     ) => c.key === def.key);
    if (at < 0 && roster.characters.length >= PARTY_MAX) {
      return fail(`a party holds at most ${PARTY_MAX}; remove someone first`, 400);
    }

    if (at >= 0) roster.characters[at] = def;
    else roster.characters.push(def);

    await store.writePartyDefs(roster);
    return ok({
      saved: def.key,
      replaced: at >= 0,
      party: roster.characters.map((c     ) => ({ key: c.key, name: c.name, class: c.class, level: c.level })),
    });
  }

  return { handle, snapshot, restore };
}
