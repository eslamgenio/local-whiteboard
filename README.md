# Local Whiteboard

A free, local, single-user whiteboard: a lightweight Excalidraw replacement that runs
entirely in your browser. No server, no account, no cloud.

## Features (MVP)

- Infinite canvas: pan (Space+drag, middle mouse, mouse wheel, Hand tool) and zoom (Ctrl+wheel, buttons)
- Tools: rectangle, ellipse, arrow, line, freehand pen, text
- Select (click, box, Shift+click), move, resize (Shift keeps proportions), duplicate, delete, nudge
- Styling: stroke color, fill color, stroke width, font size, **Sketchy** (hand-drawn) or **Clean** look
- Undo / redo (200 steps)
- Autosave in the browser: refresh or reboot and your board is still there
- Save / open boards as `.json` files (Ctrl+S overwrites the same file in Edge/Chrome)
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
- Arrows do not stay attached to shapes yet; no grouping, layers, images, or collaboration (planned).
