// What this browser keeps, in IndexedDB: its identity key (as handles that cannot be exported),
// contacts with their pinned keys, and the chats. Nothing here leaves the browser.

let opened;

function db() {
  return opened ??= new Promise((resolve, reject) => {
    const r = indexedDB.open("covatom-web", 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore("kv");
      d.createObjectStore("contacts", { keyPath: "name" });
      d.createObjectStore("messages", { keyPath: "n", autoIncrement: true }).createIndex("peer", "peer");
      d.createObjectStore("seen");
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function run(store, mode, work) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    const r = work(t.objectStore(store));
    t.oncomplete = () => resolve(r && r.result);
    t.onerror = t.onabort = () => reject(t.error);
  });
}

export const get = key => run("kv", "readonly", s => s.get(key));
export const set = (key, value) => run("kv", "readwrite", s => s.put(value, key));

export const contacts = () => run("contacts", "readonly", s => s.getAll());
export const contact = name => run("contacts", "readonly", s => s.get(name));
export const saveContact = c => run("contacts", "readwrite", s => s.put(c));

export const messages = () => run("messages", "readonly", s => s.getAll());
/** Adds a message, or saves a changed one; gives its number. */
export const saveMessage = m => run("messages", "readwrite", s => s.put(m));

/** True the first time this id is seen; relays hand the same mail over again at every start. */
export async function firstTime(id) {
  const d = await db();
  return new Promise(resolve => {
    // One transaction: add fails for an id already there, so two copies arriving together can't both win.
    const t = d.transaction("seen", "readwrite");
    const r = t.objectStore("seen").add(Date.now(), id);
    r.onerror = e => e.preventDefault();
    t.oncomplete = () => resolve(true);
    t.onabort = t.onerror = () => resolve(false);
  });
}

/** Forgets everything: the key, the contacts and the chats. */
export async function wipe() {
  (await db()).close();
  opened = undefined;
  await new Promise((resolve, reject) => {
    const r = indexedDB.deleteDatabase("covatom-web");
    r.onsuccess = r.onblocked = () => resolve();
    r.onerror = () => reject(r.error);
  });
}
