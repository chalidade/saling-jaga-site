// Covatom Web: the same private messages as the phone apps, in a browser.
//
// This file is the protocol and nothing else (no page, no storage), so Node can test it against
// what the Android code produces (web/test/pwa.test.js). It mirrors core/: Dm.sealBle, LoraMsg NET,
// NetMail, Nostr, Secp256k1, Username and ContactLink. Read those for the reasons; keep this in step.
//
//   identity key: P-256. Messages are sealed with AES-256-GCM under a key from ECDH of the two
//   identity keys. A sealed message travels as a Nostr event (kind 1059) signed by a throwaway
//   secp256k1 key, tagged with a hash of the recipient's key. Relays see neither names nor text.

const te = new TextEncoder();
const subtle = globalThis.crypto.subtle;

export const DOMAIN = "covatom.com";
export const LINK_HOST = "saling-jaga.com";
export const USERNAME_API = "https://covatom-username.chalidade.workers.dev/api/username";
export const RELAYS = ["wss://relay.damus.io", "wss://nos.lol", "wss://relay.primal.net", "wss://offchain.pub"];
export const KIND = 1059;
export const BACKLOG_SECONDS = 7 * 24 * 3600;
/** Bytes of UTF-8 text one message carries (Dm.BLE_TEXT). */
export const TEXT_BYTES = 110;
/** Bytes of UTF-8 text one sealed-sender message carries (Dm.NET2_TEXT). */
export const TEXT2_BYTES = 99;
const PLAIN2 = 8 + 1 + 40 + 1 + TEXT2_BYTES, SEALED2 = 33 + PLAIN2 + 16, NET2 = 10, CAN_NET2 = 2;
const PLAIN = 120, NONCE = 12, NET = 8, NET_NAME_BYTES = 40, MAILBOX_BYTES = 16;
const P256 = { name: "ECDH", namedCurve: "P-256" };

// ---- bytes ----

export const utf8 = s => te.encode(s);
export const hex = b => Array.from(b, x => x.toString(16).padStart(2, "0")).join("");
export function unhex(s) {
  if (typeof s !== "string" || s.length % 2 || !/^[0-9a-fA-F]*$/.test(s)) return null;
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.substr(i * 2, 2), 16);
  return out;
}
export function b64(b) {
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
}
export function unb64(s) {
  if (typeof s !== "string" || s.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(s)) return null;
  try { return Uint8Array.from(atob(s), c => c.charCodeAt(0)); } catch { return null; }
}
export function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
export const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
export const sha256 = async b => new Uint8Array(await subtle.digest("SHA-256", b));
const toBig = b => BigInt("0x" + (hex(b) || "0"));
const big32 = v => unhex(v.toString(16).padStart(64, "0"));

function modpow(b, e, m) {
  let r = 1n;
  b %= m;
  for (; e > 0n; e >>= 1n) {
    if (e & 1n) r = r * b % m;
    b = b * b % m;
  }
  return r;
}
const mod = (a, m) => ((a % m) + m) % m;
function inverse(a, m) {
  let [r0, r1, s0, s1] = [mod(a, m), m, 1n, 0n];
  while (r1) {
    const q = r0 / r1;
    [r0, r1, s0, s1] = [r1, r0 - q * r1, s1, s0 - q * s1];
  }
  return mod(s0, m);
}

// ---- P-256 public keys: X.509 (91 bytes) as the apps keep them, 33 bytes on the wire ----

const X509_P256 = unhex("3059301306072a8648ce3d020106082a8648ce3d030107034200");
const P256_P = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffffn;
const P256_B = 0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604bn;

export function compress(x509) {
  if (x509.length !== X509_P256.length + 65 || x509[X509_P256.length] !== 4
      || !same(x509.subarray(0, X509_P256.length), X509_P256)) throw new Error("key");
  return concat([x509[x509.length - 1] & 1 ? 3 : 2], x509.subarray(X509_P256.length + 1, X509_P256.length + 33));
}

