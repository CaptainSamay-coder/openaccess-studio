import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Key, Trash2 } from 'lucide-react';
import type { FieldDef } from '../types';

const ROW_HEIGHT = 28;
const VISIBLE_COUNT = 22;

export const AccessDatasheet = React.memo(function AccessDatasheet({ tableName, setStatus }: { tableName: string; setStatus: (s: string) => void }) {
  const [schema, setSchema] = useState<FieldDef[]>([]);
  const [rows, setRows] = useState<Record<string, any>[]>([]);
  const [newRow, setNewRow] = useState<Record<string, any>>({});
  const [filter, setFilter] = useState('');
  const [filterInput, setFilterInput] = useState('');
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortAsc, setSortAsc] = useState(true);
  const [colWidths, setColWidths] = useState<Record<string, number>>({});
  const [activeRowIdx, setActiveRowIdx] = useState<number>(0);
  const [scrollTop, setScrollTop] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const load = async () => {
    setErrorMsg(null);
    setSchema(await window.openAccess.getTableSchema(tableName));
    setRows(await window.openAccess.getRows(tableName, 5000));
  };
  useEffect(() => { load(); }, [tableName]);

  useEffect(() => {
    const timer = window.setTimeout(() => setFilter(filterInput), 140);
    return () => window.clearTimeout(timer);
  }, [filterInput]);

  const filtered = useMemo(() => {
    const needle = filter.trim().toLocaleLowerCase();
    return rows.filter((r) => !needle || Object.values(r).some((v) => String(v ?? '').toLocaleLowerCase().includes(needle)));
  }, [rows, filter]);
  const sorted = useMemo(() => sortCol
    ? [...filtered].sort((a, b) => {
        const av = String(a[sortCol] ?? '');
        const bv = String(b[sortCol] ?? '');
        return sortAsc ? av.localeCompare(bv, undefined, { numeric: true }) : bv.localeCompare(av, undefined, { numeric: true });
      })
    : filtered, [filtered, sortCol, sortAsc]);

  const startIdx = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - 3);
  const endIdx = Math.min(sorted.length, startIdx + VISIBLE_COUNT + 6);
  const visibleRows = sorted.slice(startIdx, endIdx);

  const startResize = (colName: string, startX: number) => {
    const startW = colWidths[colName] || 150;
    const onMove = (e: MouseEvent) => {
      setColWidths((w) => ({ ...w, [colName]: Math.max(70, startW + (e.clientX - startX)) }));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleCellKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, rIdx: number, cIdx: number) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveRowIdx(Math.min(sorted.length - 1, rIdx + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveRowIdx(Math.max(0, rIdx - 1));
    } else if (e.key === 'Enter') {
      (e.target as HTMLInputElement).blur();
    } else if (e.key === 'Tab' && cIdx === schema.length - 1) {
      setActiveRowIdx(Math.min(sorted.length - 1, rIdx + 1));
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <h3 style={{ margin: 0 }}>{tableName}</h3>
          <span style={{ fontSize: 12, color: 'var(--muted)' }}>{sorted.length} records</span>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <input placeholder="Filter records..." value={filterInput} onChange={(e) => setFilterInput(e.target.value)} style={{ width: 220 }} />
          <button className="btn-sec" onClick={load}>Refresh</button>
        </div>
      </div>

      {errorMsg && (
        <div style={{ background: '#fde8e8', color: '#9b1c1c', padding: '6px 10px', borderRadius: 4, marginBottom: 8, fontSize: 12 }}>
          {errorMsg}
        </div>
      )}

      <div
        ref={containerRef}
        onScroll={(e) => setScrollTop((e.target as HTMLDivElement).scrollTop)}
        style={{ flex: 1, overflow: 'auto', border: '1px solid var(--border)', background: 'var(--surface)' }}
      >
        <div style={{ minWidth: 'max-content' }}>
          {/* Header */}
          <div style={{ display: 'flex', position: 'sticky', top: 0, zIndex: 2, background: 'var(--surface-alt)', borderBottom: '2px solid var(--border)', fontWeight: 600 }}>
            <div style={{ width: 42, padding: '5px 6px', borderRight: '1px solid var(--border)', textAlign: 'center', color: 'var(--muted)' }}>#</div>
            {schema.map((f) => {
              const w = colWidths[f.name] || 150;
              return (
                <div key={f.name} style={{ width: w, position: 'relative', borderRight: '1px solid var(--border)', padding: '5px 8px', display: 'flex', alignItems: 'center', gap: 4, userSelect: 'none' }}>
                  <span style={{ cursor: 'pointer', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} onClick={() => {
                    if (sortCol === f.name) setSortAsc(!sortAsc);
                    else { setSortCol(f.name); setSortAsc(true); }
                  }}>
                    {f.isPrimary && <Key size={11} style={{ marginRight: 4, color: '#c58b00' }} />}
                    {f.name} {sortCol === f.name ? (sortAsc ? '↑' : '↓') : ''}
                  </span>
                  <div
                    onMouseDown={(e) => startResize(f.name, e.clientX)}
                    style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 5, cursor: 'col-resize' }}
                  />
                </div>
              );
            })}
            <div style={{ width: 64, padding: '5px 6px', textAlign: 'center' }}>Del</div>
          </div>

          {/* Virtualized Spacer Top */}
          <div style={{ height: startIdx * ROW_HEIGHT }} />

          {/* Visible Rows */}
          {visibleRows.map((r, vIdx) => {
            const rIdx = startIdx + vIdx;
            const isActive = rIdx === activeRowIdx;
            return (
              <div
                key={r._rowid_}
                onClick={() => setActiveRowIdx(rIdx)}
                style={{ display: 'flex', height: ROW_HEIGHT, borderBottom: '1px solid var(--border)', background: isActive ? 'rgba(164,55,58,0.06)' : 'transparent' }}
              >
                <div style={{ width: 42, borderRight: '1px solid var(--border)', background: 'var(--surface-alt)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, color: 'var(--muted)' }}>
                  {isActive ? '▶' : rIdx + 1}
                </div>
                {schema.map((f, cIdx) => {
                  const w = colWidths[f.name] || 150;
                  return (
                    <div key={f.name} style={{ width: w, borderRight: '1px solid var(--border)', display: 'flex' }}>
                      <input
                        style={{ width: '100%', border: 'none', background: 'transparent', padding: '2px 6px', outline: 'none' }}
                        defaultValue={r[f.name] ?? ''}
                        onKeyDown={(e) => handleCellKeyDown(e, rIdx, cIdx)}
                        onBlur={async (e) => {
                          if (String(r[f.name] ?? '') !== e.target.value) {
                            try {
                              setErrorMsg(null);
                              await window.openAccess.updateRow(tableName, r._rowid_, { [f.name]: e.target.value });
                              setStatus(`Saved row ${r._rowid_}`);
                            } catch (err: any) {
                              setErrorMsg(err.message);
                              e.target.value = String(r[f.name] ?? '');
                            }
                          }
                        }}
                      />
                    </div>
                  );
                })}
                <div style={{ width: 64, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <button className="btn-sec" style={{ padding: '1px 6px' }} onClick={async () => {
                    await window.openAccess.deleteRow(tableName, r._rowid_);
                    await load();
                    setStatus(`Deleted row ${r._rowid_}`);
                  }}><Trash2 size={12} /></button>
                </div>
              </div>
            );
          })}

          {/* Virtualized Spacer Bottom */}
          <div style={{ height: Math.max(0, (sorted.length - endIdx) * ROW_HEIGHT) }} />

          {/* New Record Row (*) */}
          <div style={{ display: 'flex', height: ROW_HEIGHT, borderBottom: '1px solid var(--border)', background: 'var(--surface-alt)' }}>
            <div style={{ width: 42, borderRight: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, color: 'var(--accent)' }}>*</div>
            {schema.map((f) => {
              const w = colWidths[f.name] || 150;
              return (
                <div key={f.name} style={{ width: w, borderRight: '1px solid var(--border)', display: 'flex' }}>
                  <input
                    style={{ width: '100%', border: 'none', background: 'transparent', padding: '2px 6px', outline: 'none' }}
                    placeholder={f.accessType === 'AutoNumber' ? '(New)' : f.name}
                    disabled={f.accessType === 'AutoNumber'}
                    value={newRow[f.name] ?? ''}
                    onChange={(e) => setNewRow((p) => ({ ...p, [f.name]: e.target.value }))}
                  />
                </div>
              );
            })}
            <div style={{ width: 64, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <button className="btn-accent" style={{ padding: '2px 8px', fontSize: 11 }} onClick={async () => {
                try {
                  setErrorMsg(null);
                  await window.openAccess.insertRow(tableName, newRow);
                  setNewRow({});
                  await load();
                  setStatus('Inserted new record');
                } catch (err: any) {
                  setErrorMsg(err.message);
                }
              }}>Add</button>
            </div>
          </div>
        </div>
      </div>

      {/* Access-style Record Navigation Footer */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 4px', fontSize: 12, color: 'var(--muted)' }}>
        <button className="btn-sec" style={{ padding: '2px 6px' }} onClick={() => setActiveRowIdx(0)}>|◀</button>
        <button className="btn-sec" style={{ padding: '2px 6px' }} onClick={() => setActiveRowIdx((i) => Math.max(0, i - 1))}>◀</button>
        <span>Record {sorted.length > 0 ? activeRowIdx + 1 : 0} of {sorted.length}</span>
        <button className="btn-sec" style={{ padding: '2px 6px' }} onClick={() => setActiveRowIdx((i) => Math.min(sorted.length - 1, i + 1))}>▶</button>
        <button className="btn-sec" style={{ padding: '2px 6px' }} onClick={() => setActiveRowIdx(Math.max(0, sorted.length - 1))}>▶|</button>
      </div>
    </div>
  );
});
