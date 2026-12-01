import {
  alignSelected,
  changeLayer,
  changeStyle,
  deleteSelected,
  distributeSelected,
  duplicateSelected,
  groupSelected,
  ungroupSelected,
} from '../actions';
import { selectionUnits } from '../arrange';
import { store, useAppState } from '../appStore';
import type { AlignMode, Style, Tool, WhiteboardElement } from '../types';
import { Icon } from './Icon';

const ALIGN_BUTTONS: [AlignMode, string, string, string][] = [
  ['left', 'Align left', 'alignLeft', 'Ctrl+Shift+←'],
  ['centerX', 'Center horizontally', 'alignCenterX', ''],
  ['right', 'Align right', 'alignRight', 'Ctrl+Shift+→'],
  ['top', 'Align top', 'alignTop', 'Ctrl+Shift+↑'],
  ['centerY', 'Center vertically', 'alignCenterY', ''],
  ['bottom', 'Align bottom', 'alignBottom', 'Ctrl+Shift+↓'],
];

const STROKE_COLORS: [string, string][] = [
  ['Black', '#1e1e1e'],
  ['Red', '#e03131'],
  ['Green', '#2f9e44'],
  ['Blue', '#1971c2'],
  ['Orange', '#f08c00'],
  ['Purple', '#9c36b5'],
];

const FILL_COLORS: [string, string][] = [
  ['None', 'transparent'],
  ['Light red', '#ffc9c9'],
  ['Light green', '#b2f2bb'],
  ['Light blue', '#a5d8ff'],
  ['Light yellow', '#ffec99'],
  ['Light purple', '#eebefa'],
];

const STROKE_WIDTHS: [string, number][] = [
  ['Thin', 1],
  ['Bold', 2],
  ['Extra bold', 4],
];

const FONT_SIZES: [string, number][] = [
  ['S', 16],
  ['M', 24],
  ['L', 36],
  ['XL', 48],
];

const DRAWING_TOOLS: Tool[] = ['rectangle', 'diamond', 'ellipse', 'arrow', 'line', 'freedraw', 'text'];

/** The style shown in the panel: the first selected element's, or the default. */
function currentStyle(
  selected: WhiteboardElement[],
  style: Style,
  elements: readonly WhiteboardElement[],
): Style {
  const el = selected[0];
  if (!el) return style;
  const labelId = el.type !== 'text' && 'boundTextId' in el ? el.boundTextId : undefined;
  const label = labelId ? elements.find((x) => x.id === labelId) : undefined;
  return {
    strokeColor: el.strokeColor,
    fillColor: el.fillColor,
    strokeWidth: el.strokeWidth,
    sketchy: el.sketchy,
    fontSize: el.type === 'text' ? el.fontSize : label?.type === 'text' ? label.fontSize : style.fontSize,
  };
}

