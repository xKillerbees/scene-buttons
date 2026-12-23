import { KEYS, canPress, getButtons, onLevel } from "./data.js";
import { loadTarget, press } from "./run.js";

const HIGHLIGHT = 0xff9829;
const PLAYING = 0x4ade80;
const FALLBACK = "icons/svg/dice-target.svg";
const scale = () => canvas.dimensions?.uiScale ?? 1;

/** One drawn button, used both on the token layer and while arranging. */
export class ButtonView extends PIXI.Container {
  constructor(button, target, { editing = false } = {}) {
    super();
    this.button = button;
    this.target = target;
    this.editing = editing;
    this.selected = false;
    this.hovered = false;
    this.art = this.addChild(new PIXI.Container());
    this.bg = this.art.addChild(new PIXI.Graphics());
    this.icon = this.art.addChild(new PIXI.Sprite());
    this.icon.anchor.set(0.5);
    this.badge = this.art.addChild(new PIXI.Graphics());
    this.border = this.addChild(new PIXI.Graphics());
    this.caption = null;
  }

  async load() {
    const src = this.button.img || (this.button.sound ? CONFIG.controlIcons.sound : this.target?.img) || FALLBACK;
    const texture = await foundry.canvas.loadTexture(src, { fallback: FALLBACK });
    if (this.destroyed) return this;
    if (texture) this.icon.texture = texture;
    this.layout();
    return this;
  }

  /** Redraw, optionally with new data (used while dragging). */
  layout(changes = {}) {
    const b = Object.assign(this.button, changes);
    const { width: w, height: h } = b;
    this.position.set(b.x, b.y);
    this.angle = b.rotation;
    this.hitArea = new PIXI.Rectangle(-w / 2, -h / 2, w, h);

    this.bg.clear();
    if (b.frame) {
      this.bg.lineStyle(2 * scale(), 0x000000, 0.8).beginFill(0x000000, 0.5)
        .drawRoundedRect(-w / 2, -h / 2, w, h, Math.min(w, h) * 0.12).endFill();
    }
    const inset = b.frame ? 0.8 : 1;
    this.icon.width = w * inset;
    this.icon.height = h * inset;
    this.#drawBadge(w, h);
    // While arranging, keep faint and hidden buttons findable.
    this.art.alpha = this.editing ? Math.max(b.opacity, 0.25) * (b.hidden ? 0.5 : 1) : b.opacity;

    this.border.clear();
    const lit = this.hovered || this.selected;
    if (lit || this.editing) {
      const color = !this.target ? 0xff3333 : lit ? HIGHLIGHT : b.hidden ? 0x888888 : 0xffffff;
      this.border.lineStyle((lit ? 4 : 2) * scale(), color, 1).drawRect(-w / 2, -h / 2, w, h);
      if (this.selected) {
        this.border.beginFill(HIGHLIGHT, 1).drawCircle(w / 2, h / 2, 7 * scale()).endFill();
      }
    }
    this.#drawCaption(b, lit);
  }

  /** Music buttons show a play triangle, or a stop square and a green outline while playing. */
  #drawBadge(w, h) {
    this.badge.clear();
    if (!this.button.sound) return;
    const r = Math.min(w, h) * 0.14;
    const x = w / 2 - r * 1.3, y = -h / 2 + r * 1.3;
    const playing = !!this.target?.playing;
    if (playing) this.badge.lineStyle(4 * scale(), PLAYING, 1).drawRect(-w / 2, -h / 2, w, h);
    this.badge.lineStyle(0).beginFill(0x000000, 0.8).drawCircle(x, y, r).endFill();
    this.badge.beginFill(playing ? PLAYING : 0xffffff, 1);
    if (playing) this.badge.drawRect(x - r * 0.4, y - r * 0.4, r * 0.8, r * 0.8);
    else this.badge.drawPolygon([x - r * 0.35, y - r * 0.55, x + r * 0.6, y, x - r * 0.35, y + r * 0.55]);
    this.badge.endFill();
  }

  #drawCaption(b, lit) {
    const text = b.label || this.target?.name
      || (this.editing ? game.i18n.localize(`SCENEBUTTONS.${b.sound ? "MissingSound" : "MissingMacro"}`) : "");
    const show = lit && !!text && (this.editing || b.showLabel);
    if (show && !this.caption) {
      const style = CONFIG.canvasTextStyle.clone();
      style.fontSize = 24 * scale();
      this.caption = this.addChild(new foundry.canvas.containers.PreciseText(text, style));
      this.caption.anchor.set(0.5, 0);
    }
    if (!this.caption) return;
    this.caption.visible = show;
    if (!show) return;
    // Keep the caption upright and below the button whatever its rotation.
    const r = b.rotation * Math.PI / 180;
    const drop = (Math.abs(b.width * Math.sin(r)) + Math.abs(b.height * Math.cos(r))) / 2 + 6 * scale();
    this.caption.angle = -b.rotation;
    this.caption.position.set(drop * Math.sin(r), drop * Math.cos(r));
  }

  setState(state) {
    Object.assign(this, state);
    this.layout();
  }
}

/** Live buttons, shown with the token controls in the same way as door icons. */
class LiveButtons {
  container = null;
  #run = 0;

  /** Rebuild from the viewed scene. */
  async draw() {
    const run = ++this.#run;
    this.clear();
    if (!canvas.ready || !canvas.scene) return;
    const scene = canvas.scene;
    const container = this.container = canvas.controls.addChildAt(new PIXI.Container(), 0);
    container.eventMode = "passive";
    this.refresh();
    for (const button of getButtons(scene)) {
      const target = await loadTarget(button);
      if (run !== this.#run) return;
      if (!canPress(game.user, button, target)) continue;
      const view = container.addChild(new ButtonView(button, target));
      view.eventMode = "static";
      view.cursor = "pointer";
      view.visible = false;
      view.on("pointerover", () => view.setState({ hovered: true }));
      view.on("pointerout", () => view.setState({ hovered: false }));
      view.on("pointerdown", event => this.#onPress(event, scene, view));
      await view.load();
      if (run !== this.#run) return;
      this.refresh();
    }
  }

  #onPress(event, scene, view) {
    // Leave right-click panning and the ruler alone.
    if (event.button !== 0 || game.activeTool === "ruler") return;
    event.stopPropagation();
    const { x, y } = event.getLocalPosition(canvas.stage);
    press(scene, view.button.id, { origin: { x, y }, keys: KEYS.filter(k => event[`${k}Key`]) });
  }

  /** Update what is showing: active layer, scene level and line of sight. */
  refresh() {
    if (!this.container || this.container.destroyed) return;
    this.container.visible = canvas.activeLayer === canvas.tokens;
    for (const view of this.container.children) {
      const b = view.button;
      view.visible = onLevel(b, canvas.level?.id)
        && (!b.needsSight || canvas.visibility.testVisibility({ x: b.x, y: b.y }, { tolerance: Math.min(b.width, b.height) / 2 }));
    }
  }

  /** Show whether music buttons are playing. */
  refreshSounds() {
    if (!this.container || this.container.destroyed) return;
    for (const view of this.container.children) if (view.button.sound) view.layout();
  }

  clear() {
    if (this.container && !this.container.destroyed) this.container.destroy({ children: true });
    this.container = null;
  }

  tearDown() {
    this.#run++;
    this.clear();
  }
}
export const live = new LiveButtons();