/** Throws for anything that is not a point on the curve. */
export function decompress(c) {
  if (c.length !== 33 || (c[0] !== 2 && c[0] !== 3)) throw new Error("key");
  const x = toBig(c.subarray(1));
  if (x >= P256_P) throw new Error("key");
  const rhs = mod(x * x * x - 3n * x + P256_B, P256_P);
  let y = modpow(rhs, (P256_P + 1n) >> 2n, P256_P);
  if (y * y % P256_P !== rhs) throw new Error("not on the curve");
  if ((y & 1n) !== (c[0] === 3 ? 1n : 0n)) y = P256_P - y;
  return concat(X509_P256, [4], big32(x), big32(y));
}

/** Full SHA-256 of a public key, in hex: what is remembered as pinned for a name. */
export const fingerprint = async x509 => hex(await sha256(x509));

// ---- identity ----

/**
 * This browser's identity: one P-256 key, held as two handles that cannot be exported again (one
 * to agree on message keys, one to sign a username claim). IndexedDB stores the handles as they are.
 */
export async function newIdentity() {
  const pair = await subtle.generateKey(P256, true, ["deriveBits"]);
  const pkcs8 = new Uint8Array(await subtle.exportKey("pkcs8", pair.privateKey));
  const spki = new Uint8Array(await subtle.exportKey("spki", pair.publicKey));
  try {
    return await importIdentity(pkcs8, spki);
  } finally {
    pkcs8.fill(0);
  }
}

export async function importIdentity(pkcs8, spki) {
  compress(spki); // throws unless it is the form the apps use
  return {
    dh: await subtle.importKey("pkcs8", pkcs8, P256, false, ["deriveBits"]),
    sign: await subtle.importKey("pkcs8", pkcs8, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]),
    publicKey: new Uint8Array(spki),
  };
}

// ---- the seal (Dm.sealBle / openBle) ----

const LABEL_BLE = utf8("saling-jaga dm bluetooth v1");

async function hmac(key, data) {
  const k = await subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await subtle.sign("HMAC", k, data));
}

async function sealKey(identity, theirX509) {
  const peer = await subtle.importKey("spki", theirX509, P256, false, []);
  const dh = new Uint8Array(await subtle.deriveBits({ name: "ECDH", public: peer }, identity.dh, 256));
  const key = await hmac(await hmac(LABEL_BLE, dh), concat(LABEL_BLE, [1]));
  dh.fill(0);
  return subtle.importKey("raw", key, "AES-GCM", false, ["encrypt", "decrypt"]);
}

/** The longest start of text that fits one message, cut between characters. */
export function fitText(text, max = TEXT_BYTES) {
  const chars = Array.from(text);
  while (utf8(chars.join("")).length > max) chars.pop();
  return chars.join("");
}

/** A long text as several messages, cut at a space where there is one, never inside a character. */
export function splitText(text, max = TEXT_BYTES) {
  const out = [];
  let rest = text;
  while (rest.length) {
    let head = fitText(rest, max);
    if (!head.length) break;
    const space = head.lastIndexOf(" ");
    if (head.length < rest.length && space > 0) head = head.slice(0, space + 1);
    out.push(head.trimEnd());
    rest = rest.slice(head.length).trimStart();
  }
  return out.filter(part => part.length);
}

export async function seal(identity, theirX509, from, to, text, sentAt) {
  const t = utf8(fitText(text));
  const plain = new Uint8Array(PLAIN);
  new DataView(plain.buffer).setBigUint64(0, BigInt(sentAt));
  plain[8] = t.length >> 8;
  plain[9] = t.length & 255;
  plain.set(t, 10);
  // In the sealed padding, where older apps never look: this app also opens sealed-sender mail.
  if (t.length < TEXT_BYTES) plain[PLAIN - 1] = CAN_NET2;
  const nonce = globalThis.crypto.getRandomValues(new Uint8Array(NONCE));
  const sealed = await subtle.encrypt({ name: "AES-GCM", iv: nonce, additionalData: utf8(from + "\n" + to), tagLength: 128 },
      await sealKey(identity, theirX509), plain);
  return concat(nonce, new Uint8Array(sealed));
}

