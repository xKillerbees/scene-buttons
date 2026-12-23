/** Runs the real module against a stubbed Foundry, with PIXI 7's real containers and hit testing. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import Handlebars from "handlebars";

globalThis.self ??= globalThis;
globalThis.document ??= { createElement: () => ({ getContext: () => null, style: {} }), baseURI: "http://x/" };
globalThis.window ??= globalThis;
const { Container } = await import("@pixi/display");
const { Rectangle } = await import("@pixi/core");
const { EventBoundary } = await import("@pixi/events");

const hooks = {};
const fire = (name, ...args) => (hooks[name] ?? []).map(fn => fn(...args));
globalThis.Hooks = { on: (n, f) => (hooks[n] ??= []).push(f), once: (n, f) => (hooks[n] ??= []).push(f) };

class Graphics extends Container {}
for (const m of ["clear", "lineStyle", "beginFill", "endFill", "drawRect", "drawRoundedRect", "drawCircle", "drawPolygon"]) {
  Graphics.prototype[m] = function () { return this; };
}
class Sprite extends Container { anchor = { set() {} }; }
class Text extends Sprite { constructor(text) { super(); this.text = text; } }
globalThis.PIXI = { Container, Graphics, Sprite, Rectangle };

const get = (o, k) => k.split(".").reduce((a, p) => a?.[p], o);
class InteractionLayer extends Container {
  static get layerOptions() { return {}; }
  active = false;
  async _draw() {}
  async _tearDown() {}
  activate() { this.active = true; canvas.activeLayer = this; this._activate?.(); fire("activateCanvasLayer", this); }
  deactivate() { this.active = false; this._deactivate?.(); }
}
let n = 0;
const warnings = [];
let dialogChoice = null;
globalThis.foundry = {
  utils: {
    debounce: f => f, randomID: () => `id${++n}`, mergeObject: (a, b) => ({ ...a, ...b }),
    hasProperty: (o, k) => get(o, k) !== undefined
  },
  canvas: { layers: { InteractionLayer }, containers: { PreciseText: Text }, loadTexture: async () => ({}) },
  applications: {
    api: { ApplicationV2: class {}, HandlebarsApplicationMixin: b => b, DialogV2: { confirm: async () => true, wait: async () => dialogChoice } }
  }
};
globalThis.CONFIG = { controlIcons: { sound: "s.svg" }, Canvas: { layers: {} }, queries: {}, canvasTextStyle: { clone: () => ({}) } };
globalThis.CONST = { PLAYLIST_MODES: { DISABLED: -1 }, GRID_SNAPPING_MODES: { CENTER: 1, VERTEX: 2, EDGE_MIDPOINT: 4 } };
globalThis.ui = { notifications: { warn: m => warnings.push(m), info() {} } };

const mkUser = (id, isGM = false) => ({ id, name: id, isGM, active: true, get isSelf() { return game.user === this; } });
const gm = mkUser("gm", true), alice = mkUser("alice"), bob = mkUser("bob");
const as = (user, fn) => { const old = game.user; game.user = user; return Promise.resolve(fn()).finally(() => { game.user = old; }); };
let queue = Promise.resolve();
for (const u of [gm, alice, bob]) {
  // Deliver a query as Foundry does: run the handler as the target, with the true sender attached.
  // Queued, because "the current user" is a global here and two clients cannot run at once.
  u.query = (name, data) => {
    const sender = game.user, sent = JSON.parse(JSON.stringify(data));
    return queue = queue.then(() => new Promise(r => setTimeout(r))).then(() => as(u, () => CONFIG.queries[name](sent, { user: sender })));
  };
}
const users = Object.assign([gm, alice, bob], { activeGM: gm });
const module = {};
globalThis.game = {
  user: gm, users, activeTool: "select", modules: { get: () => module },
  i18n: { localize: k => k, format: k => k }, scenes: { get: id => (id === "s" ? scene : undefined) }
};

const settings = {};
game.settings = {
  register: (_id, key, config) => { settings[key] = { ...config, value: config.default }; },
  get: (_id, key) => settings[key].value
};

const runs = [];
const mkMacro = (uuid, allowed) => ({
  uuid, name: uuid, img: "x.svg", documentName: "Macro",
  canUserExecute: u => u.isGM || allowed.includes(u.id),
  get canExecute() { return this.canUserExecute(game.user); },
  execute({ event }) { runs.push({ macro: uuid, on: game.user.id, by: event.user.id, event }); }
});
const macros = { open: mkMacro("open", ["alice", "bob"]), secret: mkMacro("secret", []) };
const playlist = {
  documentName: "Playlist", name: "Tavern", playing: false, canUserModify: u => u.isGM,
  set(doc, playing) { assert.ok(game.user.isGM, "only the GM may change playlists"); doc.playing = playing; fire("updatePlaylist", this, {}); },
  async playAll() { this.set(this, true); }, async stopAll() { this.set(this, false); },
  async playSound(s) { this.set(s, true); }, async stopSound(s) { this.set(s, false); }
};
const song = { documentName: "PlaylistSound", name: "Fiddle", playing: false, parent: playlist };
const packed = { ...song, inCompendium: true };
const sounds = { board: { ...playlist, mode: -1 }, list: playlist, song, packed };
globalThis.fromUuid = async u => macros[u] ?? sounds[u] ?? null;

const scene = {
  id: "s", flags: {}, grid: { size: 100 }, levels: new Map([["L1", { id: "L1" }], ["L2", { id: "L2" }]]),
  getFlag(id, k) { return get(this.flags[id], k); },
  canUserModify: u => u.isGM,
  async update(changes) {
    for (const [path, v] of Object.entries(changes)) {
      const parts = path.split("."), last = parts.pop();
      parts.reduce((o, p) => (o[p] ??= {}), this)[last] = v;
    }
    fire("updateScene", this, { flags: { "scene-buttons": {} } });
  },
  async unsetFlag(id, k) { delete this.flags[id].buttons[k.split(".")[1]]; fire("updateScene", this, { flags: { "scene-buttons": {} } }); }
};
let visible = true;
globalThis.canvas = {
  ready: true, scene, stage: new Container(), controls: new Container(), tokens: {}, level: { id: "L1" },
  dimensions: { uiScale: 1 }, visibility: { testVisibility: () => visible },
  grid: { size: 100, isGridless: false, getSnappedPoint: ({ x, y }, { mode }) => mode === 1
    ? { x: Math.floor(x / 100) * 100 + 50, y: Math.floor(y / 100) * 100 + 50 }
    : { x: Math.round(x / 50) * 50, y: Math.round(y / 50) * 50 } }
};
canvas.activeLayer = canvas.tokens;
const ambient = [];
canvas.sounds = { _onDropData: (event, data) => ambient.push(data) };

await import("../scripts/main.js");
const { clean, contains, getButton } = await import("../scripts/data.js");
fire("init");
const layer = canvas.sceneButtons = new CONFIG.Canvas.layers.sceneButtons.layerClass();
canvas.stage.addChild(canvas.controls);
canvas.stage.addChild(layer);
await layer._draw();
const settle = () => new Promise(r => setTimeout(r, 15));
const reset = async () => {
  scene.flags = {}; runs.length = warnings.length = 0; visible = true; canvas.level = { id: "L1" };
  layer.deactivate(); canvas.activeLayer = canvas.tokens; fire("canvasReady"); await settle();
};
const live = () => canvas.controls.children[0]?.children ?? [];
const at = (x, y, extra = {}) => ({ button: 0, getLocalPosition: () => ({ x, y }), stopPropagation() {}, ...extra });
const { api } = module;

test("dropping a macro makes a grid-sized button on the viewed level", async () => {
  await reset();
  assert.equal(fire("dropCanvasData", canvas, { type: "Macro", uuid: "open", x: 130, y: 220 }, {})[0], false);
  await settle();
  const [b] = api.list();
  assert.deepEqual([b.x, b.y, b.width, b.height, b.levels], [150, 250, 100, 100, ["L1"]]);
  assert.equal(live().length, 1);
});

test("new buttons use the default settings, and existing buttons keep theirs", async () => {
  await reset();
  const drop = async x => { fire("dropCanvasData", canvas, { type: "Macro", uuid: "open", x, y: 50 }, {}); await settle(); };
  await drop(50);
  const before = JSON.stringify(api.list()[0]);
  const changed = { audience: "gm", runAs: "everyone", level: "all", needsSight: true, showLabel: false, frame: false, opacity: 0.5, size: 2 };
  assert.deepEqual(Object.keys(changed).sort(), Object.keys(settings).sort());
  for (const [k, v] of Object.entries(changed)) settings[k].value = v;
  await drop(450);
  for (const s of Object.values(settings)) s.value = s.default;
  const { level, size, ...same } = changed;
  const b = api.list()[1];
  for (const [k, v] of Object.entries(same)) assert.equal(b[k], v, k);
  assert.deepEqual([b.width, b.height, b.levels], [200, 200, []]);
  assert.equal(JSON.stringify(api.list()[0]), before);
  const lang = JSON.parse(fs.readFileSync(new URL("../lang/en.json", import.meta.url), "utf8"));
  for (const s of Object.values(settings)) {
    assert.deepEqual([s.scope, s.config], ["world", true]);
    for (const key of [s.name, s.hint, ...Object.values(s.choices ?? {})]) assert.equal(typeof get(lang, key), "string", key);
  }
});

test("other drops, players and hotbar drags are left alone", async () => {
  await reset();
  const drop = data => fire("dropCanvasData", canvas, data, {})[0];
  assert.equal(drop({ type: "Actor", uuid: "a" }), undefined);
  assert.equal(drop({ type: "Macro", uuid: "open", slot: 3, x: 0, y: 0 }), undefined);
  await as(alice, () => assert.equal(drop({ type: "Macro", uuid: "open", x: 0, y: 0 }), undefined));
  layer.activate();
  assert.equal(drop({ type: "Macro", uuid: "open", slot: 3, x: 0, y: 0 }), false);
});

test("real PIXI hit testing finds a fully transparent button, and clicking runs it", async () => {
  await reset();
  await api.create({ macro: "open", x: 150, y: 150, opacity: 0 });
  await settle();
  // The renderer does this every frame.
  if (!canvas.stage.parent) new Container().addChild(canvas.stage);
  canvas.stage.updateTransform();
  const hit = new EventBoundary(canvas.stage).hitTest(150, 150);
  assert.ok(hit === live()[0]);
  hit.emit("pointerdown", at(150, 150, { shiftKey: true }));
  await settle();
  assert.equal(runs.length, 1);
  assert.deepEqual([...runs[0].event.data.keys], ["shift"]);
  assert.deepEqual(runs[0].event.data.origin, { x: 150, y: 150 });
  hit.emit("pointerdown", at(150, 150, { button: 2 }));
  game.activeTool = "ruler"; hit.emit("pointerdown", at(150, 150)); game.activeTool = "select";
  await settle();
  assert.equal(runs.length, 1);
});

test("players only get buttons they can use", async () => {
  await reset();
  await api.create({ macro: "secret" });
  await api.create({ macro: "secret", runAs: "gm" });
  await api.create({ macro: "open", audience: "gm" });
  await api.create({ macro: "open", audience: "users", users: ["bob"] });
  await api.create({ macro: "open", hidden: true });
  await as(alice, async () => { fire("canvasReady"); await settle(); assert.equal(live().length, 1); });
  await as(bob, async () => { fire("canvasReady"); await settle(); assert.equal(live().length, 2); });
});

test("a player's press runs on the GM's client", async () => {
  await reset();
  const id = await api.create({ macro: "secret", runAs: "gm" });
  await as(alice, () => api.press(id));
  assert.deepEqual(runs.map(r => [r.on, r.by]), [["gm", "alice"]]);
  users.activeGM = null;
  await as(alice, () => api.press(id));
  users.activeGM = gm;
  assert.equal(runs.length, 1);
  assert.match(warnings.at(-1), /NoGM/);
});

test("forged requests are refused by the GM's client", async () => {
  await reset();
  const gmOnly = await api.create({ macro: "secret", runAs: "gm", audience: "gm" });
  const clicker = await api.create({ macro: "secret" });
  const off = await api.create({ macro: "secret", runAs: "gm", hidden: true });
  for (const id of [gmOnly, clicker, off, "nope"]) {
    const reply = await as(alice, () => gm.query("scene-buttons.run", { sceneId: "s", id, macro: "secret", user: "gm" }));
    assert.deepEqual(reply, { ok: false });
  }
  assert.equal(runs.length, 0);
});

test("run for everyone reaches each client that may run the macro", async () => {
  await reset();
  await api.press(await api.create({ macro: "open", runAs: "everyone" }));
  await settle();
  assert.deepEqual(runs.map(r => r.on).sort(), ["alice", "bob", "gm"]);
});

test("level, sight and active layer control visibility", async () => {
  await reset();
  await api.create({ macro: "open", levels: ["L2"] });
  await api.create({ macro: "open", needsSight: true });
  await settle();
  const seen = () => live().map(v => v.visible);
  assert.deepEqual(seen(), [false, true]);
  visible = false; canvas.level = { id: "L2" };
  fire("sightRefresh"); await settle();
  assert.deepEqual(seen(), [true, false]);
  layer.activate();
  assert.equal(canvas.controls.children[0].visible, false);
});

test("arranging: move, resize, cancel, hide, copy and delete, without running macros", async () => {
  await reset();
  const id = await api.create({ macro: "open", x: 150, y: 150 });
  layer.activate(); await settle();
  const drag = (from, to, end = "_onDragLeftDrop", extra = {}) => {
    layer._onDragLeftStart(at(...from)); layer._onDragLeftMove(at(...to, extra)); layer[end](at(...to, extra));
  };
  drag([150, 150], [248, 255]); await settle();
  assert.deepEqual([getButton(scene, id).x, getButton(scene, id).y], [250, 250]);
  layer._onClickLeft(at(304, 304)); // the outside half of the handle
  assert.equal(layer.selectedId, id);
  drag([300, 300], [351, 324]); await settle();
  assert.deepEqual([getButton(scene, id).width, getButton(scene, id).height], [200, 150]);
  drag([250, 250], [900, 900], "_onDragLeftCancel"); await settle();
  assert.equal(getButton(scene, id).x, 250);
  assert.equal(layer.views.get(id).position.x, 250);
  layer._onClickRight(at(250, 250)); await settle();
  assert.equal(getButton(scene, id).hidden, true);
  canvas.mousePosition = { x: 502, y: 499 };
  layer._onCopyKey(); layer._onPasteKey(); await settle();
  assert.deepEqual(api.list().map(b => b.x), [250, 500]);
  layer._onDeleteKey(); await settle();
  assert.deepEqual(api.list().map(b => b.x), [500]);
  assert.equal(runs.length, 0);
});

test("dropping a sound asks what to make; a playlist does not", async () => {
  await reset();
  const drop = async (type, uuid, choice) => {
    dialogChoice = choice;
    assert.deepEqual(fire("dropCanvasData", canvas, { type, uuid, x: 120, y: 120 }, {}).filter(r => r === false), [false]);
    await settle();
  };
  await drop("PlaylistSound", "song", null);
  assert.deepEqual([api.list().length, ambient.length], [0, 0]);
  await drop("PlaylistSound", "song", "ambient");
  assert.deepEqual([api.list().length, ambient.length, ambient[0].uuid], [0, 1, "song"]);
  await drop("PlaylistSound", "song", "button");
  await drop("Playlist", "list", null);
  assert.deepEqual(api.list().map(b => b.sound), ["song", "list"]);
  await drop("PlaylistSound", "packed", "button");
  await drop("Playlist", "board", null);
  assert.equal(api.list().length, 2);
  await as(alice, () => assert.deepEqual(
    fire("dropCanvasData", canvas, { type: "PlaylistSound", uuid: "song" }, {}).filter(r => r === false), []));
});

test("a music button starts, then stops, for the GM and for players", async () => {
  await reset();
  const id = await api.create({ sound: "song" }), all = await api.create({ sound: "list" });
  await settle();
  assert.equal(live().length, 2);
  for (const user of [gm, alice]) for (const [button, doc] of [[id, song], [all, playlist]]) {
    await as(user, () => api.press(button)); assert.equal(doc.playing, true);
    await as(user, () => api.press(button)); assert.equal(doc.playing, false);
  }
  const gmOnly = await api.create({ sound: "song", audience: "gm" });
  assert.deepEqual(await as(alice, () => gm.query("scene-buttons.run", { sceneId: "s", id: gmOnly })), { ok: false });
  assert.deepEqual(await as(gm, () => bob.query("scene-buttons.run", { sceneId: "s", id })), { ok: false });
  assert.deepEqual([song.playing, runs.length], [false, 0]);
});

test("data cleaning and rotated hit testing", () => {
  const b = clean({ width: -5, opacity: 9, rotation: -90, audience: "x", x: "abc", levels: null });
  assert.deepEqual([b.width, b.opacity, b.rotation, b.audience, b.x, b.levels], [10, 1, 270, "all", 0, []]);
  const tall = clean({ width: 200, height: 20, rotation: 90 });
  assert.ok(contains(tall, { x: 0, y: 90 }) && !contains(tall, { x: 90, y: 0 }));
});

test("every text key exists, and the settings template renders", () => {
  const read = f => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  const lang = JSON.parse(read("lang/en.json"));
  const src = ["layer", "main", "config", "view"].map(f => read(`scripts/${f}.js`)).join() + read("templates/config.hbs");
  for (const [key] of src.matchAll(/SCENEBUTTONS\.[\w.]+\w/g)) {
    if (!/(Warn|Audience|RunAs|Setting)$/.test(key)) assert.equal(typeof get(lang, key), "string", key);
  }
  for (const [, key] of read("scripts/run.js").matchAll(/warn\("(\w+)"/g)) assert.ok(lang.SCENEBUTTONS.Warn[key], key);
  Handlebars.registerHelper("localize", k => { assert.equal(typeof get(lang, k), "string", k); return get(lang, k); });
  const html = Handlebars.compile(read("templates/config.hbs"), { strict: false })({
    button: clean({ macro: "open" }), macro: { name: "Open" }, runAs: [{ value: "gm", label: "SCENEBUTTONS.RunAs.gm" }],
    audiences: [{ value: "all", label: "SCENEBUTTONS.Audience.all" }], users: [], levels: [{ id: "L1", name: "Ground" }]
  });
  const music = Handlebars.compile(read("templates/config.hbs"))({ button: clean({ sound: "song" }), soundName: "Tavern: Fiddle" });
  assert.ok(music.includes("Tavern: Fiddle") && !music.includes('name="macro"') && !music.includes('name="runAs"'));
  for (const key of Object.keys(clean())) if (!["x", "y", "sound"].includes(key)) assert.ok(html.includes(`name="${key}"`), key);
});