export function StylePanel() {
  const { elements, selectedIds, tool, style } = useAppState();
  const selected = elements.filter((el) => selectedIds.includes(el.id));
  if (selected.length === 0 && !DRAWING_TOOLS.includes(tool)) return null;

  const types = new Set<string>(selected.length > 0 ? selected.map((el) => el.type) : [tool]);
  const showFill = types.has('rectangle') || types.has('ellipse') || types.has('diamond');
  const hasLabel = selected.some((el) => 'boundTextId' in el && el.boundTextId);
  const showFont = types.has('text') || hasLabel;
  const showWidth = [...types].some((t) => t !== 'text');
  const current = currentStyle(selected, style, elements);
  const units = selectionUnits(elements, selectedIds).length;
  const grouped = selected.some((el) => el.groupIds?.length);
  const set = (patch: Partial<Style>) => changeStyle(store, patch);

  return (
    <div className="panel style-panel" aria-label="Style">
      <fieldset>
        <legend>Stroke</legend>
        <div className="swatches">
          {STROKE_COLORS.map(([name, color]) => (
            <button
              key={color}
              type="button"
              className={`swatch${current.strokeColor === color ? ' active' : ''}`}
              style={{ background: color }}
              aria-label={`Stroke ${name}`}
              aria-pressed={current.strokeColor === color}
              title={name}
              onClick={() => set({ strokeColor: color })}
            />
          ))}
        </div>
      </fieldset>

      {showFill && (
        <fieldset>
          <legend>Background</legend>
          <div className="swatches">
            {FILL_COLORS.map(([name, color]) => (
              <button
                key={color}
                type="button"
                className={`swatch${color === 'transparent' ? ' swatch-none' : ''}${current.fillColor === color ? ' active' : ''}`}
                style={color === 'transparent' ? undefined : { background: color }}
                aria-label={`Background ${name}`}
                aria-pressed={current.fillColor === color}
                title={name}
                onClick={() => set({ fillColor: color })}
              />
            ))}
          </div>
        </fieldset>
      )}

      {showWidth && (
        <fieldset>
          <legend>Stroke width</legend>
          <div className="segmented">
            {STROKE_WIDTHS.map(([name, width]) => (
              <button
                key={width}
                type="button"
                className={current.strokeWidth === width ? 'active' : ''}
                aria-label={`Stroke width ${name}`}
                aria-pressed={current.strokeWidth === width}
                title={name}
                onClick={() => set({ strokeWidth: width })}
              >
                <span className="width-sample" style={{ height: width + 1 }} />
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {showFont && (
        <fieldset>
          <legend>Font size</legend>
          <div className="segmented">
            {FONT_SIZES.map(([name, size]) => (
              <button
                key={size}
                type="button"
                className={current.fontSize === size ? 'active' : ''}
                aria-label={`Font size ${name}`}
                aria-pressed={current.fontSize === size}
                onClick={() => set({ fontSize: size })}
              >
                {name}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <fieldset>
        <legend>Look</legend>
        <div className="segmented">
          <button
            type="button"
            className={current.sketchy ? 'active' : ''}
            aria-pressed={current.sketchy}
            onClick={() => set({ sketchy: true })}
          >
            Sketchy
          </button>
          <button
            type="button"
            className={!current.sketchy ? 'active' : ''}
            aria-pressed={!current.sketchy}
            onClick={() => set({ sketchy: false })}
          >
            Clean
          </button>
        </div>
      </fieldset>

      {selected.length > 0 && (
        <fieldset>
          <legend>Actions</legend>
          <div className="segmented">
            <button
              type="button"
              aria-label="Duplicate"
              title="Duplicate (Ctrl+D)"
              onClick={() => duplicateSelected(store)}
            >
              <Icon name="copy" size={16} />
            </button>
            <button
              type="button"
              aria-label="Delete"
              title="Delete (Del)"
              onClick={() => deleteSelected(store)}
            >
              <Icon name="trash" size={16} />
            </button>
          </div>
        </fieldset>
      )}

      {(units >= 2 || grouped) && (
        <fieldset>
          <legend>Arrange</legend>
          {units >= 2 && (
            <div className="icon-grid">
              {ALIGN_BUTTONS.map(([mode, label, icon, keys]) => (
                <button
                  key={mode}
                  type="button"
                  aria-label={label}
                  title={keys ? `${label} (${keys})` : label}
                  onClick={() => alignSelected(store, mode)}
                >
                  <Icon name={icon} size={16} />
                </button>
              ))}
              <button
                type="button"
                aria-label="Distribute horizontally"
                title="Distribute horizontally (3+ items)"
                disabled={units < 3}
                onClick={() => distributeSelected(store, 'x')}
              >
                <Icon name="distributeX" size={16} />
              </button>
              <button
                type="button"
                aria-label="Distribute vertically"
                title="Distribute vertically (3+ items)"
                disabled={units < 3}
                onClick={() => distributeSelected(store, 'y')}
              >
                <Icon name="distributeY" size={16} />
              </button>
            </div>
          )}
          <div className="segmented" style={{ marginTop: units >= 2 ? 6 : 0 }}>
            {units >= 2 && (
              <button
                type="button"
                aria-label="Group"
                title="Group (Ctrl+G)"
                onClick={() => groupSelected(store)}
              >
                <Icon name="group" size={16} />
              </button>
            )}
            {grouped && (
              <button
                type="button"
                aria-label="Ungroup"
                title="Ungroup (Ctrl+Shift+G)"
                onClick={() => ungroupSelected(store)}
              >
                <Icon name="ungroup" size={16} />
              </button>
            )}
          </div>
        </fieldset>
      )}

      {selected.length > 0 && (
        <fieldset>
          <legend>Layers</legend>
          <div className="segmented">
            <button
              type="button"
              aria-label="Send to back"
              title="Send to back (Ctrl+Shift+[)"
              onClick={() => changeLayer(store, 'back')}
            >
              <Icon name="back" size={16} />
            </button>
            <button
              type="button"
              aria-label="Send backward"
              title="Send backward (Ctrl+[)"
              onClick={() => changeLayer(store, 'backward')}
            >
              <Icon name="backward" size={16} />
            </button>
            <button
              type="button"
              aria-label="Bring forward"
              title="Bring forward (Ctrl+])"
              onClick={() => changeLayer(store, 'forward')}
            >
              <Icon name="forward" size={16} />
            </button>
            <button
              type="button"
              aria-label="Bring to front"
              title="Bring to front (Ctrl+Shift+])"
              onClick={() => changeLayer(store, 'front')}
            >
              <Icon name="front" size={16} />
            </button>
          </div>
        </fieldset>
      )}
    </div>
  );
}
