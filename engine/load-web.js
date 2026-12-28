// Browser adapter for D24: fetches the bundle as static files and installs it.
// No filesystem, no server logic -- this works from any static host, and is what
// D18's Web Worker will use.
import { install, isInstalled } from './content.js?v=my7rbcfw';
import { readArts, tavernPeople } from './campaign-content.js?v=my7rbcfw';
                                       
                                                                       

const FILES = ['index', 'monsters', 'spells', 'classes', 'equipment', 'rules', 'character-options']         ;

let joined                                          ;

/**
 * The web build sends all its data as one file, `content/all.json`, by the path
 * each part would have had: fewer requests on a phone, and the page it is
 * published on takes a limited number of files. Whatever is not in it, or a
 * host without it, is asked for by itself.
 */
export async function getJson(url        )               {
  joined ??= fetch('content/all.json', { cache: 'no-cache' }).then(r => (r.ok ? r.json() : {})).catch(() => { joined = undefined; return {}; });
  const all = await joined;
  // A copy, as a fetch would have given: nobody may change what the next one reads.
  if (url in all) return structuredClone(all[url]);
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`could not load ${url}: HTTP ${res.status}`);
  return res.json();
}

/**
 * @param base    where the engine bundle is served from
 * @param content where party.json, maps.json and art/ are served from
 */
export async function installFromFetch(base = '/content/engine', content = '/content/sim')                {
  if (isInstalled()) return;

  const [index, monsters, spells, classes, equipment, rules, characterOptions] = await Promise.all(
    FILES.map(f => getJson(`${base}/${f}.json`)),
  );

  // Every map in one file: a browser cannot read a directory, and the page the
  // game is published on takes a limited number of files.
  const maps                         = await getJson(`${content}/maps.json`);

  const packs         = await getJson(`${content}/packs.json`);
  const effects = await getJson(`${content}/effects.json`);

  const art                          =
    await getJson(`${content}/art/manifest.json`).catch(() => undefined);

  const otherCharacters                    =
    await getJson(`${content}/party-level10.json`).then(p => p.characters, () => undefined);

  const [settings, heroes, items, missions, budget, encounters, people, arts, story] = await Promise.all(
    ['campaign', 'party-level3', 'items', 'missions', 'encounter-budget', 'encounters', 'tavern-people', 'arts', 'story'].map(f => getJson(`${content}/${f}.json`)),
  );
  const campaign = {
    settings, heroes: heroes.characters, items: items.items, retired: items.retired, arts: readArts(arts), missions: missions.missions,
    people: tavernPeople(people), story, budget: budget.perHero, encounters: encounters.encounters,
  };

  install({ index, monsters, spells, classes, equipment, rules, characterOptions, party: await getJson(`${content}/party.json`), otherCharacters, campaign, maps, packs, effects, art }                 );
}
