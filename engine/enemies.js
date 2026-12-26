// The one grammar for an enemy list: "Ogre, Goblin Warrior x2". Shared by the
// run that fields it, the budget that prices it and the check on the content,
// so the three cannot disagree about who is in a fight.
                                                           

export function parseEnemyList(text        )               {
  const out               = [];
  for (const part of text.split(',')) {
    const m = part.trim().match(/^(.+?)(?:\s*[xX]\s*(\d+))?$/);
    if (m) out.push({ name: m[1].trim(), count: Number(m[2] ?? 1) });
  }
  return out;
}