/** Throws unless from sealed it for to with this key. */
export async function open(identity, theirX509, from, to, payload) {
  if (!payload || payload.length !== NONCE + PLAIN + 16) throw new Error("size");
  const plain = new Uint8Array(await subtle.decrypt(
      { name: "AES-GCM", iv: payload.subarray(0, NONCE), additionalData: utf8(from + "\n" + to), tagLength: 128 },
      await sealKey(identity, theirX509), payload.subarray(NONCE)));
  const n = (plain[8] << 8) | plain[9];
  if (n > TEXT_BYTES) throw new Error("length");
  return {
    text: new TextDecoder("utf-8").decode(plain.subarray(10, 10 + n)),
    sentAt: Number(new DataView(plain.buffer).getBigUint64(0)),
    net2: n < TEXT_BYTES && plain[PLAIN - 1] === CAN_NET2,
  };
}

// ---- sealed-sender mail (Dm.sealNet2 / openNet2): a relay learns nothing about who wrote it ----

const LABEL_NET2 = utf8("covatom net v2");

async function agree(dhKey, theirX509) {
  const peer = await subtle.importKey("spki", theirX509, P256, false, []);
  return new Uint8Array(await subtle.deriveBits({ name: "ECDH", public: peer }, dhKey, 256));
}

/** XOR with 33 bytes of HMAC stream: hides a compressed key, and the same call shows it again. */
async function mask(prk, key33) {
  const a = await hmac(prk, concat(utf8("mask"), [1])), b = await hmac(prk, concat(utf8("mask"), [2]));
  return key33.map((x, i) => x ^ (i < 32 ? a[i] : b[0]));
}

async function net2Key(prk, identities, senderCompressed) {
  const key = await hmac(prk, concat(utf8("key"), identities, senderCompressed));
  identities.fill(0);
  return subtle.importKey("raw", key, "AES-GCM", false, ["encrypt", "decrypt"]);
}

/**
 * Seals text so that only the owner of theirX509 learns who wrote it. A key pair made for this
 * message alone hides the sender's key and, with the secret of the two identity keys, makes the
 * key that seals name, time and text. Returns the one-time key (compressed) and the sealed rest.
 */
export async function seal2(identity, theirX509, box, from, text, sentAt) {
  const name = utf8(from), t = utf8(fitText(text, TEXT2_BYTES));
  if (name.length > 40) throw new Error("name");
  const plain = new Uint8Array(PLAIN2);
  new DataView(plain.buffer).setBigUint64(0, BigInt(sentAt));
  plain[8] = name.length;
  plain.set(name, 9);
  plain[49] = t.length;
  plain.set(t, 50);
  const once = await subtle.generateKey(P256, false, ["deriveBits"]);
  const onceKey = compress(new Uint8Array(await subtle.exportKey("spki", once.publicKey)));
  const mine = compress(identity.publicKey);
  const prk = await hmac(LABEL_NET2, concat(await agree(once.privateKey, theirX509), onceKey, box));
  const hidden = await mask(prk, mine);
  const key = await net2Key(prk, await agree(identity.dh, theirX509), mine);
  const sealed = await subtle.encrypt({ name: "AES-GCM", iv: new Uint8Array(NONCE), additionalData: concat(box, onceKey, hidden),
    tagLength: 128 }, key, plain);
  return { onceKey, sealed: concat(hidden, new Uint8Array(sealed)) };
}

/** Throws unless it was sealed for this identity. The key it returns is proven by the seal. */
export async function open2(identity, box, onceKey, sealed) {
  if (!sealed || sealed.length !== SEALED2) throw new Error("size");
  const prk = await hmac(LABEL_NET2, concat(await agree(identity.dh, decompress(onceKey)), onceKey, box));
  const hidden = sealed.subarray(0, 33);
  const theirs = await mask(prk, hidden);
  const publicKey = decompress(theirs);
  const key = await net2Key(prk, await agree(identity.dh, publicKey), theirs);
  const plain = new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(NONCE),
    additionalData: concat(box, onceKey, hidden), tagLength: 128 }, key, sealed.subarray(33)));
  const n = plain[8], m = plain[49];
  if (n === 0 || n > 40 || m > TEXT2_BYTES) throw new Error("length");
  const text = b => new TextDecoder("utf-8").decode(b);
  return { from: text(plain.subarray(9, 9 + n)), publicKey, text: text(plain.subarray(50, 50 + m)),
    sentAt: Number(new DataView(plain.buffer).getBigUint64(0)) };
}

