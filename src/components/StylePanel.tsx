import {
  alignSelected,
  changeLayer,
  changeStyle,
  deleteSelected,
  distributeSelected,
  duplicateSelected,
  groupSelected,
  previewStyle,
  ungroupSelected,
} from '../actions';
import { selectionUnits } from '../arrange';
import { store, useAppState } from '../appStore';
import { ARROWHEADS, endHead, startHead } from '../elements';
import type {
  AlignMode,
  Arrowhead,
  FillStyle,
  StrokeStyle,
  Style,
  TextAlign,
  Tool,
  WhiteboardElement,
} from '../types';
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

const STROKE_STYLE_LABELS: [StrokeStyle, string][] = [
  ['solid', 'Solid'],
  ['dashed', 'Dashed'],
  ['dotted', 'Dotted'],
];

const FILL_STYLE_LABELS: [FillStyle, string][] = [
  ['hachure', 'Hachure'],
  ['cross-hatch', 'Cross'],
  ['zigzag', 'Zigzag'],
  ['solid', 'Solid'],
];

const ARROWHEAD_LABELS: Record<Arrowhead, string> = {
  arrow: 'Arrow',
  triangle: 'Triangle',
  triangle_outline: 'Triangle (outline)',
  bar: 'Bar',
  circle: 'Dot',
  circle_outline: 'Circle (outline)',
  diamond: 'Diamond',
  diamond_outline: 'Diamond (outline)',
};

const TEXT_ALIGN_LABELS: [TextAlign, string][] = [
  ['left', 'Left'],
  ['center', 'Center'],
  ['right', 'Right'],
];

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
  const linear = el.type === 'line' || el.type === 'arrow' ? el : null;
  return {
    strokeColor: el.strokeColor,
    fillColor: el.fillColor,
    strokeWidth: el.strokeWidth,
    sketchy: el.sketchy,
    fontSize: el.type === 'text' ? el.fontSize : label?.type === 'text' ? label.fontSize : style.fontSize,
    strokeStyle: el.strokeStyle ?? 'solid',
    fillStyle: el.fillStyle ?? 'hachure',
    opacity: el.opacity ?? 100,
    rounded: 'rounded' in el ? el.rounded === true : style.rounded,
    curved: linear ? linear.curved === true : style.curved,
    startArrowhead: linear ? startHead(linear) : style.startArrowhead,
    endArrowhead: linear ? endHead(linear) : style.endArrowhead,
    textAlign: el.type === 'text' ? (el.textAlign ?? 'left') : style.textAlign,
  };
}

function ArrowheadSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Arrowhead | null;
  onChange: (v: Arrowhead | null) => void;
}) {
  return (
    <label className="select-row">
      <span>{label}</span>
      <select
        aria-label={`${label} arrowhead`}
        value={value ?? 'none'}
        onChange={(e) => onChange(e.target.value === 'none' ? null : (e.target.value as Arrowhead))}
      >
        <option value="none">None</option>
        {ARROWHEADS.map((h) => (
          <option key={h} value={h}>
            {ARROWHEAD_LABELS[h]}
          </option>
        ))}
      </select>
    </label>
  );
}

