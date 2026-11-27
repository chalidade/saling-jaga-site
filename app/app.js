// Covatom Web: the page. Private messages by username, sealed in this browser (core.js), kept in
// this browser (store.js), carried by public Nostr relays (relay.js). No server of ours sees a message.
//
// Everything a person typed or a relay sent is put on the page as text, never as markup.
import * as C from "./core.js";
import * as db from "./store.js";
import { Pool } from "./relay.js";

const en = !(navigator.language || "id").toLowerCase().startsWith("id");
const t = (id, english) => en ? english : id;
document.documentElement.lang = en ? "en" : "id";

const app = document.getElementById("app");
const state = {
  me: null,            // identity (core.js)
  name: "",
  username: null,
  contacts: new Map(), // name -> { name, key (base64 X.509), username, verified, added }
  threads: new Map(),  // name -> messages, oldest first
  relays: 0,
  view: "welcome",
  peer: null,
  installer: null,     // the browser's install prompt, when it offers one
};
let pool = null;
/** Strangers who write first are kept as contacts; a flood of made-up senders stops here. */
const MAX_CONTACTS = 500;

// ---- small page helpers ----

function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === "class") e.className = v;
    else if (k === "style") e.style.cssText = v; // set from script, as the page's policy allows no style attributes
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, "");
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) e.append(kid);
  return e;
}

const ICONS = {
  back: "M15 5l-7 7 7 7", chev: "M9 6l6 6-6 6", plus: "M12 5v14M5 12h14", close: "M6 6l12 12M18 6L6 18",
  search: "M11 4.5a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13M16 16l4 4",
  link: "M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1",
  share: "M12 15V4M8 8l4-4 4 4M5 13v5a2 2 0 002 2h10a2 2 0 002-2v-5",
  lock: "M7 11h10a2 2 0 012 2v5a2 2 0 01-2 2H7a2 2 0 01-2-2v-5a2 2 0 012-2zM8 11V8a4 4 0 018 0v3",
  check: "M5 12.5l4.5 4.5L19 7.5", msg: "M5 5h14a1 1 0 011 1v10a1 1 0 01-1 1H10l-5 4V6a1 1 0 011-1z",
  send: "M5 12h13M13 6l6 6-6 6", copy: "M9 9h10v10H9zM5 15V5h10", download: "M12 4v11M8 11l4 4 4-4M5 20h14",
  shield: "M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.500-7-4.500-7-9V6l7-3z", user: "M12 12a4 4 0 100-8 4 4 0 000 8zM4 20a8 8 0 0116 0",
};

