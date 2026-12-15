// Stands in for Firebase when the server runs with --fake, so the app can be
// tried without signing in. Data lasts until the tab closes. Sign in as someone
// else by setting localStorage.fakeUser; only me@example.com gets in.
const read = () => JSON.parse(sessionStorage.fakeDb || '{}');
const clean = (v) => { // like the real database: no nulls, no empty objects or lists
  if (v === null || typeof v !== 'object') return v;
  const entries = Object.entries(v).map(([k, x]) => [k, clean(x)]).filter(([, x]) => x !== null && x !== undefined);
  if (!entries.length) return null;
  return Array.isArray(v) ? entries.map(([, x]) => x) : Object.fromEntries(entries);
};
const at = (path) => path.split('/').reduce((v, k) => v?.[k], read()) ?? null;
const listeners = new Set();
const snap = (v) => ({ val: () => v, exists: () => v !== null });
let user = JSON.parse(sessionStorage.fakeSignedIn || 'null');
let tell = () => {};

const denied = () => (user?.email === 'me@example.com' ? null : Object.assign(new Error('Permission denied'), { code: 'PERMISSION_DENIED' }));

const put = (changes) => {
  if (denied()) throw denied();
  const db = read();
  for (const [path, value] of changes) {
    const keys = path.split('/');
    const last = keys.pop();
    keys.reduce((v, k) => (v[k] ??= {}), db)[last] = value;
  }
  sessionStorage.fakeDb = JSON.stringify(clean(db) ?? {});
  listeners.forEach((l) => l());
};

export const initializeApp = () => ({});
export const getAuth = () => ({});
export class GoogleAuthProvider { setCustomParameters() {} }
export const onAuthStateChanged = (_, fn) => { tell = fn; setTimeout(() => fn(user), 50); };
export const signInWithPopup = async () => { user = { email: localStorage.fakeUser || 'me@example.com' }; sessionStorage.fakeSignedIn = JSON.stringify(user); tell(user); };
export const signOut = async () => { user = null; delete sessionStorage.fakeSignedIn; tell(null); };
export const getDatabase = () => ({});
export const ref = (_, path) => path;
export const child = (parent, path) => `${parent}/${path}`;
export const get = async (path) => snap(at(path));
export const set = async (path, value) => put([[path, value]]);
export const update = async (path, changes) => put(Object.entries(changes).map(([k, v]) => [`${path}/${k}`, v]));
export const onValue = (path, fn, refuse) => {
  if (refuse && denied()) { setTimeout(() => refuse(denied()), 0); return () => {}; }
  const run = () => fn(snap(path === '.info/connected' ? true : at(path)));
  listeners.add(run);
  setTimeout(run, 0);
  return () => listeners.delete(run);
};
