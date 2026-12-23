import { ID, LAYER, QUERY, canEdit, createButton, getButtons } from "./data.js";
import { forgetMacros, loadMacro, onQuery, press } from "./run.js";
import { live } from "./view.js";
import { SceneButtonsLayer, snap } from "./layer.js";

const redraw = foundry.utils.debounce(() => {
  if (!canvas.ready) return;
  live.draw();
  canvas[LAYER]?.redraw();
}, 50);

Hooks.once("init", () => {
  CONFIG.Canvas.layers[LAYER] = { layerClass: SceneButtonsLayer, group: "interface" };
  CONFIG.queries[QUERY] = onQuery;
  game.modules.get(ID).api = {
    list: (scene = canvas.scene) => getButtons(scene),
    create: (data, scene = canvas.scene) => createButton(scene, data),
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
  placeMacro(canvas.scene, data, event.shiftKey);
  return false;
});

async function placeMacro(scene, { uuid, x, y }, free) {
  const macro = await loadMacro(uuid);
  if (!macro) return ui.notifications.warn("SCENEBUTTONS.Warn.MissingMacro", { localize: true });
  const point = free ? { x, y } : snap({ x, y }, CONST.GRID_SNAPPING_MODES.CENTER);
  const size = canvas.grid.size;
  await createButton(scene, {
    macro: uuid, x: point.x, y: point.y, width: size, height: size,
    levels: scene.levels?.size > 1 && canvas.level ? [canvas.level.id] : []
  });
  ui.notifications.info(game.i18n.format("SCENEBUTTONS.Placed", { name: macro.name }));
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
for (const hook of ["createMacro", "updateMacro", "deleteMacro", "updateUser"]) {
  Hooks.on(hook, () => { forgetMacros(); redraw(); });
}
