import { ID, KEYS, QUERY, canPress, getButton } from "./data.js";

const targets = new Map();
const TYPES = { macro: ["Macro"], sound: ["Playlist", "PlaylistSound"] };

/** Look up a button's macro, playlist or sound. Null if it no longer exists. */
export async function loadTarget({ macro, sound }) {
  const uuid = sound || macro;
  if (!uuid) return null;
  if (!targets.has(uuid)) targets.set(uuid, await fromUuid(uuid).catch(() => null));
  const doc = targets.get(uuid);
  return TYPES[sound ? "sound" : "macro"].includes(doc?.documentName) ? doc : null;
}
export const forgetTargets = () => targets.clear();

/** Start a playlist or sound, or stop it if it is already playing. Foundry plays it for everyone. */
function toggleSound(doc) {
  if (doc.documentName === "Playlist") return doc.playing ? doc.stopAll() : doc.playAll();
  return doc.playing ? doc.parent.stopSound(doc) : doc.parent.playSound(doc);
}

function canControl(user, doc) {
  const playlist = doc.documentName === "Playlist" ? doc : doc.parent;
  return playlist.canUserModify(user, "update");
}

const warn = (key, data) => ui.notifications.warn(game.i18n.format(`SCENEBUTTONS.Warn.${key}`, data));

/** Run the macro on this client. */
async function runHere(scene, button, macro, user, press) {
  const event = {
    name: "sceneButtonClick",
    button, macro, scene, user,
    data: { origin: press.origin, keys: new Set(press.keys) }
  };
  // promptApproval opens the macro for a GM if it still needs approving, rather than failing silently.
  return macro.execute({ event }, { promptApproval: user.isSelf && user.isGM });
}

/** Press a button as the current user. */
export async function press(scene, id, { origin = null, keys = [] } = {}) {
  const button = getButton(scene, id);
  if (!button) return;
  const macro = await loadTarget(button);
  if (!macro) return void warn(button.sound ? "MissingSound" : "MissingMacro");
  if (!canPress(game.user, button, macro)) return void warn("NotAllowed");
  if (button.sound && canControl(game.user, macro)) return toggleSound(macro);

  const details = { origin, keys: [...keys] };
  const payload = { sceneId: scene.id, id, ...details };
  if (button.sound || (button.runAs === "gm" && !game.user.isGM)) {
    const gm = game.users.activeGM;
    if (!gm) return void warn("NoGM");
    try {
      const reply = await gm.query(QUERY, payload);
      if (!reply?.ok) warn(button.sound ? "SoundRefused" : "GMRefused");
    } catch (err) {
      console.error(`${ID} |`, err);
      warn("NoReply");
    }
    return;
  }
  if (button.runAs === "everyone") {
    for (const user of game.users) {
      if (user.active && !user.isSelf) {
        user.query(QUERY, payload).catch(err => console.warn(`${ID} | ${user.name} did not answer`, err));
      }
    }
    // A player may press a button whose macro they cannot run themselves. Others still get it.
    if (!macro.canExecute && !game.user.isGM) return;
  }
  await runHere(scene, button, macro, game.user, details);
}

/**
 * Another user pressed a button that should run here. `user` is supplied by Foundry, not by the
 * sender. The request only names a button: everything else is read from the scene.
 */
export async function onQuery(request, { user } = {}) {
  const scene = game.scenes.get(request?.sceneId);
  const button = getButton(scene, request?.id);
  if (!user || !button) return { ok: false };
  if (button.sound) {
    const doc = await loadTarget(button);
    if (!game.user.isGM || !canPress(user, button, doc) || !canControl(game.user, doc)) return { ok: false };
    await toggleSound(doc);
    return { ok: true };
  }
  if (button.runAs === "clicker" || (button.runAs === "gm" && !game.user.isGM)) return { ok: false };
  const macro = await loadTarget(button);
  if (!canPress(user, button, macro) || !macro.canExecute) return { ok: false };

  const { x, y } = request.origin ?? {};
  const origin = Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
  const keys = Array.isArray(request.keys) ? request.keys.filter(k => KEYS.includes(k)) : [];
  // Not awaited: a macro that opens a dialog would otherwise time the request out.
  Promise.resolve(runHere(scene, button, macro, user, { origin, keys })).catch(err => console.error(`${ID} |`, err));
  return { ok: true };
}
