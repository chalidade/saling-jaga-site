# Covatom Web

Private messages by username, in a browser, at https://covatom.com/app/. It talks to the phone
apps: the same seal, the same Nostr mailboxes, the same username directory.

- `core.js`: the protocol (mirrors `core/`: Dm.sealBle, LoraMsg NET, NetMail, Nostr, Secp256k1, Username, ContactLink).
- `store.js`: IndexedDB. The identity key is kept as handles that cannot be exported.
- `relay.js`: the relay pool. `app.js`, `app.css`: the page. `sw.js`: keeps the files so it opens offline once installed.

No build step and no dependencies. What it does not do: Bluetooth, Wi‑Fi Direct, groups, and
notifications while the page is closed (there is no push server).

Tests: `node --test web/test/pwa.test.js` checks the protocol against examples made by the Android
code, and `WebVectorsTest` opens what this code makes. `node web/test/pwa-e2e.mjs` runs two browsers
through the whole flow (needs Playwright). After changing a file, bump `VERSION` in `sw.js`.