// ---- NET messages (LoraMsg) ----

/** What Java's writeUTF takes for s: modified UTF-8, where each UTF-16 unit stands alone. */
export function utfLength(s) {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    n += c >= 1 && c <= 0x7f ? 1 : c <= 0x7ff ? 2 : 3;
  }
  return n;
}

function writeUtf(s) {
  const out = [0, 0];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 1 && c <= 0x7f) out.push(c);
    else if (c <= 0x7ff) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  out[0] = (out.length - 2) >> 8;
  out[1] = (out.length - 2) & 255;
  return Uint8Array.from(out);
}

/** The string and how many bytes it took, or null if damaged. */
function readUtf(b, at) {
  if (at + 2 > b.length) return null;
  const end = at + 2 + ((b[at] << 8) | b[at + 1]);
  if (end > b.length) return null;
  let s = "";
  for (let i = at + 2; i < end;) {
    const c = b[i];
    if (c < 0x80) { s += String.fromCharCode(c); i += 1; }
    else if ((c & 0xe0) === 0xc0 && i + 1 < end) { s += String.fromCharCode(((c & 31) << 6) | (b[i + 1] & 63)); i += 2; }
    else if ((c & 0xf0) === 0xe0 && i + 2 < end) {
      s += String.fromCharCode(((c & 15) << 12) | ((b[i + 1] & 63) << 6) | (b[i + 2] & 63));
      i += 3;
    } else return null;
  }
  return { text: s, end };
}

/** Cuts to at most this many bytes as writeUTF writes them, without splitting a character (LoraMsg.fit). */
export function fit(s, maxBytes) {
  if (utfLength(s) <= maxBytes) return s;
  let end = s.length;
  while (end > 0 && utfLength(s.substring(0, end)) > maxBytes - 3) {
    end--;
    const c = end > 0 ? s.charCodeAt(end) : 0;
    if (c >= 0xdc00 && c <= 0xdfff) end--;
  }
  return s.substring(0, end) + "…";
}

/** The name a message carries, cut to fit; the seal covers this form. */
export const netName = name => fit(name, NET_NAME_BYTES);

const msgId = async (kind, body) => (await sha256(concat([kind], body))).subarray(0, 4);

export async function encodeNet(sender, mailbox, compressedKey, sealed) {
  if (utfLength(sender) > NET_NAME_BYTES || mailbox.length !== MAILBOX_BYTES || compressedKey.length !== 33) throw new Error("net");
  const body = concat(writeUtf(sender), mailbox, compressedKey, [sealed.length >> 8, sealed.length & 255], sealed);
  return concat([0x53, 0x4a, 1, NET], await msgId(NET, body), body);
}

export async function encodeNet2(mailbox, onceKey, sealed) {
  const body = concat(mailbox, onceKey, sealed);
  return concat([0x53, 0x4a, 1, NET2], await msgId(NET2, body), body);
}

/** Null for anything that is not a NET or NET2 message or is damaged. A NET2 message names no sender. */
export async function decodeNet(b) {
  if (!b || b.length < 10 || b[0] !== 0x53 || b[1] !== 0x4a || b[2] !== 1 || (b[3] !== NET && b[3] !== NET2)) return null;
  const body = b.subarray(8);
  const id = await msgId(b[3], body);
  if (!same(id, b.subarray(4, 8))) return null;
  if (b[3] === NET2) {
    if (body.length <= MAILBOX_BYTES + 33) return null;
    return { id: hex(id), sealedSender: true, sender: "", mailbox: body.slice(0, MAILBOX_BYTES),
      publicKey: body.slice(MAILBOX_BYTES, MAILBOX_BYTES + 33), sealed: body.slice(MAILBOX_BYTES + 33) };
  }
  const name = readUtf(body, 0);
  if (!name || !name.text.trim()) return null;
  let at = name.end;
  if (at + MAILBOX_BYTES + 33 + 2 > body.length) return null;
  const mailbox = body.slice(at, at += MAILBOX_BYTES);
  const publicKey = body.slice(at, at += 33);
  const n = (body[at] << 8) | body[at + 1];
  at += 2;
  if (n === 0 || at + n > body.length) return null;
  return { id: hex(id), sender: name.text, mailbox, publicKey, sealed: body.slice(at, at + n) };
}

