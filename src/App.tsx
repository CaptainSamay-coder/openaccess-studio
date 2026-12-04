import React, { useEffect, useState } from 'react';
import {
  Database, FolderOpen, Plus, Save, Trash2, RefreshCw, Table2, FileCode2,
  LayoutTemplate, FileText, Play, Moon, Sun, GitBranch, Download, Upload,
  Wrench, HelpCircle, X, ChevronDown, ChevronRight, Search, Users, Shield, Star, LogIn
} from 'lucide-react';
import type { DbInfo, ObjectKind, OpenTab } from './types';
import { AccessDatasheet } from './components/AccessDatasheet';
import { AccessTableDesign } from './components/AccessTableDesign';

const BASE_RIBBON_TABS = ['File', 'Home', 'Create', 'External Data', 'Database Tools', 'Admin', 'Help'] as const;
type RibbonTab = (typeof BASE_RIBBON_TABS)[number] | 'Table Fields';

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [ribbonTab, setRibbonTab] = useState<RibbonTab>('Home');
  const [dbInfo, setDbInfo] = useState<DbInfo | null>(null);
  const [tabs, setTabs] = useState<OpenTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [navSearch, setNavSearch] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [statusMsg, setStatusMsg] = useState('Ready');
  const [nameModal, setNameModal] = useState<{ title: string; value: string; onConfirm: (val: string) => Promise<void> } | null>(null);
  const [confirmModal, setConfirmModal] = useState<{ message: string; onConfirm: () => Promise<void> } | null>(null);
  const [usersModal, setUsersModal] = useState<boolean>(false);
  const [loginModal, setLoginModal] = useState<boolean>(false);
  const [reviewModal, setReviewModal] = useState<boolean>(false);
  const [currentUser, setCurrentUser] = useState<{ email: string; role: string } | null>(null);
  const [changePwModal, setChangePwModal] = useState<boolean>(false);
  const [adminUnlocked, setAdminUnlocked] = useState<boolean>(false);
  const [adminPassInput, setAdminPassInput] = useState<string>('');
  const [adminError, setAdminError] = useState<string>('');
  const [adminCooldown, setAdminCooldown] = useState<number>(0);
  const [adminUsers, setAdminUsers] = useState<any[]>([]);
  const [adminReviews, setAdminReviews] = useState<any[]>([]);
  const [queryWizardOpen, setQueryWizardOpen] = useState<boolean>(false);
  const [sbUrl, setSbUrl] = useState<string>(() => localStorage.getItem('oa_sb_url') || '');
  const [sbKey, setSbKey] = useState<string>(() => localStorage.getItem('oa_sb_key') || '');

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // 5-hour (18,000,000 ms) inactivity auto-lock
  useEffect(() => {
    if (!currentUser && !adminUnlocked) return;
    let timer: ReturnType<typeof setTimeout>;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        setCurrentUser(null);
        setAdminUnlocked(false);
        setAdminPassInput('');
        setStatusMsg('Session locked after 5 hours of inactivity');
      }, 5 * 60 * 60 * 1000);
    };
    reset();
    window.addEventListener('mousemove', reset);
    window.addEventListener('keydown', reset);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('mousemove', reset);
      window.removeEventListener('keydown', reset);
    };
  }, [currentUser, adminUnlocked]);

  const refreshDb = async () => {
    try {
      const info = await window.openAccess.getDatabaseInfo();
      setDbInfo(info);
    } catch {
      setDbInfo(null);
    }
  };

  const openTab = (tab: OpenTab) => {
    setTabs((prev) => (prev.some((t) => t.id === tab.id) ? prev : [...prev, tab]));
    setActiveTabId(tab.id);
  };

  const closeTab = (id: string) => {
    setTabs((prev) => {
      const next = prev.filter((t) => t.id !== id);
      if (activeTabId === id) setActiveTabId(next[next.length - 1]?.id ?? null);
      return next;
    });
  };

  const handleNewDb = async () => {
    const info = await window.openAccess.createDatabase();
    if (info) {
      setDbInfo(info);
      setTabs([]);
      setActiveTabId(null);
      setStatusMsg(`Created ${info.name}`);
    }
  };

  const handleOpenDb = async () => {
    const info = await window.openAccess.openDatabase();
    if (info) {
      setDbInfo(info);
      setTabs([]);
      setActiveTabId(null);
      setStatusMsg(`Opened ${info.name}`);
    }
  };

  const handleCloseDb = async () => {
    await window.openAccess.closeDatabase();
    setDbInfo(null);
    setTabs([]);
    setActiveTabId(null);
    setStatusMsg('Database closed');
  };

  const handleNewTable = () => {
    if (!dbInfo) return;
    setNameModal({
      title: 'Create New Table',
      value: `Table${dbInfo.tables.length + 1}`,
      onConfirm: async (name) => {
        try {
          await window.openAccess.createTable(name, [
            { name: 'ID', accessType: 'AutoNumber', isPrimary: true },
            { name: 'Title', accessType: 'Short Text', required: false }
          ]);
          await refreshDb();
          openTab({ id: `design:${name}`, title: `${name} (Design)`, type: 'table-design', name });
          setStatusMsg(`Created table ${name}`);
        } catch (err: any) {
          setStatusMsg(`Error creating table: ${err.message}`);
        }
      }
    });
  };

  const handleNewObject = (kind: ObjectKind, label: string, defaultDef: any) => {
    if (!dbInfo) return;
    setNameModal({
      title: `Create New ${label}`,
      value: `${label}${dbInfo.objects.filter((o) => o.kind === kind).length + 1}`,
      onConfirm: async (name) => {
        try {
          await window.openAccess.saveObject(kind, name, defaultDef);
          await refreshDb();
          openTab({ id: `${kind}:${name}`, title: name, type: kind, name });
          setStatusMsg(`Created ${label} ${name}`);
        } catch (err: any) {
          setStatusMsg(`Error creating ${label}: ${err.message}`);
        }
      }
    });
  };

  const activeTab = tabs.find((t) => t.id === activeTabId) || null;
  const isTableActive = activeTab && (activeTab.type === 'table-datasheet' || activeTab.type === 'table-design');
  const visibleRibbonTabs: RibbonTab[] = isTableActive ? [...BASE_RIBBON_TABS, 'Table Fields'] : [...BASE_RIBBON_TABS];

  return (
    <div className="app-shell">
      <div className="titlebar">
        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <img src="./app-icon.png" alt="OpenAccess Studio" style={{ height: 22, width: 22, objectFit: 'cover', borderRadius: 4 }} />
          OpenAccess Studio {dbInfo ? `— ${dbInfo.name}` : ''}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {currentUser ? (
            <>
              <button className="btn-sec" onClick={() => setChangePwModal(true)}>Change Password</button>
              <button className="btn-sec" onClick={() => setCurrentUser(null)} title="Sign Out">{currentUser.email} (Sign Out)</button>
            </>
          ) : (
            <button className="btn-sec" disabled={!dbInfo} onClick={() => setLoginModal(true)}><LogIn size={13} style={{ marginRight: 4, verticalAlign: 'middle' }} />Sign In</button>
          )}
          <button className="btn-sec" onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))} title="Toggle Theme">
            {theme === 'light' ? <Moon size={14} /> : <Sun size={14} />}
          </button>
        </div>
      </div>

      <div className="ribbon-tabs">
        {visibleRibbonTabs.map((t) => (
          <button key={t} className={`ribbon-tab ${ribbonTab === t ? 'active' : ''}`} onClick={() => setRibbonTab(t)}>
            {t}
          </button>
        ))}
      </div>

      <div className="ribbon-bar">
        {ribbonTab === 'File' && (
          <>
            <button className="ribbon-btn" onClick={handleNewDb}><Plus size={16} />New DB</button>
            <button className="ribbon-btn" onClick={handleOpenDb}><FolderOpen size={16} />Open DB</button>
            <button className="ribbon-btn" disabled={!dbInfo} onClick={handleCloseDb}><X size={16} />Close DB</button>
            <div className="ribbon-sep" />
            <button className="ribbon-btn" disabled={!dbInfo} onClick={async () => {
              const b = await window.openAccess.backupDatabase();
              if (b) setStatusMsg(`Backed up to ${b.backupPath}`);
            }}><Save size={16} />Backup</button>
          </>
        )}

        {ribbonTab === 'Home' && (
          <>
            <button className="ribbon-btn" disabled={!dbInfo} onClick={refreshDb}><RefreshCw size={16} />Refresh</button>
            <button className="ribbon-btn" disabled={!activeTab || activeTab.type !== 'table-datasheet'} onClick={() => {
              if (activeTab) openTab({ id: `design:${activeTab.name}`, title: `${activeTab.name} (Design)`, type: 'table-design', name: activeTab.name });
            }}><Wrench size={16} />Design View</button>
            <button className="ribbon-btn" disabled={!activeTab || activeTab.type !== 'table-design'} onClick={() => {
              if (activeTab) openTab({ id: `data:${activeTab.name}`, title: activeTab.name, type: 'table-datasheet', name: activeTab.name });
            }}><Table2 size={16} />Datasheet View</button>
          </>
        )}

        {ribbonTab === 'Create' && (
          <>
            <button className="ribbon-btn" disabled={!dbInfo} onClick={handleNewTable}><Table2 size={16} />Table</button>
            <button className="ribbon-btn" disabled={!dbInfo} onClick={() => setQueryWizardOpen(true)}><Search size={16} />Query Wizard</button>
            <button className="ribbon-btn" disabled={!dbInfo} onClick={() => handleNewObject('query', 'Query', { sql: 'SELECT 1 AS Result;' })}><Search size={16} />Query Design</button>
            <button className="ribbon-btn" disabled={!dbInfo} onClick={() => handleNewObject('form', 'Form', { tableName: dbInfo?.tables[0] || '', controls: [] })}><LayoutTemplate size={16} />Form Design</button>
            <button className="ribbon-btn" disabled={!dbInfo} onClick={() => handleNewObject('report', 'Report', { tableName: dbInfo?.tables[0] || '', title: 'Report' })}><FileText size={16} />Report Design</button>
            <button className="ribbon-btn" disabled={!dbInfo} onClick={() => handleNewObject('macro', 'Macro', { steps: [{ action: 'ShowMessage', arg: 'Hello from OpenAccess Macro!' }] })}><Play size={16} />Macro</button>
            <button className="ribbon-btn" disabled={!dbInfo} onClick={() => handleNewObject('module', 'Module', { code: '// OpenAccess Module\nreturn "Module executed";' })}><FileCode2 size={16} />Module</button>
          </>
        )}

        {ribbonTab === 'External Data' && (
          <>
            <button className="ribbon-btn" disabled={!dbInfo} onClick={async () => {
              const res = await window.openAccess.importCsv();
              if (res) { await refreshDb(); setStatusMsg(`Imported ${res.inserted} rows into ${res.tableName}`); }
            }}><Upload size={16} />Import CSV</button>
            <button className="ribbon-btn" disabled={!dbInfo || !activeTab || activeTab.type !== 'table-datasheet'} onClick={async () => {
              if (!activeTab) return;
              const res = await window.openAccess.exportCsv(activeTab.name);
              if (res) setStatusMsg(`Exported ${activeTab.name} to ${res.path}`);
            }}><Download size={16} />Export CSV</button>
            <div className="ribbon-sep" />
            <button className="ribbon-btn" disabled={!dbInfo} onClick={async () => {
              const res = await window.openAccess.importJson();
              if (res) { await refreshDb(); setStatusMsg(`Imported ${res.inserted} JSON rows into ${res.tableName}`); }
            }}><Upload size={16} />Import JSON</button>
            <button className="ribbon-btn" disabled={!dbInfo || !activeTab || activeTab.type !== 'table-datasheet'} onClick={async () => {
              if (!activeTab) return;
              const res = await window.openAccess.exportJson(activeTab.name);
              if (res) setStatusMsg(`Exported ${activeTab.name} to ${res.path}`);
            }}><Download size={16} />Export JSON</button>
            <div className="ribbon-sep" />
            <button className="ribbon-btn" disabled={!dbInfo} onClick={async () => {
              const res = await window.openAccess.importExcel();
              if (res) { await refreshDb(); setStatusMsg(`Imported ${res.inserted} Excel rows into ${res.tableName}`); }
            }}><Upload size={16} />Import Excel</button>
            <button className="ribbon-btn" disabled={!dbInfo || !activeTab || activeTab.type !== 'table-datasheet'} onClick={async () => {
              if (!activeTab) return;
              const res = await window.openAccess.exportExcel(activeTab.name);
              if (res) setStatusMsg(`Exported ${activeTab.name} to ${res.path}`);
            }}><Download size={16} />Export Excel</button>
          </>
        )}

        {ribbonTab === 'Database Tools' && (
          <>
            <button className="ribbon-btn" disabled={!dbInfo} onClick={() => openTab({ id: 'relationships', title: 'Relationships', type: 'relationships', name: 'Relationships' })}><GitBranch size={16} />Relationships</button>
            <button className="ribbon-btn" disabled={!dbInfo} onClick={async () => {
              const res = await window.openAccess.compactAndRepair();
              setStatusMsg(`Compact & Repair: ${res.detail}`);
            }}><Database size={16} />Compact & Repair</button>
            <button className="ribbon-btn" disabled={!dbInfo} onClick={() => setUsersModal(true)}><Users size={16} />Users & Login</button>
          </>
        )}

        {ribbonTab === 'Table Fields' && isTableActive && activeTab && (
          <>
            <button className="ribbon-btn" onClick={() => {
              const nextType = activeTab.type === 'table-datasheet' ? 'table-design' : 'table-datasheet';
              openTab({ id: `${nextType === 'table-design' ? 'design' : 'data'}:${activeTab.name}`, title: nextType === 'table-design' ? `${activeTab.name} (Design)` : activeTab.name, type: nextType, name: activeTab.name });
            }}><Wrench size={16} />Switch View</button>
          </>
        )}

        {ribbonTab === 'Admin' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Shield size={16} />
            {!adminUnlocked ? (
              <form style={{ display: 'flex', alignItems: 'center', gap: 8 }} onSubmit={async (e) => {
                e.preventDefault();
                if (adminPassInput === '201009') {
                  setAdminUnlocked(true);
                  setAdminError('');
                  if (dbInfo) {
                    setAdminUsers(await window.openAccess.listUsers());
                    setAdminReviews(await window.openAccess.listReviews());
                  }
                  if (sbUrl && sbKey) {
                    try {
                      const [uRes, rRes] = await Promise.all([
                        fetch(`${sbUrl}/rest/v1/oa_users?select=*&order=id.desc`, { headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` } }),
                        fetch(`${sbUrl}/rest/v1/oa_reviews?select=*&order=id.desc`, { headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` } })
                      ]);
                      if (uRes.ok) {
                        const cloudUsers = await uRes.json();
                        setAdminUsers((prev) => [...cloudUsers.map((u: any) => ({ ...u, username: `${u.email} (Cloud)` })), ...prev]);
                      }
                      if (rRes.ok) {
                        const cloudReviews = await rRes.json();
                        setAdminReviews((prev) => [...cloudReviews.map((r: any) => ({ ...r, author_email: `${r.author_email} (Cloud)` })), ...prev]);
                      }
                    } catch {}
                  }
                } else {
                  setAdminError('Incorrect admin passcode. Wait 3s...');
                  setAdminCooldown(3);
                  const timer = setInterval(() => {
                    setAdminCooldown((c) => {
                      if (c <= 1) { clearInterval(timer); return 0; }
                      return c - 1;
                    });
                  }, 1000);
                }
              }}>
                <input type="password" placeholder="Enter Admin Passcode" value={adminPassInput} onChange={(e) => setAdminPassInput(e.target.value)} disabled={adminCooldown > 0} />
                <button type="submit" className="btn-accent" disabled={adminCooldown > 0}>{adminCooldown > 0 ? `Wait ${adminCooldown}s` : 'Unlock Admin'}</button>
                {adminError && <span style={{ color: '#c94f52', fontSize: 12 }}>{adminError}</span>}
              </form>
            ) : (
              <>
                <span style={{ fontWeight: 600, color: 'var(--accent)' }}>Admin Unlocked</span>
                <button className="btn-sec" onClick={async () => {
                  if (dbInfo) {
                    setAdminUsers(await window.openAccess.listUsers());
                    setAdminReviews(await window.openAccess.listReviews());
                  }
                }}>Refresh Admin Data</button>
                <button className="btn-sec" onClick={() => { setAdminUnlocked(false); setAdminPassInput(''); }}>Lock</button>
              </>
            )}
          </div>
        )}

        {ribbonTab === 'Help' && (
          <>
            <button className="ribbon-btn" disabled={!dbInfo} onClick={() => setReviewModal(true)}><Star size={16} />Leave Review</button>
            <button className="ribbon-btn" onClick={() => setStatusMsg('OpenAccess Studio v1.0 — Created by Captain Samay')}><HelpCircle size={16} />About</button>
          </>
        )}
      </div>

      <div className="workspace">
        <aside className="nav-pane">
          <div className="nav-header">
            <span>All Access Objects</span>
          </div>
          <div className="nav-search">
            <input placeholder="Search objects..." value={navSearch} onChange={(e) => setNavSearch(e.target.value)} />
          </div>
          <div className="nav-list">
            {!dbInfo ? (
              <p style={{ padding: 10, color: 'var(--muted)' }}>No database open.</p>
            ) : (
              <>
                <NavGroup title="Tables" collapsed={!!collapsed.tables} onToggle={() => setCollapsed((c) => ({ ...c, tables: !c.tables }))}>
                  {dbInfo.tables.filter((t) => t.toLowerCase().includes(navSearch.toLowerCase())).map((t) => (
                    <div key={t} className="nav-item" onDoubleClick={() => openTab({ id: `data:${t}`, title: t, type: 'table-datasheet', name: t })}>
                      <span>{t}</span>
                      <span style={{ display: 'flex', gap: 4 }}>
                        <button className="btn-sec" style={{ padding: '1px 5px', fontSize: 11 }} onClick={() => openTab({ id: `design:${t}`, title: `${t} (Design)`, type: 'table-design', name: t })}>Design</button>
                        <button className="btn-sec" style={{ padding: '1px 5px', fontSize: 11 }} onClick={() => {
                          setConfirmModal({
                            message: `Delete table "${t}"?`,
                            onConfirm: async () => { await window.openAccess.dropTable(t); closeTab(`data:${t}`); closeTab(`design:${t}`); await refreshDb(); }
                          });
                        }}>×</button>
                      </span>
                    </div>
                  ))}
                </NavGroup>
                {(['query', 'form', 'report', 'macro', 'module'] as ObjectKind[]).map((kind) => {
                  const items = dbInfo.objects.filter((o) => o.kind === kind && o.name.toLowerCase().includes(navSearch.toLowerCase()));
                  const label = kind.charAt(0).toUpperCase() + kind.slice(1) + 's';
                  return (
                    <NavGroup key={kind} title={label} collapsed={!!collapsed[kind]} onToggle={() => setCollapsed((c) => ({ ...c, [kind]: !c[kind] }))}>
                      {items.map((o) => (
                        <div key={o.name} className="nav-item" onDoubleClick={() => openTab({ id: `${kind}:${o.name}`, title: o.name, type: kind, name: o.name })}>
                          <span>{o.name}</span>
                          <button className="btn-sec" style={{ padding: '1px 5px', fontSize: 11 }} onClick={() => {
                            setConfirmModal({
                              message: `Delete ${kind} "${o.name}"?`,
                              onConfirm: async () => { await window.openAccess.deleteObject(kind, o.name); closeTab(`${kind}:${o.name}`); await refreshDb(); }
                            });
                          }}>×</button>
                        </div>
                      ))}
                    </NavGroup>
                  );
                })}
              </>
            )}
          </div>
        </aside>

        <main className="main-pane">
          {tabs.length > 0 && (
            <div className="doc-tabs">
              {tabs.map((t) => (
                <div key={t.id} className={`doc-tab ${t.id === activeTabId ? 'active' : ''}`} onClick={() => setActiveTabId(t.id)}>
                  <span>{t.title}</span>
                  <button style={{ border: 'none', background: 'transparent', color: 'inherit' }} onClick={(e) => { e.stopPropagation(); closeTab(t.id); }}>×</button>
                </div>
              ))}
            </div>
          )}

          <div className="doc-content">
            {ribbonTab === 'Admin' && adminUnlocked ? (
              <div style={{ maxWidth: 900 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 16 }}>
                  <img src="./logo-horizontal.jpg" alt="OpenAccess Studio Logo" style={{ height: 56, borderRadius: 6, border: '1px solid var(--border)' }} />
                  <div>
                    <h2 style={{ margin: 0 }}>Admin Dashboard</h2>
                    <p style={{ margin: 0, color: 'var(--muted)' }}>Registered Users &amp; Submitted Reviews</p>
                  </div>
                </div>
                <h3>Registered People ({adminUsers.length})</h3>
                <table className="grid-table" style={{ marginBottom: 20 }}>
                  <thead><tr><th>ID</th><th>Email ID</th><th>Role</th><th>Created At</th><th>Action</th></tr></thead>
                  <tbody>{adminUsers.map((u) => (
                    <tr key={u.id}>
                      <td>{u.id}</td>
                      <td>{u.username}</td>
                      <td>{u.role}</td>
                      <td>{u.created_at}</td>
                      <td>
                        <button className="btn-sec" onClick={async () => {
                          setAdminUsers(await window.openAccess.deleteUser(u.id));
                          setStatusMsg(`Removed account ${u.username}`);
                        }}>Remove</button>
                      </td>
                    </tr>
                  ))}</tbody>
                </table>
                <h3>User Reviews ({adminReviews.length})</h3>
                <table className="grid-table">
                  <thead><tr><th>Email ID</th><th>Rating</th><th>Comment</th><th>Date</th></tr></thead>
                  <tbody>{adminReviews.map((r) => <tr key={r.id}><td>{r.author_email}</td><td>{'★'.repeat(r.rating)}</td><td>{r.comment}</td><td>{r.created_at}</td></tr>)}</tbody>
                </table>
              </div>
            ) : !dbInfo ? (
              <div className="welcome">
                <img src="./logo-horizontal.jpg" alt="OpenAccess Studio" style={{ maxWidth: 360, borderRadius: 8, marginBottom: 14 }} />
                <h1>Welcome to OpenAccess Studio</h1>
                <p style={{ color: 'var(--muted)' }}>Create a new SQLite-backed database or open an existing <code>.oadb</code> / <code>.sqlite</code> file to begin designing tables, queries, forms, reports, macros, and modules.</p>
                <div style={{ display: 'flex', gap: 10, marginTop: 18 }}>
                  <button className="btn-accent" onClick={handleNewDb}>New Blank Database</button>
                  <button className="btn-sec" onClick={handleOpenDb}>Open Existing Database</button>
                </div>
              </div>
            ) : !activeTab ? (
              <div className="welcome">
                <h2>{dbInfo.name}</h2>
                <p>Path: <code>{dbInfo.path}</code></p>
                <p>Tables: {dbInfo.tables.length} | Saved Objects: {dbInfo.objects.length}</p>
                <p style={{ color: 'var(--muted)' }}>Double-click any object in the Navigation Pane or use the <strong>Create</strong> ribbon tab.</p>
              </div>
            ) : activeTab.type === 'table-datasheet' ? (
              <AccessDatasheet tableName={activeTab.name} setStatus={setStatusMsg} />
            ) : activeTab.type === 'table-design' ? (
              <AccessTableDesign tableName={activeTab.name} onSaved={refreshDb} setStatus={setStatusMsg} />
            ) : activeTab.type === 'query' ? (
              <QueryView name={activeTab.name} dbInfo={dbInfo} onSaved={refreshDb} setStatus={setStatusMsg} />
            ) : activeTab.type === 'form' ? (
              <FormView name={activeTab.name} dbInfo={dbInfo} onSaved={refreshDb} setStatus={setStatusMsg} />
            ) : activeTab.type === 'report' ? (
              <ReportView name={activeTab.name} dbInfo={dbInfo} onSaved={refreshDb} />
            ) : activeTab.type === 'macro' ? (
              <MacroView name={activeTab.name} dbInfo={dbInfo} onSaved={refreshDb} onOpenTab={openTab} setStatus={setStatusMsg} />
            ) : activeTab.type === 'module' ? (
              <ModuleView name={activeTab.name} dbInfo={dbInfo} onSaved={refreshDb} setStatus={setStatusMsg} />
            ) : (
              <RelationshipsView dbInfo={dbInfo} setStatus={setStatusMsg} />
            )}
          </div>
        </main>
      </div>

      <footer className="statusbar">
        <span>{statusMsg}</span>
        <span>Created by Captain Samay · {dbInfo ? `${dbInfo.tables.length} tables · ${(dbInfo.sizeBytes / 1024).toFixed(1)} KB` : 'No database'}</span>
      </footer>

      {nameModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <form
            style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, padding: 20, width: 340, boxShadow: '0 8px 24px rgba(0,0,0,0.2)' }}
            onSubmit={async (e) => {
              e.preventDefault();
              const val = nameModal.value.trim();
              if (!val) return;
              const cb = nameModal.onConfirm;
              setNameModal(null);
              await cb(val);
            }}
          >
            <h3 style={{ margin: '0 0 12px' }}>{nameModal.title}</h3>
            <input
              autoFocus
              style={{ width: '100%', marginBottom: 14 }}
              value={nameModal.value}
              onChange={(e) => setNameModal((m) => (m ? { ...m, value: e.target.value } : null))}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn-sec" onClick={() => setNameModal(null)}>Cancel</button>
              <button type="submit" className="btn-accent">Create</button>
            </div>
          </form>
        </div>
      )}

      {confirmModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, padding: 20, width: 340, boxShadow: '0 8px 24px rgba(0,0,0,0.2)' }}>
            <p style={{ margin: '0 0 16px' }}>{confirmModal.message}</p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button className="btn-sec" onClick={() => setConfirmModal(null)}>Cancel</button>
              <button className="btn-accent" onClick={async () => {
                const cb = confirmModal.onConfirm;
                setConfirmModal(null);
                await cb();
              }}>Delete</button>
            </div>
          </div>
        </div>
      )}
      {usersModal && (
        <UsersModal onClose={() => setUsersModal(false)} setStatus={setStatusMsg} />
      )}
      {loginModal && (
        <LoginModal onClose={() => setLoginModal(false)} onLogin={(u) => { setCurrentUser(u); setLoginModal(false); setStatusMsg(`Signed in as ${u.email}`); }} />
      )}
      {reviewModal && (
        <ReviewModal defaultEmail={currentUser?.email || ''} onClose={() => setReviewModal(false)} onSubmitted={() => { setReviewModal(false); setStatusMsg('Review submitted — visible in Admin tab'); }} />
      )}
      {changePwModal && currentUser && (
        <ChangePasswordModal email={currentUser.email} onClose={() => setChangePwModal(false)} onChanged={() => { setChangePwModal(false); setStatusMsg('Password updated'); }} />
      )}
      {queryWizardOpen && dbInfo && (
        <QueryWizardModal
          dbInfo={dbInfo}
          onClose={() => setQueryWizardOpen(false)}
          onCreate={async (qName, qDef) => {
            await window.openAccess.saveObject('query', qName, qDef);
            await refreshDb();
            setQueryWizardOpen(false);
            openTab({ id: `query:${qName}`, title: qName, type: 'query', name: qName });
            setStatusMsg(`Created query ${qName} via Query Wizard`);
          }}
        />
      )}
    </div>
  );
}

