import {
  clearBoard,
  exportPng,
  exportSvg,
  openBoard,
  redo,
  resetZoom,
  saveBoard,
  toggleGrid,
  toggleTheme,
  undo,
  zoomBy,
  zoomToFit,
} from '../actions';
import { store, useAppState } from '../appStore';
import { SHORTCUT_HELP } from '../shortcuts';
import { Icon } from './Icon';

export function MenuBar() {
  const { gridOn, theme } = useAppState();
  return (
    <div className="panel menu-bar" role="toolbar" aria-label="File">
      <button
        type="button"
        className="icon-button"
        aria-label="Open"
        title="Open (Ctrl+O)"
        onClick={() => void openBoard(store)}
      >
        <Icon name="open" />
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label="Save"
        title="Save (Ctrl+S) — Shift+click for Save as"
        onClick={(e) => void saveBoard(store, e.shiftKey)}
      >
        <Icon name="save" />
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label="Export PNG"
        title="Export PNG (Ctrl+Shift+E)"
        onClick={() => void exportPng(store)}
      >
        <Icon name="image" />
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label="Export SVG"
        title="Export SVG"
        onClick={() => exportSvg(store)}
      >
        <Icon name="code" />
      </button>
      <button
        type="button"
        className="icon-button danger"
        aria-label="Clear board"
        title="Clear board (Ctrl+Delete, undoable)"
        onClick={() => clearBoard(store)}
      >
        <Icon name="trash" />
      </button>
      <span className="toolbar-divider" />
      <button
        type="button"
        className={`icon-button${gridOn ? ' active' : ''}`}
        aria-label="Snap to grid"
        aria-pressed={gridOn}
        title="Show grid and snap to it (Ctrl+')"
        onClick={() => toggleGrid(store)}
      >
        <Icon name="grid" />
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label={theme === 'dark' ? 'Light mode' : 'Dark mode'}
        title={`${theme === 'dark' ? 'Light' : 'Dark'} mode (Alt+Shift+D)`}
        onClick={() => toggleTheme(store)}
      >
        <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
      </button>
    </div>
  );
}

export function ZoomControls() {
  const { viewport, canUndo, canRedo } = useAppState();
  return (
    <div className="bottom-left">
      <div className="panel row" role="toolbar" aria-label="Zoom">
        <button
          type="button"
          className="icon-button"
          aria-label="Zoom out"
          title="Zoom out (Ctrl+-)"
          onClick={() => zoomBy(store, 1 / 1.2)}
        >
          <Icon name="minus" />
        </button>
        <button
          type="button"
          className="zoom-value"
          aria-label="Reset zoom"
          title="Reset zoom (Ctrl+0)"
          onClick={() => resetZoom(store)}
        >
          {Math.round(viewport.zoom * 100)}%
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="Zoom in"
          title="Zoom in (Ctrl+=)"
          onClick={() => zoomBy(store, 1.2)}
        >
          <Icon name="plus" />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="Zoom to fit"
          title="Zoom to fit (Shift+1)"
          onClick={() => zoomToFit(store)}
        >
          <Icon name="fit" />
        </button>
      </div>
      <div className="panel row" role="toolbar" aria-label="History">
        <button
          type="button"
          className="icon-button"
          aria-label="Undo"
          title="Undo (Ctrl+Z)"
          disabled={!canUndo}
          onClick={() => undo(store)}
        >
          <Icon name="undo" />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="Redo"
          title="Redo (Ctrl+Y)"
          disabled={!canRedo}
          onClick={() => redo(store)}
        >
          <Icon name="redo" />
        </button>
      </div>
    </div>
  );
}

export function HelpPanel({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <div className="bottom-right">
      {open && (
        <div className="panel help" role="dialog" aria-label="Keyboard shortcuts">
          <h2>Keyboard shortcuts</h2>
          <table>
            <tbody>
              {SHORTCUT_HELP.map(([keys, what]) => (
                <tr key={keys}>
                  <td>
                    <kbd>{keys}</kbd>
                  </td>
                  <td>{what}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <button
        type="button"
        className="panel icon-button help-button"
        aria-label="Keyboard shortcuts"
        aria-expanded={open}
        title="Keyboard shortcuts (?)"
        onClick={onToggle}
      >
        <Icon name="help" />
      </button>
    </div>
  );
}

export function Toast() {
  const { message } = useAppState();
  if (!message) return null;
  return (
    <div className="toast" role="status">
      {message}
    </div>
  );
}

export function EmptyHint() {
  const { elements, tool } = useAppState();
  if (elements.length > 0 || tool !== 'select') return null;
  return (
    <div className="empty-hint" aria-hidden="true">
      Pick a tool above and start drawing
      <br />
      <small>Press ? for keyboard shortcuts</small>
    </div>
  );
}
