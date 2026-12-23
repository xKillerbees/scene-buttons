import {
  LAYER, MIN_SIZE, canEdit, contains, createButton, deleteButton, getButton, getButtons, onHandle, onLevel, toLocal, updateButton
} from "./data.js";
import { loadTarget } from "./run.js";
import { ButtonView } from "./view.js";
import { ButtonConfig } from "./config.js";

/** Snap a centre point to the grid: by default to cell centres, corners and edge midpoints. */
export function snap(point, mode) {
  if (canvas.grid.isGridless) return { x: Math.round(point.x), y: Math.round(point.y) };
  const M = CONST.GRID_SNAPPING_MODES;
  return canvas.grid.getSnappedPoint(point, { mode: mode ?? (M.CENTER | M.VERTEX | M.EDGE_MIDPOINT), resolution: 1 });
}

/** The GM's layer for arranging buttons. It does its own hit testing, so nothing on it runs a macro. */
export class SceneButtonsLayer extends foundry.canvas.layers.InteractionLayer {
  views = new Map();
  selectedId = null;
  #content = null;
  #drag = null;
  #copied = null;
  #run = 0;

  static get layerOptions() {
    return foundry.utils.mergeObject(super.layerOptions, { name: LAYER, zIndex: 900 });
  }

  static prepareSceneControls() {
    return {
      name: LAYER,
      title: "SCENEBUTTONS.Title",
      icon: "fa-solid fa-circle-play",
      order: 95,
      visible: game.user.isGM,
      activeTool: "arrange",
      onChange: (_event, active) => { if (active) canvas[LAYER].activate(); },
      tools: {
        // Not called "select": Foundry reserves that name for its own drag-a-box selection.
        arrange: { name: "arrange", order: 1, title: "SCENEBUTTONS.Arrange", icon: "fa-solid fa-hand-pointer" }
      }
    };
  }

  async _draw(options) {
    await super._draw(options);
    this.#content = this.addChild(new PIXI.Container());
    this.#content.eventMode = "none";
  }

  async _tearDown(options) {
    this.#run++;
    this.#drag = this.#content = this.selectedId = null;
    this.views.clear();
    return super._tearDown(options);
  }

  _activate() { this.redraw(); }

  _deactivate() {
    this.#drag = null;
    this.selectedId = null;
    this.redraw();
  }

  /** Rebuild from the scene. Draws nothing unless this layer is active. */
  async redraw() {
    const run = ++this.#run;
    if (!this.#content || this.#content.destroyed) return;
    const views = [];
    if (this.active && canEdit(canvas.scene)) {
      for (const button of getButtons(canvas.scene)) {
        if (!onLevel(button, canvas.level?.id)) continue;
        const view = new ButtonView(button, await loadTarget(button), { editing: true });
        await view.load();
        views.push(view);
        if (run !== this.#run) return views.forEach(v => v.destroy({ children: true }));
      }
    }
    // Swap in one go so buttons do not flicker.
    this.#content.removeChildren().forEach(c => c.destroy({ children: true }));
    this.views = new Map(views.map(v => [v.button.id, this.#content.addChild(v)]));
    this.#drag = null;
    this.select(this.views.has(this.selectedId) ? this.selectedId : null);
  }

  /** Show whether music buttons are playing. */
  refreshSounds() {
    for (const view of this.views.values()) if (view.button.sound) view.layout();
  }

  select(id) {
    this.selectedId = id;
    for (const [key, view] of this.views) view.setState({ selected: key === id });
  }

  /** The topmost button under a point. */
  #at(point) {
    return [...this.views.values()].reverse().find(v => contains(v.button, point)) ?? null;
  }

  /** Is the point on the selected button's resize handle? Half of the handle lies outside the button. */
  #grabbing(point) {
    const chosen = this.views.get(this.selectedId);
    return !!chosen && onHandle(chosen.button, point, 14 * (canvas.dimensions.uiScale ?? 1));
  }

  _onClickLeft(event) {
    const point = event.getLocalPosition(this);
    if (!this.#grabbing(point)) this.select(this.#at(point)?.button.id ?? null);
  }

  _onClickLeft2(event) {
    const view = this.#at(event.getLocalPosition(this));
    if (view) ButtonConfig.open(canvas.scene, view.button.id);
  }

  _onClickRight(event) {
    const view = this.#at(event.getLocalPosition(this));
    if (view) updateButton(canvas.scene, view.button.id, { hidden: !view.button.hidden });
  }

  _canDragLeftStart() { return canEdit(canvas.scene); }

  _onDragLeftStart(event) {
    const origin = event.interactionData?.origin ?? event.getLocalPosition(this);
    const resize = this.#grabbing(origin);
    const view = resize ? this.views.get(this.selectedId) : this.#at(origin);
    this.#drag = null;
    if (!view) return;
    this.select(view.button.id);
    this.#drag = { view, resize, origin: { x: origin.x, y: origin.y }, start: { ...view.button } };
  }

  _onDragLeftMove(event) {
    if (this.#drag) this.#drag.view.layout(this.#dragChanges(event));
  }

  _onDragLeftDrop(event) {
    const drag = this.#drag;
    if (!drag) return;
    const changes = this.#dragChanges(event);
    this.#drag = null;
    updateButton(canvas.scene, drag.start.id, changes);
  }

  _onDragLeftCancel() {
    if (!this.#drag) return;
    const { view, start } = this.#drag;
    this.#drag = null;
    if (!view.destroyed) view.layout(start);
  }

  #dragChanges(event) {
    const { resize, origin, start } = this.#drag;
    const point = event.getLocalPosition(this);
    if (resize) {
      // The centre stays put, so each side moves by the same amount.
      const p = toLocal(start, point);
      const step = event.shiftKey ? 1 : canvas.grid.size / 4;
      const size = v => Math.max(MIN_SIZE, step, Math.round(Math.abs(v) * 2 / step) * step);
      return { width: size(p.x), height: size(p.y) };
    }
    const moved = { x: start.x + point.x - origin.x, y: start.y + point.y - origin.y };
    const { x, y } = event.shiftKey ? moved : snap(moved);
    return { x, y };
  }

  _onDeleteKey() {
    const id = this.selectedId;
    if (!id) return false;
    confirmDelete(canvas.scene, id);
    return true;
  }

  _onDismissKey() {
    if (!this.selectedId) return false;
    this.select(null);
    return true;
  }

  _onCopyKey() {
    this.#copied = getButton(canvas.scene, this.selectedId);
    return !!this.#copied;
  }

  _onPasteKey() {
    if (!this.#copied || !canEdit(canvas.scene)) return false;
    // Level ids differ between scenes, so only keep ones that exist here.
    const levels = this.#copied.levels.filter(id => canvas.scene.levels?.has(id));
    createButton(canvas.scene, { ...this.#copied, levels, ...snap(canvas.mousePosition) });
    return true;
  }
}

export async function confirmDelete(scene, id) {
  const yes = await foundry.applications.api.DialogV2.confirm({
    window: { title: "SCENEBUTTONS.Delete" },
    content: `<p>${game.i18n.localize(`SCENEBUTTONS.${getButton(scene, id)?.sound ? "DeleteSoundConfirm" : "DeleteConfirm"}`)}</p>`,
    rejectClose: false
  });
  if (yes) await deleteButton(scene, id);
  return !!yes;
}