function QueryWizardModal({ dbInfo, onClose, onCreate }: { dbInfo: DbInfo; onClose: () => void; onCreate: (name: string, def: any) => Promise<void> }) {
  const [table, setTable] = useState(dbInfo.tables[0] || '');
  const [cols, setCols] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [sortBy, setSortBy] = useState('');
  const [qName, setQName] = useState(`Query_${dbInfo.objects.filter((o) => o.kind === 'query').length + 1}`);

  useEffect(() => {
    if (table) {
      window.openAccess.getTableSchema(table).then((s) => {
        const names = s.map((f) => f.name);
        setCols(names);
        setSelected(names);
      });
    }
  }, [table]);

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
      <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, padding: 22, width: 440 }}>
        <h3 style={{ margin: '0 0 12px' }}>Simple Query Wizard</h3>
        <label style={{ display: 'block', marginBottom: 6 }}>1. Select Table:
          <select style={{ width: '100%', marginTop: 4 }} value={table} onChange={(e) => setTable(e.target.value)}>
            {dbInfo.tables.map((t) => <option key={t}>{t}</option>)}
          </select>
        </label>
        <div style={{ margin: '10px 0' }}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>2. Select Fields:</div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', maxHeight: 120, overflow: 'auto' }}>
            {cols.map((c) => (
              <label key={c}><input type="checkbox" checked={selected.includes(c)} onChange={(e) => setSelected((p) => e.target.checked ? [...p, c] : p.filter((x) => x !== c))} /> {c}</label>
            ))}
          </div>
        </div>
        <label style={{ display: 'block', marginBottom: 10 }}>3. Sort By (Optional):
          <select style={{ width: '100%', marginTop: 4 }} value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
            <option value="">(None)</option>
            {cols.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label style={{ display: 'block', marginBottom: 14 }}>4. Query Name:
          <input style={{ width: '100%', marginTop: 4 }} value={qName} onChange={(e) => setQName(e.target.value)} />
        </label>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button className="btn-sec" onClick={onClose}>Cancel</button>
          <button className="btn-accent" disabled={!table || !qName.trim()} onClick={() => {
            const sel = selected.length > 0 ? selected.map((c) => `"${c}"`).join(', ') : '*';
            const sql = `SELECT ${sel} FROM "${table}"${sortBy ? ` ORDER BY "${sortBy}"` : ''};`;
            onCreate(qName.trim(), { sql, table, selectedCols: selected, sortBy });
          }}>Finish</button>
        </div>
      </div>
    </div>
  );
}

