// Browser adapter for D24: fetches the bundle as static files and installs it.
// No filesystem, no server logic -- this works from any static host, and is what
// D18's Web Worker will use.
import { install, isInstalled } from './content.js?v=my4ofzn0';
import { readArts, tavernPeople } from './campaign-content.js?v=my4ofzn0';
                                                                       

const FILES = ['index', 'monsters', 'spells', 'classes', 'equipment', 'rules', 'character-options']         ;

async function getJson(url        )               {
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

  install({ index, monsters, spells, classes, equipment, rules, characterOptions, party: await getJson(`${content}/party.json`), otherCharacters, campaign, maps, art }                 );
}
