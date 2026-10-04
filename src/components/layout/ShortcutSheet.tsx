import { Drawer } from '../ui/Drawer';
import { Kbd } from '../ui/Kbd';

const SHORTCUTS: [string, string][] = [
  ['Space', 'Run or pause the simulation'],
  ['S', 'Step one tick'],
  ['R', 'Restart the run'],
  ['?', 'Show this sheet'],
  ['Ctrl/Cmd + K', 'Open the command palette'],
  ['Esc', 'Deselect the robot, close dialogs'],
  ['+ / -', 'Zoom the arena in or out'],
  ['Arrow keys', 'Pan the arena (when it has focus)'],
  ['0', 'Reset the arena view'],
  ['J / K / L', 'Replay: back, pause, forward'],
  [', / .', 'Replay: one tick back or forward'],
];

const GESTURES: [string, string, string][] = [
  ['Drag the arena', 'Pan', 'Arrow keys'],
  ['Wheel or pinch', 'Zoom at the pointer', '+ and -'],
  ['Double-click or double-tap', 'Reset the view', '0'],
  ['Click or tap a robot', 'Select it and show its range and last message', 'Robot list in Inspect'],
  ['Right-click or long-press empty arena', 'Drop food, add an obstacle, clear scent, spawn a robot', 'Arena tools in Inspect'],
  ['Shift-drag', 'Paint food or obstacles with the brush', 'Arena tools in Inspect'],
  ['Drag the float32 | 8-bit divider', 'Compare full precision with 8-bit', 'Divider slider in View'],
  ['Drag or swipe the replay timeline', 'Scrub to a tick', 'J, K, L, comma, full stop'],
];

export function ShortcutSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Drawer open={open} onClose={onClose} title="Shortcuts and gestures" width={560}>
      <h3 className="micro text-muted">Keyboard</h3>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        {SHORTCUTS.map(([k, d]) => (
          <div key={k} className="contents">
            <dt>
              <Kbd>{k}</Kbd>
            </dt>
            <dd className="m-0 text-muted">{d}</dd>
          </div>
        ))}
      </dl>
      <h3 className="micro mt-7 text-muted">Gestures (mouse, touch, pen)</h3>
      <p className="mt-1 text-sm text-muted">Every gesture has a button or key that does the same thing.</p>
      <table className="data-table mt-3">
        <thead>
          <tr>
            <th>Gesture</th>
            <th>Does</th>
            <th>Without a pointer</th>
          </tr>
        </thead>
        <tbody>
          {GESTURES.map(([g, d, alt]) => (
            <tr key={g} className="align-top">
              <td className="font-medium">{g}</td>
              <td className="text-muted">{d}</td>
              <td className="text-muted">{alt}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Drawer>
  );
}
