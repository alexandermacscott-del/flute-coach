// Storage adapter. A store has two collections, flutes and songs, each with
// the same shape: { list(): Promise<item[]>, save(item), remove(id) }.
// The class site will add one more adapter backed by its own API.

import { normalizeFlute } from './flutes.js';
import { normalizeSongRecord } from './songs/parse.js';

const COLLECTIONS = {
  flutes: { normalize: normalizeFlute, sortKey: (f) => f.name },
  songs: { normalize: normalizeSongRecord, sortKey: (s) => s.title },
};
const LOCAL_PREFIX = 'flute-coach:';

/** Prefer the Artifact's shared database, then this browser, then memory. */
export async function openStore() {
  try {
    const db = await globalThis.claude?.use?.('db');
    if (db) return artifactDbStore(db);
  } catch {
    // fall through to browser storage
  }
  return browserStore() ?? memoryStore();
}

export function artifactDbStore(db) {
  return makeStore('shared', 'Saved for everyone who opens this page', (name, { normalize }) => {
    const coll = db.collection(name);
    return {
      async list() {
        const snap = await coll.get();
        return snap.docs.map((d) => normalize(d.data())).filter(Boolean);
      },
      save: (item) => coll.doc(item.id).set(item),
      remove: (id) => coll.doc(id).delete(),
    };
  });
}

export function browserStore(storage = safeLocalStorage()) {
  if (!storage) return null;
  return makeStore('browser', 'Saved in this browser only', (name, { normalize }) => {
    const key = LOCAL_PREFIX + name;
    const read = () => {
      try {
        const parsed = JSON.parse(storage.getItem(key) ?? '[]');
        return Array.isArray(parsed) ? parsed.map(normalize).filter(Boolean) : [];
      } catch {
        return [];
      }
    };
    const write = (list) => storage.setItem(key, JSON.stringify(list));
    return {
      list: async () => read(),
      async save(item) {
        write([...read().filter((x) => x.id !== item.id), item]);
      },
      async remove(id) {
        write(read().filter((x) => x.id !== id));
      },
    };
  });
}

export function memoryStore() {
  return makeStore('memory', 'Not saved: changes are lost when the page closes', () => {
    let items = [];
    return {
      list: async () => items,
      async save(item) {
        items = [...items.filter((x) => x.id !== item.id), item];
      },
      async remove(id) {
        items = items.filter((x) => x.id !== id);
      },
    };
  });
}

// Builds { kind, label, flutes, songs }, sorting every list by name.
function makeStore(kind, label, collection) {
  const store = { kind, label };
  for (const [name, spec] of Object.entries(COLLECTIONS)) {
    const coll = collection(name, spec);
    store[name] = { ...coll, list: async () => sortBy(await coll.list(), spec.sortKey) };
  }
  return store;
}

function sortBy(list, key) {
  return [...list].sort((a, b) => key(a).localeCompare(key(b), undefined, { numeric: true }));
}

function safeLocalStorage() {
  try {
    const s = globalThis.localStorage;
    s.setItem(LOCAL_PREFIX + 'probe', '1');
    s.removeItem(LOCAL_PREFIX + 'probe');
    return s;
  } catch {
    return null;
  }
}
