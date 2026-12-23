import { ID, LAYER, QUERY, canEdit, createButton, getButtons } from "./data.js";
import { forgetTargets, loadTarget, onQuery, press } from "./run.js";
import { getDefaults, registerSettings } from "./settings.js";
import { live } from "./view.js";
import { SceneButtonsLayer, snap } from "./layer.js";

const redraw = foundry.utils.debounce(() => {
  if (!canvas.ready) return;
  live.draw();
  canvas[LAYER]?.redraw();
}, 50);

Hooks.once("init", () => {
  registerSettings();
  CONFIG.Canvas.layers[LAYER] = { layerClass: SceneButtonsLayer, group: "interface" };
  CONFIG.queries[QUERY] = onQuery;
  game.modules.get(ID).api = {
    list: (scene = canvas.scene) => getButtons(scene),
    create: (data, scene = canvas.scene) => createButton(scene, { ...getDefaults(scene), ...data }),
    press: (id, scene = canvas.scene) => press(scene, id)
  };
});

Hooks.on("getSceneControlButtons", controls => {
  controls[LAYER] ??= SceneButtonsLayer.prepareSceneControls();
});

/** Drop a macro on the map to make a button. */
Hooks.on("dropCanvasData", (_canvas, data, event) => {
  if (data.type !== "Macro" || !data.uuid || !canEdit(canvas.scene)) return;
  // Dragging a macro off the hotbar normally clears its slot. Leave that alone unless arranging buttons.
  const fromHotbar = data.slot !== undefined && data.slot !== null;
  if (fromHotbar && !canvas[LAYER].active) return;
  place(canvas.scene, { macro: data.uuid }, data, event.shiftKey);
  return false;
});

/**
 * Drop music on the map. A playlist becomes a play button. For a single sound, ask: a play button,
 * or the ambient sound that Foundry would have made.
 */
Hooks.on("dropCanvasData", (_canvas, data, event) => {
  if (!["Playlist", "PlaylistSound"].includes(data.type) || !data.uuid || !canEdit(canvas.scene)) return;
  dropSound(canvas.scene, data, event, event.shiftKey);
  return false;
});

async function dropSound(scene, data, event, free) {
  if (data.type === "PlaylistSound") {
    const choice = await foundry.applications.api.DialogV2.wait({
      window: { title: "SCENEBUTTONS.Drop.title", icon: "fa-solid fa-music" },
      content: `<p>${game.i18n.localize("SCENEBUTTONS.Drop.content")}</p>`,
      buttons: [
        { action: "button", label: "SCENEBUTTONS.Drop.button", icon: "fa-solid fa-circle-play", default: true },
        { action: "ambient", label: "SCENEBUTTONS.Drop.ambient", icon: "fa-solid fa-volume-high" }
      ],
      rejectClose: false
    });
    if (scene !== canvas.scene) return;
    if (choice === "ambient") return canvas.sounds._onDropData(event, data);
    if (choice !== "button") return;
  }
  const doc = await loadTarget({ sound: data.uuid });
  if (doc?.inCompendium) return ui.notifications.warn("SCENEBUTTONS.Warn.CompendiumSound", { localize: true });
  // Soundboard playlists only play one sound at a time, on request.
  if (doc?.documentName === "Playlist" && doc.mode === CONST.PLAYLIST_MODES.DISABLED) {
    return ui.notifications.warn("SCENEBUTTONS.Warn.Soundboard", { localize: true });
  }
  return place(scene, { sound: data.uuid }, data, free);
}

/** Make a button from `source`, which is either { macro: uuid } or { sound: uuid }. */
async function place(scene, source, { x, y }, free) {
  const target = await loadTarget(source);
  if (!target) {
    return ui.notifications.warn(`SCENEBUTTONS.Warn.${source.sound ? "MissingSound" : "MissingMacro"}`, { localize: true });
  }
  const point = free ? { x, y } : snap({ x, y }, CONST.GRID_SNAPPING_MODES.CENTER);
  await createButton(scene, { ...getDefaults(scene), ...source, x: point.x, y: point.y });
  ui.notifications.info(game.i18n.format("SCENEBUTTONS.Placed", { name: target.name }));
}

Hooks.on("canvasReady", redraw);
Hooks.on("canvasTearDown", () => live.tearDown());
Hooks.on("updateScene", (scene, changed) => {
  if (scene === canvas.scene && foundry.utils.hasProperty(changed, `flags.${ID}`)) redraw();
});
Hooks.on("activateCanvasLayer", () => live.refresh());
let viewedLevel = null;
Hooks.on("sightRefresh", () => {
  live.refresh();
  const level = canvas.level?.id ?? null;
  if (level === viewedLevel) return;
  viewedLevel = level;
  redraw();
});
const rebuildOn = [
  "createMacro", "updateMacro", "deleteMacro", "updateUser",
  "createPlaylist", "deletePlaylist", "createPlaylistSound", "deletePlaylistSound"
];
for (const hook of rebuildOn) Hooks.on(hook, () => { forgetTargets(); redraw(); });
for (const hook of ["updatePlaylist", "updatePlaylistSound"]) {
  Hooks.on(hook, () => { live.refreshSounds(); canvas[LAYER]?.refreshSounds(); });
}