function ChangePasswordModal({ email, onClose, onChanged }: { email: string; onClose: () => void; onChanged: () => void }) {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
      <form
        style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, padding: 22, width: 360 }}
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await window.openAccess.changePassword(email, pw);
            onChanged();
          } catch (ex: any) { setErr(ex.message); }
        }}
      >
        <h3 style={{ margin: '0 0 12px' }}>Change Password ({email})</h3>
        {err && <p style={{ color: '#c94f52', fontSize: 12 }}>{err}</p>}
        <input type="password" required placeholder="New Password" style={{ width: '100%', marginBottom: 14 }} value={pw} onChange={(e) => setPw(e.target.value)} />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn-sec" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-accent">Update</button>
        </div>
      </form>
    </div>
  );
}

function LoginModal({ onClose, onLogin }: { onClose: () => void; onLogin: (u: { email: string; role: string }) => void }) {
  const [isRegister, setIsRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [cooldown, setCooldown] = useState(0);

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
      <form
        style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, padding: 22, width: 380 }}
        onSubmit={async (e) => {
          e.preventDefault();
          if (cooldown > 0) return;
          setErr('');
          try {
            if (isRegister) {
              await window.openAccess.createUser(email, password, 'user');
              onLogin({ email, role: 'user' });
            } else {
              const u = await window.openAccess.authenticateUser(email, password);
              onLogin({ email: u.username, role: u.role });
            }
          } catch (ex: any) {
            setErr(`${ex.message} Wait 3s...`);
            setCooldown(3);
            const timer = setInterval(() => {
              setCooldown((c) => {
                if (c <= 1) { clearInterval(timer); return 0; }
                return c - 1;
              });
            }, 1000);
          }
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
          <img src="./app-icon.png" alt="Logo" style={{ height: 32, width: 32, objectFit: 'cover', borderRadius: 6 }} />
          <h3 style={{ margin: 0 }}>{isRegister ? 'Create Account' : 'User Sign In'}</h3>
        </div>
        {err && <p style={{ color: '#c94f52', fontSize: 12 }}>{err}</p>}
        <label style={{ display: 'block', marginBottom: 4 }}>Email ID</label>
        <input type="email" required style={{ width: '100%', marginBottom: 10 }} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" disabled={cooldown > 0} />
        <label style={{ display: 'block', marginBottom: 4 }}>Password</label>
        <input type="password" required style={{ width: '100%', marginBottom: 14 }} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" disabled={cooldown > 0} />
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <button type="button" className="btn-sec" onClick={() => setIsRegister((r) => !r)}>{isRegister ? 'Have an account? Sign In' : 'New user? Register'}</button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn-sec" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn-accent" disabled={cooldown > 0}>{cooldown > 0 ? `Wait ${cooldown}s` : (isRegister ? 'Register' : 'Sign In')}</button>
          </div>
        </div>
      </form>
    </div>
  );
}