// ---- mailboxes (NetMail) ----

export const mailbox = async x509 => (await sha256(concat(utf8("covatom mailbox v1"), x509))).subarray(0, MAILBOX_BYTES);
export const mailboxTag = async box => hex(await sha256(concat(utf8("covatom nostr tag v1"), box)));

/** A message for someone far, sealed and wrapped, ready to be the content of a Nostr event. */
export async function sendNet(identity, myName, toX509, text, now, sealedSender = false) {
  const from = netName(myName);
  const box = await mailbox(toX509);
  if (sealedSender) {
    const s = await seal2(identity, toX509, box, from, text, now);
    return { mailbox: box, message: await encodeNet2(box, s.onceKey, s.sealed) };
  }
  const sealed = await seal(identity, toX509, from, hex(box), text, now);
  return { mailbox: box, message: await encodeNet(from, box, compress(identity.publicKey), sealed) };
}

/**
 * Opens a NET message that arrived in this browser's mailbox. pinnedFor(name) gives the key
 * already kept for a name, or null. Returns null for anything not for us, not sealed by the key it
 * shows, or shown under a name that is pinned to another key.
 */
export const MAX_AGE_MS = 8 * 24 * 60 * 60 * 1000;

export async function openNet(identity, bytes, pinnedFor, now = Date.now()) {
  const m = await decodeNet(bytes);
  if (!m) return null;
  const mine = await mailbox(identity.publicKey);
  if (!same(m.mailbox, mine)) return null;
  let t, key, from = m.sender;
  try {
    if (m.sealedSender) {
      t = await open2(identity, mine, m.publicKey, m.sealed);
      key = t.publicKey;
      from = t.from;
    } else {
      key = decompress(m.publicKey);
    }
  } catch {
    return null;
  }
  const pinned = await pinnedFor(from);
  if (pinned && !same(pinned, key)) return null;
  try {
    if (!m.sealedSender) t = await open(identity, key, from, hex(mine), m.sealed);
  } catch {
    return null;
  }
  // Older than the week relays are asked for: not late mail, an old message someone posted again.
  if (now - t.sentAt > MAX_AGE_MS) return null;
  // sealedSender: their app opens sealed-sender mail, so answers to them can go that way.
  return { id: m.id, from, publicKey: key, text: t.text, sentAt: t.sentAt, known: !!pinned,
    sealedSender: !!m.sealedSender || !!t.net2 };
}

// ---- BIP-340 Schnorr on secp256k1, for the throwaway key that signs each event ----

const SP = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn;
const SN = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const SG = [0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n,
  0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n];

function sAdd(a, b) {
  if (!a) return b;
  if (!b) return a;
  let l;
  if (a[0] === b[0]) {
    if (a[1] !== b[1] || a[1] === 0n) return null;
    l = 3n * a[0] * a[0] * inverse(2n * a[1], SP) % SP;
  } else {
    l = mod((b[1] - a[1]) * inverse(b[0] - a[0], SP), SP);
  }
  const x = mod(l * l - a[0] - b[0], SP);
  return [x, mod(l * (a[0] - x) - a[1], SP)];
}

function sMul(point, k) {
  let r = null;
  for (let i = k.toString(2).length - 1; i >= 0; i--) {
    r = sAdd(r, r);
    if ((k >> BigInt(i)) & 1n) r = sAdd(r, point);
  }
  return r;
}

async function tagged(tag, ...parts) {
  const t = await sha256(utf8(tag));
  return sha256(concat(t, t, ...parts));
}

function scalar(secret) {
  const d = toBig(secret);
  if (secret.length !== 32 || d === 0n || d >= SN) throw new Error("secret");
  return d;
}

export function newSecret() {
  for (;;) {
    const k = globalThis.crypto.getRandomValues(new Uint8Array(32));
    const d = toBig(k);
    if (d > 0n && d < SN) return k;
  }
}

export const schnorrPublic = secret => big32(sMul(SG, scalar(secret))[0]);

