import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

/**
 * **A reveal is remembered** (B1225).
 *
 * Every other author's spoiler-tagged review, comment and reply is behind a tap, whatever
 * the reader has watched or ranked (`shouldMask`). This module makes the tap count: once a
 * reader has asked to see one piece of writing, every surface that draws that same piece
 * opens with it — the copy already mounted beside it, the screen navigated to next, the
 * app after a restart on this device.
 *
 * "That same piece" is three things together, and dropping any one of them is a leak:
 *
 *   - **the reader** — the signed-in account. No reader, no memory: a tap opens that one
 *     mount, for those words, and nothing is read or written;
 *   - **the writing** — a review's own id (`user_media.id` for a title review,
 *     `watch_events.id` for one viewing's) or a comment's, kept apart by kind, so two
 *     viewings with identical words are two reveals;
 *   - **the words** — an edit is new writing, and is masked again.
 *
 * **Nothing readable is kept.** A reveal is stored as the SHA-256 of those three under a
 * random per-install salt, with the value `'1'`: no ids, no words, no reader, no time.
 * Whoever holds the storage learns how many reveals there are and nothing of whose or
 * which. The salt does not make it a secret from somebody holding the device itself.
 *
 * Every failure is the safe direction. Storage or hashing that cannot be had — a missing
 * module, a refused read, a digest that is not one — leaves a reveal in memory for this
 * session and remembers nothing past it. A stored answer can only ever *open* something:
 * a slow "not revealed" landing after the tap cannot close it, and an answer from before
 * a reset is dropped.
 */

export type SpoilerIdentity = {
  /** The signed-in reader. Absent or empty is nobody known, and nothing is remembered. */
  viewerId?: string | null;
  kind: 'review' | 'comment';
  /** `user_media.id` or `watch_events.id` for a review; the comment's own id for a comment. */
  id?: string | null;
};

/** Where reveals are kept. The app's is expo-sqlite's kv-store, hashed with expo-crypto. */
export type SpoilerRevealStorage = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  /** Hex SHA-256 of a string. */
  sha256: (input: string) => Promise<string>;
  /** A random v4 UUID, once per install, for the salt. */
  randomUUID: () => string;
};

type Opened = { storage: SpoilerRevealStorage; salt: string };

const PREFIX = 'bingd.spoiler-reveal.v1:';
const SALT_KEY = `${PREFIX}salt`;
const REVEALED = '1';
const DIGEST = /^[0-9a-f]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** This session's reveals, by `spoilerRevealKey`. Only ever grows, until a reset. */
const revealed = new Set<string>();
/** Keys whose stored answer has already been asked for this session. */
const asked = new Set<string>();
const listeners = new Set<() => void>();
let storageForTests: SpoilerRevealStorage | null | undefined;
let opened: Promise<Opened | null> | null = null;
/** Bumped by a reset, so an answer that set out before it is not believed after it. */
let generation = 0;

/**
 * The one string a reveal is about: reader, kind, id and words, joined so that no field
 * can run into the next. Null without a reader or an id, which is "remember nothing".
 */
export function spoilerRevealKey(
  identity: SpoilerIdentity | null | undefined,
  text: string,
): string | null {
  if (!identity?.viewerId || !identity.id) return null;
  return JSON.stringify(['v1', identity.viewerId, identity.kind, identity.id, text]);
}

/** What one mount's own tap opened: everything it knows, so a reused row starts masked. */
const mountScope = (identity: SpoilerIdentity | null | undefined, text: string) =>
  JSON.stringify([identity?.viewerId ?? null, identity?.kind ?? null, identity?.id ?? null, text]);

async function appStorage(): Promise<SpoilerRevealStorage> {
  // Loaded on first use, not at import: a device or a test environment without the
  // native modules costs the memory, never the screen.
  const [kv, Crypto] = await Promise.all([import('expo-sqlite/kv-store'), import('expo-crypto')]);
  const Storage = kv.default;
  return {
    getItem: (key) => Storage.getItem(key),
    setItem: (key, value) => Storage.setItem(key, value),
    sha256: (input) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, input),
    randomUUID: () => Crypto.randomUUID(),
  };
}