function icon(name, size = 20) {
  const ns = "http://www.w3.org/2000/svg";
  const s = document.createElementNS(ns, "svg");
  for (const [k, v] of Object.entries({ width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
    "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) s.setAttribute(k, v);
  const p = document.createElementNS(ns, "path");
  p.setAttribute("d", ICONS[name]);
  s.append(p);
  return s;
}

const COLORS = ["#c4622d", "#1677ff", "#0c8599", "#9333ea", "#db2777", "#2f9e44", "#e8590c", "#13388a"];
function avatar(name, size) {
  let n = 0;
  for (const c of name) n = (n * 31 + c.codePointAt(0)) >>> 0;
  const a = h("div", { class: "av", "aria-hidden": "true" }, (Array.from(name.trim())[0] || "?").toUpperCase());
  a.style.cssText = `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.42)}px;background:${COLORS[n % COLORS.length]}`;
  return a;
}

function toast(text) {
  document.querySelector(".toast")?.remove();
  const e = h("div", { class: "toast", role: "status" }, text);
  app.append(e);
  setTimeout(() => e.remove(), 3200);
}

const clock = at => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const day = at => new Date(at).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" });

function sheet(title, ...body) {
  const veil = h("div", { class: "veil", onclick: e => e.target === veil && veil.remove() },
    h("div", { class: "sheet", role: "dialog", "aria-label": title },
      h("div", { class: "handle" }),
      h("div", { class: "bar" }, h("h2", null, title),
        h("button", { class: "round", "aria-label": t("Tutup", "Close"), onclick: () => veil.remove() }, icon("close"))),
      body));
  app.append(veil);
  return veil;
}

async function copy(text, done) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    toast(t("Tidak bisa menyalin di browser ini", "Can't copy in this browser"));
  }
}

// ---- contacts and messages ----

const keyOf = c => C.unb64(c.key);
const thread = name => state.threads.get(name) || (state.threads.set(name, []), state.threads.get(name));
const unread = name => thread(name).filter(m => !m.mine && !m.read).length;

/** Adds someone, or says why not. A name already kept with another key is only replaced on a yes. */
async function addContact(found, username) {
  if (C.same(found.publicKey, state.me.publicKey)) return toast(t("Itu kontakmu sendiri", "That's your own contact"));
  const had = state.contacts.get(found.name);
  if (had && !C.same(keyOf(had), found.publicKey)) {
    if (!confirm(t(`Kamu sudah punya ${found.name} dengan kunci lain. Kalau diganti, pesan ke ${found.name} dikunci untuk kunci baru ini. `
        + `Lanjutkan hanya kalau kamu yakin ini dari ${found.name}.`,
        `You already have ${found.name} with a different key. If you replace it, messages to ${found.name} are locked for this new key. `
        + `Only go ahead if you're sure it's from ${found.name}.`))) return;
    had.verified = false;
  }
  const c = { ...(had || { added: Date.now(), verified: false }), name: found.name, key: C.b64(found.publicKey) };
  if (username) c.username = username;
  state.contacts.set(c.name, c);
  await db.saveContact(c);
  go("chat", c.name);
}

async function send(peer, text) {
  const c = state.contacts.get(peer);
  // Hidden sender once their app is known to open it; until then the older form, which they all open.
  const sealedSender = c.v2 === c.key;
  for (const part of C.splitText(text.trim(), sealedSender ? C.TEXT2_BYTES : C.TEXT_BYTES)) {
    const now = Date.now();
    const net = await C.sendNet(state.me, state.name, keyOf(c), part, now, sealedSender);
    const m = { peer, mine: true, text: part, at: now, state: "queued", net: C.b64(net.message), box: C.hex(net.mailbox) };
    m.n = await db.saveMessage(m);
    thread(peer).push(m);
    post(m);
  }
  refresh();
}

/** Hands a queued message to the relays; it stays queued until one of them keeps it. */
async function post(m) {
  if (m.state !== "queued" || m.posting || !pool) return;
  m.posting = true;
  try {
    const event = await C.nostrEvent(await C.mailboxTag(C.unhex(m.box)), C.unb64(m.net), Math.floor(Date.now() / 1000));
    if (await pool.publish(event)) {
      m.state = "sent";
      delete m.net;
      delete m.box;
      const { posting, ...kept } = m;
      await db.saveMessage(kept);
    }
  } finally {
    delete m.posting;
  }
  refresh();
}

function retry() {
  for (const list of state.threads.values()) for (const m of list) post(m);
}

/** Events are taken one at a time: four relays hand over the same mail at the same moment. */
let inbox = Promise.resolve();
const onEvent = e => { inbox = inbox.then(() => receive(e)).catch(() => {}); };

/** An event from a relay: mail for this browser is opened and shown once. */
async function receive(e) {
  const got = await C.openNet(state.me, e.content, async name => {
    const c = state.contacts.get(name);
    return c ? keyOf(c) : null;
  });
  if (!got || got.from === C.netName(state.name)) return;
  if (!await db.firstTime(got.id + ":" + got.sentAt)) return;
  if (!got.known && state.contacts.size >= MAX_CONTACTS) return;
  if (!got.known) {
    // Someone new wrote first: keep their key so we can answer. Not verified until codes match.
    const c = { name: got.from, key: C.b64(got.publicKey), verified: false, added: Date.now(), wroteFirst: true };
    state.contacts.set(c.name, c);
    await db.saveContact(c);
  }
  const from = state.contacts.get(got.from);
  if (got.sealedSender && from && from.v2 !== from.key) {
    // Kept with the key it was learned for, so a new key under that name starts over.
    from.v2 = from.key;
    await db.saveContact(from);
  }
  const open = state.view === "chat" && state.peer === got.from && !document.hidden;
  const m = { peer: got.from, mine: false, text: got.text, at: Math.min(got.sentAt, Date.now()), read: open };
  m.n = await db.saveMessage(m);
  thread(got.from).push(m);
  thread(got.from).sort((a, b) => a.at - b.at);
  if (!open && document.hidden && globalThis.Notification?.permission === "granted") {
    new Notification(t("Pesan pribadi dari ", "Private message from ") + got.from,
      { body: t("Buka Covatom untuk membaca.", "Open Covatom to read it."), icon: "icon-192.png", tag: got.from });
  }
  refresh();
}

async function markRead(name) {
  for (const m of thread(name)) {
    if (!m.mine && !m.read) {
      m.read = true;
      await db.saveMessage(m);
    }
  }
}

// ---- the username directory ----

async function ask(method, path, body) {
  try {
    const r = await fetch(C.USERNAME_API + path, { method, body, headers: body ? { "content-type": "application/json" } : {},
      cache: "no-store", referrerPolicy: "no-referrer" });
    return { status: r.status, json: await r.json().catch(() => null) };
  } catch {
    return { status: 0, json: null };
  }
}

/** Claims (or keeps) a username; null on success, or what to tell the person. */
async function claim(username) {
  const r = await ask("POST", "", await C.claimUsername(state.me, username, C.netName(state.name), Date.now()));
  if (r.status === 200) {
    state.username = username;
    await db.set("username", username);
    return null;
  }
  if (r.status === 409) return t(`@${username} sudah dipakai orang lain. Coba yang lain.`, `@${username} is taken. Try another one.`);
  if (r.status === 400 && r.json?.error === "reserved") return t(`@${username} tidak bisa dipakai. Coba yang lain.`, `@${username} can't be used. Try another one.`);
  if (r.status === 400 && r.json?.error === "time") return t("Jam perangkat tidak tepat. Setel jam otomatis lalu coba lagi.", "This device's clock is off. Set it to automatic and try again.");
  if (r.status === 429) return t("Terlalu sering. Coba lagi sebentar lagi.", "Too many tries. Try again in a while.");
  if (r.status === 0) return t("Tidak ada internet. Coba lagi nanti.", "No internet. Try again later.");
  return t(`Username gagal disimpan (${r.status}). Coba lagi nanti.`, `Couldn't save the username (${r.status}). Try again later.`);
}

/** "free", "taken", or null when the directory could not say. */
async function usernameState(u) {
  if (C.reservedUsername(u)) return "taken";
  const r = await ask("GET", "/" + u);
  if (r.status === 404) return "free";
  if (r.status === 200) return r.json?.key === C.b64(state.me.publicKey) ? "free" : "taken";
  return null;
}

// ---- pages ----

function go(view, peer = null) {
  state.view = view;
  state.peer = peer;
  render();
}

/** Redraws what a new message or a relay change touches, without disturbing what is being typed. */
function refresh() {
  if (state.view === "home") render();
  else if (state.view === "chat") fillChat();
}

function render() {
  app.replaceChildren();
  ({ welcome, home, fresh, chat })[state.view]();
}

function welcome() {
  const name = h("input", { maxlength: 24, autocomplete: "nickname", placeholder: t("Nama kamu", "Your name"), "aria-label": t("Nama kamu", "Your name") });
  const start = h("button", { class: "pill navyb wide" }, t("Mulai", "Start"));
  const begin = async () => {
    const n = C.cleanName(name.value);
    if (!n || C.utfLength(n) > 40) return toast(t("Isi namamu dulu", "Type your name first"));
    start.disabled = true;
    state.me = await C.newIdentity();
    state.name = n;
    await db.set("identity", state.me);
    await db.set("name", n);
    navigator.storage?.persist?.();
    connect();
    go("fresh");
  };
  start.onclick = begin;
  name.onkeydown = e => e.key === "Enter" && begin();
  const point = text => h("div", null, icon("check", 18), h("span", null, text));
  app.append(h("div", { class: "hero" },
    h("img", { src: "icon-192.png", alt: "" }),
    h("h1", null, t("Covatom di browser", "Covatom in your browser")),
    h("p", null, t("Kirim pesan pribadi ke teman lewat username, juga ke yang memakai aplikasi Covatom di HP.",
      "Send private messages to friends by username, including those on the Covatom phone app.")),
    h("div", { class: "field" }, name), start,
    h("div", { class: "points" },
      point(t("Terkunci ujung ke ujung: hanya kamu dan temanmu yang bisa membaca.", "End-to-end locked: only you and your friend can read it.")),
      point(t("Tanpa nomor HP, tanpa email, tanpa kata sandi.", "No phone number, no email, no password.")),
      point(t("Kunci dan chat disimpan di browser ini saja. Kalau data browser dihapus, akun ini ikut hilang.",
        "Your key and chats stay in this browser only. Clearing browser data removes this account.")))));
  name.focus();
}

function home() {
  const names = [...state.contacts.keys()].sort((a, b) => (thread(b).at(-1)?.at ?? state.contacts.get(b).added) - (thread(a).at(-1)?.at ?? state.contacts.get(a).added));
  const rows = names.map(n => {
    const last = thread(n).at(-1), c = state.contacts.get(n), u = unread(n);
    return h("button", { class: "row", onclick: () => go("chat", n) }, avatar(n, 46),
      h("div", { class: "words" }, h("div", { class: "t" }, n),
        h("div", { class: "s" }, last ? (last.mine ? t("Kamu: ", "You: ") : "") + last.text : c.username ? "@" + c.username : t("Belum ada pesan", "No messages yet"))),
      h("div", { class: "meta" }, last ? clock(last.at) : "", u ? h("span", { class: "badge" }, String(u)) : null));
  });
  const install = state.installer && h("div", { class: "install" }, icon("download"),
    h("span", null, t("Pasang Covatom di perangkat ini supaya terbuka seperti aplikasi.", "Install Covatom on this device so it opens like an app.")),
    h("button", { class: "pill navyb", onclick: async () => {
      const p = state.installer;
      state.installer = null;
      await p.prompt();
      render();
    } }, t("Pasang", "Install")));
  app.append(
    h("div", { class: "top" }, h("h1", null, "Chat"),
      h("button", { class: "me", "aria-label": t("Profil", "Profile"), onclick: profile }, avatar(state.name, 40))),
    h("div", { class: "status" }, h("span", { class: "dot" + (state.relays ? " on" : "") }),
      state.relays ? t(`Tersambung · ${state.relays} relay`, `Connected · ${state.relays} ${state.relays === 1 ? "relay" : "relays"}`)
        : navigator.onLine === false ? t("Tidak ada internet", "No internet") : t("Menyambung…", "Connecting…")),
    h("div", { class: "scroll" }, install,
      rows.length ? h("div", { class: "card" }, rows)
        : h("div", { class: "empty" }, h("b", null, t("Belum ada chat", "No chats yet")),
          t("Tambah teman lewat username-nya, lalu mulai kirim pesan.", "Add a friend by their username, then start messaging."))),
    h("button", { class: "fab", onclick: () => go("fresh") }, icon("plus"), t("Kontak baru", "New contact")));
}

/** "Kontak baru": find a friend by username; this browser's own username; a pasted contact link. */
function fresh() {
  const result = h("div");
  const who = h("input", { autocapitalize: "none", autocomplete: "off", spellcheck: "false", enterkeyhint: "search",
    placeholder: t("username teman", "friend's username"), "aria-label": t("Username teman", "Friend's username") });
  const note = (text, warn) => result.replaceChildren(h("div", { class: warn ? "warn" : "quiet" }, text));
  const search = async () => {
    const u = C.cleanUsername(who.value);
    if (!u) return note(t("Username 3–20 huruf kecil, angka, atau _.", "A username is 3–20 lowercase letters, digits or _."), true);
    if (u === state.username) return note(t("Itu username kamu sendiri.", "That's your own username."), true);
    note(t(`Mencari @${u}…`, `Looking for @${u}…`));
    const r = await ask("GET", "/" + u);
    const found = r.status === 200 ? C.foundUsername(u, r.json) : null;
    if (!found) {
      return note(r.status === 404 ? t(`@${u} tidak ditemukan. Cek lagi ejaannya.`, `@${u} not found. Check the spelling.`)
        : r.status === 0 ? t("Tidak ada internet. Coba lagi nanti.", "No internet. Try again later.")
        : t(`Gagal mencari (${r.status}). Coba lagi nanti.`, `Search failed (${r.status}). Try again later.`), true);
    }
    result.replaceChildren(
      h("div", { class: "hit" }, avatar(found.name, 52),
        h("div", { class: "words" }, h("div", { class: "t" }, found.name), h("div", { class: "sub" }, "@" + u)),
        h("button", { class: "pill blue", onclick: () => addContact(found, u) }, icon("msg", 18), "Chat")),
      h("div", { class: "safe" }, icon("lock", 18),
        h("span", null, t(`Hanya ${found.name} yang bisa membaca pesanmu. Cocokkan kode keamanan saat bertemu.`,
          `Only ${found.name} can read your messages. Match safety codes when you meet.`))));
  };
  who.onkeydown = e => e.key === "Enter" && search();
  const pill = h("div", { class: "search" + (state.username ? "" : " dim") }, h("span", { class: "at" }, "@"), who,
    h("button", { class: "go", "aria-label": t("Cari", "Find"), onclick: search }, (() => { const i = icon("search"); i.style.color = "#fff"; return i; })()));

  const way = (name, title, sub, run) => h("button", { class: "row", onclick: run }, h("div", { class: "tile" }, icon(name, 22)),
    h("div", { class: "words" }, h("div", { class: "t" }, title), h("div", { class: "s" }, sub)), h("span", { class: "chev" }, icon("chev")));
  const ways = h("div", { class: "card" },
    way("link", t("Tempel link kontak", "Paste contact link"), t("Link yang sudah kamu salin", "A link you copied"), pasteLink),
    way("copy", t("Salin link kontak saya", "Copy my contact link"), t("Untuk dikirim ke teman lewat chat lain", "To send a friend in another chat"),
      () => copy(C.contactLink(C.netName(state.name), state.me.publicKey), t("Link kontak disalin", "Contact link copied"))));

  app.append(
    h("div", { class: "top" },
      h("button", { class: "round", "aria-label": t("Kembali", "Back"), onclick: () => go("home") }, icon("back", 22)),
      h("h1", null, t("Kontak baru", "New contact"))),
    h("div", { class: "scroll" },
      state.username ? [pill, result, myCard()] : [pickCard(), h("div", { style: "height:16px" }), pill, result],
      h("div", { class: "cap" }, t("Cara lain", "Other ways")), ways,
      h("div", { class: "note" }, t("Pesan terkunci ujung ke ujung · tanpa nomor HP", "Messages are end-to-end locked · no phone number"))));
}

function myCard() {
  const words = t(`Tambahkan aku di Covatom: @${state.username}\nhttps://covatom.com/app/`, `Add me on Covatom: @${state.username}\nhttps://covatom.com/app/`);
  return h("div", { class: "navy" },
    h("div", { class: "k" }, t("Username kamu", "Your username")),
    h("div", { class: "u" }, "@" + state.username),
    h("div", { class: "d" }, t("Bagikan agar teman bisa menemukanmu", "Share it so friends can find you")),
    h("div", { class: "btns" },
      h("button", { class: "pill white", onclick: async () => {
        if (navigator.share) {
          try { await navigator.share({ text: words }); } catch { /* closed without sharing */ }
        } else {
          copy(words, t("Disalin, tinggal tempel ke temanmu", "Copied, ready to paste to your friend"));
        }
      } }, icon("share", 18), t("Bagikan", "Share")),
      h("button", { class: "pill glass", onclick: () => copy("@" + state.username, t("Username disalin", "Username copied")) }, icon("copy", 18), t("Salin", "Copy"))));
}

/** First time: pick a username, seeing at once whether it is free. */
function pickCard() {
  const hintText = t("3–20 huruf kecil, angka, atau _", "3–20 lowercase letters, digits or _");
  const input = h("input", { maxlength: 20, autocapitalize: "none", autocomplete: "off", spellcheck: "false", value: C.suggestUsername(state.name),
    "aria-label": "Username" });
  const mark = h("span", { class: "state", "aria-live": "polite" });
  const hint = h("div", { class: "d", style: "margin-top:8px" }, hintText);
  const use = h("button", { class: "pill white wide" });
  let timer = 0;
  const show = (want, s) => {
    mark.className = "state " + (s || "");
    mark.textContent = s === "free" ? t("✓ Tersedia", "✓ Available") : s === "taken" ? t("Sudah dipakai", "Taken") : s === "checking" ? t("Mengecek…", "Checking…") : "";
    use.textContent = want ? t(`Pakai @${want}`, `Use @${want}`) : t("Pakai username", "Use username");
    use.disabled = !want || s === "taken";
  };
  const check = () => {
    clearTimeout(timer);
    hint.textContent = hintText;
    const want = C.cleanUsername(input.value);
    show(want, want ? "checking" : "");
    if (want) timer = setTimeout(async () => {
      const s = await usernameState(want);
      if (C.cleanUsername(input.value) === want) show(want, s);
    }, 400);
  };
  input.oninput = check;
  use.onclick = async () => {
    const want = C.cleanUsername(input.value);
    if (!want) return;
    use.disabled = true;
    const why = await claim(want);
    if (why) {
      hint.textContent = why;
      use.disabled = false;
    } else {
      render();
    }
  };
  check();
  return h("div", { class: "navy", style: "margin-top:0" },
    h("div", { class: "k" }, t("Buat username", "Make a username")),
    h("div", { class: "u small" }, t("Supaya teman bisa menemukanmu", "So friends can find you")),
    h("div", { class: "in" }, h("span", { class: "at" }, "@"), input, mark), hint,
    h("div", { class: "btns" }, use));
}

async function pasteLink() {
  let text = "";
  try {
    text = await navigator.clipboard.readText();
  } catch {
    text = prompt(t("Tempel link kontak di sini:", "Paste the contact link here:")) || "";
  }
  // Only the link part: a shared message starts with a line of text.
  const found = text.split(/\s+/).map(C.parseContactLink).find(Boolean);
  if (!found) return toast(t("Tidak ada link kontak Covatom di situ", "No Covatom contact link there"));
  if (confirm(t(`Tambah kontak ${found.name}? Cocokkan kode keamanan saat bertemu untuk memastikan ini benar ${found.name}.`,
      `Add contact ${found.name}? Match safety codes when you meet to be sure this is really ${found.name}.`))) addContact(found);
}

let chatList = null;

function chat() {
  const c = state.contacts.get(state.peer);
  if (!c) return go("home");
  const box = h("textarea", { rows: 1, placeholder: t("Tulis pesan", "Write a message"), "aria-label": t("Tulis pesan", "Write a message"), enterkeyhint: "send" });
  const fire = async () => {
    const text = box.value;
    if (!text.trim()) return;
    box.value = "";
    box.style.height = "";
    if (globalThis.Notification?.permission === "default") Notification.requestPermission().catch(() => {});
    await send(c.name, text);
  };
  box.oninput = () => {
    box.style.height = "";
    box.style.height = Math.min(box.scrollHeight, 120) + "px";
  };
  box.onkeydown = e => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      fire();
    }
  };
  chatList = h("div", { class: "msgs", "aria-live": "polite" });
  app.append(
    h("div", { class: "chat-top" },
      h("button", { class: "round", "aria-label": t("Kembali", "Back"), onclick: () => go("home") }, icon("back", 22)),
      avatar(c.name, 40),
      h("div", { class: "words" }, h("div", { class: "t" }, c.name),
        h("div", { class: "sub" }, (c.username ? "@" + c.username + " · " : "") + (c.verified ? t("Terverifikasi", "Verified") : t("Terkunci ujung ke ujung", "End-to-end locked")))),
      h("button", { class: "round", "aria-label": t("Kode keamanan", "Safety code"), onclick: () => safety(c) }, icon(c.verified ? "shield" : "lock"))),
    chatList,
    h("div", { class: "compose" }, box, h("button", { class: "go", "aria-label": t("Kirim", "Send"), onclick: fire }, icon("send"))));
  fillChat();
  box.focus();
}

