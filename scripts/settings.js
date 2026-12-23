import { AUDIENCES, ID, RUN_AS } from "./data.js";

const choices = (group, values) => Object.fromEntries(values.map(v => [v, `SCENEBUTTONS.${group}.${v}`]));

/** World settings that fill in new buttons. Existing buttons are never changed. */
const SETTINGS = {
  // "Chosen players" is left out: it needs a list of players, which is set on each button.
  audience: { type: String, default: "all", choices: choices("Audience", AUDIENCES.filter(a => a !== "users")) },
  runAs: { type: String, default: "clicker", choices: choices("RunAs", RUN_AS) },
  level: { type: String, default: "viewed", choices: choices("Level", ["viewed", "all"]) },
  needsSight: { type: Boolean, default: false },
  showLabel: { type: Boolean, default: true },
  frame: { type: Boolean, default: true },
  opacity: { type: Number, default: 1, range: { min: 0, max: 1, step: 0.05 } },
  size: { type: Number, default: 1, range: { min: 0.25, max: 10, step: 0.25 } }
};

export function registerSettings() {
  for (const [key, setting] of Object.entries(SETTINGS)) {
    game.settings.register(ID, key, {
      name: `SCENEBUTTONS.Setting.${key}.name`,
      hint: `SCENEBUTTONS.Setting.${key}.hint`,
      scope: "world",
      config: true,
      ...setting
    });
  }
}

/** Starting data for a new button on the viewed scene. */
export function getDefaults(scene) {
  const { size, level, ...rest } = Object.fromEntries(Object.keys(SETTINGS).map(k => [k, game.settings.get(ID, k)]));
  const pixels = scene.grid.size * size;
  const oneLevel = level === "viewed" && scene === canvas.scene && scene.levels?.size > 1 && canvas.level;
  return { ...rest, width: pixels, height: pixels, levels: oneLevel ? [canvas.level.id] : [] };
}