export async function schnorrSign(msg, secret, aux = globalThis.crypto.getRandomValues(new Uint8Array(32))) {
  if (msg.length !== 32 || aux.length !== 32) throw new Error("size");
  const d0 = scalar(secret);
  const pub = sMul(SG, d0);
  const d = pub[1] & 1n ? SN - d0 : d0;
  const mask = await tagged("BIP0340/aux", aux);
  const t = big32(d).map((x, i) => x ^ mask[i]);
  const px = big32(pub[0]);
  const k0 = toBig(await tagged("BIP0340/nonce", t, px, msg)) % SN;
  if (k0 === 0n) throw new Error("nonce");
  const r = sMul(SG, k0);
  const k = r[1] & 1n ? SN - k0 : k0;
  const rx = big32(r[0]);
  const e = toBig(await tagged("BIP0340/challenge", rx, px, msg)) % SN;
  return concat(rx, big32((k + e * d) % SN));
}

export async function schnorrVerify(msg, publicKey, sig) {
  if (msg.length !== 32 || publicKey.length !== 32 || sig.length !== 64) return false;
  const x = toBig(publicKey);
  if (x >= SP) return false;
  const c = mod(x * x * x + 7n, SP);
  let y = modpow(c, (SP + 1n) >> 2n, SP);
  if (y * y % SP !== c) return false;
  if (y & 1n) y = SP - y;
  const r = toBig(sig.subarray(0, 32)), s = toBig(sig.subarray(32));
  if (r >= SP || s >= SN) return false;
  const e = toBig(await tagged("BIP0340/challenge", sig.subarray(0, 32), publicKey, msg)) % SN;
  const neg = sMul([x, y], e);
  const point = sAdd(sMul(SG, s), neg && [neg[0], mod(-neg[1], SP)]);
  return !!point && !(point[1] & 1n) && point[0] === r;
}

// ---- Nostr events ----

/** A signed event for this mailbox tag, as JSON text, with the content in base64. */
export async function nostrEvent(tag, content, createdAt, secret = newSecret(), aux) {
  const pubkey = hex(schnorrPublic(secret));
  const body = b64(content);
  const tags = '[["p","' + tag + '"]]';
  const id = await sha256(utf8('[0,"' + pubkey + '",' + createdAt + "," + KIND + "," + tags + ',"' + body + '"]'));
  const sig = hex(await schnorrSign(id, secret, aux));
  return '{"id":"' + hex(id) + '","pubkey":"' + pubkey + '","created_at":' + createdAt + ',"kind":' + KIND
      + ',"tags":' + tags + ',"content":"' + body + '","sig":"' + sig + '"}';
}

export const nostrPublish = event => '["EVENT",' + event + "]";
export const nostrRequest = (subscription, tags, since) =>
  JSON.stringify(["REQ", subscription, { kinds: [KIND], "#p": tags, since }]);

/** The event in a relay's ["EVENT", subscription, event], or null for anything else. */
export function nostrReceived(message) {
  let l;
  try { l = JSON.parse(message); } catch { return null; }
  if (!Array.isArray(l) || l.length < 3 || l[0] !== "EVENT" || !l[2] || typeof l[2] !== "object") return null;
  const e = l[2];
  if (typeof e.id !== "string" || typeof e.content !== "string" || e.kind !== KIND || !Array.isArray(e.tags)) return null;
  const p = e.tags.find(t => Array.isArray(t) && t.length >= 2 && t[0] === "p" && typeof t[1] === "string");
  const content = unb64(e.content);
  if (!p || !content) return null;
  return { id: e.id, tag: p[1], content, createdAt: Number(e.created_at) || 0 };
}

// ---- usernames ----

/** "  @Rina_B " -> "rina_b"; null if it can't be a username (3 to 20 of a-z, 0-9, _). */
export function cleanUsername(s) {
  let t = String(s ?? "").trim();
  if (t.startsWith("@")) t = t.slice(1);
  t = t.toLowerCase();
  return /^[a-z0-9_]{3,20}$/.test(t) ? t : null;
}

const RESERVED = new Set(["admin", "administrator", "covatom", "saling_jaga", "salingjaga", "support", "help", "official",
  "security", "root", "system", "moderator", "staff", "team", "info", "api", "www", "sos"]);
export const reservedUsername = u => RESERVED.has(u);

