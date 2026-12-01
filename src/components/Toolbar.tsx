import { pickImages, toggleToolLock } from '../actions';
import { store, useAppState } from '../appStore';
import { TOOL_KEYS } from '../shortcuts';
import type { Tool } from '../types';
import { Icon } from './Icon';

const TOOLS: { tool: Tool; label: string }[] = [
  { tool: 'hand', label: 'Hand (pan)' },
  { tool: 'select', label: 'Select' },
  { tool: 'rectangle', label: 'Rectangle' },
  { tool: 'diamond', label: 'Diamond' },
  { tool: 'ellipse', label: 'Ellipse' },
  { tool: 'arrow', label: 'Arrow' },
  { tool: 'line', label: 'Line' },
  { tool: 'freedraw', label: 'Pen' },
  { tool: 'text', label: 'Text' },
  { tool: 'eraser', label: 'Eraser' },
];

export function Toolbar() {
  const { tool: active, toolLocked } = useAppState();
  return (
    <div className="panel toolbar" role="toolbar" aria-label="Tools">
      <button
        type="button"
        className={`icon-button${toolLocked ? ' active' : ''}`}
        aria-label="Keep tool active"
        aria-pressed={toolLocked}
        title="Keep the selected tool active after drawing — Q"
        onClick={() => toggleToolLock(store)}
      >
        <Icon name={toolLocked ? 'lock' : 'unlock'} />
      </button>
      <span className="toolbar-divider" />
      {TOOLS.map(({ tool, label }) => {
        const keys = TOOL_KEYS[tool];
        return (
          <button
            key={tool}
            type="button"
            className={`icon-button tool-button${active === tool ? ' active' : ''}`}
            aria-label={label}
            aria-pressed={active === tool}
            title={`${label} — ${keys.letter.toUpperCase()}${keys.number ? ` or ${keys.number}` : ''}`}
            onClick={() => store.setTool(tool)}
          >
            <Icon name={tool} />
            {keys.number && <span className="tool-key">{keys.number}</span>}
          </button>
        );
      })}
      <span className="toolbar-divider" />
      <button
        type="button"
        className="icon-button tool-button"
        aria-label="Insert image"
        title="Insert image — 9 (or paste / drop a picture)"
        onClick={() => pickImages(store)}
      >
        <Icon name="imagePlus" />
        <span className="tool-key">9</span>
      </button>
    </div>
  );
}
