// Sign-in, pins and photos. Everything lives under /travelMap in the shared
// Firebase project, so the other apps in it are left alone.
import {
  initializeApp, getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut as leave,
  getDatabase, ref, child, get, set, update, onValue,
} from './vendor/firebase.js';
import config from './firebase-config.js';

const app = initializeApp(config);
const auth = getAuth(app);
const root = ref(getDatabase(app), 'travelMap');

// Database keys can't contain dots, so a.b@gmail.com is stored as a,b@gmail,com
export const emailKey = (email) => email.toLowerCase().replaceAll('.', ',');

const list = (value) => Object.values(value ?? {}); // the database drops empty lists
const fromDb = (id, p) => ({
  id, name: p.name, lon: p.lon, lat: p.lat, without: p.without ?? '', with: p.with ?? '', notes: p.notes ?? '',
  times: list(p.times).map((time) => ({ label: time.label ?? '', months: list(time.months) })),
  images: list(p.images),
});
const toDb = (p) => ({
  name: p.name.trim(), lon: p.lon, lat: p.lat, without: p.without || null, with: p.with || null, notes: p.notes.trim() || null,
  times: p.times.map((time) => ({ label: time.label.trim() || null, months: time.months })),
  images: p.images,
});

let pins = [];
let online = false;

// Calls back with { status: 'out' | 'denied' | 'error' | 'ready', email, canEdit, pins }.
export function watch(tell) {
  let stop = () => {};
  let turn = 0;
  onValue(ref(getDatabase(app), '.info/connected'), (s) => { online = s.val() === true; });
  onAuthStateChanged(auth, async (user) => {
    const mine = ++turn;
    stop();
    stop = () => {};
    pins = [];
    if (!user) { forgetPhotos(); return tell({ status: 'out' }); }
    const email = user.email ?? '';
    const refuse = (err) => { if (mine === turn) tell({ status: /permission.denied/i.test(`${err?.code} ${err?.message}`) ? 'denied' : 'error', email }); };
    try {
      const access = (await get(child(root, `access/${emailKey(email)}`))).val();
      if (mine !== turn) return;
      if (access !== 'edit' && access !== 'view') return tell({ status: 'denied', email });
      stop = onValue(child(root, 'pins'), (snap) => {
        pins = Object.entries(snap.val() ?? {}).map(([id, p]) => fromDb(id, p));
        tell({ status: 'ready', email, canEdit: access === 'edit', pins });
      }, refuse);
    } catch (err) { refuse(err); }
  });
}

export async function signIn() {
  const google = new GoogleAuthProvider();
  google.setCustomParameters({ prompt: 'select_account' });
  try { await signInWithPopup(auth, google); } catch (err) {
    if (err.code === 'auth/popup-closed-by-user' || err.code === 'auth/cancelled-popup-request') return;
    if (err.code === 'auth/popup-blocked') throw new Error('Your browser blocked the sign-in window. Allow pop-ups for this site, then try again.');
    if (err.code === 'auth/unauthorized-domain') throw new Error("This web address isn't on Firebase's list of authorized domains yet.");
    if (err.code === 'auth/operation-not-allowed') throw new Error("Google sign-in isn't turned on in Firebase yet.");
    throw new Error("Couldn't sign in. Check your connection and try again.");
  }
}
export const signOut = () => leave(auth);

/* ---- photos: kept apart from pins, and only fetched when shown ---- */

const photos = new Map(); // id → Promise<{ data, url }>
const unsaved = new Set();

async function toPhoto(data) {
  return { data, url: URL.createObjectURL(await (await fetch(data)).blob()) };
}
function forgetPhotos() {
  for (const p of photos.values()) p.then((photo) => photo && URL.revokeObjectURL(photo.url), () => {});
  photos.clear();
  unsaved.clear();
}

// Holds a new photo until its pin is saved. `data` is a JPEG data URL.
export function addPhoto(data) {
  const id = crypto.randomUUID();
  photos.set(id, toPhoto(data));
  unsaved.add(id);
  return id;
}
export function photo(id) {
  if (!photos.has(id)) {
    const loading = get(child(root, `photos/${id}`)).then((s) => (s.exists() ? toPhoto(s.val()) : null));
    loading.catch(() => photos.delete(id)); // try again next time
    photos.set(id, loading);
  }
  return photos.get(id);
}

/* ---- saving ---- */

async function write(work) {
  if (!online) throw new Error("You're offline. Reconnect, then save again.");
  try { return await work(); } catch (err) {
    throw new Error(/permission.denied/i.test(`${err.code} ${err.message}`) ? "You can't change this map." : "Couldn't save. Check your connection and try again.");
  }
}

export const savePin = (pin) => write(async () => {
  const before = pins.find((p) => p.id === pin.id)?.images ?? [];
  for (const id of pin.images) {
    if (!unsaved.has(id)) continue;
    await set(child(root, `photos/${id}`), (await photos.get(id)).data);
    unsaved.delete(id);
  }
  const changes = { [`pins/${pin.id}`]: toDb(pin) };
  for (const id of before) if (!pin.images.includes(id)) changes[`photos/${id}`] = null;
  await update(root, changes);
});

// Deletes a pin and its photos. Returns a function that puts them back.
export const deletePin = (pin) => write(async () => {
  await Promise.all(pin.images.map(photo)); // keep copies for Undo
  const changes = { [`pins/${pin.id}`]: null };
  for (const id of pin.images) changes[`photos/${id}`] = null;
  await update(root, changes);
  return async () => {
    for (const id of pin.images) if (await photos.get(id)) unsaved.add(id);
    await savePin(pin);
  };
});

// Everything, photos included, as one JSON file.
export async function backup() {
  const copy = await Promise.all(pins.flatMap((p) => p.images).map(async (id) => [id, (await photo(id))?.data]));
  return new Blob([JSON.stringify({ savedAt: new Date().toISOString(), pins, photos: Object.fromEntries(copy) }, null, 2)], { type: 'application/json' });
}
