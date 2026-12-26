// Monster spellcasting (D56).
//
// Sixty-five stat blocks in the bundle carry a spellcasting action, and every
// one of them listed its spells and then never cast a single one: the AI reads
// `c.spells` and `c.cantrips`, and nothing ever filled them in. A Mage tagged
// `aiProfile: 'caster'` stood there making Arcane Burst attacks while carrying
// Fireball, Counterspell, Misty Step and Cone of Cold.
//
// The 2024 stat block format is kinder here than the player rules are. A
// monster has no spell slots: it has spells it may cast **at will** and spells
// it may cast **a fixed number of times a day**. That is simpler than the slot
// machinery, and it is all recoverable from the printed text, which the bundle
// preserves verbatim.
                                                     

                                 
                   
                        
                             
                                                              
                   
                                                                
                                 
 

const ABILITY                          = {
  strength: 'str', dexterity: 'dex', constitution: 'con',
  intelligence: 'int', wisdom: 'wis', charisma: 'cha',
};

/** "A, B, and C" / "A, B or C" -> ['A','B','C']. */
function splitList(text        )           {
  return text
    .split(/,| and | or /i)
    .map(s => s.trim().replace(/^the\s+/i, '').replace(/\s+spell$/i, '').replace(/\.$/, ''))
    .filter(s => s.length > 1 && s.length < 40);
}

/**
 * Read a stat block's spellcasting.
 *
 * Two shapes appear, and a monster can have both:
 *
 *   the Spellcasting action  -- "- At Will: X, Y - 2/Day Each: Z"
 *   a named spell action     -- "The mage casts Misty Step, using the same
 *                               spellcasting ability as Spellcasting."
 *
 * The second is the 2024 format's way of promoting one spell to its own line on
 * the stat block, usually because it is the interesting one. Those are treated
 * as at-will unless the action itself carries a usage limit, which is what the
 * printed block means by giving them no "/Day" tag.
 */
export function castingOf(m     )                        {
  const actions = (m?.actions ?? []).filter((a     ) => a.kind === 'spellcasting');
  if (!actions.length) return null;

  const atWill = new Set        ();
  const perDay                         = {};
  let ability          = 'cha';
  let saveDc                = null;
  let attackBonus                = null;

  for (const action of actions) {
    const text = String(action.text ?? '');

    // "using Intelligence as the spellcasting ability (spell save DC 14, +6 to hit)"
    const abil = text.match(/using (\w+) as the spellcasting ability/i);
    if (abil && ABILITY[abil[1].toLowerCase()]) ability = ABILITY[abil[1].toLowerCase()];
    const dc = text.match(/spell save DC (\d+)/i);
    if (dc) saveDc = Number(dc[1]);
    const atk = text.match(/([+-]\d+) to hit with spell attacks/i);
    if (atk) attackBonus = Number(atk[1]);

    // The tagged lists. Each runs to the next " - " or the end of the text.
    const tagged = [...text.matchAll(/-\s*(At Will|(\d+)\s*\/\s*Day(?: Each)?)\s*:\s*([^-]+)/gi)];
    for (const [, tag, times, list] of tagged) {
      const names = splitList(list);
      if (/at will/i.test(tag)) {
        for (const n of names) atWill.add(n);
      } else {
        const uses = Number(times) || 1;
        for (const n of names) perDay[n] = Math.max(perDay[n] ?? 0, uses);
      }
    }

    // A named spell action: "The mage casts Misty Step, using…". Only when the
    // action carried no tagged list of its own, or the sentence below would
    // also scoop up the names already sorted above.
    if (!tagged.length) {
      const casts = text.match(/\bcasts?\s+(.+?),?\s+(?:using|in response)/i);
      if (casts) for (const n of splitList(casts[1])) atWill.add(n);
    }
  }

  // A spell promoted to its own line is still the same spell; if the main list
  // rations it, the ration wins.
  for (const n of Object.keys(perDay)) atWill.delete(n);

  if (!atWill.size && !Object.keys(perDay).length) return null;
  return { ability, saveDc, attackBonus, atWill: [...atWill], perDay };
}

/**
 * How many casts a monster has left of each rationed spell.
 *
 * At-will spells are absent from this record entirely -- "no entry" means "no
 * limit", which keeps the common case free of bookkeeping.
 */
export function freshUses(casting                )                         {
  return { ...casting.perDay };
}

/** Whether this creature may cast the named spell right now. */
export function usesLeft(c           , spell        )                {
  const uses = c.spellUses;
  if (!uses) return null;
  return spell in uses ? uses[spell] : null;     // null = at will
}

/** Spend one use. At-will spells are unaffected. */
export function spendUse(c           , spell        )       {
  if (c.spellUses && spell in c.spellUses) c.spellUses[spell] = Math.max(0, c.spellUses[spell] - 1);
}