function ReviewModal({ defaultEmail, onClose, onSubmitted }: { defaultEmail: string; onClose: () => void; onSubmitted: () => void }) {
  const [email, setEmail] = useState(defaultEmail);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [err, setErr] = useState('');

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
      <form
        style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, padding: 22, width: 400 }}
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await window.openAccess.addReview(email, rating, comment);
            onSubmitted();
          } catch (ex: any) { setErr(ex.message); }
        }}
      >
        <h3 style={{ margin: '0 0 12px' }}>Leave a Review</h3>
        {err && <p style={{ color: '#c94f52', fontSize: 12 }}>{err}</p>}
        <label style={{ display: 'block', marginBottom: 4 }}>Email ID</label>
        <input type="email" required style={{ width: '100%', marginBottom: 10 }} value={email} onChange={(e) => setEmail(e.target.value)} />
        <label style={{ display: 'block', marginBottom: 4 }}>Rating</label>
        <select style={{ width: '100%', marginBottom: 10 }} value={rating} onChange={(e) => setRating(Number(e.target.value))}>
          {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} Stars</option>)}
        </select>
        <label style={{ display: 'block', marginBottom: 4 }}>Review</label>
        <textarea rows={4} required style={{ width: '100%', marginBottom: 14 }} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Share your feedback..." />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn-sec" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-accent">Submit Review</button>
        </div>
      </form>
    </div>
  );
}