function fillChat() {
  const c = state.contacts.get(state.peer);
  if (!chatList || !c) return;
  const kids = [h("div", { class: "hint" }, c.wroteFirst
    ? t(`${c.name} menulis lebih dulu. Cocokkan kode keamanan saat bertemu untuk memastikan ini benar dia.`,
      `${c.name} wrote first. Match safety codes when you meet to be sure it's really them.`)
    : t(`Hanya kamu dan ${c.name} yang bisa membaca pesan di sini.`, `Only you and ${c.name} can read messages here.`))];
  let last = "";
  for (const m of thread(c.name)) {
    const d = day(m.at);
    if (d !== last) kids.push(h("div", { class: "day" }, last = d));
    kids.push(h("div", { class: "b " + (m.mine ? "mine" : "theirs") }, m.text,
      h("small", null, clock(m.at) + (m.mine ? (m.state === "queued" ? t(" · menunggu internet", " · waiting for internet") : " ✓") : ""))));
  }
  chatList.replaceChildren(...kids);
  chatList.scrollTop = chatList.scrollHeight;
  if (!document.hidden) markRead(c.name);
}

async function safety(c) {
  const groups = await C.safetyCode(state.me.publicKey, keyOf(c));
  const s = sheet(t("Kode keamanan", "Safety code"),
    h("p", null, t(`Bandingkan 60 angka ini dengan yang tampil di perangkat ${c.name}, saat bertemu atau lewat telepon. Kalau sama persis, tidak ada orang di tengah.`,
      `Compare these 60 digits with the ones on ${c.name}'s device, in person or on a call. If they match exactly, nobody is in the middle.`)),
    h("div", { class: "code" }, groups.map(g => h("span", null, g))),
    h("div", { class: "stack" },
      h("button", { class: "pill navyb wide", onclick: async () => {
        c.verified = !c.verified;
        await db.saveContact(c);
        s.remove();
        render();
      } }, c.verified ? t("Batalkan tanda terverifikasi", "Remove the verified mark") : t("Angkanya sama", "They match"))));
}