/** A suggestion from the display name: "Pak RT 05" -> "pak_rt_05". May still be taken. */
export function suggestUsername(display) {
  let b = "";
  for (const c of display.toLowerCase()) {
    if (/[a-z0-9]/.test(c)) b += c;
    else if (b.length && !b.endsWith("_")) b += "_";
    if (b.length >= 20) break;
  }
  b = b.replace(/_+$/, "");
  while (b.length < 3) b += "0";
  return b;
}

/** ECDSA r||s as WebCrypto gives it, to the DER the directory and the apps use. */
export function rawToDer(raw) {
  const int = b => {
    let i = 0;
    while (i < b.length - 1 && b[i] === 0) i++;
    const v = b.subarray(i);
    return concat([2, v.length + (v[0] & 0x80 ? 1 : 0)], v[0] & 0x80 ? [0] : [], v);
  };
  const body = concat(int(raw.subarray(0, 32)), int(raw.subarray(32)));
  return concat([0x30, body.length], body);
}

/** The body that claims (or keeps) a username for this browser's key: POST it to USERNAME_API. */
export async function claimUsername(identity, username, display, now) {
  const key = b64(identity.publicKey);
  const msg = ["covatom username v1", username, display, key, now].join("\n");
  const raw = new Uint8Array(await subtle.sign({ name: "ECDSA", hash: "SHA-256" }, identity.sign, utf8(msg)));
  return JSON.stringify({ username, display, key, ts: now, sig: b64(rawToDer(raw)) });
}

/** As the apps clean a name: no control characters, 1 to 40 characters. */
export function cleanName(s) {
  if (typeof s !== "string" || s.includes("�")) return null;
  const t = s.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  return t.length === 0 || t.length > 40 ? null : t;
}

/** What a lookup of this username returned, as a contact {name, publicKey}; null for anything else. */
export function foundUsername(username, m) {
  if (!m || typeof m !== "object" || m.username !== username || typeof m.display !== "string" || typeof m.key !== "string") return null;
  const name = cleanName(m.display), key = unb64(m.key);
  if (!name || !key) return null;
  try {
    return { name: netName(name), publicKey: decompress(compress(key)) };
  } catch {
    return null;
  }
}

// ---- contact links and safety codes ----

const enc = s => encodeURIComponent(s).replace(/[!'()*]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase());

export const contactLink = (name, x509) => "https://" + LINK_HOST + "/k#v=1&n=" + enc(name) + "&k=" + hex(compress(x509));

/** Null for anything that is not a well-formed contact link. */
export function parseContactLink(text) {
  const t = String(text ?? "").trim();
  if (t.length > 300) return null;
  const lower = t.toLowerCase();
  const start = ["https://" + LINK_HOST + "/k#", "https://" + DOMAIN + "/k#", LINK_HOST + "/k#"].find(p => lower.startsWith(p));
  if (!start) return null;
  const f = new Map();
  for (const part of t.slice(start.length).split("&")) {
    const eq = part.indexOf("=");
    if (eq <= 0 || f.has(part.slice(0, eq))) return null;
    f.set(part.slice(0, eq), part.slice(eq + 1));
  }
  const k = f.get("k");
  if (f.get("v") !== "1" || !f.has("n") || !k || k.length !== 66 || !unhex(k)) return null;
  let name;
  try { name = cleanName(decodeURIComponent(f.get("n"))); } catch { return null; }
  if (!name) return null;
  try {
    return { name, publicKey: decompress(unhex(k)) };
  } catch {
    return null;
  }
}

/** 60 digits from both public keys, the same on both sides whatever the order (Dm.safetyCode). */
export async function safetyCode(a, b) {
  let first = a, second = b;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) {
      if (a[i] > b[i]) [first, second] = [b, a];
      break;
    }
  }
  const len = x => [x.length >> 8, x.length & 255];
  const h = new Uint8Array(await subtle.digest("SHA-512",
      concat(utf8("saling-jaga safety code v1"), len(first), first, len(second), second)));
  const groups = [];
  for (let g = 0; g < 12; g++) {
    let v = 0n;
    for (let i = 0; i < 5; i++) v = (v << 8n) | BigInt(h[g * 5 + i]);
    groups.push(String(v % 100000n).padStart(5, "0"));
  }
  return groups;
}