function NavGroup({ title, collapsed, onToggle, children }: { title: string; collapsed: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <div>
      <div className="nav-group-title" onClick={onToggle}>
        {collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
        <span>{title}</span>
      </div>
      {!collapsed && children}
    </div>
  );
}

function QueryView({ name, dbInfo, onSaved, setStatus }: { name: string; dbInfo: DbInfo; onSaved: () => Promise<void>; setStatus: (s: string) => void }) {
  const obj = dbInfo.objects.find((o) => o.kind === 'query' && o.name === name);
  const [mode, setMode] = useState<'design' | 'sql'>('design');
  const [table, setTable] = useState<string>(obj?.definition?.table || dbInfo.tables[0] || '');
  const [cols, setCols] = useState<string[]>([]);
  const [selectedCols, setSelectedCols] = useState<string[]>(obj?.definition?.selectedCols || []);
  const [criteria, setCriteria] = useState<string>(obj?.definition?.criteria || '');
  const [sortBy, setSortBy] = useState<string>(obj?.definition?.sortBy || '');
  const [sql, setSql] = useState<string>(obj?.definition?.sql || 'SELECT 1 AS Result;');
  const [result, setResult] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (table) window.openAccess.getTableSchema(table).then((s) => setCols(s.map((f) => f.name)));
  }, [table]);

  const buildSqlFromDesign = () => {
    if (!table) return sql;
    const sel = selectedCols.length > 0 ? selectedCols.map((c) => `"${c}"`).join(', ') : '*';
    let q = `SELECT ${sel} FROM "${table}"`;
    if (criteria.trim()) q += ` WHERE ${criteria.trim()}`;
    if (sortBy.trim()) q += ` ORDER BY "${sortBy.trim()}"`;
    return q + ';';
  };

  const run = async () => {
    setErr(null);
    const activeSql = mode === 'design' ? buildSqlFromDesign() : sql;
    if (mode === 'design') setSql(activeSql);
    try {
      const res = await window.openAccess.runSql(activeSql);
      setResult(res);
      setStatus(`Query ${name} executed`);
    } catch (e: any) {
      setErr(e.message);
    }
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
        <h3>Query: {name}</h3>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn-sec" onClick={() => {
            if (mode === 'design') setSql(buildSqlFromDesign());
            setMode((m) => (m === 'design' ? 'sql' : 'design'));
          }}>{mode === 'design' ? 'SQL View' : 'Design View'}</button>
          <button className="btn-sec" onClick={async () => {
            const finalSql = mode === 'design' ? buildSqlFromDesign() : sql;
            await window.openAccess.saveObject('query', name, { sql: finalSql, table, selectedCols, criteria, sortBy });
            await onSaved();
            setStatus(`Saved ${name}`);
          }}>Save Query</button>
          <button className="btn-accent" onClick={run}>Run</button>
        </div>
      </div>
      {mode === 'design' ? (
        <div style={{ border: '1px solid var(--border)', padding: 12, borderRadius: 6, marginBottom: 10, display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <label>Table: <select value={table} onChange={(e) => { setTable(e.target.value); setSelectedCols([]); }}>{dbInfo.tables.map((t) => <option key={t}>{t}</option>)}</select></label>
            <label>Sort By: <select value={sortBy} onChange={(e) => setSortBy(e.target.value)}><option value="">(None)</option>{cols.map((c) => <option key={c}>{c}</option>)}</select></label>
            <label style={{ flex: 1 }}>Criteria (WHERE): <input style={{ width: '70%' }} placeholder='e.g. ID > 0' value={criteria} onChange={(e) => setCriteria(e.target.value)} /></label>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {cols.map((c) => (
              <label key={c}><input type="checkbox" checked={selectedCols.includes(c)} onChange={(e) => {
                setSelectedCols((prev) => e.target.checked ? [...prev, c] : prev.filter((x) => x !== c));
              }} /> {c}</label>
            ))}
          </div>
        </div>
      ) : (
        <textarea rows={6} style={{ width: '100%', fontFamily: 'Consolas, monospace' }} value={sql} onChange={(e) => setSql(e.target.value)} />
      )}
      {err && <p style={{ color: '#c94f52' }}>{err}</p>}
      {result?.kind === 'rows' && (
        <table className="grid-table" style={{ marginTop: 12 }}>
          <thead><tr>{result.columns.map((c: string) => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>{result.rows.map((r: any, i: number) => <tr key={i}>{result.columns.map((c: string) => <td key={c}>{String(r[c] ?? '')}</td>)}</tr>)}</tbody>
        </table>
      )}
      {result?.kind === 'exec' && <p style={{ marginTop: 10 }}>Affected rows: {result.changes}</p>}
    </div>
  );
}

function FormView({ name, dbInfo, onSaved, setStatus }: { name: string; dbInfo: DbInfo; onSaved: () => Promise<void>; setStatus: (s: string) => void }) {
  const obj = dbInfo.objects.find((o) => o.kind === 'form' && o.name === name);
  const [tableName, setTableName] = useState<string>(obj?.definition?.tableName || dbInfo.tables[0] || '');
  const [mode, setMode] = useState<'design' | 'view'>('view');
  const [rows, setRows] = useState<any[]>([]);
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    if (tableName) window.openAccess.getRows(tableName).then(setRows);
  }, [tableName]);

  const current = rows[idx] || null;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
        <h3>Form: {name}</h3>
        <div style={{ display: 'flex', gap: 8 }}>
          <select value={tableName} onChange={(e) => setTableName(e.target.value)}>
            {dbInfo.tables.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <button className="btn-sec" onClick={() => setMode((m) => (m === 'design' ? 'view' : 'design'))}>{mode === 'design' ? 'Form View' : 'Design View'}</button>
          <button className="btn-accent" onClick={async () => { await window.openAccess.saveObject('form', name, { tableName }); await onSaved(); setStatus(`Saved form ${name}`); }}>Save</button>
        </div>
      </div>
      {!current ? (
        <p style={{ color: 'var(--muted)' }}>No records in {tableName || 'selected table'}.</p>
      ) : (
        <div style={{ border: '1px solid var(--border)', padding: 16, borderRadius: 6, maxWidth: 520 }}>
          {Object.keys(current).filter((k) => k !== '_rowid_').map((k) => (
            <div key={k} style={{ marginBottom: 10 }}>
              <label style={{ display: 'block', fontWeight: 600, marginBottom: 3 }}>{k}</label>
              <input style={{ width: '100%' }} defaultValue={current[k] ?? ''} onBlur={async (e) => {
                await window.openAccess.updateRow(tableName, current._rowid_, { [k]: e.target.value });
                setStatus('Record updated via Form');
              }} />
            </div>
          ))}
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button className="btn-sec" disabled={idx <= 0} onClick={() => setIdx((i) => i - 1)}>Previous</button>
            <span>Record {idx + 1} of {rows.length}</span>
            <button className="btn-sec" disabled={idx >= rows.length - 1} onClick={() => setIdx((i) => i + 1)}>Next</button>
          </div>
        </div>
      )}
    </div>
  );
}

