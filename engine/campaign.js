// Runs: chained encounters, rests and resource carryover (D7, §7.3).
//
// A run owns the party between fights. Hit points, spell slots, hit dice,
// per-day abilities and the dead all persist from one encounter to the next
// until a rest, which is the whole point of D7. It also carries the definitions
// of the characters it was started with, so a save needs no sheet to look them
// up in: anyone can be on a run, and still be on it after a reload.
import { isHero } from './encounter/called.js?v=mye1qhee';
import { Rng } from './rng.js?v=mye1qhee';
import { rollDamage } from './dice.js?v=mye1qhee';
import * as C from './conditions.js?v=mye1qhee';
import { restoreAllSlots, slotsRemaining, withoutGone } from './spells.js?v=mye1qhee';
import { readyItems, refreshCharms, shortRestCharms } from './magic.js?v=mye1qhee';
import { takeOff } from './forms.js?v=mye1qhee';
import { combatantFromCharacter, combatantFromMonster, resetIds } from './combatant.js?v=mye1qhee';
import { content } from './content.js?v=mye1qhee';
import { deriveParty } from './character.js?v=mye1qhee';
                                                                     
import { startEncounter } from './encounter.js?v=mye1qhee';
                                                
import { parseEnemyList } from './enemies.js?v=mye1qhee';
                                            

export const RUN_SCHEMA_VERSION = 2;

                                
                 
                  
                 
                                                                   
               
                                                                                                       
                     
 

                                   
                      
                                   
                 
                                                          
                                                                          
 

                      
                        
               
                                                                                                      
                             
                                                                            
                     
                         
                
                              
                                         
                    
     
                                                                               
                                                           
     
                                   
 

/** The default gauntlet: escalating fights on the two slice maps. */
/*
 * The campaign's five fights, each naming its entry in the catalogue
 * (`sim/content/encounters.json`).
 *
 * The list is repeated here rather than read from that file because the engine
 * never touches the disk (D24) -- only `load-node.ts` does. So the `key` is the
 * join, and a test asserts that the map and the enemy list still match the
 * catalogue entry it claims to be. Drift becomes a failing test rather than two
 * fights with the same name that are not the same fight.
 */
export const DEFAULT_PLANS                  = [
  { key: 'goblin-ambush', mapKey: 'drowned-shrine', enemies: 'Goblin Warrior x4', label: 'Goblin ambush' },
  { key: 'ogre-and-minders', mapKey: 'cart-pass', enemies: 'Ogre, Goblin Warrior x2', label: 'The ogre and its minders' },
  { key: 'causeway-bugbears', mapKey: 'broken-bridge', enemies: 'Bugbear Warrior, Goblin Warrior x2, Goblin Minion x4', label: 'Bugbears on the causeway' },
  { key: 'the-warband', mapKey: 'broken-bridge', enemies: 'Ogre x2, Goblin Warrior x4', label: 'The war band' },
  { key: 'the-barrow', mapKey: 'quiet-crypt', enemies: 'Wight, Skeleton x4', label: 'The barrow' },
];

export function startRun(
  opts   
                  
                            
       
                                                                             
                                                                            
                                                           
       
                                
                                     
    = {},
)      {
  resetIds();
  const seed = opts.seed ?? 20240920;
  const roster = opts.roster ?? deriveParty();
  const party = roster.map(c => {
    const combatant = combatantFromCharacter(c);
    // Hit dice are a short-rest resource, tracked across the whole run.
    const die = Number(String(c.hitDice).split('d')[1]);
    combatant.hitDice = { die, total: c.level, spent: 0 };
    return combatant;
  });

  return {
    schemaVersion: RUN_SCHEMA_VERSION,
    seed,
    characters: roster.map(c => c.sheet),
    party,
    plans: opts.plans ?? DEFAULT_PLANS,
    index: 0,
    history: [],
    rests: { short: 0, long: 0 },
    finished: false,
    ...(opts.fatigue ? { fatigue: opts.fatigue } : {}),
  };
}

export const currentPlan = (run     )                       =>
  run.finished ? null : (run.plans[run.index] ?? null);

export const partyAlive = (run     )              =>
  run.party.filter(c => !c.deathSaves?.dead);

/**
 * Begin the next encounter with the party exactly as the last one left it.
 * D26: a stable but downed character starts on 1 hit point; the dead sit out.
 */
