// A stat block's save-based action -- a breath weapon, a gaze, a pulse (D9).
// Owns picking the targets (single, multiple, or an aimed area) and resolving
// the save against them; `legendaryRescue` and `checkConcentration` are
// shared.ts's job, called here the same way spellcasting.ts calls them.
import { dropWard } from '../attack.js?v=mye1qhee';
import { damageLessOf, typeOf } from '../effects.js?v=mye1qhee';
import { areaCells, creaturesIn, resolveSaveEffect } from '../saves.js?v=mye1qhee';
                                              
import { bodySees, creatureDistance, sightCell } from '../grid.js?v=mye1qhee';
                                       
                                                                     
import { byId, checkConcentration, legendaryRescue, living, markDown, say, shelterFrom } from './shared.js?v=mye1qhee';
import { batterObjects } from './blasts.js?v=mye1qhee';
import { answerHurt } from './strike-back.js?v=mye1qhee';
                                                         

/**
 * A stat block's save action -- a breath weapon, a gaze, a pulse. The bundle
 * parsed 173 of these; they were previously unusable (D9).
 */
export function doSaveAction(e           , c           , intent                                          )       {
  const action = c.actions.find(a => a.name === intent.actionName && a.kind === 'save');
  if (!action?.save) return;

  if (e.turn.actionUsed && action.type === 'action') {
    say(e, c, 'note', `${c.name} has already acted.`);
    return;
  }
  if (action.available === false) {
    say(e, c, 'note', `${action.name} has not recharged.`);
    return;
  }
  if (action.usesLeft !== undefined && action.usesLeft <= 0) {
    say(e, c, 'note', `${c.name} has no uses of ${action.name} left today.`);
    return;
  }

  dropWard(c);
  if (action.type === 'action') e.turn.actionUsed = true;
  if (action.type === 'bonus_action') e.turn.bonusUsed = true;
  if (action.uses?.kind === 'recharge') action.available = false;
  if (action.usesLeft !== undefined) action.usesLeft--;

  const targets = saveActionTargets(e, c, action, intent);
  // Breathed over a powder keg: that goes too (D120), whoever else was caught.
  const cells = actionCells(e, c, action, intent), batter = () => batterObjects(e, c, cells, action.onFail?.damage ?? []);
  if (!targets.length) {
    say(e, c, 'note', `${c.name} uses ${action.name}, but catches nobody.`);
    batter();
    return;
  }

  const effect             = {
    ability: action.save.ability,
    dc: action.save.dc,
    damage: action.onFail?.damage ?? [],
    conditions: (action.onFail?.conditions ?? []).map(name => ({ name })),
    onSuccess: action.onSuccess?.effect === 'none' ? 'none' : 'half',
    source: c.id,
    sourceType: typeOf(c),
    less: damageLessOf(c, false),
  };

  say(e, c, 'attack', `${c.name} uses ${action.name}`
    + (action.targets?.area ? ` (${describeArea(action.targets.area)})` : '')
    + `, catching ${targets.map(t => t.name).join(', ')}.`);

  for (const r of resolveSaveEffect(e.rng, effect, targets, t => shelterFrom(e, sightCell(c), t))) {
    const target = byId(e, r.target);
    const saved = legendaryRescue(e, target, r) || r.save.success;
    const parts = [`${target.name} ${saved ? 'succeeds' : 'fails'}`];
    if (r.applied) parts.push(`takes ${r.applied}`);
    if (r.conditionsApplied.length && !saved) parts.push(`is ${r.conditionsApplied.join(' and ')}`);
    say(e, c, saved ? 'miss' : 'damage',
      `  ${parts.join(', ')} (${r.save.automatic ? 'automatic failure' : r.save.roll.total} vs DC ${effect.dc}). `
      + `${target.name}: ${target.hp}/${target.maxHp}.`,
      { roll: r.save.automatic ? undefined : r.save.roll, detail: { target: target.id, damage: r.applied } });

    if (r.applied > 0) checkConcentration(e, target, r.applied);
    if (target.hp <= 0) markDown(e, target, c);
    answerHurt(e, target, c, r.applied);
  }
  batter();

  if (action.staged) {
    say(e, c, 'note', `  (${action.name} has staged effects the engine simplifies to a single save.)`);
  }
}

function describeArea(a                                                 )         {
  if (!a) return '';
  if (a.shape === 'line') return `${a.length ?? a.size} ft line`;
  return `${a.size} ft ${a.shape}`;
}

/** The squares an area action covers, from where it is aimed; none for one that picks its targets. */
function actionCells(e           , c           , action                 , intent                                          )           {
  if (action.targets?.scope !== 'area' || !action.targets.area || !c.position) return [];
  const toward = intent.toward
    ?? (intent.targetId ? sightCell(byId(e, intent.targetId)) : null)
    ?? bestAreaFacing(e, c, action, living(e).filter(x => x.side !== c.side));
  return areaCells(e.map, {
    shape: (action.targets.area.shape       ),
    size: action.targets.area.size,
    length: action.targets.area.length ?? action.targets.area.size,
    width: action.targets.area.width ?? 5,
  }, sightCell(c), toward);
}

function saveActionTargets(
  e           ,
  c           ,
  action                 ,
  intent                                          ,
)              {
  const foes = living(e).filter(x => x.side !== c.side);

  if (action.targets?.scope === 'area' && action.targets.area && c.position) {
    const cells = actionCells(e, c, action, intent);
    // Everyone caught, friend or foe -- a breath weapon does not discriminate.
    return creaturesIn(e.map, cells, living(e)).filter(t => t.id !== c.id);
  }

  // Single or multiple targets within range.
  const range = action.targets?.range ?? 30;
  const count = action.targets?.count ?? 1;
  const inReach = foes
    .filter(t => creatureDistance(c, t, e.map) <= range
      && bodySees(e.map, c        , t        , e.objects))
    .sort((a, b) => creatureDistance(c, a, e.map) - creatureDistance(c, b, e.map));

  if (intent.targetId) {
    const named = inReach.find(t => t.id === intent.targetId);
    if (named) return [named];
  }
  return inReach.slice(0, count);
}

/** Aim an area so it catches the most enemies and the fewest allies. */
function bestAreaFacing(e           , c           , action                 , foes             )        {
  if (!c.position || !foes.length) return sightCell(c);
  const origin = sightCell(c);
  let best = sightCell(foes[0]);
  let bestScore = -Infinity;

  for (const foe of foes) {
    const toward = sightCell(foe);
    const cells = areaCells(e.map, {
      shape: (action.targets .area .shape       ),
      size: action.targets .area .size,
      length: action.targets .area .length ?? action.targets .area .size,
      width: action.targets .area .width ?? 5,
    }, origin, toward);
    const caught = creaturesIn(e.map, cells, living(e));
    const score = caught.filter(t => t.side !== c.side).length
      - caught.filter(t => t.side === c.side && t.id !== c.id).length;
    if (score > bestScore) { bestScore = score; best = toward; }
  }
  return best;
}