function ReportView({ name, dbInfo, onSaved }: { name: string; dbInfo: DbInfo; onSaved: () => Promise<void> }) {
  const obj = dbInfo.objects.find((o) => o.kind === 'report' && o.name === name);
  const [tableName, setTableName] = useState<string>(obj?.definition?.tableName || dbInfo.tables[0] || '');
  const [rows, setRows] = useState<any[]>([]);

  useEffect(() => {
    if (tableName) window.openAccess.getRows(tableName).then(setRows);
  }, [tableName]);

  const cols = rows.length > 0 ? Object.keys(rows[0]).filter((k) => k !== '_rowid_') : [];

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
        <h3>Report Preview: {name}</h3>
        <div style={{ display: 'flex', gap: 8 }}>
          <select value={tableName} onChange={(e) => setTableName(e.target.value)}>
            {dbInfo.tables.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <button className="btn-sec" onClick={async () => { await window.openAccess.saveObject('report', name, { tableName }); await onSaved(); }}>Save</button>
          <button className="btn-accent" onClick={async () => {
            const res = await window.openAccess.exportPdf(name);
            if (res) alert(`Exported PDF to ${res.path}`);
          }}>Export PDF</button>
          <button className="btn-sec" onClick={() => window.print()}>Print</button>
        </div>
      </div>
      <div style={{ border: '1px solid var(--border)', padding: 16 }}>
        <h2>{name} — {tableName}</h2>
        <table className="grid-table">
          <thead><tr>{cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i}>{cols.map((c) => <td key={c}>{String(r[c] ?? '')}</td>)}</tr>)}</tbody>
        </table>
        <p style={{ marginTop: 12, color: 'var(--muted)' }}>Total Records: {rows.length}</p>
      </div>
    </div>
  );
}

