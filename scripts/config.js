import { AUDIENCES, ID, RUN_AS, getButton, updateButton } from "./data.js";
import { loadTarget } from "./run.js";
import { confirmDelete } from "./layer.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class ButtonConfig extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: [ID],
    tag: "form",
    window: { title: "SCENEBUTTONS.Configure", icon: "fa-solid fa-circle-play", contentClasses: ["standard-form"] },
    position: { width: 500 },
    form: { handler: ButtonConfig.#onSubmit, closeOnSubmit: true },
    actions: { openMacro: ButtonConfig.#onOpenMacro, deleteButton: ButtonConfig.#onDelete }
  };

  static PARTS = { form: { template: `modules/${ID}/templates/config.hbs`, root: true } };

  static open(scene, id) {
    const appId = `${ID}-config-${scene.id}-${id}`;
    const app = foundry.applications.instances.get(appId) ?? new this({ id: appId, scene, buttonId: id });
    return app.render({ force: true });
  }

  get scene() { return this.options.scene; }
  get button() { return getButton(this.scene, this.options.buttonId); }

  async _prepareContext(options) {
    const button = this.button;
    const macro = await loadTarget(button ?? {});
    const choices = (key, values, current) => values.map(value => ({
      value, label: `SCENEBUTTONS.${key}.${value}`, selected: value === current
    }));
    const levels = [...(this.scene.levels ?? [])];
    return {
      ...await super._prepareContext(options),
      button, macro,
      soundName: macro?.documentName === "PlaylistSound" ? `${macro.parent.name}: ${macro.name}` : macro?.name,
      audiences: choices("Audience", AUDIENCES, button?.audience),
      runAs: choices("RunAs", RUN_AS, button?.runAs),
      users: game.users.filter(u => !u.isGM).map(u => ({ id: u.id, name: u.name, selected: button?.users.includes(u.id) })),
      levels: levels.length > 1
        ? levels.map(l => ({ id: l.id, name: l.name, selected: button?.levels.includes(l.id) }))
        : null
    };
  }

  _onRender(context, options) {
    super._onRender(context, options);
    const audience = this.element.querySelector("[name=audience]");
    const sync = () => {
      this.element.querySelector("[data-users]").hidden = audience.value !== "users";
    };
    audience.addEventListener("change", sync);
    sync();
  }

  static async #onSubmit(_event, _form, formData) {
    await updateButton(this.scene, this.options.buttonId, formData.object);
  }

  static async #onOpenMacro() {
    const sound = this.button?.sound;
    const doc = await loadTarget(sound ? { sound } : { macro: this.element.querySelector("[name=macro]").value });
    if (doc) doc.sheet.render({ force: true });
    else ui.notifications.warn(`SCENEBUTTONS.Warn.${sound ? "MissingSound" : "MissingMacro"}`, { localize: true });
  }

  static async #onDelete() {
    if (await confirmDelete(this.scene, this.options.buttonId)) this.close();
  }
}
