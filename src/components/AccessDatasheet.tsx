import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Key, Plus, Trash2, X } from 'lucide-react';
import type { FieldDef } from '../types';

const ROW_HEIGHT = 28;
const PAGE_SIZE = 200;
const VISIBLE_COUNT = 22;

function booleanValue(value: unknown): boolean {
  if (value === true || value === 1 || value === -1) return true;
  return ['true', 'yes', 'y', '1', '-1', 'on'].includes(String(value ?? '').trim().toLocaleLowerCase('en-US'));
}

export const AccessDatasheet = React.memo(function AccessDatasheet({ tableName, setStatus, fieldAddRequest }: { tableName: string; setStatus: (s: string) => void; fieldAddRequest?: { sequence: number; accessType: string } | null }) {
  const [schema, setSchema] = useState<FieldDef[]>([]);
  const [rows, setRows] = useState<Record<string, any>[]>([]);
  const [newRow, setNewRow] = useState<Record<string, any>>({});
  const [filterInput, setFilterInput] = useState('');
  const [filter, setFilter] = useState('');
  const [sortCol, setSortCol] = useState('');
  const [sortAsc, setSortAsc] = useState(true);
  const [colWidths, setColWidths] = useState<Record<string, number>>({});
  const [page, setPage] = useState(0);
  const [totalRows, setTotalRows] = useState(0);
  const [activeRowIdx, setActiveRowIdx] = useState(0);
  const [scrollTop, setScrollTop] = useState(0);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [addFieldOpen, setAddFieldOpen] = useState(false);
  const [newFieldName, setNewFieldName] = useState('Field1');
  const [newFieldType, setNewFieldType] = useState('Short Text');
  const containerRef = useRef<HTMLDivElement>(null);
  const scrollFrameRef = useRef<number | null>(null);
  const pendingScrollTopRef = useRef(0);

  const loadPage = useCallback(async (targetPage: number) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const result = await window.openAccess.getDatasheetPage(tableName, PAGE_SIZE, targetPage * PAGE_SIZE, sortCol, sortAsc, filter);
      const lastPage = Math.max(0, Math.ceil(result.total / PAGE_SIZE) - 1);
      setTotalRows(result.total);
      if (targetPage > lastPage) {
        setPage(lastPage);
        return;
      }
      setRows(result.rows);
      setActiveRowIdx((current) => result.rows.length ? Math.min(current, result.rows.length - 1) : 0);
    } catch (error: any) {
      setErrorMsg(error?.message || 'Could not load table records.');
    } finally {
      setLoading(false);
    }
  }, [tableName, sortCol, sortAsc, filter]);

  useEffect(() => {
    let current = true;
    window.openAccess.getTableSchema(tableName).then((fields) => {
      if (current) setSchema(fields);
    }).catch((error: any) => {
      if (current) setErrorMsg(error?.message || 'Could not load the table design.');
    });
    return () => { current = false; };
  }, [tableName]);

  useEffect(() => {
    if (!fieldAddRequest) return;
    setNewFieldType(fieldAddRequest.accessType);
    setNewFieldName(`Field${schema.length}`);
    setAddFieldOpen(true);
  }, [fieldAddRequest?.sequence]);

  useEffect(() => { void loadPage(page); }, [loadPage, page]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFilter(filterInput.trim());
      setPage(0);
      setActiveRowIdx(0);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [filterInput]);
  useEffect(() => {
    setScrollTop(0);
    if (containerRef.current) containerRef.current.scrollTop = 0;
  }, [page, filter, sortCol, sortAsc]);
  useEffect(() => () => {
    if (scrollFrameRef.current !== null) window.cancelAnimationFrame(scrollFrameRef.current);
  }, []);

  const pageCount = Math.max(1, Math.ceil(totalRows / PAGE_SIZE));
  const startIdx = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - 3);
  const endIdx = Math.min(rows.length, startIdx + VISIBLE_COUNT + 6);
  const visibleRows = rows.slice(startIdx, endIdx);

  const startResize = (colName: string, startX: number) => {
    const startW = colWidths[colName] || 150;
    const onMove = (e: MouseEvent) => setColWidths((widths) => ({ ...widths, [colName]: Math.max(70, startW + (e.clientX - startX)) }));
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleCellKeyDown = (event: React.KeyboardEvent<HTMLInputElement>, rowIdx: number, colIdx: number) => {
    if (event.key === 'ArrowDown' && rowIdx < rows.length - 1) {
      event.preventDefault();
      setActiveRowIdx(rowIdx + 1);
    } else if (event.key === 'ArrowDown' && page < pageCount - 1) {
      event.preventDefault();
      setPage((current) => current + 1);
      setActiveRowIdx(0);
    } else if (event.key === 'ArrowUp' && rowIdx > 0) {
      event.preventDefault();
      setActiveRowIdx(rowIdx - 1);
    } else if (event.key === 'ArrowUp' && page > 0) {
      event.preventDefault();
      setPage((current) => current - 1);
      setActiveRowIdx(PAGE_SIZE - 1);
    } else if (event.key === 'Enter') {
      (event.target as HTMLInputElement).blur();
    } else if (event.key === 'Tab' && colIdx === schema.length - 1 && rowIdx === rows.length - 1 && page < pageCount - 1) {
      setPage((current) => current + 1);
      setActiveRowIdx(0);
    }
  };

  const goToRecord = (recordIndex: number) => {
    if (!totalRows) return;
    const safeIndex = Math.max(0, Math.min(totalRows - 1, recordIndex));
    setPage(Math.floor(safeIndex / PAGE_SIZE));
    setActiveRowIdx(safeIndex % PAGE_SIZE);
  };

  const addField = async () => {
    const name = newFieldName.trim();
    if (!name) {
      setErrorMsg('Enter a name for the new field.');
      return;
    }
    if (schema.some((field) => field.name.toLowerCase() === name.toLowerCase())) {
      setErrorMsg(`A field named “${name}” already exists.`);
      return;
    }
    try {
      setLoading(true);
      setErrorMsg(null);
      const nextSchema = await window.openAccess.saveTableDesign(tableName, [
        ...schema,
        { name, accessType: newFieldType, required: false }
      ]);
      setSchema(nextSchema);
      setAddFieldOpen(false);
      setNewFieldName(`Field${nextSchema.length}`);
      setStatus(`Added ${name} to ${tableName}`);
    } catch (error: any) {
      setErrorMsg(error?.message || 'Could not add the field.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="datasheet-shell">
      <div className="datasheet-toolbar">
        <div className="datasheet-heading">
          <h3>{tableName}</h3>
          <span>{totalRows.toLocaleString()} {filter ? 'matching ' : ''}records{loading ? ' · Loading…' : ''}</span>
        </div>
        <div className="datasheet-tools">
          <input aria-label="Filter all records" placeholder="Search all records…" value={filterInput} onChange={(event) => setFilterInput(event.target.value)} />
          <button className="btn-sec" disabled={loading} onClick={() => void loadPage(page)}>Refresh</button>
        </div>
      </div>

      {errorMsg && <div className="datasheet-error" role="alert">{errorMsg}</div>}

      <div
        ref={containerRef}
        className="datasheet-grid-scroll"
        onScroll={(event) => {
          pendingScrollTopRef.current = (event.target as HTMLDivElement).scrollTop;
          if (scrollFrameRef.current !== null) return;
          scrollFrameRef.current = window.requestAnimationFrame(() => {
            scrollFrameRef.current = null;
            setScrollTop(pendingScrollTopRef.current);
          });
        }}
      >
        <div className="datasheet-grid-width">
          <div className="datasheet-grid-header">
            <div className="datasheet-row-number">#</div>
            {schema.map((field) => {
              const width = colWidths[field.name] || 150;
              const selected = sortCol === field.name;
              return (
                <div key={field.name} className={`datasheet-column-header ${field.isPrimary ? 'datasheet-primary-header' : ''}`} style={{ width }}>
                  <button type="button" className="datasheet-sort" aria-label={`Sort by ${field.name}${selected ? (sortAsc ? ', ascending' : ', descending') : ''}`} title={`Sort by ${field.name}`} onClick={() => {
                    setSortCol(field.name);
                    setSortAsc(selected ? !sortAsc : true);
                    setPage(0);
                    setActiveRowIdx(0);
                  }}>
                    {field.isPrimary && <Key size={11} className="datasheet-primary-key" />}
                    <span>{field.name}</span>{selected && <span aria-hidden="true">{sortAsc ? '↑' : '↓'}</span>}
                  </button>
                  <div className="datasheet-resize-handle" role="separator" aria-orientation="vertical" aria-label={`Resize ${field.name} column`} onMouseDown={(event) => startResize(field.name, event.clientX)} />
                </div>
              );
            })}
            <div className="datasheet-add-field-header">
              {addFieldOpen ? (
                <form className="datasheet-add-field-form" onSubmit={(event) => { event.preventDefault(); void addField(); }}>
                  <select aria-label="New field type" value={newFieldType} onChange={(event) => setNewFieldType(event.target.value)}>
                    {['Short Text', 'Long Text', 'Number', 'Date/Time', 'Currency', 'Yes/No', 'Hyperlink'].map((type) => <option key={type} value={type}>{type}</option>)}
                  </select>
                  <input aria-label="New field name" value={newFieldName} onChange={(event) => setNewFieldName(event.target.value)} onKeyDown={(event) => event.stopPropagation()} />
                  <button type="submit" aria-label="Add field" title="Add field" disabled={loading}><Check size={14} /></button>
                  <button type="button" aria-label="Cancel adding field" title="Cancel" onClick={() => setAddFieldOpen(false)}><X size={14} /></button>
                </form>
              ) : (
                <button type="button" className="datasheet-add-field-trigger" onClick={() => { setNewFieldName(`Field${schema.length}`); setAddFieldOpen(true); }}><Plus size={13} />Click to Add</button>
              )}
            </div>
            <div className="datasheet-delete-header">Delete</div>
          </div>

          <div style={{ height: startIdx * ROW_HEIGHT }} />
          {visibleRows.map((row, visibleIndex) => {
            const rowIndex = startIdx + visibleIndex;
            const isActive = rowIndex === activeRowIdx;
            const absoluteIndex = page * PAGE_SIZE + rowIndex;
            return (
              <div key={row._rowid_} className={`datasheet-row ${isActive ? 'active' : ''}`} onClick={() => setActiveRowIdx(rowIndex)}>
                <div className="datasheet-row-number">{isActive ? '▶' : (absoluteIndex + 1).toLocaleString()}</div>
                {schema.map((field, columnIndex) => (
                  <div key={field.name} className="datasheet-cell" style={{ width: colWidths[field.name] || 150 }}>
                    {field.accessType === 'Yes/No' ? (
                      <input
                        type="checkbox"
                        className="datasheet-boolean"
                        aria-label={`${field.name}, record ${absoluteIndex + 1}`}
                        checked={booleanValue(row[field.name])}
                        onChange={async (event) => {
                          const value = event.target.checked;
                          setErrorMsg(null);
                          setRows((current) => current.map((record, index) => index === rowIndex ? { ...record, [field.name]: value } : record));
                          try {
                            await window.openAccess.updateRow(tableName, row._rowid_, { [field.name]: value }, row);
                            setStatus(`Saved ${field.name} for record ${absoluteIndex + 1}`);
                            await loadPage(page);
                          } catch (error: any) {
                            await loadPage(page);
                            setErrorMsg(error?.message || 'Could not save this field.');
                          }
                        }}
                      />
                    ) : (
                      <input
                        aria-label={`${field.name}, record ${absoluteIndex + 1}`}
                        defaultValue={row[field.name] ?? ''}
                        onKeyDown={(event) => handleCellKeyDown(event, rowIndex, columnIndex)}
                        onBlur={async (event) => {
                          if (String(row[field.name] ?? '') === event.target.value) return;
                          try {
                            setErrorMsg(null);
                            await window.openAccess.updateRow(tableName, row._rowid_, { [field.name]: event.target.value }, row);
                            setStatus(`Saved record ${absoluteIndex + 1}`);
                            await loadPage(page);
                          } catch (error: any) {
                            setErrorMsg(error?.message || 'Could not save this field.');
                            event.target.value = String(row[field.name] ?? '');
                          }
                        }}
                      />
                    )}
                  </div>
                ))}
                <div className="datasheet-cell datasheet-add-field-cell" aria-hidden="true" />
                <div className="datasheet-delete-cell">
                  <button className="btn-sec" title={`Delete record ${absoluteIndex + 1}`} aria-label={`Delete record ${absoluteIndex + 1}`} onClick={async () => {
                    try {
                      await window.openAccess.deleteRow(tableName, row._rowid_, row);
                      setStatus(`Deleted record ${absoluteIndex + 1}`);
                      if (rows.length === 1 && page > 0) setPage((current) => current - 1);
                      else await loadPage(page);
                    } catch (error: any) {
                      setErrorMsg(error?.message || 'Could not delete this record.');
                    }
                  }}><Trash2 size={13} /></button>
                </div>
              </div>
            );
          })}
          <div style={{ height: Math.max(0, (rows.length - endIdx) * ROW_HEIGHT) }} />

          <div className="datasheet-row datasheet-new-row">
            <div className="datasheet-row-number">*</div>
            {schema.map((field) => (
              <div key={field.name} className="datasheet-cell" style={{ width: colWidths[field.name] || 150 }}>
                {field.accessType === 'Yes/No' ? (
                  <input
                    type="checkbox"
                    className="datasheet-boolean"
                    aria-label={`New record, ${field.name}`}
                    checked={booleanValue(Object.prototype.hasOwnProperty.call(newRow, field.name) ? newRow[field.name] : field.defaultValue)}
                    onChange={(event) => setNewRow((previous) => ({ ...previous, [field.name]: event.target.checked }))}
                  />
                ) : (
                  <input
                    aria-label={`New record, ${field.name}`}
                    placeholder={field.accessType === 'AutoNumber' ? '(New)' : field.name}
                    disabled={field.accessType === 'AutoNumber'}
                    value={newRow[field.name] ?? ''}
                    onChange={(event) => setNewRow((previous) => ({ ...previous, [field.name]: event.target.value }))}
                  />
                )}
              </div>
            ))}
            <div className="datasheet-cell datasheet-add-field-cell" aria-hidden="true" />
            <div className="datasheet-delete-cell">
              <button className="btn-accent" disabled={loading} onClick={async () => {
                try {
                  setErrorMsg(null);
                  await window.openAccess.insertRow(tableName, newRow);
                  setNewRow({});
                  const lastPage = Math.floor(totalRows / PAGE_SIZE);
                  setPage(lastPage);
                  setActiveRowIdx(0);
                  // When the new row fits on the current page (especially the first
                  // record, where page remains 0), changing `page` does not trigger
                  // the page-loading effect. Refresh explicitly so the inserted row
                  // and updated record count appear immediately.
                  if (lastPage === page) await loadPage(lastPage);
                  setStatus('Inserted new record');
                } catch (error: any) {
                  setErrorMsg(error?.message || 'Could not add this record.');
                }
              }}>Add</button>
            </div>
          </div>
        </div>
      </div>

      <div className="datasheet-footer">
        <div className="datasheet-record-nav">
          <button className="btn-sec" disabled={!totalRows} title="First record" onClick={() => goToRecord(0)}>|◀</button>
          <button className="btn-sec" disabled={!totalRows || (page === 0 && activeRowIdx === 0)} title="Previous record" onClick={() => goToRecord(page * PAGE_SIZE + activeRowIdx - 1)}>◀</button>
          <span>Record {totalRows ? (page * PAGE_SIZE + activeRowIdx + 1).toLocaleString() : 0} of {totalRows.toLocaleString()}</span>
          <button className="btn-sec" disabled={!totalRows || page * PAGE_SIZE + activeRowIdx >= totalRows - 1} title="Next record" onClick={() => goToRecord(page * PAGE_SIZE + activeRowIdx + 1)}>▶</button>
          <button className="btn-sec" disabled={!totalRows} title="Last record" onClick={() => goToRecord(totalRows - 1)}>▶|</button>
        </div>
        <div className="datasheet-page-nav" aria-label="Datasheet pages">
          <button className="btn-sec" disabled={page === 0 || loading} title="First page" onClick={() => { setPage(0); setActiveRowIdx(0); }}>«</button>
          <button className="btn-sec" disabled={page === 0 || loading} title="Previous page" onClick={() => { setPage((current) => Math.max(0, current - 1)); setActiveRowIdx(0); }}>‹</button>
          <span>Page {page + 1} of {pageCount}</span>
          <button className="btn-sec" disabled={page >= pageCount - 1 || loading} title="Next page" onClick={() => { setPage((current) => Math.min(pageCount - 1, current + 1)); setActiveRowIdx(0); }}>›</button>
          <button className="btn-sec" disabled={page >= pageCount - 1 || loading} title="Last page" onClick={() => { setPage(pageCount - 1); setActiveRowIdx(0); }}>»</button>
        </div>
      </div>
    </div>
  );
});