function MacroView({ name, dbInfo, onSaved, onOpenTab, setStatus }: { name: string; dbInfo: DbInfo; onSaved: () => Promise<void>; onOpenTab: (t: OpenTab) => void; setStatus: (s: string) => void }) {
  const obj = dbInfo.objects.find((o) => o.kind === 'macro' && o.name === name);
  const [steps, setSteps] = useState<{ action: string; arg: string }[]>(obj?.definition?.steps || [{ action: 'ShowMessage', arg: 'Hello!' }]);

  const runMacro = async () => {
    for (const s of steps) {
      if (s.action === 'ShowMessage') alert(s.arg);
      else if (s.action === 'OpenTable' && s.arg) onOpenTab({ id: `data:${s.arg}`, title: s.arg, type: 'table-datasheet', name: s.arg });
      else if (s.action === 'OpenForm' && s.arg) onOpenTab({ id: `form:${s.arg}`, title: s.arg, type: 'form', name: s.arg });
      else if (s.action === 'OpenReport' && s.arg) onOpenTab({ id: `report:${s.arg}`, title: s.arg, type: 'report', name: s.arg });
      else if (s.action === 'RunQuery' && s.arg) {
        const q = dbInfo.objects.find((o) => o.kind === 'query' && o.name === s.arg);
        if (q?.definition?.sql) await window.openAccess.runSql(q.definition.sql);
      }
      setStatus(`Executed ${s.action}(${s.arg})`);
    }
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
        <h3>Macro Designer: {name}</h3>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn-sec" onClick={() => setSteps((s) => [...s, { action: 'ShowMessage', arg: '' }])}>+ Add Action</button>
          <button className="btn-sec" onClick={async () => { await window.openAccess.saveObject('macro', name, { steps }); await onSaved(); setStatus(`Saved macro ${name}`); }}>Save</button>
          <button className="btn-accent" onClick={runMacro}>Run Macro</button>
        </div>
      </div>
      {steps.map((s, i) => (
        <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
          <select value={s.action} onChange={(e) => setSteps((arr) => arr.map((x, idx) => (idx === i ? { ...x, action: e.target.value } : x)))}>
            <option value="ShowMessage">ShowMessage</option>
            <option value="OpenTable">OpenTable</option>
            <option value="OpenForm">OpenForm</option>
            <option value="OpenReport">OpenReport</option>
            <option value="RunQuery">RunQuery</option>
          </select>
          <input style={{ flex: 1 }} value={s.arg} onChange={(e) => setSteps((arr) => arr.map((x, idx) => (idx === i ? { ...x, arg: e.target.value } : x)))} />
          <button className="btn-sec" onClick={() => setSteps((arr) => arr.filter((_, idx) => idx !== i))}>×</button>
        </div>
      ))}
    </div>
  );
}