export function StylePanel() {
  const { elements, selectedIds, tool, style } = useAppState();
  const selected = elements.filter((el) => selectedIds.includes(el.id));
  if (selected.length === 0 && !DRAWING_TOOLS.includes(tool)) return null;

  const types = new Set<string>(selected.length > 0 ? selected.map((el) => el.type) : [tool]);
  const showFill = types.has('rectangle') || types.has('ellipse') || types.has('diamond');
  const hasLabel = selected.some((el) => 'boundTextId' in el && el.boundTextId);
  const showFont = types.has('text') || hasLabel;
  const showWidth = [...types].some((t) => t !== 'text' && t !== 'image');
  const showStrokeStyle = [...types].some((t) => t !== 'text' && t !== 'freedraw' && t !== 'image');
  const onlyImages = [...types].every((t) => t === 'image');
  const showEdges = types.has('rectangle') || types.has('diamond');
  const showLineOptions = types.has('arrow') || types.has('line');
  const freeText = selected.some((el) => el.type === 'text' && !el.containerId) || tool === 'text';
  const current = currentStyle(selected, style, elements);
  const units = selectionUnits(elements, selectedIds).length;
  const grouped = selected.some((el) => el.groupIds?.length);
  const set = (patch: Partial<Style>) => changeStyle(store, patch);

  return (
    <div className="panel style-panel" aria-label="Style">
      {!onlyImages && (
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
      )}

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

      {showFill && current.sketchy && (
        <fieldset>
          <legend>Fill style</legend>
          <div className="segmented compact">
            {FILL_STYLE_LABELS.map(([value, name]) => (
              <button
                key={value}
                type="button"
                className={current.fillStyle === value ? 'active' : ''}
                aria-label={`Fill ${name}`}
                aria-pressed={current.fillStyle === value}
                onClick={() => set({ fillStyle: value })}
              >
                {name}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {showStrokeStyle && (
        <fieldset>
          <legend>Stroke style</legend>
          <div className="segmented">
            {STROKE_STYLE_LABELS.map(([value, name]) => (
              <button
                key={value}
                type="button"
                className={current.strokeStyle === value ? 'active' : ''}
                aria-label={`Stroke ${name}`}
                aria-pressed={current.strokeStyle === value}
                onClick={() => set({ strokeStyle: value })}
              >
                <span className={`dash-sample dash-${value}`} />
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {showEdges && (
        <fieldset>
          <legend>Edges</legend>
          <div className="segmented">
            <button
              type="button"
              className={!current.rounded ? 'active' : ''}
              aria-label="Sharp edges"
              aria-pressed={!current.rounded}
              onClick={() => set({ rounded: false })}
            >
              Sharp
            </button>
            <button
              type="button"
              className={current.rounded ? 'active' : ''}
              aria-label="Round edges"
              aria-pressed={current.rounded}
              onClick={() => set({ rounded: true })}
            >
              Round
            </button>
          </div>
        </fieldset>
      )}

      {showLineOptions && (
        <fieldset>
          <legend>Line</legend>
          <div className="segmented">
            <button
              type="button"
              className={!current.curved ? 'active' : ''}
              aria-label="Straight lines"
              aria-pressed={!current.curved}
              onClick={() => set({ curved: false })}
            >
              Straight
            </button>
            <button
              type="button"
              className={current.curved ? 'active' : ''}
              aria-label="Curved lines"
              aria-pressed={current.curved}
              title="Smooth curve through the points of lines with bends"
              onClick={() => set({ curved: true })}
            >
              Curved
            </button>
          </div>
          {(types.has('arrow') || selected.length > 0) && (
            <div className="arrowheads">
              <ArrowheadSelect
                label="Start"
                value={current.startArrowhead}
                onChange={(v) => set({ startArrowhead: v })}
              />
              <ArrowheadSelect
                label="End"
                value={current.endArrowhead}
                onChange={(v) => set({ endArrowhead: v })}
              />
            </div>
          )}
        </fieldset>
      )}

      {freeText && (
        <fieldset>
          <legend>Text align</legend>
          <div className="segmented">
            {TEXT_ALIGN_LABELS.map(([value, name]) => (
              <button
                key={value}
                type="button"
                className={current.textAlign === value ? 'active' : ''}
                aria-label={`Align text ${name}`}
                aria-pressed={current.textAlign === value}
                onClick={() => set({ textAlign: value })}
              >
                {name}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <fieldset>
        <legend>Opacity {current.opacity}%</legend>
        <input
          type="range"
          className="opacity-slider"
          aria-label="Opacity"
          min={0}
          max={100}
          step={10}
          value={current.opacity}
          onChange={(e) => previewStyle(store, { opacity: Number(e.target.value) })}
          onPointerUp={(e) => set({ opacity: Number(e.currentTarget.value) })}
          onKeyUp={(e) => set({ opacity: Number(e.currentTarget.value) })}
        />
      </fieldset>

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

      {!onlyImages && (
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
      )}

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
