/** Button data, permissions and geometry. No canvas code here, so it can be tested on its own. */
export const ID = "scene-buttons";
export const LAYER = "sceneButtons";
export const QUERY = `${ID}.run`;
export const AUDIENCES = ["all", "users", "gm"];
export const RUN_AS = ["clicker", "gm", "everyone"];
export const KEYS = ["alt", "ctrl", "meta", "shift"];
export const MIN_SIZE = 10;

const num = (v, fallback, min = -Infinity, max = Infinity) => {
  const n = v === null || v === "" ? NaN : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const ids = v => Array.isArray(v) ? v.filter(i => typeof i === "string" && i) : [];
const pick = (v, options) => options.includes(v) ? v : options[0];

/** Fill in defaults and drop anything invalid. x and y are the button's centre. */
export function clean(raw = {}) {
  return {
    macro: String(raw.macro ?? ""),
    // UUID of a playlist or one of its sounds. A button with this set plays music instead of running a macro.
    sound: String(raw.sound ?? ""),
    label: String(raw.label ?? "").trim(),
    showLabel: raw.showLabel !== false,
    img: String(raw.img ?? ""),
    x: num(raw.x, 0),
    y: num(raw.y, 0),
    width: num(raw.width, 100, MIN_SIZE),
    height: num(raw.height, 100, MIN_SIZE),
    rotation: ((num(raw.rotation, 0) % 360) + 360) % 360,
    opacity: num(raw.opacity, 1, 0, 1),
    frame: raw.frame !== false,
    hidden: raw.hidden === true,
    needsSight: raw.needsSight === true,
    levels: ids(raw.levels),
    audience: pick(raw.audience, AUDIENCES),
    users: ids(raw.users),
    runAs: pick(raw.runAs, RUN_AS)
  };
}

export function getButton(scene, id) {
  const raw = scene?.getFlag(ID, "buttons")?.[id];
  return raw ? { id, ...clean(raw) } : null;
}

export function getButtons(scene) {
  return Object.keys(scene?.getFlag(ID, "buttons") ?? {}).map(id => getButton(scene, id)).filter(Boolean);
}

export async function createButton(scene, raw) {
  const id = foundry.utils.randomID();
  await scene.update({ [`flags.${ID}.buttons.${id}`]: clean(raw) });
  return id;
}

export function updateButton(scene, id, changes) {
  const { id: _id, ...current } = getButton(scene, id) ?? {};
  if (!_id) return null;
  return scene.update({ [`flags.${ID}.buttons.${id}`]: clean({ ...current, ...changes }) });
}

export const deleteButton = (scene, id) => scene.unsetFlag(ID, `buttons.${id}`);

export const canEdit = scene => !!scene?.canUserModify(game.user, "update");

/** An empty level list means every level. */
export const onLevel = (button, levelId) => !levelId || !button.levels.length || button.levels.includes(levelId);

/** May this user press this button? The GM's client checks this again before running anything for a player. */
export function canPress(user, button, target) {
  if (!target || button.hidden) return false;
  if (user.isGM) return true;
  if (button.audience === "gm") return false;
  if (button.audience === "users" && !button.users.includes(user.id)) return false;
  // Music is started by someone who controls the playlist, so the player needs no permission for it.
  return !!button.sound || button.runAs !== "clicker" || target.canUserExecute(user);
}

/** Convert a canvas point to the button's own unrotated space, with the centre at 0,0. */
export function toLocal(button, point) {
  const r = -button.rotation * Math.PI / 180;
  const dx = point.x - button.x, dy = point.y - button.y;
  return { x: dx * Math.cos(r) - dy * Math.sin(r), y: dx * Math.sin(r) + dy * Math.cos(r) };
}

export function contains(button, point) {
  const p = toLocal(button, point);
  return Math.abs(p.x) <= button.width / 2 && Math.abs(p.y) <= button.height / 2;
}

/** Is the point on the bottom-right resize handle? */
export function onHandle(button, point, radius) {
  const p = toLocal(button, point);
  return Math.hypot(p.x - button.width / 2, p.y - button.height / 2) <= radius;
}