function ModuleView({ name, dbInfo, onSaved, setStatus }: { name: string; dbInfo: DbInfo; onSaved: () => Promise<void>; setStatus: (s: string) => void }) {
  const obj = dbInfo.objects.find((o) => o.kind === 'module' && o.name === name);
  const [code, setCode] = useState<string>(obj?.definition?.code || '');
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
        <h3>Module Editor: {name}</h3>
        <button className="btn-accent" onClick={async () => { await window.openAccess.saveObject('module', name, { code }); await onSaved(); setStatus(`Saved module ${name}`); }}>Save Module</button>
      </div>
      <textarea rows={14} style={{ width: '100%', fontFamily: 'Consolas, monospace' }} value={code} onChange={(e) => setCode(e.target.value)} />
    </div>
  );
}

function RelationshipsView({ dbInfo, setStatus }: { dbInfo: DbInfo; setStatus: (s: string) => void }) {
  const [rels, setRels] = useState<any[]>([]);
  const [fromT, setFromT] = useState(dbInfo.tables[0] || '');
  const [fromF, setFromF] = useState('ID');
  const [toT, setToT] = useState(dbInfo.tables[0] || '');
  const [toF, setToF] = useState('ID');

  useEffect(() => { window.openAccess.listRelationships().then(setRels); }, []);

  return (
    <div>
      <h3>Relationships</h3>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        <select value={fromT} onChange={(e) => setFromT(e.target.value)}>{dbInfo.tables.map((t) => <option key={t}>{t}</option>)}</select>
        <input value={fromF} onChange={(e) => setFromF(e.target.value)} placeholder="From field" />
        <span>→</span>
        <select value={toT} onChange={(e) => setToT(e.target.value)}>{dbInfo.tables.map((t) => <option key={t}>{t}</option>)}</select>
        <input value={toF} onChange={(e) => setToF(e.target.value)} placeholder="To field" />
        <button className="btn-accent" onClick={async () => { setRels(await window.openAccess.addRelationship(fromT, fromF, toT, toF, true)); setStatus('Relationship added'); }}>Add</button>
      </div>
      <table className="grid-table">
        <thead><tr><th>From</th><th>To</th><th>Enforce RI</th><th></th></tr></thead>
        <tbody>{rels.map((r) => <tr key={r.id}><td>{r.from_table}.{r.from_field}</td><td>{r.to_table}.{r.to_field}</td><td>{r.enforce_ri ? 'Yes' : 'No'}</td><td><button className="btn-sec" onClick={async () => { setRels(await window.openAccess.deleteRelationship(r.id)); setStatus('Relationship deleted'); }}>×</button></td></tr>)}</tbody>
      </table>
    </div>
  );
}

function UsersModal({ onClose, setStatus }: { onClose: () => void; setStatus: (s: string) => void }) {
  const [users, setUsers] = useState<any[]>([]);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('user');
  const [msg, setMsg] = useState('');
  useEffect(() => { window.openAccess.listUsers().then(setUsers); }, []);
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
      <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, padding: 20, width: 460, maxHeight: '80vh', overflow: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
          <h3 style={{ margin: 0 }}>Local Users (scrypt)</h3>
          <button className="btn-sec" onClick={onClose}>Close</button>
        </div>
        <p style={{ fontSize: 11, color: 'var(--muted)', marginTop: 0 }}>
          Note: Local accounts use salted scrypt hashes in <code>_oa_users</code>, but do not encrypt the <code>.oadb</code> file on disk.
        </p>
        {msg && <p style={{ fontSize: 12, color: 'var(--accent)' }}>{msg}</p>}
        <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
          <input placeholder="Username" value={username} onChange={(e) => setUsername(e.target.value)} />
          <input type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <select value={role} onChange={(e) => setRole(e.target.value)}><option value="user">User</option><option value="admin">Admin</option></select>
          <button className="btn-accent" onClick={async () => {
            try {
              setUsers(await window.openAccess.createUser(username, password, role));
              setUsername(''); setPassword(''); setMsg('User created'); setStatus(`Created local user ${username}`);
            } catch (e: any) { setMsg(e.message); }
          }}>Add</button>
        </div>
        <table className="grid-table"><thead><tr><th>Username</th><th>Role</th><th></th></tr></thead><tbody>{users.map((u) => (<tr key={u.id}><td>{u.username}</td><td>{u.role}</td><td><button className="btn-sec" onClick={async () => setUsers(await window.openAccess.deleteUser(u.id))}>×</button></td></tr>))}</tbody></table>
      </div>
    </div>
  );
}