/** The storage and its salt, once per session; null means memory only, for the session. */
function open(): Promise<Opened | null> {
  if (!opened) {
    opened = (async () => {
      const storage = storageForTests === undefined ? await appStorage() : storageForTests;
      if (!storage) return null;
      let salt = await storage.getItem(SALT_KEY);
      if (typeof salt !== 'string' || !UUID.test(salt)) {
        salt = storage.randomUUID();
        if (typeof salt !== 'string' || !UUID.test(salt)) return null;
        await storage.setItem(SALT_KEY, salt);
      }
      return { storage, salt };
    })().catch(() => null);
  }
  return opened;
}

async function storedKey({ storage, salt }: Opened, key: string): Promise<string> {
  const digest = String(await storage.sha256(`${salt}\u0000${key}`)).toLowerCase();
  if (!DIGEST.test(digest)) throw new Error('Not a SHA-256 digest');
  return `${PREFIX}${digest}`;
}

function mark(key: string) {
  if (revealed.has(key)) return;
  revealed.add(key);
  for (const listener of [...listeners]) listener();
}

/** Asks the device once per session whether this reader opened these words before. */
function recall(key: string) {
  if (revealed.has(key) || asked.has(key)) return;
  asked.add(key);
  const at = generation;
  void (async () => {
    const store = await open();
    if (!store || at !== generation) return;
    const answer = await store.storage.getItem(await storedKey(store, key));
    // Only ever opens: "not revealed" is the state already shown.
    if (answer === REVEALED && at === generation) mark(key);
  })().catch(() => undefined);
}

/** Opens everywhere now, then keeps it on the device if the device will have it. */
function remember(key: string) {
  mark(key);
  const at = generation;
  void (async () => {
    const store = await open();
    if (!store || at !== generation) return;
    const stored = await storedKey(store, key);
    if (at !== generation) return;
    await store.storage.setItem(stored, REVEALED);
  })().catch(() => undefined);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Whether a masked note has been opened, and the tap that opens it.
 *
 * Open when this mount's own tap opened these exact words for this identity, or when this
 * reader opened them anywhere — on another surface, before a restart. Not masked, it asks
 * nothing and opens nothing, so the author's own writing never touches the device.
 */
export function useSpoilerReveal(
  identity: SpoilerIdentity | null | undefined,
  text: string,
  masked: boolean,
): { revealed: boolean; reveal: () => void } {
  const key = masked ? spoilerRevealKey(identity, text) : null;
  const scope = masked ? mountScope(identity, text) : null;
  const [openedHere, setOpenedHere] = useState<string | null>(null);
  const remembered = useSyncExternalStore(subscribe, () => key !== null && revealed.has(key));

  useEffect(() => {
    if (key !== null) recall(key);
  }, [key]);

  const reveal = useCallback(() => {
    if (scope === null) return;
    setOpenedHere(scope);
    if (key !== null) remember(key);
  }, [scope, key]);

  return { revealed: scope !== null && (remembered || openedHere === scope), reveal };
}

/**
 * For tests: a cold start. This session's memory and opened storage are dropped, and any
 * answer still in flight is ignored; what the device stored stays, as a restart keeps it.
 * Call it between renders, not under a mounted note you expect to close.
 */
export function forgetSpoilerReveals() {
  generation += 1;
  revealed.clear();
  asked.clear();
  opened = null;
}

/**
 * For tests: the device's storage. `null` is a device with none; `undefined` is the app's
 * own, expo-sqlite and expo-crypto.
 */
export function setSpoilerRevealStorageForTests(storage: SpoilerRevealStorage | null | undefined) {
  storageForTests = storage;
  generation += 1;
  asked.clear();
  opened = null;
}
