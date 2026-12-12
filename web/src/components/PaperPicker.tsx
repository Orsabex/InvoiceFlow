import { useState } from 'react';
import { paperFromPicker } from '../lib/printSettings.ts';
import { parsePaper, MIN_ROLL_MM, MAX_ROLL_MM } from '../lib/render.ts';

const PRESETS: [string, string][] = [['a4', 'A4 sheet'], ['a5', 'A5 sheet'], ['roll:58', 'Roll 58 mm'], ['roll:80', 'Roll 80 mm']];

/** Any paper: A4, A5, common receipt rolls, or ANY custom roll width in mm. Calls onChange only with a VALID paper id. */
export default function PaperPicker({ value, onChange, label = 'Paper' }: { value: string; onChange: (id: string) => void; label?: string }) {
  const isPreset = PRESETS.some(([id]) => id === value);
  const [mode, setMode] = useState(isPreset ? value : 'custom');
  const [custom, setCustom] = useState(() => { const p = parsePaper(value); return !isPreset && p.kind === 'roll' ? String(p.mm) : ''; });
  const [err, setErr] = useState('');
  const apply = (preset: string, mm: string) => { const r = paperFromPicker(preset, mm); if (r.ok) { setErr(''); onChange(r.id); } else if (mm) setErr(r.error); };
  return (
    <div style={{ marginBottom: 8 }}>
      <label>{label}</label>
      <select value={mode} onChange={e => { setMode(e.target.value); apply(e.target.value, custom); }} style={{ width: '100%', minHeight: 44 }}>
        {PRESETS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        <option value="custom">Custom roll width…</option>
      </select>
      {mode === 'custom' && (
        <div style={{ marginTop: 6 }}>
          <label>Roll width (mm, {MIN_ROLL_MM}–{MAX_ROLL_MM})</label>
          <input inputMode="numeric" value={custom} onChange={e => { setCustom(e.target.value); apply('custom', e.target.value); }} />
        </div>
      )}
      {err && <div className="err">{err}</div>}
    </div>
  );
}
