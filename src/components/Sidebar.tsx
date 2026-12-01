import { useState, useSyncExternalStore } from 'react';
import { store, useAppState } from '../appStore';
import {
  chooseFolder,
  dismissImportReport,
  library,
  newBoard,
  openBoardFile,
  pickFilesToImport,
  reconnectFolder,
  refreshBoards,
  renameBoard,
  saveCanvasToFolder,
  setSidebarCollapsed,
  titleOf,
  type BoardEntry,
  type ImportReportItem,
  type SaveStatus,
} from '../library';
import { Icon } from './Icon';

function useLibrary() {
  return useSyncExternalStore(library.subscribe, library.getState);
}

const SAVE_LABELS: Record<SaveStatus, string> = {
  saved: 'Saved',
  unsaved: 'Unsaved changes',
  saving: 'Saving…',
  error: 'Not saved',
};

function formatTime(ms: number): string {
  if (!ms) return '';
  return new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** Boards panel (right side): the boards folder, its boards, import. Hidden without folder support. */
export function Sidebar() {
  const lib = useLibrary();
  const { elements } = useAppState();
  if (!lib.supported) return null;

  const currentTitle = lib.current ? titleOf(lib.current) : null;
  const status = lib.current ? SAVE_LABELS[lib.save] : null;

  if (lib.collapsed) {
    return (
      <div className="top-right">
        <button
          type="button"
          className="panel sidebar-toggle"
          aria-label="Show boards"
          aria-expanded={false}
          title="Boards folder"
          onClick={() => setSidebarCollapsed(false)}
        >
          <Icon name="folder" />
          <span className="sidebar-toggle-title">{currentTitle ?? 'Boards'}</span>
          {status && <span className={`save-dot save-${lib.save}`} title={status} aria-label={status} />}
        </button>
      </div>
    );
  }

  return (
    <div className="top-right">
      <aside className="panel sidebar" aria-label="Boards">
        <header className="sidebar-header">
          <h2>Boards</h2>
          <button
            type="button"
            className="icon-button small"
            aria-label="Hide boards"
            aria-expanded={true}
            title="Hide"
            onClick={() => setSidebarCollapsed(true)}
          >
            <Icon name="chevronRight" size={16} />
          </button>
        </header>

        {lib.status === 'none' && (
          <div className="sidebar-body">
            <p className="sidebar-hint">
              Keep every board as its own file in a folder you choose. Changes are saved there automatically.
            </p>
            <button type="button" className="primary-button" onClick={() => void chooseFolder(store)}>
              <Icon name="folder" size={16} /> Open boards folder
            </button>
          </div>
        )}

        {lib.status === 'needs-permission' && (
          <div className="sidebar-body">
            <p className="sidebar-hint">
              The browser needs your OK again to use the folder <strong>{lib.folderName}</strong>.
            </p>
            <button type="button" className="primary-button" onClick={() => void reconnectFolder(store)}>
              <Icon name="folder" size={16} /> Reconnect “{lib.folderName}”
            </button>
            <button type="button" className="link-button" onClick={() => void chooseFolder(store)}>
              Choose another folder
            </button>
          </div>
        )}

        {lib.status === 'ready' && (
          <div className="sidebar-body">
            <div className="sidebar-folder" title="Boards folder">
              <Icon name="folder" size={14} />
              <span>{lib.folderName}</span>
              <button type="button" className="link-button" onClick={() => void chooseFolder(store)}>
                Change
              </button>
            </div>

            <div className="sidebar-actions">
              <button
                type="button"
                onClick={() => void newBoard(store)}
                aria-label="New board"
                title="New board"
              >
                <Icon name="plus" size={16} /> New
              </button>
              <button
                type="button"
                onClick={() => pickFilesToImport(store)}
                aria-label="Import Excalidraw files"
                title="Import Excalidraw files… (several at once; you can also drop them on the board)"
              >
                <Icon name="upload" size={16} /> Import…
              </button>
              <button
                type="button"
                onClick={() => void refreshBoards()}
                aria-label="Refresh list"
                title="Refresh list"
              >
                <Icon name="refresh" size={16} />
              </button>
            </div>

            <div className="sidebar-current" role="status" aria-label="Open board">
              {currentTitle ? (
                <>
                  <span className="sidebar-current-title">{currentTitle}</span>
                  <span className={`save-state save-${lib.save}`}>
                    <span className={`save-dot save-${lib.save}`} /> {status}
                  </span>
                </>
              ) : (
                <>
                  <span className="sidebar-hint">This drawing is not one of the folder’s boards.</span>
                  {elements.length > 0 && (
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => void saveCanvasToFolder(store)}
                    >
                      Save it to the folder
                    </button>
                  )}
                </>
              )}
            </div>
            {lib.saveError && <p className="sidebar-error">{lib.saveError}</p>}

            {lib.importReport && <ImportReport items={lib.importReport} />}

            <ul className="board-list" aria-label="Boards in folder">
              {lib.boards.length === 0 && <li className="sidebar-hint">No boards yet.</li>}
              {lib.boards.map((b) => (
                <BoardRow key={b.name} board={b} current={b.name === lib.current} />
              ))}
            </ul>
          </div>
        )}
      </aside>
    </div>
  );
}

function BoardRow({ board, current }: { board: BoardEntry; current: boolean }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(board.title);

  const finish = async (save: boolean) => {
    if (save && title.trim() !== board.title) {
      const ok = await renameBoard(store, board.name, title);
      if (!ok) setTitle(board.title);
    } else {
      setTitle(board.title);
    }
    setEditing(false);
  };

  if (editing) {
    return (
      <li className="board-row editing">
        <input
          aria-label={`New name for ${board.title}`}
          value={title}
          autoFocus
          onChange={(e) => setTitle(e.target.value)}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={() => void finish(true)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') void finish(false);
          }}
        />
      </li>
    );
  }

  return (
    <li className={`board-row${current ? ' current' : ''}`}>
      <button
        type="button"
        className="board-open"
        aria-current={current ? 'true' : undefined}
        title={
          board.kind === 'excalidraw'
            ? 'Excalidraw file: opening it creates a converted board'
            : `Open ${board.title}`
        }
        onClick={() => void openBoardFile(store, board.name)}
      >
        <span className="board-title">{board.title}</span>
        <span className="board-meta">
          {board.kind === 'excalidraw' && <span className="board-tag">Excalidraw</span>}
          {formatTime(board.lastModified)}
        </span>
      </button>
      <button
        type="button"
        className="icon-button small"
        aria-label={`Rename ${board.title}`}
        title="Rename"
        onClick={() => {
          setTitle(board.title);
          setEditing(true);
        }}
      >
        <Icon name="pencil" size={14} />
      </button>
    </li>
  );
}

function ImportReport({ items }: { items: ImportReportItem[] }) {
  return (
    <div className="import-report" role="region" aria-label="Import summary">
      <div className="import-report-header">
        <strong>Import summary</strong>
        <button
          type="button"
          className="icon-button small"
          aria-label="Close import summary"
          onClick={dismissImportReport}
        >
          <Icon name="close" size={14} />
        </button>
      </div>
      <ul>
        {items.map((item) => (
          <li key={item.file} className={item.error ? 'failed' : item.warnings.length ? 'warned' : 'ok'}>
            <div>
              <strong>{item.file}</strong>
              {item.savedAs ? ` → ${item.savedAs} (${item.elements} elements)` : ` — failed: ${item.error}`}
            </div>
            {item.warnings.map((w) => (
              <div key={w} className="import-warning">
                {w}
              </div>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}
