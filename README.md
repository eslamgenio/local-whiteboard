# Local Whiteboard

A free, local, single-user whiteboard: a lightweight Excalidraw replacement that runs
entirely in your browser. No server, no account, no cloud.

## Features

- Infinite canvas: pan (Space+drag, middle mouse, mouse wheel, Hand tool) and zoom (Ctrl+wheel, buttons)
- Tools: rectangle, diamond, ellipse, arrow, line, freehand pen, text, eraser
- **Text inside shapes**: double-click a shape (or select it and press Enter) to type a label. It wraps,
  stays centered, grows the shape if needed, and moves with the shape
- **Arrows attached to shapes**: start or end an arrow on a shape and it stays connected when the
  shape moves. Select an arrow and drag its round end handles to reconnect or detach it
- Select (click, box, Shift+click), move, resize (Shift keeps proportions), duplicate, delete, nudge
- Layer order: bring forward / to front, send backward / to back
- Copy / cut / paste (Ctrl+C/X/V), including pasting shapes copied in Excalidraw, and plain text
- Tool lock (Q): keep drawing with the same tool
- Styling: stroke color, fill color, stroke width, font size, **Sketchy** (hand-drawn) or **Clean** look
- Undo / redo (200 steps)
- Autosave in the browser: refresh or reboot and your board is still there
- Save / open boards as `.json` files (Ctrl+S overwrites the same file in Edge/Chrome)
- **Import Excalidraw files**: open or drag-and-drop a `.excalidraw` file onto the board
- Export to PNG (2x resolution) and SVG. If something is selected, only the selection is exported
- Keyboard shortcuts: press `?` in the app to see them all

## Prerequisites

- Node.js 20 or newer (`node -v`)
- Microsoft Edge or Google Chrome (needed for "save in place"; other browsers fall back to downloads)

## Run it

Double-click `start.cmd`, or in PowerShell:

```powershell
cd "$env:USERPROFILE\Documents\local-whiteboard"
npm install        # first time only
npm run dev        # then open http://localhost:5173
```

To build a static copy: `npm run build`, then `npm run preview`.

## Tests

```powershell
npm test           # unit tests (Vitest): geometry, history, file parsing, SVG export
npm run test:e2e   # end-to-end tests (Playwright, runs in Microsoft Edge)
npm run check      # type-check + lint + unit tests
```

## How it works

The whole board is plain JSON: a list of elements plus the viewport (pan offset + zoom).

| File | Responsibility |
| --- | --- |
| `src/types.ts` | Data model (elements, viewport, style) |
| `src/store.ts` | App state + undo/redo. `setElements` = temporary change, `commit` = undo step |
| `src/scene.ts` | Scene rules run on every change: labels laid out inside shapes, attached arrows re-routed; copy and layer helpers |
| `src/excalidraw.ts` | Converts Excalidraw files / clipboard data to our format |
| `src/geometry.ts` | Pure math: screen↔world coordinates, bounds, hit-testing, resizing |
| `src/render.ts` | Draws the scene on a `<canvas>` (rough.js for shapes) |
| `src/interactions.ts` | Pointer/wheel handling as a small gesture state machine |
| `src/actions.ts` | User commands (delete, duplicate, zoom, save, export…) |
| `src/shortcuts.ts` | Keyboard shortcuts |
| `src/persistence.ts` | Autosave (localStorage), file save/open, file validation |
| `src/exporters.ts` | PNG and SVG export |
| `src/components/` | React UI: toolbar, style panel, menus, text editor |

Coordinates: `screen = world × zoom + offset`, so `world = (screen − offset) / zoom`.

## Known limitations

- Autosave is per browser: Edge and Chrome each keep their own copy. Use files to move boards.
- Undo history is not saved across reloads.
- Attached arrows aim at the shape's center (they don't remember an exact spot on the edge).
- Excalidraw import skips images and frames, and ignores rotation and double arrowheads (you get a message).
- Not yet: grouping, alignment, images, multiple boards, bent/elbow arrows, rotation, collaboration.