export function beginEncounter(run     )            {
  const plan = currentPlan(run);
  if (!plan) throw new Error('the run has no encounters left');

  const fighting = partyAlive(run);
  for (const c of fighting) {
    c.position = null;
    c.initiative = null;
    c.conditions = [];
    const tired = run.fatigue?.[c.sourceKey] ?? 0;
    if (tired) C.apply(c, { name: 'exhaustion', until: 'permanent', level: tired });
    c.concentration = null;
    c.boons = [];
    c.temporaryHp = 0;
    delete c.braced;
    takeOff(c);
    readyItems(c);
    if (c.hp <= 0) {
      c.hp = 1;                       // stabilised and back on their feet
      c.deathSaves = { successes: 0, failures: 0, stable: false, dead: false };
    }
  }

  // Each encounter gets its own stream, derived from the run seed, so the whole
  // run replays identically from one number (D15).
  const seed = new Rng(run.seed).fork(`encounter-${run.index}`).seed;
  // Ties are broken by id (D15), so the enemies' ids must not depend on how
  // many creatures this process happens to have made: a reload starts that
  // count again. They follow on from the party's own.
  resetIds(run.party.length);
  return startEncounter({
    mapKey: plan.mapKey,
    party: fighting,
    enemies: buildEnemyList(plan.enemies),
    seed,
    scenario: plan.scenario,
  });
}

function buildEnemyList(text        )              {
  const out              = [];
  for (const { name, count } of parseEnemyList(text)) {
    for (let i = 0; i < count; i++) {
      out.push(combatantFromMonster(name, { label: count > 1 ? `${name} ${i + 1}` : undefined }));
    }
  }
  return out;
}

/**
 * Make the run's party the one that is fighting `e`. In unbroken play they are
 * the same objects already; a fight and a run that were each loaded from a save
 * are not, and without this nothing that happened in the fight would count.
 * Anyone who sat the fight out is left as they were.
 */
export function takeFrom(run     , e           )       {
  const fought = new Map(e.combatants.filter(c => isHero(c)).map(c => [c.sourceKey, c]));
  run.party = run.party.map(c => fought.get(c.sourceKey) ?? c);
}

/** Record the result and advance. The party keeps whatever state the fight left it in. */
export function finishEncounter(run     , e           )                   {
  takeFrom(run, e);
  const plan = run.plans[run.index];
  const outcome                   = {
    plan,
    winner: e.winner,
    rounds: e.round,
    survivors: run.party.map(c => ({
      name: c.name, hp: Math.max(0, c.hp), maxHp: c.maxHp, dead: Boolean(c.deathSaves?.dead),
    })),
  };
  // Exhaustion somebody took on themselves in the fight goes on after it.
  for (const c of run.party) {
    const level = Math.min(5, C.exhaustionLevel(c));
    if (c.hp > 0 && level > (run.fatigue?.[c.sourceKey] ?? 0) && c.traits?.some(t => t.wills)) run.fatigue = { ...run.fatigue, [c.sourceKey]: level };
  }
  run.history.push(outcome);
  run.index++;

  if (e.winner !== 'party' || run.index >= run.plans.length) run.finished = true;
  return outcome;
}

// ------------------------------------------------------------------- rests

/** Arcane Recovery, Natural Recovery: once a mission, spent slots up to so many levels in all come back, the highest first. */
function recoverSlots(c           )           {
  let budget = c.recovered ? 0 : c.features?.recovers ?? 0;
  const back           = [];
  for (let level = Math.min(5, budget); level > 0; level--) {
    while (level <= budget && (c.slotsUsed?.[level - 1] ?? 0) > 0) { c.slotsUsed [level - 1]--; budget -= level; back.push(level); }
  }
  if (back.length) c.recovered = true;
  return back;
}

                             
                         
                  
 

/**
 * Short rest (§7.3): spend hit dice to heal. Each die rolled adds the
 * character's Constitution modifier. What a class can do comes back in part
 * (D112); what an item does comes back for every fight anyway (D116).
 */
export function shortRest(run     , opts                        = {})             {
  const rng = new Rng(run.seed).fork(`short-rest-${run.rests.short}`);
  const lines           = [];
  const diceEach = opts.diceEach ?? 2;

  for (const c of partyAlive(run)) {
    shortRestCharms(c);
    if (c.features?.respite && c.slotsUsed?.some(n => n > 0)) { restoreAllSlots(c); lines.push(`${c.name} has every spell slot back.`); }
    if (c.features?.rallies && run.fatigue?.[c.sourceKey]) {
      run.fatigue = { ...run.fatigue, [c.sourceKey]: run.fatigue[c.sourceKey] - 1 };
      lines.push(`${c.name} walks off a level of exhaustion.`);
    }
    const back = recoverSlots(c);
    if (back.length) lines.push(`${c.name} recovers ${back.map(n => `a level ${n} slot`).join(' and ')}.`);
    if (!c.hitDice) continue;
    let spent = 0;
    const least = Math.max(1, ...(c.traits ?? []).map(t => t.hearty ?? 1)), meal = Math.max(0, ...partyAlive(run).flatMap(x => x.traits ?? []).map(t => t.cooks ?? 0));
    while (spent < diceEach
      && c.hitDice.spent < c.hitDice.total
      && c.hp < c.maxHp) {
      const roll = rollDamage(rng, { count: 1, die: c.hitDice.die, bonus: c.mods.con, least }), food = meal && !spent ? rng.roll(meal) : 0;
      const before = c.hp;
      c.hp = Math.min(c.maxHp, c.hp + Math.max(1, roll.total) + food);
      c.hitDice.spent++;
      spent++;
      lines.push(`${c.name} spends a hit die: +${c.hp - before} (${c.hp}/${c.maxHp}).`);
    }
    if (!spent) lines.push(`${c.name} rests but spends no hit dice (${c.hp}/${c.maxHp}).`);
  }

  run.rests.short++;
  return { kind: 'short', lines };
}

