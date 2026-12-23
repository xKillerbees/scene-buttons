# Scene Buttons

A Foundry VTT v14 module that turns macros into clickable buttons on the map. Works with any game system.

![Two buttons on a map, one hovered so its label shows](screenshots/play.png)

## Installing

In Foundry, open **Add-on Modules → Install Module** and paste this into **Manifest URL**:

```
https://github.com/xKillerbees/scene-buttons/releases/latest/download/module.json
```

Then enable **Scene Buttons** in your world.

## Using it

**Add a button:** drag a macro from the Macro Directory or a compendium onto the map. Hold Shift to ignore
the grid. Dragging from the hotbar works too, but only while the Scene Buttons tool is active, because
Foundry normally clears a hotbar slot when you drag it onto the map.

**Press a button:** click it with the token controls active.

**Arrange buttons:** pick **Scene Buttons** in the scene controls (GM only).

<img src="screenshots/tool.png" alt="The Scene Buttons tool in the scene controls" height="300">
<img src="screenshots/arrange.png" alt="Arranging buttons: the selected one has an orange outline and a resize dot" height="300">

| Action | Result |
|---|---|
| Drag | Move (Shift ignores the grid) |
| Drag the corner dot of a selected button | Resize |
| Double-click | Open settings |
| Right-click | Hide or show |
| Ctrl+C, Ctrl+V | Copy, also between scenes |
| Delete | Delete the button and keep the macro |

**Settings:** macro, who can press it, who it runs for, scene levels, only when in view, hidden, image, label,
frame, opacity, size and angle.

<img src="screenshots/button-settings.png" alt="Settings for one button" width="400">

**Defaults for new buttons:** **Game Settings → Configure Settings → Scene Buttons** (GM only). These cover
who can press a button, who it runs for, levels, in-view only, label, frame, opacity and size. Changing them
doesn't affect buttons already placed.

<img src="screenshots/defaults.png" alt="Default settings for new buttons" width="450">

## Who it runs for

- **The person who pressed it:** they need permission to run the macro. Players without it don't see the button.
- **The GM:** runs on the active GM's client with the GM's powers. Players need no permission for the macro.
- **Everyone connected:** runs once on each client whose user has permission to run the macro.

Foundry v14 only lets other users run a script macro once it has been approved.

## In your macros

Script macros receive an `event`:

```js
event.user         // who pressed the button
event.scene
event.macro
event.button       // the button's settings, including its id
event.data.origin  // { x, y } on the map, or null
event.data.keys    // Set of "alt", "ctrl", "meta", "shift"
```

From other code: `game.modules.get("scene-buttons").api` has `list(scene?)`, `create(data, scene?)` and `press(id, scene?)`.

## Development

`npm install`, `npm test`, and `npm run package` to build `dist/scene-buttons.zip`.