function profile() {
  const name = h("input", { maxlength: 24, value: state.name, "aria-label": t("Nama kamu", "Your name") });
  const s = sheet(t("Profil", "Profile"),
    h("div", { class: "field" }, name),
    h("p", null, state.username ? t(`Username: @${state.username}`, `Username: @${state.username}`) : t("Belum punya username.", "No username yet.")),
    h("div", { class: "stack" },
      h("button", { class: "pill navyb wide", onclick: async () => {
        const n = C.cleanName(name.value);
        if (!n) return toast(t("Nama tidak boleh kosong", "The name can't be empty"));
        state.name = n;
        await db.set("name", n);
        // The directory shows the new name to whoever looks this username up.
        if (state.username) claim(state.username);
        s.remove();
        render();
      } }, t("Simpan nama", "Save name")),
      h("button", { class: "pill soft wide", onclick: () => copy(C.contactLink(C.netName(state.name), state.me.publicKey), t("Link kontak disalin", "Contact link copied")) },
        icon("copy", 18), t("Salin link kontak saya", "Copy my contact link")),
      h("button", { class: "danger", onclick: async () => {
        if (!confirm(t("Hapus kunci, kontak dan semua chat dari browser ini? Ini tidak bisa dibatalkan, dan username-mu tidak bisa diambil lagi dari perangkat lain.",
            "Delete the key, contacts and all chats from this browser? This can't be undone, and your username can't be taken back from another device."))) return;
        pool?.stop();
        await db.wipe();
        location.reload();
      } }, t("Hapus akun dari browser ini", "Delete this account from this browser"))),
    h("p", null, t("Kunci pribadimu hanya ada di browser ini dan tidak bisa disalin keluar. Di browser atau perangkat lain kamu tampil sebagai orang baru.",
      "Your private key lives only in this browser and can't be copied out. On another browser or device you appear as someone new.")));
}

