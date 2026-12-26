// The browser implementation of `Store` (D24): reads bundled JSON with
// `fetch`, and layers writes onto `localStorage`, since there is no disk to
// write to. Every storage access is wrapped in try/catch (the house rule --
// private browsing, a full quota or a disabled store must not crash the
// page), and every read falls back to something playable when storage or the
// network comes back empty.
import { content, install, uninstall } from '../engine/content.js?v=my4ofzn0';
import { deriveCharacter } from '../engine/character.js?v=my4ofzn0';
                                                                 

const NS = 'sim-web';
const PARTY_KEY = `${NS}:party`;

async function getJson(url        )               {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`could not load ${url}: HTTP ${res.status}`);
  return res.json();
}

function readOverlay()                   {
  try {
    const raw = localStorage.getItem(PARTY_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeOverlay(data           )       {
  try { localStorage.setItem(PARTY_KEY, JSON.stringify(data)); } catch { /* unavailable; the change still applies for this tab */ }
}

/**
 * @param contentBase where party.json, party-level10.json, encounters.json,
 *   dialogue.json and maps/art metadata are served from (relative, D-web).
 */
export function createBrowserStore(contentBase = 'content/sim')        {
  let bundledParty                   = null;

  async function fetchedParty()                     {
    if (!bundledParty) bundledParty = await getJson(`${contentBase}/party.json`);
    return bundledParty ;
  }

  /** The overlay if a save has happened this session, else the bundled sheet. */
  async function currentParty()                     {
    return readOverlay() ?? fetchedParty();
  }

  return {
    async readEncounters() {
      try {
        const raw = await getJson(`${contentBase}/encounters.json`);
        return raw.encounters ?? [];
      } catch {
        return [];
      }
    },

    async readDialogue() {
      try {
        return await getJson(`${contentBase}/dialogue.json`);
      } catch {
        return { profiles: {}, creatures: {}, party: {} };
      }
    },

    async listRosters()                           {
      const out                  = [];
      try {
        const raw = await currentParty();
        const chars = raw.characters ?? [];
        out.push({
          key: 'level-5',
          name: raw.name ?? 'level-5',
          level: chars[0]?.level ?? null,
          members: chars.map((c     ) => `${c.name} (${c.class} ${c.level})`),
        });
      } catch { /* no level-5 roster bundled */ }
      try {
        const raw = await getJson(`${contentBase}/party-level10.json`);
        const chars = raw.characters ?? [];
        out.push({
          key: 'level-10',
          name: raw.name ?? 'level-10',
          level: chars[0]?.level ?? null,
          members: chars.map((c     ) => `${c.name} (${c.class} ${c.level})`),
        });
      } catch { /* not bundled */ }
      return out;
    },

    async rosterFor(name) {
      if (String(name ?? '') !== 'level-10') return undefined;  // the bundle's own
      try {
        const raw = await getJson(`${contentBase}/party-level10.json`);
        return (raw.characters ?? []).map(deriveCharacter);
      } catch {
        return undefined;                                      // fall back to level 5
      }
    },

    async readPartyDefs()                     {
      return currentParty();
    },

    async writePartyDefs(data           ) {
      writeOverlay(data);
      // The engine's own `deriveParty()` reads the installed bundle's own
      // `party` field, not the store -- so, like the Node store's
      // `reinstallFromDisk()`, the installed content is refreshed here too, or
      // a run started right after this would still see the old roster.
      const current = content();
      uninstall();
      install({ ...current, party: data });
    },
  };
}
