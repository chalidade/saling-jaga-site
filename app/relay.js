// Several Nostr relays used as one (NostrRelay.NostrPool in the apps): every event goes to all of
// them, one subscription is held on all, and each reconnects by itself with a growing pause.
import { nostrReceived, nostrRequest, nostrPublish, BACKLOG_SECONDS } from "./core.js";

export class Pool {
  constructor(urls, { onEvent, onOpen }) {
    this.urls = urls;
    this.onEvent = onEvent;
    this.onOpen = onOpen;
    this.sockets = new Map();
    this.waiting = new Map();
    this.since = Math.floor(Date.now() / 1000) - BACKLOG_SECONDS;
    this.tag = null;
    this.stopped = false;
  }

  get open() {
    let n = 0;
    for (const s of this.sockets.values()) if (s.readyState === 1) n++;
    return n;
  }

  start() {
    for (const url of this.urls) this.connect(url, 2000);
  }

  stop() {
    this.stopped = true;
    for (const s of this.sockets.values()) s.close();
  }

  /** The mailbox tag to hold a subscription for. */
  watch(tag) {
    this.tag = tag;
    for (const s of this.sockets.values()) if (s.readyState === 1) s.send(nostrRequest("covatom", [tag], this.since));
  }

  /** Reconnect now, for when the browser says it is online again. */
  wake() {
    for (const url of this.urls) {
      const s = this.sockets.get(url);
      if (!s || s.readyState > 1) this.connect(url, 2000);
    }
  }

  connect(url, pause) {
    if (this.stopped) return;
    let s;
    try { s = new WebSocket(url); } catch { return; }
    this.sockets.set(url, s);
    s.onopen = () => {
      pause = 2000;
      if (this.tag) s.send(nostrRequest("covatom", [this.tag], this.since));
      this.onOpen(this.open);
    };
    s.onmessage = m => {
      if (typeof m.data !== "string" || m.data.length > 65536) return;
      const e = nostrReceived(m.data);
      if (e) return this.onEvent(e);
      let l;
      try { l = JSON.parse(m.data); } catch { return; }
      if (Array.isArray(l) && l[0] === "OK" && l[2] === true) this.waiting.get(l[1])?.(true);
    };
    s.onclose = () => {
      if (this.sockets.get(url) !== s) return;
      this.onOpen(this.open);
      if (!this.stopped) setTimeout(() => this.sockets.get(url) === s && this.connect(url, Math.min(pause * 2, 60000)), pause);
    };
    s.onerror = () => s.close();
  }

  /** Hands an event to every open relay. True once one of them says it kept it. */
  publish(event) {
    const id = JSON.parse(event).id;
    let sent = 0;
    for (const s of this.sockets.values()) {
      if (s.readyState !== 1) continue;
      s.send(nostrPublish(event));
      sent++;
    }
    if (!sent) return Promise.resolve(false);
    return new Promise(resolve => {
      const done = ok => {
        clearTimeout(timer);
        this.waiting.delete(id);
        resolve(ok);
      };
      const timer = setTimeout(() => done(false), 8000);
      this.waiting.set(id, done);
    });
  }
}
