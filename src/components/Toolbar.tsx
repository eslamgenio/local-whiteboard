import { store, useAppState } from '../appStore';
import { TOOL_KEYS } from '../shortcuts';
import type { Tool } from '../types';
import { Icon } from './Icon';

const TOOLS: { tool: Tool; label: string }[] = [
  { tool: 'select', label: 'Select' },
  { tool: 'hand', label: 'Hand (pan)' },
  { tool: 'rectangle', label: 'Rectangle' },
  { tool: 'ellipse', label: 'Ellipse' },
  { tool: 'arrow', label: 'Arrow' },
  { tool: 'line', label: 'Line' },
  { tool: 'freedraw', label: 'Pen' },
  { tool: 'text', label: 'Text' },
];

export function Toolbar() {
  const { tool: active } = useAppState();
  return (
    <div className="panel toolbar" role="toolbar" aria-label="Tools">
      {TOOLS.map(({ tool, label }) => (
        <button
          key={tool}
          type="button"
          className={`icon-button tool-button${active === tool ? ' active' : ''}`}
          aria-label={label}
          aria-pressed={active === tool}
          title={`${label} — ${TOOL_KEYS[tool].letter.toUpperCase()} or ${TOOL_KEYS[tool].number}`}
          onClick={() => store.setTool(tool)}
        >
          <Icon name={tool} />
          <span className="tool-key">{TOOL_KEYS[tool].number}</span>
        </button>
      ))}
    </div>
  );
}