/**
 * Long rest (§7.3): hit points and spell slots come back in full, and half the
 * party's total hit dice are regained (rounded down, minimum one).
 */
export function longRest(run     )             {
  const lines           = [];

  for (const c of partyAlive(run)) {
    c.hp = c.maxHp;
    c.temporaryHp = 0;
    c.conditions = [];
    c.boons = [];
    c.concentration = null;
    if (c.deathSaves) c.deathSaves = { successes: 0, failures: 0, stable: false, dead: false };

    if (c.spellSlots) restoreAllSlots(c);
    refreshCharms(c);
    c.recovered = false;
    delete c.rekindled;
    if (c.features?.indomitable) c.unbowed = c.features.indomitable;
    delete c.foretold;
    delete c.deferred;
    if (c.hitDice) {
      const back = Math.max(1, Math.floor(c.hitDice.total / 2));
      c.hitDice.spent = Math.max(0, c.hitDice.spent - back);
    }
    lines.push(`${c.name} is fully rested`
      + (c.spellSlots ? ` (slots ${slotsRemaining(c).join('/')})` : '')
      + (c.hitDice ? `, ${c.hitDice.total - c.hitDice.spent}/${c.hitDice.total} hit dice` : '')
      + '.');
  }

  run.rests.long++;
  return { kind: 'long', lines };
}

// -------------------------------------------------------------- persistence

/** §11: runs serialise to plain JSON, versioned so old saves can be migrated. */
export function serializeRun(run     )         {
  return JSON.stringify({
    ...run,
    party: run.party.map(c => ({ ...c, actions: undefined })),
  }, null, 1);
}

/**
 * Version 1 did not say who its characters were, only their keys, so they are
 * found again on the sheets that ship with the game: the player's own party,
 * then the others (the level-10 one).
 */
function charactersOfV1(raw     )                 {
  const sheets                 = [...content().party.characters, ...(content().otherCharacters ?? [])];
  return raw.party.map((saved     ) => {
    const def = sheets.find(d => d.key === saved.sourceKey);
    if (!def) throw new Error(`no character sheet for ${JSON.stringify(saved.sourceKey)}`);
    return def;
  });
}

export function deserializeRun(json        )      {
  const raw = JSON.parse(json);
  if (raw.schemaVersion !== 1 && raw.schemaVersion !== RUN_SCHEMA_VERSION) {
    throw new Error(`run schemaVersion ${raw.schemaVersion} is not supported `
      + `(this build reads ${RUN_SCHEMA_VERSION})`);
  }
  const characters                 = raw.schemaVersion === 1 ? charactersOfV1(raw) : raw.characters;

  // Actions are rebuilt from the definitions rather than stored, so a save
  // stays small and picks up engine improvements (D8).
  const fresh = new Map(characters.map(d => [d.key, combatantFromCharacter(d)]));
  const party              = raw.party.map((saved     ) => {
    const template = fresh.get(saved.sourceKey);
    if (!template) throw new Error(`the save does not define ${JSON.stringify(saved.sourceKey)}`);
    // Saved in the middle of a fight, in the shape of a beast: the fight has its own copy, and here they are themselves.
    takeOff(saved);
    return withoutGone({ ...saved, actions: template.actions });
  });

  return { ...raw, schemaVersion: RUN_SCHEMA_VERSION, characters, party };
}

export function runSummary(run     )         {
  const done = run.history.filter(h => h.winner === 'party').length;
  const lines = [
    `Run seed ${run.seed}: ${done}/${run.plans.length} encounters cleared`
    + `, ${run.rests.short} short and ${run.rests.long} long rests`,
  ];
  for (const c of run.party) {
    const hd = c.hitDice ? `, ${c.hitDice.total - c.hitDice.spent}/${c.hitDice.total} hit dice` : '';
    const slots = c.spellSlots ? `, slots ${slotsRemaining(c).join('/')}` : '';
    lines.push(`  ${c.name}: ${c.deathSaves?.dead ? 'dead' : `${Math.max(0, c.hp)}/${c.maxHp}`}${hd}${slots}`);
  }
  return lines.join('\n');
}
