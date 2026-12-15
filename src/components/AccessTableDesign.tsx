import React, { useEffect, useState } from 'react';
import { Key } from 'lucide-react';
import type { FieldDef } from '../types';

const ACCESS_TYPES = [
  'Short Text', 'Long Text', 'Number', 'Large Number', 'Date/Time',
  'Currency', 'AutoNumber', 'Yes/No', 'Hyperlink', 'Attachment', 'Calculated'
];

export const AccessTableDesign = React.memo(function AccessTableDesign({ tableName, onSaved, setStatus }: { tableName: string; onSaved: () => Promise<void>; setStatus: (s: string) => void }) {
  const [fields, setFields] = useState<FieldDef[]>([]);
  const [selectedIdx, setSelectedIdx] = useState<number>(0);
  const [confirmSave, setConfirmSave] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    window.openAccess.getTableSchema(tableName).then((s) => {
      setFields(s);
      setSelectedIdx(0);
    });
  }, [tableName]);

  const selected = fields[selectedIdx] || null;

  const saveDesign = async () => {
    setSaving(true);
    try {
      await window.openAccess.saveTableDesign(tableName, fields);
      await onSaved();
      setStatus(`Saved design for ${tableName}; matching records were preserved`);
      setConfirmSave(false);
    } catch (err: any) {
      setStatus(`Could not save design: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const togglePrimaryKey = (idx: number) => {
    setFields((arr) => arr.map((f, i) => (i === idx ? { ...f, isPrimary: !f.isPrimary } : f)));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h3 style={{ margin: 0 }}>Table Design: {tableName}</h3>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn-sec" disabled={!selected} onClick={() => selected && togglePrimaryKey(selectedIdx)}>
            <Key size={13} style={{ marginRight: 4, verticalAlign: 'middle' }} />
            Toggle Primary Key
          </button>
          <button className="btn-sec" onClick={() => setFields((f) => [...f, { name: `Field${f.length + 1}`, accessType: 'Short Text' }])}>+ Add Field</button>
          <button className="btn-accent" onClick={() => setConfirmSave(true)}>Save Design</button>
        </div>
      </div>

      {/* Top Design Grid */}
      <div style={{ flex: 1, overflow: 'auto', border: '1px solid var(--border)' }}>
        <table className="grid-table">
          <thead>
            <tr>
              <th style={{ width: 34, textAlign: 'center' }}>PK</th>
              <th>Field Name</th>
              <th>Data Type</th>
              <th>Indexed</th>
              <th>Description</th>
              <th style={{ width: 44 }}></th>
            </tr>
          </thead>
          <tbody>
            {fields.map((f, idx) => (
              <tr
                key={idx}
                onClick={() => setSelectedIdx(idx)}
                style={{ background: idx === selectedIdx ? 'rgba(164,55,58,0.08)' : 'transparent' }}
              >
                <td style={{ textAlign: 'center', cursor: 'pointer' }} onClick={() => togglePrimaryKey(idx)} title="Click to toggle Primary Key">
                  {f.isPrimary ? <Key size={14} style={{ color: '#c58b00' }} /> : ''}
                </td>
                <td><input value={f.name} onChange={(e) => setFields((arr) => arr.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))} /></td>
                <td>
                  <select style={{ width: '100%' }} value={f.accessType} onChange={(e) => setFields((arr) => arr.map((x, i) => (i === idx ? { ...x, accessType: e.target.value } : x)))}>
                    {ACCESS_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </td>
                <td><select aria-label={`Index setting for ${f.name}`} value={f.indexed || 'No'} disabled={!!f.isPrimary} onChange={(e) => setFields((arr) => arr.map((x, i) => (i === idx ? { ...x, indexed: e.target.value as FieldDef['indexed'] } : x)))}><option>No</option><option>Yes (Duplicates OK)</option><option>Yes (No Duplicates)</option></select></td>
                <td><input value={f.description ?? ''} onChange={(e) => setFields((arr) => arr.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x)))} /></td>
                <td><button className="btn-sec" onClick={() => setFields((arr) => arr.filter((_, i) => i !== idx))}>×</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Bottom Field Properties Panel */}
      {selected && (
        <div style={{ border: '1px solid var(--border)', borderRadius: 6, padding: 12, background: 'var(--surface-alt)' }}>
          <div style={{ fontWeight: 600, marginBottom: 8 }}>Field Properties — {selected.name}</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
            <label>Field Size: <input type="number" style={{ width: '100%' }} value={selected.fieldSize ?? ''} onChange={(e) => setFields((arr) => arr.map((x, i) => (i === selectedIdx ? { ...x, fieldSize: e.target.value ? Number(e.target.value) : null } : x)))} /></label>
            <label>Default Value: <input style={{ width: '100%' }} value={selected.defaultValue ?? ''} onChange={(e) => setFields((arr) => arr.map((x, i) => (i === selectedIdx ? { ...x, defaultValue: e.target.value } : x)))} /></label>
            <label>Validation Rule: <input style={{ width: '100%' }} value={selected.validationRule ?? ''} onChange={(e) => setFields((arr) => arr.map((x, i) => (i === selectedIdx ? { ...x, validationRule: e.target.value } : x)))} /></label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 16 }}>
              <input type="checkbox" checked={!!selected.required} onChange={(e) => setFields((arr) => arr.map((x, i) => (i === selectedIdx ? { ...x, required: e.target.checked } : x)))} />
              Required
            </label>
          </div>
        </div>
      )}
      {confirmSave && <div className="design-confirm-backdrop" role="presentation"><section className="design-confirm" role="alertdialog" aria-modal="true" aria-labelledby="design-confirm-title"><h3 id="design-confirm-title">Save table design?</h3><p>OpenAccess Studio will rebuild the table inside a transaction and copy data for fields that keep the same names. New required fields need a default value. Data in removed fields will be discarded.</p><div><button className="btn-sec" disabled={saving} onClick={() => setConfirmSave(false)}>Cancel</button><button className="btn-accent" disabled={saving} onClick={saveDesign}>{saving ? 'Saving…' : 'Save design'}</button></div></section></div>}
    </div>
  );
});