// ---- start ----

async function connect() {
  pool?.stop();
  pool = new Pool(C.RELAYS, {
    onEvent,
    onOpen: n => {
      state.relays = n;
      if (n) retry();
      refresh();
    },
  });
  pool.watch(await C.mailboxTag(await C.mailbox(state.me.publicKey)));
  pool.start();
}

addEventListener("online", () => pool?.wake());
addEventListener("beforeinstallprompt", e => {
  e.preventDefault();
  state.installer = e;
  refresh();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  pool?.wake();
  if (state.view === "chat") markRead(state.peer);
});
setInterval(retry, 30000);

(async () => {
  try {
    state.me = await db.get("identity") || null;
    state.name = await db.get("name") || "";
    state.username = await db.get("username") || null;
    for (const c of await db.contacts()) state.contacts.set(c.name, c);
    for (const m of (await db.messages()).sort((a, b) => a.at - b.at)) thread(m.peer).push(m);
  } catch {
    app.append(h("div", { class: "hero" }, h("h1", null, t("Browser ini tidak bisa menyimpan data", "This browser can't store data")),
      h("p", null, t("Covatom Web perlu penyimpanan browser. Coba di luar mode penyamaran.", "Covatom Web needs browser storage. Try outside private mode."))));
    return;
  }
  if (state.me && state.name) {
    state.view = "home";
    connect();
  }
  render();
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
})();
