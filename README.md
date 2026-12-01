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
- **Rotate**: drag the round handle above the selection (Shift snaps to 15°). Rotated shapes, text and
  pictures are hit, selected and resized where they are drawn
- Layer order: bring forward / to front, send backward / to back
- **Grouping** (Ctrl+G / Ctrl+Shift+G): clicking any member selects the whole group; groups can be nested
- **Align and distribute**: align left / center / right / top / middle / bottom (Ctrl+Shift+arrows),
  distribute evenly. Groups count as one item
- **Snap to grid** (Ctrl+'): shows a grid; drawing, moving, resizing and arrow ends snap to it
- **Dark mode** (Alt+Shift+D): follows the Windows setting on first run; exports keep real colors
- **Installable app**: its own window, works offline, opens `.json` / `.excalidraw` files from Explorer
- Copy / cut / paste (Ctrl+C/X/V), including pasting shapes copied in Excalidraw, and plain text
- Tool lock (Q): keep drawing with the same tool
- Styling: stroke color, fill color, stroke width, font size, **Sketchy** (hand-drawn) or **Clean** look,
  stroke style (solid / dashed / dotted), fill style (hachure / cross-hatch / zigzag / solid), opacity,
  sharp or round corners, straight or curved lines, arrowheads at either end (arrow, triangle, bar, dot,
  circle, diamond, plus outline variants), text alignment (left / center / right)
- **Images**: insert from disk (toolbar button or `9`), paste (e.g. a screenshot) or drop pictures on the
  board. Big pictures are scaled down to 2000px. They resize with their proportions (Shift frees them),
  rotate, copy/paste, and export to PNG and SVG
- Undo / redo (200 steps)
- Autosave in the browser: refresh or reboot and your board is still there
- **Boards folder** (Edge/Chrome): the Boards panel (top right) keeps every board as its own `.json`
  file in a folder you pick once. Create, open and rename boards there; the open board is saved into
  its file about a second after each change (the panel shows Saved / Unsaved). The folder is
  remembered; if the browser asks again after a restart, click **Reconnect**
- Save / open boards as `.json` files (Ctrl+S overwrites the same file in Edge/Chrome, or saves the
  open board of the boards folder)
- **Import Excalidraw files**: open or drag-and-drop a `.excalidraw` file onto the board. Dashes,
  rounded corners, fill styles, opacity, rotation, curves, both arrowheads, text alignment and images
  come along; anything that can't (frames, links, elbow-arrow routing, crops…) is listed in a message
- **Migrate many boards at once**: with a boards folder open, use **Import…** in the Boards panel
  (multiple selection) or drop several `.excalidraw` files on the board. Each becomes `<name>.json` in
  the folder, never overwriting an existing file (`<name> (2).json`…), with a per-file summary
- Export to PNG (2x resolution) and SVG. If something is selected, only the selection is exported
- Keyboard shortcuts: press `?` in the app to see them all

## Prerequisites

- Node.js 20 or newer (`node -v`)
- Microsoft Edge or Google Chrome (needed for "save in place"; other browsers fall back to downloads)

## Run it

Double-click `start.cmd`. It builds the app and opens it at http://localhost:5173.

Or in PowerShell:

```powershell
cd "$env:USERPROFILE\Documents\local-whiteboard"
npm install        # first time only
npm run app        # build + open the app (what start.cmd does)
npm run dev        # development mode with instant reload (for changing the code)
```

### Install it as a desktop app (recommended)

1. Run `start.cmd` once.
2. In Edge: **... menu > Apps > Install this site as an app** (or the install icon in the address bar).
3. From then on, open **Local Whiteboard** from the Start menu. It runs in its own window and works
   **offline**, with no server or terminal needed.
4. To open files by double-clicking: right-click a `.excalidraw` or `.json` file > **Open with** >
   **Local Whiteboard** (Edge asks once for permission).

After you change the code, run `start.cmd` again; the installed app picks up the new version the next
time it opens while the server is running.

All ways of running it share the same autosaved board, because they all use http://localhost:5173.

## Tests

```powershell
npm test           # unit tests (Vitest): geometry, history, file parsing, SVG export
npm run test:e2e   # end-to-end tests (Playwright, runs in Microsoft Edge), incl. an offline test of the build
npm run check      # type-check + lint + unit tests
```

The end-to-end tests start their own development server on port 5174 (and the build on 4173), so they
can run while the app itself is open on 5173. The boards-folder tests use the browser's private file
system in place of a real folder (a folder picker can't be clicked by a test).

## How it works

The whole board is plain JSON: a list of elements, the viewport (pan offset + zoom) and, when it
has pictures, a `files` map `{ id: { mimeType, dataURL } }` like Excalidraw's. File version 3 added
optional style fields (`strokeStyle`, `fillStyle`, `opacity`, `angle`, `rounded`, `curved`,
`startArrowhead` / `endArrowhead`, `textAlign`) and images; older boards load unchanged.

| File | Responsibility |
| --- | --- |
| `src/types.ts` | Data model (elements, viewport, style) |
| `src/store.ts` | App state + undo/redo. `setElements` = temporary change, `commit` = undo step |
| `src/scene.ts` | Scene rules run on every change: labels laid out inside shapes, attached arrows re-routed; copy and layer helpers |
| `src/excalidraw.ts` | Converts Excalidraw files / clipboard data to our format |
| `src/arrange.ts` | Grouping, align / distribute, grid snapping |
| `src/pwa.ts`, `public/sw.js`, `public/manifest.webmanifest` | Installable offline app, opening files from Explorer |
| `src/geometry.ts` | Pure math: screen↔world coordinates, bounds, hit-testing, resizing |
| `src/render.ts` | Draws the scene on a `<canvas>` (rough.js for shapes) |
| `src/interactions.ts` | Pointer/wheel handling as a small gesture state machine |
| `src/actions.ts` | User commands (delete, duplicate, zoom, save, export…) |
| `src/shortcuts.ts` | Keyboard shortcuts |
| `src/persistence.ts` | Autosave (localStorage), file save/open, file validation |
| `src/library.ts` | Boards folder: remembered folder handle (IndexedDB), board list, per-board file autosave, rename, bulk import |
| `src/images.ts` | Pictures: decode cache for drawing, downscaling, content-hash file ids, unused-file cleanup |
| `src/exporters.ts` | PNG and SVG export |
| `src/components/` | React UI: toolbar, style panel, boards sidebar, menus, text editor |

Coordinates: `screen = world × zoom + offset`, so `world = (screen − offset) / zoom`.

## Known limitations

- Browser autosave is per browser: Edge and Chrome each keep their own copy. Use the boards folder or
  files to move boards. Browsers allow only a few MB, so boards with many pictures may not fit (you get
  a one-time notice); the boards folder has no such limit.
- The boards folder needs Edge or Chrome (File System Access API). Elsewhere the panel is hidden and
  the app works with a single board as before. Saving into the folder is asynchronous: closing the
  window within a second of a change can miss that change in the file, but the browser autosave keeps
  it and writes it to the file on the next start.
- Opening a file from outside the folder (Open / Ctrl+O, Explorer) shows it unlinked from the folder
  ("not one of the folder's boards"); use **Save it to the folder** to add it. Dropped files are
  imported into the folder instead when one is open.
- Undo history is not saved across reloads, and starts fresh when you switch boards.
- Attached arrows aim at the shape's center (they don't remember an exact spot on the edge).
- Excalidraw import: frames are dropped (their contents kept), links are dropped, elbow arrows become
  fixed bent lines, crow's-foot arrowheads become plain arrows, image crops/flips are ignored, labels
  on arrows become free text, and labels are always vertically centered. Each case is reported.
- Rotation: stretching a rotated element along one side is exact only for a single element; in a
  multi-selection rotated members are scaled around their centers. Lines and arrows store rotation
  in their points. The Clean look always fills shapes solid. Curves only bend lines that have more
  than two points (e.g. imported ones); the line tool draws straight two-point lines.
- Images are stored inside the board file (as data URLs), so boards with many big pictures get large.
- Not yet: multi-point / elbow arrow drawing, frames, collaboration.
