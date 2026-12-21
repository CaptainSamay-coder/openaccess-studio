import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Database, FolderOpen, Plus, Save, Trash2, RefreshCw, Table2, FileCode2,
  LayoutTemplate, FileText, Play, Plane, GitBranch, Download, Upload,
  Wrench, HelpCircle, X, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Search, Users, Shield, Star, LogIn, Share2, Mail, Sparkles
} from 'lucide-react';
import type { DbInfo, FieldDef, ObjectKind, OpenTab, UpdateStatus } from './types';
import { AccessDatasheet } from './components/AccessDatasheet';
import { AccessTableDesign } from './components/AccessTableDesign';
import { AccessQueryDesigner } from './components/AccessQueryDesigner';
import { DatabaseDocumenterDialog } from './components/DatabaseDocumenterDialog';
import { RelationshipDesigner } from './components/RelationshipDesigner';
import { hasVipThemeUnlock, rememberVipThemeUnlock, verifyVipThemePin } from './services/themeGate.mjs';
import { isSupabaseConfigured, loadCloudAdminReviews, loadCloudAdminUsers, requestCloudPasswordReset, resendCloudConfirmation, signInCloud, signUpCloud, submitCloudReview, updateCloudPassword, type CloudReview } from './services/supabase';

const BASE_RIBBON_TABS = ['File', 'Home', 'Create', 'External Data', 'Database Tools', 'Help', 'Admin'] as const;
type RibbonTab = (typeof BASE_RIBBON_TABS)[number] | 'Table Fields' | 'Table';
type AppTheme = 'aviation' | 'light' | 'dark' | 'six-seven' | 'studio' | 'vip-aurora';
type AppUser = { email: string; role: string; accessToken?: string; refreshToken?: string };
const VIP_THEME_PIN_SHA256 = String(((import.meta as any).env || {}).VITE_VIP_THEME_PIN_SHA256 || '').trim().toLowerCase();
const STARTER_DATABASE_TEMPLATES = [
  { id: 'contacts', title: 'Contacts', description: 'People, organizations, email and phone', table: 'Contacts', icon: <Users size={22} />, fields: [
    { name: 'ID', accessType: 'AutoNumber', isPrimary: true }, { name: 'FullName', accessType: 'Short Text' }, { name: 'Organization', accessType: 'Short Text' }, { name: 'Email', accessType: 'Short Text' }, { name: 'Phone', accessType: 'Short Text' }, { name: 'Notes', accessType: 'Long Text' }
  ] },
  { id: 'tasks', title: 'Task tracker', description: 'Tasks, due dates, priorities and status', table: 'Tasks', icon: <FileText size={22} />, fields: [
    { name: 'ID', accessType: 'AutoNumber', isPrimary: true }, { name: 'Task', accessType: 'Short Text', required: true }, { name: 'DueDate', accessType: 'Date/Time' }, { name: 'Priority', accessType: 'Short Text' }, { name: 'Completed', accessType: 'Yes/No', defaultValue: 'No' }, { name: 'Notes', accessType: 'Long Text' }
  ] },
  { id: 'inventory', title: 'Inventory', description: 'Products, stock counts and unit prices', table: 'Inventory', icon: <Database size={22} />, fields: [
    { name: 'ProductID', accessType: 'AutoNumber', isPrimary: true }, { name: 'ProductName', accessType: 'Short Text', required: true }, { name: 'Category', accessType: 'Short Text' }, { name: 'Quantity', accessType: 'Number', defaultValue: '0' }, { name: 'UnitPrice', accessType: 'Currency' }, { name: 'ReorderLevel', accessType: 'Number', defaultValue: '0' }
  ] }
] satisfies { id: string; title: string; description: string; table: string; icon: React.ReactNode; fields: FieldDef[] }[];

function formControlTypeForAccessType(accessType: string): 'text' | 'number' | 'date' | 'checkbox' | 'textarea' {
  if (accessType === 'Yes/No') return 'checkbox';
  if (accessType === 'Long Text') return 'textarea';
  if (['Number', 'Currency', 'Large Number'].includes(accessType)) return 'number';
  if (accessType === 'Date/Time') return 'date';
  return 'text';
}

type FormControlType = 'text' | 'number' | 'date' | 'checkbox' | 'textarea' | 'label' | 'button';
type FormCommand = 'save' | 'new' | 'first' | 'previous' | 'next' | 'last';
type FormControlDefinition = { field: string; label: string; type: FormControlType; action?: FormCommand };
type FormControlItem = { kind: 'unbound'; control: FormControlDefinition; index: number } | { kind: 'bound'; control: FormControlDefinition; index: number; field: FieldDef };

function accessYesNoValue(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  return ['1', '-1', 'true', 'yes', 'y', 'on'].includes(String(value ?? '').trim().toLowerCase());
}

function isValidYesNoValue(value: unknown): boolean {
  if (value === null || value === undefined || value === '') return true;
  if (typeof value === 'boolean' || typeof value === 'number') return true;
  return ['0', '1', '-1', 'true', 'false', 'yes', 'no', 'y', 'n', 'on', 'off'].includes(String(value).trim().toLowerCase());
}

function formDateTimeValue(value: unknown): string {
  const text = String(value ?? '').trim();
  if (!text) return '';
  const match = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2})(?::(\d{2})(\.\d+)?)?)?$/.exec(text);
  if (!match) return '';
  const [year, month, day] = match[1].split('-').map(Number);
  const [hour = 0, minute = 0] = (match[2] || '00:00').split(':').map(Number);
  const second = Number(match[3] || 0);
  const check = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day || hour > 23 || minute > 59 || second > 59) return '';
  return `${match[1]}T${match[2] || '00:00'}${match[3] ? `:${match[3]}${match[4] || ''}` : ''}`;
}

function sameFormValue(field: FieldDef, left: unknown, right: unknown): boolean {
  if (field.accessType === 'Yes/No') return accessYesNoValue(left) === accessYesNoValue(right);
  if (field.accessType === 'Date/Time') {
    const normalizedLeft = formDateTimeValue(left);
    const normalizedRight = formDateTimeValue(right);
    return normalizedLeft && normalizedRight ? normalizedLeft === normalizedRight : String(left ?? '') === String(right ?? '');
  }
  return String(left ?? '') === String(right ?? '');
}

function normalizedFormRecord(draft: Record<string, any>, schema: FieldDef[], fieldsToNormalize?: Set<string>): Record<string, any> {
  const record = { ...draft };
  for (const field of schema) {
    if (!Object.prototype.hasOwnProperty.call(record, field.name)) continue;
    if (fieldsToNormalize && !fieldsToNormalize.has(field.name)) continue;
    if (field.accessType === 'Yes/No') {
      if (!isValidYesNoValue(record[field.name])) throw new Error(`“${field.name}” must be Yes or No.`);
      record[field.name] = record[field.name] === null || record[field.name] === undefined || record[field.name] === '' ? null : accessYesNoValue(record[field.name]) ? 1 : 0;
    }
    if (field.accessType === 'Date/Time') {
      const raw = String(record[field.name] ?? '').trim();
      const value = formDateTimeValue(raw);
      if (raw && !value) throw new Error(`“${field.name}” must contain a valid date and time.`);
      record[field.name] = value ? value.replace('T', ' ') + (value.length === 16 ? ':00' : '') : null;
    }
    if (['Number', 'Currency'].includes(field.accessType)) {
      const raw = String(record[field.name] ?? '').trim();
      if (!raw) record[field.name] = null;
      else {
        const numericValue = Number(raw);
        if (!Number.isFinite(numericValue)) throw new Error(`“${field.name}” must contain a valid number.`);
        record[field.name] = numericValue;
      }
    }
    if (field.accessType === 'Large Number') {
      const raw = String(record[field.name] ?? '').trim();
      if (!raw) record[field.name] = null;
      else {
        if (!/^[+-]?\d+$/.test(raw)) throw new Error(`“${field.name}” must contain a whole number.`);
        const integerValue = BigInt(raw);
        if (integerValue < -(2n ** 63n) || integerValue > (2n ** 63n) - 1n) throw new Error(`“${field.name}” is outside the supported 64-bit integer range.`);
        record[field.name] = raw;
      }
    }
  }
  return record;
}

export default function App() {
  const [theme, setTheme] = useState<AppTheme>(() => {
    const saved = localStorage.getItem('oa_theme');
    if (saved === 'vip-aurora' && hasVipThemeUnlock()) return saved;
    return saved === 'light' || saved === 'dark' || saved === 'aviation' || saved === 'six-seven' || saved === 'studio' ? saved : 'aviation';
  });
  const [vipThemeUnlocked, setVipThemeUnlocked] = useState(() => hasVipThemeUnlock());
  const [vipThemeDialogOpen, setVipThemeDialogOpen] = useState(false);
  const [vipBehindScenesOpen, setVipBehindScenesOpen] = useState(false);
  const [vipThemePassphrase, setVipThemePassphrase] = useState('');
  const [vipThemeError, setVipThemeError] = useState('');
  const [clockTime, setClockTime] = useState(() => new Date());
  const [ribbonTab, setRibbonTab] = useState<RibbonTab>('File');
  const [ribbonCollapsed, setRibbonCollapsed] = useState(false);
  const [filePage, setFilePage] = useState<'Home' | 'New' | 'Open' | 'Info'>('Home');
  const [recentDbs, setRecentDbs] = useState<{ name: string; path: string }[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('oa_recent_dbs') || '[]');
      return Array.isArray(saved) ? saved.filter((item) => typeof item?.name === 'string' && typeof item?.path === 'string').slice(0, 8) : [];
    } catch { return []; }
  });
  const [dbInfo, setDbInfo] = useState<DbInfo | null>(null);
  const [tabs, setTabs] = useState<OpenTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [tabMenu, setTabMenu] = useState<{ x: number; y: number; tabId: string } | null>(null);
  const tabMenuRef = useRef<HTMLDivElement>(null);
  const tabNavigationGuards = useRef(new Map<string, (action: () => void) => void>());
  const [navSearch, setNavSearch] = useState('');
  const [navObjectFilter, setNavObjectFilter] = useState<'all' | 'tables' | 'query' | 'form' | 'report' | 'automation'>('all');
  const [navCollapsed, setNavCollapsed] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [statusMsg, setStatusMsg] = useState('Ready');
  const [appVersion, setAppVersion] = useState('');
  const [updateState, setUpdateState] = useState<UpdateStatus>({ status: 'idle' });
  const [dismissedUpdate, setDismissedUpdate] = useState('');
  const [nameModal, setNameModal] = useState<{ title: string; value: string; onConfirm: (val: string) => Promise<void> } | null>(null);
  const [confirmModal, setConfirmModal] = useState<{ message: string; onConfirm: () => Promise<void> } | null>(null);
  const [accessImportSummary, setAccessImportSummary] = useState<any | null>(null);
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const [usersModal, setUsersModal] = useState<boolean>(false);
  const [loginModal, setLoginModal] = useState<boolean>(false);
  const [adminLoginMode, setAdminLoginMode] = useState(false);
  const [reviewModal, setReviewModal] = useState<boolean>(false);
  const [currentUser, setCurrentUser] = useState<AppUser | null>(null);
  const [changePwModal, setChangePwModal] = useState<boolean>(false);
  const [adminUnlocked, setAdminUnlocked] = useState<boolean>(false);
  const [adminUsers, setAdminUsers] = useState<any[]>([]);
  const [adminReviews, setAdminReviews] = useState<CloudReview[]>([]);
  const [queryWizardOpen, setQueryWizardOpen] = useState<boolean>(false);
  const [tablePropertiesTarget, setTablePropertiesTarget] = useState<string | null>(null);
  const [databaseDocumenterOpen, setDatabaseDocumenterOpen] = useState(false);
  const [fieldAddRequest, setFieldAddRequest] = useState<{ sequence: number; accessType: string } | null>(null);
  const [commandSearch, setCommandSearch] = useState('');
  const [commandSearchOpen, setCommandSearchOpen] = useState(false);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('oa_theme', theme);
  }, [theme]);

  const unlockVipTheme = async (event: React.FormEvent) => {
    event.preventDefault();
    setVipThemeError('');
    if (!VIP_THEME_PIN_SHA256) {
      setVipThemeError('The VIP theme PIN is not configured in this build.');
      return;
    }
    try {
      if (!(await verifyVipThemePin(vipThemePassphrase, VIP_THEME_PIN_SHA256))) {
        setVipThemeError('That PIN did not unlock the VIP theme.');
        return;
      }
      rememberVipThemeUnlock();
      setVipThemeUnlocked(true);
      setTheme('vip-aurora');
      setVipThemeDialogOpen(false);
      setVipThemePassphrase('');
    } catch {
      setVipThemeError('The passphrase could not be checked in this app session.');
    }
  };

  useEffect(() => {
    // Remove the previous prototype's client-side API-key storage; cloud access now uses a publishable key and RLS.
    localStorage.removeItem('oa_sb_url');
    localStorage.removeItem('oa_sb_key');
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setClockTime(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let mounted = true;
    void window.openAccess.getAppVersion().then((version) => { if (mounted) setAppVersion(version); }).catch(() => {});
    void window.openAccess.getUpdateState().then((state) => { if (mounted) setUpdateState(state); }).catch(() => {});
    const unsubscribe = window.openAccess.onUpdateState((state) => {
      if (mounted) setUpdateState(state);
    });
    return () => { mounted = false; unsubscribe(); };
  }, []);

  const handleCheckForUpdates = async () => {
    setUpdateState({ status: 'checking' });
    try {
      const result = await window.openAccess.checkForUpdates();
      setUpdateState((current) => current.status === 'downloading' || current.status === 'downloaded' ? current : result);
      if (result.status === 'development') setStatusMsg('Update checks are available in the installed application.');
      else if (result.status === 'manual-install') setStatusMsg('For Linux .deb installs, download and install the latest .deb from GitHub Releases.');
      else if (result.status === 'current') setStatusMsg(`No newer update is available for OpenAccess Studio ${appVersion ? `v${appVersion}` : ''}.`);
      else if (result.status === 'available') setStatusMsg(`Version ${result.version} is available and will download automatically.`);
      else if (result.status === 'error') setStatusMsg(`Update check failed: ${result.message || 'network or feed error'}`);
    } catch (error: any) {
      setUpdateState({ status: 'error', message: error?.message || 'Could not check for updates.' });
      setStatusMsg(`Update check failed: ${error?.message || 'unknown error'}`);
    }
  };

  const updateStatusLabel = updateState.status === 'checking' ? 'Checking for updates…'
    : updateState.status === 'available' ? `Version ${updateState.version || ''} found; downloading…`
    : updateState.status === 'downloading' ? `Downloading update · ${updateState.percent ?? 0}%`
    : updateState.status === 'downloaded' ? `Version ${updateState.version || ''} is ready to install.`
    : updateState.status === 'current' ? `OpenAccess Studio v${appVersion || ''} is up to date.`
    : updateState.status === 'manual-install' ? 'Linux .deb updates are installed manually.'
    : updateState.status === 'error' ? updateState.message || 'Update check failed.'
    : updateState.status === 'development' ? 'Update checks run in installed builds.'
    : '';
  const updateNoticeKey = `${updateState.version || 'pending'}:${updateState.status === 'downloaded' ? 'ready' : 'download'}`;
  const updateNoticeVisible = ['available', 'downloading', 'downloaded'].includes(updateState.status) && dismissedUpdate !== updateNoticeKey;

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'd') {
        const target = event.target as HTMLElement | null;
        if (target?.isContentEditable || target?.closest('input, textarea, select, [contenteditable="true"]')) return;
        const tableTab = tabs.find((tab) => tab.id === activeTabId && (tab.type === 'table-datasheet' || tab.type === 'table-design'));
        if (tableTab) {
          event.preventDefault();
          const nextType = tableTab.type === 'table-datasheet' ? 'table-design' : 'table-datasheet';
          const nextTab: OpenTab = {
            id: `${nextType === 'table-design' ? 'design' : 'data'}:${tableTab.name}`,
            title: nextType === 'table-design' ? `${tableTab.name} (Design)` : tableTab.name,
            type: nextType,
            name: tableTab.name,
          };
          setTabs((previous) => previous.some((tab) => tab.id === nextTab.id) ? previous : [...previous, nextTab]);
          setActiveTabId(nextTab.id);
        }
      }
      if (event.key === 'F11') {
        event.preventDefault();
        setNavCollapsed((collapsed) => !collapsed);
      }
      if (event.ctrlKey && event.key === 'F1') {
        event.preventDefault();
        setRibbonCollapsed((collapsed) => !collapsed);
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, [tabs, activeTabId]);

  // 5-hour (18,000,000 ms) inactivity auto-lock
  useEffect(() => {
    if (!currentUser && !adminUnlocked) return;
    let timer: ReturnType<typeof setTimeout>;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        setCurrentUser(null);
        setAdminUnlocked(false);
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

  const refreshDb = useCallback(async () => {
    try {
      const info = await window.openAccess.getDatabaseInfo();
      setDbInfo(info);
    } catch {
      setDbInfo(null);
    }
  }, []);

  const runCompactAndRepair = useCallback(async () => {
    try {
      const result = await window.openAccess.compactAndRepair();
      setStatusMsg(`Compact & Repair: ${result.detail}`);
      await refreshDb();
    } catch (error) {
      setStatusMsg(`Compact & Repair failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [refreshDb]);

  const loadAdminData = useCallback(async () => {
    const localUsers = dbInfo ? await window.openAccess.listUsers() : [];
    setAdminUsers(localUsers);
    let cloudUsers: any[] = [];
    if (isSupabaseConfigured && currentUser?.accessToken && currentUser.role === 'admin') {
      const [users, reviews] = await Promise.all([
        loadCloudAdminUsers(currentUser.accessToken),
        loadCloudAdminReviews(currentUser.accessToken)
      ]);
      cloudUsers = users.map((user: any) => ({ ...user, username: `${user.email} (Cloud)`, role: 'user', cloud: true }));
      setAdminReviews(reviews);
    }
    setAdminUsers([...cloudUsers, ...localUsers.map((user: any) => ({ ...user, cloud: false }))]);
  }, [dbInfo, currentUser]);

  useEffect(() => {
    if (!adminUnlocked || currentUser?.role !== 'admin') return;
    void loadAdminData().catch((error: any) => setStatusMsg(`Could not load admin data: ${error.message}`));
  }, [adminUnlocked, currentUser, loadAdminData]);

  const rememberDatabase = (info: DbInfo) => {
    setRecentDbs((previous) => {
      const next = [{ name: info.name, path: info.path }, ...previous.filter((item) => item.path !== info.path)].slice(0, 8);
      localStorage.setItem('oa_recent_dbs', JSON.stringify(next));
      return next;
    });
  };

  const registerTabNavigationGuard = useCallback((id: string, guard: (action: () => void) => void) => {
    tabNavigationGuards.current.set(id, guard);
    return () => {
      if (tabNavigationGuards.current.get(id) === guard) tabNavigationGuards.current.delete(id);
    };
  }, []);

  const afterActiveTabGuard = (action: () => void) => {
    const guard = activeTabId ? tabNavigationGuards.current.get(activeTabId) : null;
    if (guard) guard(action);
    else action();
  };

  const openTab = useCallback((tab: OpenTab) => {
    const activate = () => {
      setTabs((prev) => (prev.some((t) => t.id === tab.id) ? prev : [...prev, tab]));
      setActiveTabId(tab.id);
    };
    if (activeTabId && activeTabId !== tab.id) {
      const guard = tabNavigationGuards.current.get(activeTabId);
      if (guard) { guard(activate); return; }
    }
    activate();
  }, [activeTabId]);

  const enterDatabase = (info: DbInfo, message: string) => {
    setDbInfo(info);
    rememberDatabase(info);
    const firstTable = info.tables[0];
    const initialTab: OpenTab | null = firstTable
      ? { id: `data:${firstTable}`, title: firstTable, type: 'table-datasheet', name: firstTable }
      : null;
    setTabs(initialTab ? [initialTab] : []);
    setActiveTabId(initialTab?.id ?? null);
    setRibbonTab('Home');
    setFilePage('Home');
    setStatusMsg(message);
  };

  const closeTab = (id: string) => {
    const close = () => setTabs((prev) => {
      const next = prev.filter((t) => t.id !== id);
      if (activeTabId === id) setActiveTabId(next[next.length - 1]?.id ?? null);
      return next;
    });
    const guard = tabNavigationGuards.current.get(id);
    if (guard) guard(close);
    else close();
  };

  const closeTabSequence = (ids: string[]) => {
    const closeAt = (index: number) => {
      if (index >= ids.length) return;
      const id = ids[index];
      const remove = () => {
        setTabs((previous) => {
          const next = previous.filter((tab) => tab.id !== id);
          if (activeTabId === id) setActiveTabId(next[next.length - 1]?.id ?? null);
          return next;
        });
        closeAt(index + 1);
      };
      const guard = tabNavigationGuards.current.get(id);
      if (guard) guard(remove);
      else remove();
    };
    closeAt(0);
  };

  useEffect(() => {
    if (!tabMenu) return;
    tabMenuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
    const dismissOutside = (event: PointerEvent) => {
      if (!tabMenuRef.current?.contains(event.target as Node)) setTabMenu(null);
    };
    const dismissEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setTabMenu(null);
    };
    window.addEventListener('pointerdown', dismissOutside);
    window.addEventListener('keydown', dismissEscape);
    return () => {
      window.removeEventListener('pointerdown', dismissOutside);
      window.removeEventListener('keydown', dismissEscape);
    };
  }, [tabMenu]);

  const createBlankDatabase = async () => {
    try {
      const created = await window.openAccess.createDatabase();
      if (!created) return;
      let info = created;
      let message = `Created ${created.name}`;
      try {
        await window.openAccess.createTable('Table1', [
          { name: 'ID', accessType: 'AutoNumber', isPrimary: true }
        ]);
      } catch (error: any) {
        message = `Created ${created.name}; starter table could not be created: ${error?.message || 'unknown error'}`;
      }
      try {
        info = await window.openAccess.getDatabaseInfo();
        if (message === `Created ${created.name}`) message = `Created ${info.name} · Table1 is open in Datasheet View`;
      } catch (error: any) {
        message += ` · Opened the new database, but could not refresh its object list: ${error?.message || 'unknown error'}`;
      }
      enterDatabase(info, message);
    } catch (error: any) {
      setStatusMsg(`Could not create database: ${error?.message || 'unknown error'}`);
    }
  };

  const handleNewDb = () => afterActiveTabGuard(() => { void createBlankDatabase(); });

  const createTemplateDatabase = async (template: (typeof STARTER_DATABASE_TEMPLATES)[number]) => {
    try {
      const created = await window.openAccess.createDatabase();
      if (!created) return;
      let message = `Created ${template.title} database · ${template.table} is open in Datasheet View`;
      try {
        await window.openAccess.createTable(template.table, template.fields);
      } catch (error: any) {
        message = `Created ${created.name}; could not add ${template.table}: ${error?.message || 'unknown error'}`;
      }
      let info = created;
      try { info = await window.openAccess.getDatabaseInfo(); }
      catch (error: any) { message += ` · Opened the database, but could not refresh its object list: ${error?.message || 'unknown error'}`; }
      enterDatabase(info, message);
    } catch (error: any) {
      setStatusMsg(`Could not create ${template.title} database: ${error?.message || 'unknown error'}`);
    }
  };

  const handleNewTemplate = (template: (typeof STARTER_DATABASE_TEMPLATES)[number]) => afterActiveTabGuard(() => { void createTemplateDatabase(template); });

  const openDatabaseDialog = async () => {
    try {
      const info = await window.openAccess.openDatabase();
      if (info) {
        enterDatabase(info, info.tables.length ? `Opened ${info.name} · ${info.tables[0]} is open in Datasheet View` : `Opened ${info.name}`);
      }
    } catch (error: any) {
      setStatusMsg(`Could not open database: ${error.message}`);
    }
  };

  const handleOpenDb = () => afterActiveTabGuard(() => { void openDatabaseDialog(); });

  const handleCloseDb = async () => {
    afterActiveTabGuard(() => {
      void (async () => {
        await window.openAccess.closeDatabase();
        setDbInfo(null);
        setTabs([]);
        setActiveTabId(null);
        setRibbonTab('File');
        setFilePage('Home');
        setStatusMsg('Database closed');
      })();
    });
  };

  const openRecentDatabaseNow = async (filePath: string) => {
    try {
      const info = await window.openAccess.openDatabase(filePath);
      if (!info) return;
      enterDatabase(info, info.tables.length ? `Opened ${info.name} · ${info.tables[0]} is open in Datasheet View` : `Opened ${info.name}`);
    } catch (e: any) {
      setStatusMsg(`Could not open recent database: ${e.message}. The recent-file shortcut has been kept so you can retry.`);
    }
  };

  const openRecentDatabase = (filePath: string) => afterActiveTabGuard(() => { void openRecentDatabaseNow(filePath); });

  const handleNewTable = (openInDesign = false) => {
    if (!dbInfo) return;
    setNameModal({
      title: openInDesign ? 'Create Table in Design View' : 'Create New Table',
      value: `Table${dbInfo.tables.length + 1}`,
      onConfirm: async (name) => {
        try {
          await window.openAccess.createTable(name, [
            { name: 'ID', accessType: 'AutoNumber', isPrimary: true }
          ]);
          await refreshDb();
          openTab(openInDesign
            ? { id: `design:${name}`, title: `${name} (Design)`, type: 'table-design', name }
            : { id: `data:${name}`, title: name, type: 'table-datasheet', name });
          setRibbonTab('Home');
          setStatusMsg(`Created table ${name} in ${openInDesign ? 'Design' : 'Datasheet'} View`);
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

  const requestFieldAdd = (accessType: string) => {
    setFieldAddRequest((previous) => ({ sequence: (previous?.sequence ?? 0) + 1, accessType }));
  };

  const activeTab = tabs.find((t) => t.id === activeTabId) || null;
  const isTableActive = activeTab && (activeTab.type === 'table-datasheet' || activeTab.type === 'table-design');
  const visibleRibbonTabs: RibbonTab[] = isTableActive ? [...BASE_RIBBON_TABS, 'Table Fields', 'Table'] : [...BASE_RIBBON_TABS];
  const commandActions: { label: string; keywords: string; disabled: boolean; run: () => void }[] = [
    { label: 'Create Table', keywords: 'new table datasheet', disabled: !dbInfo, run: () => handleNewTable() },
    { label: 'Create Table in Design View', keywords: 'new table designer fields', disabled: !dbInfo, run: () => handleNewTable(true) },
    { label: 'Create Query', keywords: 'query design sql', disabled: !dbInfo, run: () => handleNewObject('query', 'Query', { sql: 'SELECT 1 AS Result;' }) },
    { label: 'Create Form', keywords: 'form design', disabled: !dbInfo || !dbInfo.tables.length, run: () => handleNewObject('form', 'Form', { tableName: dbInfo?.tables[0] || '', controls: [] }) },
    { label: 'Database Documenter', keywords: 'database dictionary schema documentation relationships fields', disabled: !dbInfo, run: () => setDatabaseDocumenterOpen(true) },
    { label: 'Create Report', keywords: 'report design print', disabled: !dbInfo || !dbInfo.tables.length, run: () => handleNewObject('report', 'Report', { tableName: dbInfo?.tables[0] || '', title: 'Report' }) },
    { label: 'Switch to Datasheet View', keywords: 'table datasheet view', disabled: !activeTab || activeTab.type !== 'table-design', run: () => { if (activeTab) openTab({ id: `data:${activeTab.name}`, title: activeTab.name, type: 'table-datasheet', name: activeTab.name }); } },
    { label: 'Switch to Design View', keywords: 'table design view', disabled: !activeTab || activeTab.type !== 'table-datasheet', run: () => { if (activeTab) openTab({ id: `design:${activeTab.name}`, title: `${activeTab.name} (Design)`, type: 'table-design', name: activeTab.name }); } },
  ];
  const matchingCommands = commandSearch.trim()
    ? commandActions.filter((command) => !command.disabled && `${command.label} ${command.keywords}`.toLowerCase().includes(commandSearch.trim().toLowerCase())).slice(0, 7)
    : [];
  const runCommand = (command: (typeof commandActions)[number]) => {
    command.run();
    setCommandSearch('');
    setCommandSearchOpen(false);
  };

  return (
    <div className="app-shell">
      <div className="titlebar">
        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button className="quick-access-btn" title="New Database" aria-label="New Database" onClick={handleNewDb}><Plus size={14} /></button>
          <button className="quick-access-btn" title="Open Database" aria-label="Open Database" onClick={handleOpenDb}><FolderOpen size={14} /></button>
          <img src="./brand-mark.svg" alt="" style={{ height: 24, width: 24 }} />
          OpenAccess Studio {dbInfo ? `— ${dbInfo.name}` : ''}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {ribbonTab === 'File' && dbInfo && <button className="btn-sec" onClick={() => setRibbonTab('Home')}>← Back to database</button>}
          {currentUser ? (
            <>
              <button className="btn-sec" onClick={() => setChangePwModal(true)}>Change Password</button>
            <button className="btn-sec" onClick={() => { setCurrentUser(null); setAdminUnlocked(false); }} title="Sign Out">{currentUser.email} (Sign Out)</button>
            </>
          ) : (
            <button className="btn-sec" disabled={!dbInfo} onClick={() => { setAdminLoginMode(false); setLoginModal(true); }}><LogIn size={13} style={{ marginRight: 4, verticalAlign: 'middle' }} />Sign In</button>
          )}
          {theme === 'vip-aurora' && <button className="vip-behind-scenes-trigger" onClick={() => setVipBehindScenesOpen(true)}><Sparkles size={14} /> Behind the Studio</button>}
          <label className="theme-picker" title="Choose the application appearance">
            {theme === 'six-seven' ? <span aria-hidden="true" style={{ fontWeight: 800, letterSpacing: '-.08em' }}>6·7</span> : theme === 'vip-aurora' ? <Star size={14} aria-hidden="true" /> : theme === 'studio' ? <Database size={14} aria-hidden="true" /> : <Plane size={14} aria-hidden="true" />}
            <span>Appearance</span>
            <select aria-label="Application appearance" value={theme} onChange={(event) => {
              const next = event.target.value as AppTheme;
              if (next === 'vip-aurora' && !vipThemeUnlocked) {
                setVipThemePassphrase('');
                setVipThemeError('');
                setVipThemeDialogOpen(true);
                return;
              }
              setTheme(next);
            }}>
              <option value="aviation">Aviation Dark</option>
              <option value="light">Classic Light</option>
              <option value="dark">Classic Dark</option>
              <option value="six-seven">6–7 Meme</option>
              <option value="studio">OpenAccess Studio — Flight Deck</option>
              <option value="vip-aurora">✦ VIP Aurora {vipThemeUnlocked ? '' : '(locked)'}</option>
            </select>
          </label>
        </div>
      </div>

      <div className={`ribbon-tabs ${ribbonTab === 'File' ? 'ribbon-tabs-hidden' : ''}`}>
        {visibleRibbonTabs.map((t) => (
          <button key={t} className={`ribbon-tab ${ribbonTab === t ? 'active' : ''}`} onClick={() => { const navigate = () => { if (t === 'File') setFilePage('Home'); setRibbonTab(t); }; if (t === 'File') afterActiveTabGuard(navigate); else navigate(); }}>
            {t}
          </button>
        ))}
        <div className="command-search-shell">
          <Search size={15} aria-hidden="true" />
          <input
            aria-label="Tell me what you want to do"
            aria-expanded={commandSearchOpen && matchingCommands.length > 0}
            placeholder="Tell me what you want to do"
            value={commandSearch}
            onFocus={() => setCommandSearchOpen(true)}
            onChange={(event) => { setCommandSearch(event.target.value); setCommandSearchOpen(true); }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') { setCommandSearch(''); setCommandSearchOpen(false); }
              if (event.key === 'Enter' && matchingCommands[0]) { event.preventDefault(); runCommand(matchingCommands[0]); }
            }}
            onBlur={() => window.setTimeout(() => setCommandSearchOpen(false), 120)}
          />
          {commandSearchOpen && commandSearch.trim() && (
            <div className="command-search-results" role="listbox" aria-label="Matching commands">
              {matchingCommands.length ? matchingCommands.map((command) => (
                <button key={command.label} type="button" role="option" className="command-search-result" onMouseDown={(event) => event.preventDefault()} onClick={() => runCommand(command)}>
                  <Search size={14} aria-hidden="true" /><span>{command.label}</span><ChevronRight size={14} aria-hidden="true" />
                </button>
              )) : <div className="command-search-empty">No matching commands</div>}
            </div>
          )}
        </div>
        {ribbonTab !== 'File' && <button className="ribbon-collapse" aria-label={ribbonCollapsed ? 'Expand ribbon' : 'Collapse ribbon'} title={`${ribbonCollapsed ? 'Expand' : 'Collapse'} Ribbon (Ctrl+F1)`} onClick={() => setRibbonCollapsed((collapsed) => !collapsed)}>{ribbonCollapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}</button>}
      </div>

      <div className={`ribbon-bar ${ribbonTab === 'File' || ribbonCollapsed ? 'ribbon-bar-hidden' : ''}`}>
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
            <button className="ribbon-btn" disabled={!dbInfo} onClick={() => setShareDialogOpen(true)} title="Create a database copy and open an email or WhatsApp message"><Share2 size={16} />Share</button>
          </>
        )}

        {ribbonTab === 'Home' && (
          <>
            <RibbonGroup label="Records"><button className="ribbon-btn" disabled={!dbInfo} onClick={refreshDb}><RefreshCw size={16} />Refresh</button></RibbonGroup>
            <RibbonGroup label="Views">
              <button className="ribbon-btn" disabled={!activeTab || activeTab.type !== 'table-datasheet'} onClick={() => {
                if (activeTab) openTab({ id: `design:${activeTab.name}`, title: `${activeTab.name} (Design)`, type: 'table-design', name: activeTab.name });
              }}><Wrench size={16} />Design View</button>
              <button className="ribbon-btn" disabled={!activeTab || activeTab.type !== 'table-design'} onClick={() => {
                if (activeTab) openTab({ id: `data:${activeTab.name}`, title: activeTab.name, type: 'table-datasheet', name: activeTab.name });
              }}><Table2 size={16} />Datasheet View</button>
            </RibbonGroup>
          </>
        )}

        {ribbonTab === 'Create' && (
          <>
            <RibbonGroup label="Tables">
              <button className="ribbon-btn" disabled={!dbInfo} onClick={() => handleNewTable(false)}><Table2 size={16} />Table</button>
              <button className="ribbon-btn" disabled={!dbInfo} onClick={() => handleNewTable(true)}><Wrench size={16} />Table Design</button>
            </RibbonGroup>
            <RibbonGroup label="Queries">
              <button className="ribbon-btn" disabled={!dbInfo} onClick={() => setQueryWizardOpen(true)}><Search size={16} />Query Wizard</button>
              <button className="ribbon-btn" disabled={!dbInfo} onClick={() => handleNewObject('query', 'Query', { sql: 'SELECT 1 AS Result;' })}><Search size={16} />Query Design</button>
            </RibbonGroup>
            <RibbonGroup label="Forms & Reports">
              <button className="ribbon-btn" disabled={!dbInfo || !dbInfo.tables.length} title={!dbInfo?.tables.length ? 'Create a table first' : ''} onClick={() => handleNewObject('form', 'Form', { tableName: dbInfo?.tables[0] || '', controls: [] })}><LayoutTemplate size={16} />Form</button>
              <button className="ribbon-btn" disabled={!dbInfo || !dbInfo.tables.length} title={!dbInfo?.tables.length ? 'Create a table first' : ''} onClick={() => handleNewObject('report', 'Report', { tableName: dbInfo?.tables[0] || '', title: 'Report' })}><FileText size={16} />Report</button>
            </RibbonGroup>
            <RibbonGroup label="Other">
              <button className="ribbon-btn" disabled={!dbInfo} onClick={() => handleNewObject('macro', 'Macro', { steps: [{ action: 'ShowMessage', arg: 'Hello from OpenAccess Macro!' }] })}><Play size={16} />Macro</button>
              <button className="ribbon-btn" disabled={!dbInfo} onClick={() => handleNewObject('module', 'Module', { code: '// OpenAccess Module\nreturn "Module executed";' })}><FileCode2 size={16} />Module</button>
            </RibbonGroup>
          </>
        )}

        {ribbonTab === 'External Data' && (
          <>
            <RibbonGroup label="Text files">
              <button className="ribbon-btn" disabled={!dbInfo} onClick={async () => {
                try {
                  const res = await window.openAccess.importCsv();
                  if (res) { await refreshDb(); setStatusMsg(`Imported ${res.inserted} rows into ${res.tableName}`); }
                } catch (error: any) { setStatusMsg(`CSV import failed: ${error.message}`); }
            }}><Upload size={16} />Import CSV</button>
            <button className="ribbon-btn" disabled={!dbInfo || !activeTab || activeTab.type !== 'table-datasheet'} onClick={async () => {
              if (!activeTab) return;
              try {
                const res = await window.openAccess.exportCsv(activeTab.name);
                if (res) setStatusMsg(`Exported ${activeTab.name} to ${res.path}`);
              } catch (error: any) { setStatusMsg(`CSV export failed: ${error.message}`); }
            }}><Download size={16} />Export CSV</button>
            </RibbonGroup>
            <RibbonGroup label="JSON">
            <button className="ribbon-btn" disabled={!dbInfo} onClick={async () => {
              try {
                const res = await window.openAccess.importJson();
                if (res) { await refreshDb(); setStatusMsg(`Imported ${res.inserted} JSON rows into ${res.tableName}`); }
              } catch (error: any) { setStatusMsg(`JSON import failed: ${error.message}`); }
            }}><Upload size={16} />Import JSON</button>
            <button className="ribbon-btn" disabled={!dbInfo || !activeTab || activeTab.type !== 'table-datasheet'} onClick={async () => {
              if (!activeTab) return;
              try {
                const res = await window.openAccess.exportJson(activeTab.name);
                if (res) setStatusMsg(`Exported ${activeTab.name} to ${res.path}`);
              } catch (error: any) { setStatusMsg(`JSON export failed: ${error.message}`); }
            }}><Download size={16} />Export JSON</button>
            </RibbonGroup>
            <RibbonGroup label="Excel">
            <button className="ribbon-btn" disabled={!dbInfo} onClick={async () => {
              try {
                const res = await window.openAccess.importExcel();
                if (res) { await refreshDb(); setStatusMsg(`Imported ${res.inserted} Excel rows into ${res.tableName}`); }
              } catch (error: any) { setStatusMsg(`Excel import failed: ${error.message}`); }
            }}><Upload size={16} />Import Excel</button>
            <button className="ribbon-btn" disabled={!dbInfo || !activeTab || activeTab.type !== 'table-datasheet'} onClick={async () => {
              if (!activeTab) return;
              try {
                const res = await window.openAccess.exportExcel(activeTab.name);
                if (res) setStatusMsg(`Exported ${activeTab.name} to ${res.path}`);
              } catch (error: any) { setStatusMsg(`Excel export failed: ${error.message}`); }
            }}><Download size={16} />Export Excel</button>
            </RibbonGroup>
            <RibbonGroup label="Access databases">
            <button className="ribbon-btn" disabled={!dbInfo} onClick={async () => {
              try {
                const res = await window.openAccess.importAccessDatabase();
                if (res) { await refreshDb(); setAccessImportSummary(res); setStatusMsg(`Access import finished: ${res.tables.length} tables, ${res.queries?.length || 0} queries, ${res.relationships?.length || 0} relationships, ${res.inserted} records`); }
              } catch (error: any) {
                setStatusMsg(`Access import failed: ${error.message}`);
              }
            }}><Upload size={16} />Import Access</button>
            </RibbonGroup>
          </>
        )}

        {ribbonTab === 'Database Tools' && (
          <>
            <RibbonGroup label="Documentation"><button className="ribbon-btn" disabled={!dbInfo} onClick={() => setDatabaseDocumenterOpen(true)}><FileText size={16} />Database Documenter</button></RibbonGroup>
            <RibbonGroup label="Relationships"><button className="ribbon-btn" disabled={!dbInfo} onClick={() => openTab({ id: 'relationships', title: 'Relationships', type: 'relationships', name: 'Relationships' })}><GitBranch size={16} />Relationships</button></RibbonGroup>
            <RibbonGroup label="Tools"><button className="ribbon-btn" disabled={!dbInfo} onClick={() => { void runCompactAndRepair(); }}><Database size={16} />Compact & Repair</button></RibbonGroup>
            <RibbonGroup label="Security"><button className="ribbon-btn" disabled={!dbInfo} onClick={() => setUsersModal(true)}><Users size={16} />Users & Login</button></RibbonGroup>
          </>
        )}

        {ribbonTab === 'Table Fields' && isTableActive && activeTab && (
          <>
            <RibbonGroup label="Views">
              <button className="ribbon-btn" onClick={() => {
                const nextType = activeTab.type === 'table-datasheet' ? 'table-design' : 'table-datasheet';
                openTab({ id: `${nextType === 'table-design' ? 'design' : 'data'}:${activeTab.name}`, title: nextType === 'table-design' ? `${activeTab.name} (Design)` : activeTab.name, type: nextType, name: activeTab.name });
              }}><Wrench size={16} />Switch View</button>
            </RibbonGroup>
            <RibbonGroup label="Add Field">
              {(['Short Text', 'Number', 'Currency', 'Date/Time', 'Yes/No'] as const).map((type) => (
                <button key={type} type="button" className="ribbon-btn ribbon-field-type" disabled={activeTab.type !== 'table-datasheet'} title={`Add a ${type} field`} onClick={() => requestFieldAdd(type)}>
                  <span aria-hidden="true">{type === 'Short Text' ? 'Aa' : type === 'Number' ? '123' : type === 'Currency' ? '$' : type === 'Date/Time' ? '◷' : '✓'}</span>{type}
                </button>
              ))}
              <button type="button" className="ribbon-btn" disabled={activeTab.type !== 'table-datasheet'} title="Choose a field type and name" onClick={() => requestFieldAdd('Short Text')}><Plus size={16} />More Fields</button>
            </RibbonGroup>
            <RibbonGroup label="Field Properties">
              <button className="ribbon-btn" onClick={() => openTab({ id: `design:${activeTab.name}`, title: `${activeTab.name} (Design)`, type: 'table-design', name: activeTab.name })}><Wrench size={16} />Properties &amp; Validation</button>
            </RibbonGroup>
          </>
        )}

        {ribbonTab === 'Table' && isTableActive && activeTab && (
          <>
            <RibbonGroup label="Views">
              <button className="ribbon-btn" disabled={activeTab.type === 'table-datasheet'} onClick={() => openTab({ id: `data:${activeTab.name}`, title: activeTab.name, type: 'table-datasheet', name: activeTab.name })}><Table2 size={16} />Datasheet View</button>
              <button className="ribbon-btn" disabled={activeTab.type === 'table-design'} onClick={() => openTab({ id: `design:${activeTab.name}`, title: `${activeTab.name} (Design)`, type: 'table-design', name: activeTab.name })}><Wrench size={16} />Design View</button>
            </RibbonGroup>
            <RibbonGroup label="Table">
              <button className="ribbon-btn" title={`View schema and relationships for ${activeTab.name}`} onClick={() => setTablePropertiesTarget(activeTab.name)}><Database size={16} />Table Properties</button>
              <button className="ribbon-btn" onClick={async () => { await refreshDb(); setStatusMsg(`Refreshed ${activeTab.name}`); }}><RefreshCw size={16} />Refresh</button>
              <button className="ribbon-btn" onClick={() => setNameModal({ title: `Rename ${activeTab.name}`, value: activeTab.name, onConfirm: async (newName) => { await window.openAccess.renameTable(activeTab.name, newName); await refreshDb(); openTab({ id: `${activeTab.type === 'table-design' ? 'design' : 'data'}:${newName}`, title: activeTab.type === 'table-design' ? `${newName} (Design)` : newName, type: activeTab.type, name: newName }); setStatusMsg(`Renamed table to ${newName}`); } })}><FileCode2 size={16} />Rename</button>
              <button className="ribbon-btn" onClick={() => setConfirmModal({ message: `Delete table “${activeTab.name}” and all of its records?`, onConfirm: async () => { await window.openAccess.dropTable(activeTab.name); closeTab(activeTab.id); await refreshDb(); setStatusMsg(`Deleted table ${activeTab.name}`); } })}><Trash2 size={16} />Delete Table</button>
            </RibbonGroup>
          </>
        )}

        {ribbonTab === 'Admin' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Shield size={16} />
            {currentUser?.role !== 'admin' ? (
              <><span>{isSupabaseConfigured ? 'Sign in with your verified Supabase administrator account to view cloud registrations and reviews.' : 'Admin sign-in is available after Supabase is configured.'}</span><button className="btn-accent" onClick={() => { setAdminLoginMode(true); setLoginModal(true); }}>Admin Sign In</button></>
            ) : (
              <>
                <span style={{ fontWeight: 600, color: 'var(--accent)' }}>{adminUnlocked ? 'Admin access verified' : 'Administrator account signed in'}</span>
                <button className="btn-sec" onClick={() => void loadAdminData().catch((error: any) => setStatusMsg(`Could not load admin data: ${error.message}`))}>Refresh Admin Data</button>
                <button className="btn-sec" onClick={() => setAdminUnlocked((value) => !value)}>{adminUnlocked ? 'Lock' : 'Open Admin'}</button>
              </>
            )}
          </div>
        )}

        {ribbonTab === 'Help' && (
          <>
            <button className="ribbon-btn" disabled={!dbInfo} onClick={() => setReviewModal(true)}><Star size={16} />Leave Review</button>
            <button className="ribbon-btn" onClick={() => setStatusMsg(`OpenAccess Studio v${appVersion || '—'} · Created by Samay Ghosh`)}><HelpCircle size={16} />About</button>
            <RibbonGroup label="Updates">
              <button className="ribbon-btn" disabled={updateState.status === 'checking' || updateState.status === 'downloading'} onClick={() => void handleCheckForUpdates()}><RefreshCw size={16} />Check for Updates</button>
              {updateState.status === 'downloaded' && <button className="ribbon-btn" onClick={async () => {
                const installed = await window.openAccess.installUpdate();
                if (!installed) setStatusMsg('No downloaded update is ready to install.');
              }}><Download size={16} />Restart to Update</button>}
              {updateStatusLabel && <span className="update-status" role="status">{updateStatusLabel}</span>}
            </RibbonGroup>
          </>
        )}
      </div>

      {ribbonTab === 'File' ? (
        <div className="backstage">
          <nav className="backstage-nav" aria-label="File menu">
            <div className="backstage-brand"><img src="./brand-mark.svg" alt="" /><span>OpenAccess Studio</span></div>
            {(['Home', 'New', 'Open', 'Info'] as const).map((page) => (
              <button key={page} className={`backstage-nav-item ${filePage === page ? 'active' : ''}`} onClick={() => setFilePage(page)}>
                {page === 'Home' ? '⌂' : page === 'New' ? '+' : page === 'Open' ? '▱' : 'ⓘ'}<span>{page === 'Info' ? 'Database Info' : page}</span>
              </button>
            ))}
            {dbInfo && <button className="backstage-nav-item backstage-close" onClick={handleCloseDb}><X size={16} /><span>Close Database</span></button>}
          </nav>
          <main className="backstage-content">
            {filePage === 'Home' && (
              <>
                <h1>Good {clockTime.getHours() < 12 ? 'morning' : clockTime.getHours() < 18 ? 'afternoon' : 'evening'}</h1>
                <section className="backstage-section">
                  <div className="backstage-section-head"><h2>New</h2><button className="text-action" onClick={() => setFilePage('New')}>More templates →</button></div>
                  <div className="starter-template-grid">
                    <button className="new-database-card" onClick={handleNewDb}><span className="database-file-icon"><Database size={25} /></span><strong>Blank database</strong><small>Start from an empty Access database</small></button>
                    {STARTER_DATABASE_TEMPLATES.map((template) => <button key={template.id} className="new-database-card starter-template-card" onClick={() => void handleNewTemplate(template)}><span className="database-file-icon">{template.icon}</span><strong>{template.title}</strong><small>{template.description}</small></button>)}
                  </div>
                </section>
                <section className="backstage-section recent-section">
                  <div className="backstage-section-head"><h2>Open</h2><button className="text-action" onClick={() => setFilePage('Open')}>Browse for a database →</button></div>
                  <div className="recent-switch"><span className="recent-pill">Recent</span><span>Databases opened on this computer</span></div>
                  {recentDbs.length ? (
                    <div className="recent-list">
                      {recentDbs.map((item) => <button key={item.path} className="recent-database" onClick={() => openRecentDatabase(item.path)}><span className="recent-db-icon"><Database size={18} /></span><span className="recent-db-label"><strong>{item.name}</strong><small>{item.path}</small></span><span className="recent-db-date">Open</span></button>)}
                    </div>
                  ) : <div className="recent-empty"><FolderOpen size={22} /><span>Your recent databases will appear here.</span><button className="btn-sec" onClick={handleOpenDb}>Open a database</button></div>}
                </section>
              </>
            )}
            {filePage === 'New' && (
              <section className="file-page-card file-template-page"><p className="eyebrow">CREATE</p><h1>Choose a database template</h1><p>Each starter creates a real <code>.accdb</code> file with a useful table design. Choose a save location to get started.</p><div className="starter-template-grid"><button className="new-database-card" onClick={handleNewDb}><span className="database-file-icon"><Database size={25} /></span><strong>Blank database</strong><small>Start with Table1 open in Datasheet View</small></button>{STARTER_DATABASE_TEMPLATES.map((template) => <button key={template.id} className="new-database-card starter-template-card" onClick={() => void handleNewTemplate(template)}><span className="database-file-icon">{template.icon}</span><strong>{template.title}</strong><small>{template.description}</small></button>)}</div></section>
            )}
            {filePage === 'Open' && (
                  <section className="file-page-card"><p className="eyebrow">OPEN</p><h1>Open a database</h1><p>Open an OpenAccess database or work directly with a Microsoft Access <code>.accdb</code> or <code>.mdb</code> file.</p><button className="btn-accent" onClick={handleOpenDb}><FolderOpen size={16} /> Browse for a database</button></section>
            )}
            {filePage === 'Info' && (
              <section className="file-page-card"><p className="eyebrow">DATABASE INFORMATION</p><h1>{dbInfo?.name || 'No database open'}</h1>{dbInfo ? <><dl className="database-info-list"><dt>Location</dt><dd>{dbInfo.path}</dd><dt>Tables</dt><dd>{dbInfo.tables.length}</dd><dt>Saved objects</dt><dd>{dbInfo.objects.length}</dd><dt>File size</dt><dd>{(dbInfo.sizeBytes / 1024).toFixed(1)} KB</dd></dl><div style={{ display: 'flex', gap: 8 }}><button className="btn-sec" onClick={async () => { const result = await window.openAccess.backupDatabase(); if (result) setStatusMsg(`Backed up to ${result.backupPath}`); }}>Back Up Database</button><button className="btn-sec" onClick={() => { void runCompactAndRepair(); }}>Compact &amp; Repair</button></div></> : <p>Open a database to see its file and object details here.</p>}</section>
            )}
          </main>
        </div>
      ) : (
      <div className="workspace">
        <aside className={`nav-pane ${navCollapsed ? 'nav-pane-collapsed' : ''}`}>
          <div className="nav-header">
            {!navCollapsed && <select className="nav-object-filter" aria-label="Filter navigation objects" value={navObjectFilter} onChange={(event) => setNavObjectFilter(event.target.value as typeof navObjectFilter)}>
              <option value="all">All Access Objects</option>
              <option value="tables">Tables</option>
              <option value="query">Queries</option>
              <option value="form">Forms</option>
              <option value="report">Reports</option>
              <option value="automation">Macros &amp; Modules</option>
            </select>}
            <button className="nav-collapse-button" aria-label={navCollapsed ? 'Expand Navigation Pane' : 'Collapse Navigation Pane'} title={`${navCollapsed ? 'Expand' : 'Collapse'} Navigation Pane (F11)`} onClick={() => setNavCollapsed((collapsed) => !collapsed)}>{navCollapsed ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}</button>
          </div>
          {!navCollapsed && <div className="nav-search">
            <input placeholder="Search objects..." value={navSearch} onChange={(e) => setNavSearch(e.target.value)} />
          </div>}
          {!navCollapsed && <>
          <div className="nav-list">
            {!dbInfo ? (
              <p style={{ padding: 10, color: 'var(--muted)' }}>No database open.</p>
            ) : (
              <>
                {(navObjectFilter === 'all' || navObjectFilter === 'tables') && <NavGroup title="Tables" collapsed={!!collapsed.tables} onToggle={() => setCollapsed((c) => ({ ...c, tables: !c.tables }))}>
                  {dbInfo.tables.filter((t) => t.toLowerCase().includes(navSearch.toLowerCase())).map((t) => (
                    <div key={t} className="nav-item" onDoubleClick={() => openTab({ id: `data:${t}`, title: t, type: 'table-datasheet', name: t })}>
                      <span>{t}</span>
                      <span className="nav-item-actions">
                        <button className="nav-open-button" title={`Open ${t} datasheet`} onClick={() => openTab({ id: `data:${t}`, title: t, type: 'table-datasheet', name: t })}><FolderOpen size={13} /><span>Open</span></button>
                        <button className="btn-sec" title={`Design ${t}`} style={{ padding: '1px 5px', fontSize: 11 }} onClick={() => openTab({ id: `design:${t}`, title: `${t} (Design)`, type: 'table-design', name: t })}>Design</button>
                        <button className="btn-sec" title={`Delete table ${t}`} aria-label={`Delete table ${t}`} style={{ padding: '1px 5px', fontSize: 11 }} onClick={() => {
                          setConfirmModal({
                            message: `Delete table "${t}"?`,
                            onConfirm: async () => { await window.openAccess.dropTable(t); closeTab(`data:${t}`); closeTab(`design:${t}`); await refreshDb(); }
                          });
                        }}>×</button>
                      </span>
                    </div>
                  ))}
                </NavGroup>}
                {(['query', 'form', 'report', 'macro', 'module'] as ObjectKind[]).map((kind) => {
                  const matchesFilter = navObjectFilter === 'all' || navObjectFilter === kind || (navObjectFilter === 'automation' && (kind === 'macro' || kind === 'module'));
                  if (!matchesFilter) return null;
                  const items = dbInfo.objects.filter((o) => o.kind === kind && o.name.toLowerCase().includes(navSearch.toLowerCase()));
                  const label = kind === 'query' ? 'Queries' : `${kind.charAt(0).toUpperCase()}${kind.slice(1)}s`;
                  return (
                    <NavGroup key={kind} title={label} collapsed={!!collapsed[kind]} onToggle={() => setCollapsed((c) => ({ ...c, [kind]: !c[kind] }))}>
                      {items.map((o) => (
                        <div key={o.name} className="nav-item" onDoubleClick={() => openTab({ id: `${kind}:${o.name}`, title: o.name, type: kind, name: o.name })}>
                          <span>{o.name}</span>
                          <span className="nav-item-actions">
                          <button className="nav-open-button" title={`Open ${o.name}`} onClick={() => openTab({ id: `${kind}:${o.name}`, title: o.name, type: kind, name: o.name })}><FolderOpen size={13} /><span>Open</span></button>
                          <button className="btn-sec" disabled={Boolean(o.definition?.nativeAccess)} aria-label={`Delete ${kind} ${o.name}`} style={{ padding: '1px 5px', fontSize: 11 }} onClick={() => {
                            setConfirmModal({
                              message: `Delete ${kind} "${o.name}"?`,
                            onConfirm: async () => { await window.openAccess.deleteObject(kind, o.name); closeTab(`${kind}:${o.name}`); await refreshDb(); }
                            });
                          }} title={o.definition?.nativeAccess ? 'Native Access QueryDefs are read only in OpenAccess Studio' : `Delete ${kind} ${o.name}`}>×</button>
                          </span>
                        </div>
                      ))}
                    </NavGroup>
                  );
                })}
              </>
            )}
          </div>
          </>}
        </aside>

        <main className="main-pane">
          {tabs.length > 0 && (
            <div className="doc-tabs">
              {tabs.map((t) => (
                <div key={t.id} className={`doc-tab ${t.id === activeTabId ? 'active' : ''}`} onClick={() => openTab(t)} onContextMenu={(event) => {
                  event.preventDefault();
                  const x = Math.max(8, Math.min(event.clientX, window.innerWidth - 204));
                  const y = Math.max(8, Math.min(event.clientY, window.innerHeight - 128));
                  setTabMenu({ x, y, tabId: t.id });
                }}>
                  <span>{t.title}</span>
                  <button aria-label={`Close ${t.title}`} title={`Close ${t.title}`} style={{ border: 'none', background: 'transparent', color: 'inherit' }} onClick={(e) => { e.stopPropagation(); closeTab(t.id); }}>×</button>
                </div>
              ))}
            </div>
          )}

          {tabMenu && tabs.some((tab) => tab.id === tabMenu.tabId) && (
            <div ref={tabMenuRef} className="tab-context-menu" role="menu" aria-label="Document tab actions" style={{ left: tabMenu.x, top: tabMenu.y }}>
              <button role="menuitem" onClick={() => { const id = tabMenu.tabId; setTabMenu(null); closeTab(id); }}>Close</button>
              <button role="menuitem" disabled={tabs.length < 2} onClick={() => {
                const keepId = tabMenu.tabId;
                const toClose = [
                  ...tabs.filter((tab) => tab.id !== keepId && tab.id !== activeTabId).map((tab) => tab.id),
                  ...tabs.filter((tab) => tab.id === activeTabId && tab.id !== keepId).map((tab) => tab.id),
                ];
                setTabMenu(null);
                closeTabSequence(toClose);
              }}>Close Others</button>
              <button role="menuitem" onClick={() => {
                const toClose = [...tabs.filter((tab) => tab.id !== activeTabId).map((tab) => tab.id), ...tabs.filter((tab) => tab.id === activeTabId).map((tab) => tab.id)];
                setTabMenu(null);
                closeTabSequence(toClose);
              }}>Close All</button>
            </div>
          )}

          {isTableActive && activeTab && (
            <div className="object-view-bar">
              <div className="object-view-context">
                <Table2 size={16} aria-hidden="true" />
                <span>{activeTab.name}</span>
                <span className="object-view-caption">Table views</span>
              </div>
              <div className="object-view-switch" role="toolbar" aria-label={`${activeTab.name} views`}>
                <button
                  type="button"
                  className={`object-view-option ${activeTab.type === 'table-datasheet' ? 'active' : ''}`}
                  aria-pressed={activeTab.type === 'table-datasheet'}
                  title="View and edit table records (Ctrl+Shift+D)"
                  onClick={() => openTab({ id: `data:${activeTab.name}`, title: activeTab.name, type: 'table-datasheet', name: activeTab.name })}
                ><Table2 size={15} />Datasheet</button>
                <button
                  type="button"
                  className={`object-view-option ${activeTab.type === 'table-design' ? 'active' : ''}`}
                  aria-pressed={activeTab.type === 'table-design'}
                  title="Edit field definitions and table properties (Ctrl+Shift+D)"
                  onClick={() => openTab({ id: `design:${activeTab.name}`, title: `${activeTab.name} (Design)`, type: 'table-design', name: activeTab.name })}
                ><Wrench size={15} />Design</button>
              </div>
            </div>
          )}

          <div className="doc-content">
            {ribbonTab === 'Admin' && adminUnlocked && currentUser?.role === 'admin' ? (
              <div style={{ maxWidth: 900 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 16 }}>
                  <img src="./brand-horizontal.svg" alt="OpenAccess Studio" style={{ height: 56, maxWidth: '100%' }} />
                  <div>
                    <h2 style={{ margin: 0 }}>Admin Dashboard</h2>
                    <p style={{ margin: 0, color: 'var(--muted)' }}>Cloud registrations and reviews for OpenAccess Studio</p>
                  </div>
                </div>
                <h3>Registered Users ({adminUsers.length})</h3>
                <table className="grid-table" style={{ marginBottom: 20 }}>
                  <thead><tr><th>ID</th><th>Email ID</th><th>Role</th><th>Created At</th><th>Action</th></tr></thead>
                  <tbody>{adminUsers.map((u) => (
                    <tr key={u.id}>
                      <td>{u.id}</td>
                      <td>{u.username}</td>
                      <td>{u.role}</td>
                      <td>{u.created_at}</td>
                      <td>
                        {!u.cloud && <button className="btn-sec" onClick={async () => {
                          setAdminUsers(await window.openAccess.deleteUser(u.id));
                          setStatusMsg(`Removed account ${u.username}`);
                        }}>Remove</button>}
                      </td>
                    </tr>
                  ))}</tbody>
                </table>
                <section className="admin-reviews-section">
                  <h3>Reviews ({adminReviews.length})</h3>
                  {adminReviews.length === 0 ? (
                    <p style={{ color: 'var(--muted)' }}>No reviews have been submitted yet.</p>
                  ) : (
                    <div className="admin-reviews-list">
                      {adminReviews.map((review) => (
                        <article className="admin-review-card" key={review.id}>
                          <header><strong>{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}</strong><time dateTime={review.created_at}>{new Date(review.created_at).toLocaleString()}</time></header>
                          <p>{review.comment}</p>
                          <small>{review.email || 'Email not provided'}</small>
                        </article>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            ) : !dbInfo ? (
              <div className="welcome">
                <img src="./brand-horizontal.svg" alt="OpenAccess Studio" style={{ width: 330, maxWidth: '100%', marginBottom: 14 }} />
                <h1>Welcome to OpenAccess Studio</h1>
                <p style={{ color: 'var(--muted)' }}>Create a Microsoft Access <code>.accdb</code> database or open an existing <code>.accdb</code>, <code>.mdb</code>, or OpenAccess <code>.oadb</code> file to work with tables, queries, forms, reports, and other objects.</p>
                <div style={{ display: 'flex', gap: 10, marginTop: 18 }}>
                  <button className="btn-accent" onClick={handleNewDb}>New Blank Database</button>
                  <button className="btn-sec" onClick={handleOpenDb}>Open Existing Database</button>
                </div>
              </div>
            ) : !activeTab ? (
              <div className="database-home">
                <header className="database-home-header">
                  <div><span className="eyebrow">CURRENT DATABASE</span><h1>{dbInfo.name}</h1><code title={dbInfo.path}>{dbInfo.path}</code></div>
                  <button className="btn-accent" onClick={() => handleNewTable()}><Plus size={15} /> Create table</button>
                </header>
                <div className="database-home-stats">
                  <div><span>Tables</span><strong>{dbInfo.tables.length}</strong></div>
                  <div><span>Queries, forms &amp; reports</span><strong>{dbInfo.objects.length}</strong></div>
                  <div><span>Database size</span><strong>{(dbInfo.sizeBytes / 1024).toFixed(1)} KB</strong></div>
                </div>
                <section className="database-home-section">
                  <div className="database-home-section-heading"><div><h2>Start building</h2><p>Choose an object to create in this database.</p></div><button className="text-action" onClick={() => setRibbonTab('Create')}>See Create tools →</button></div>
                  <div className="database-create-grid">
                    <button className="database-create-card" onClick={() => handleNewTable()}><span><Table2 size={20} /></span><strong>Table</strong><small>Store and organize records</small></button>
                    <button className="database-create-card" onClick={() => setQueryWizardOpen(true)}><span><Search size={20} /></span><strong>Query</strong><small>Find and work with data</small></button>
                    <button className="database-create-card" disabled={!dbInfo.tables.length} title={!dbInfo.tables.length ? 'Create a table first' : ''} onClick={() => handleNewObject('form', 'Form', { tableName: dbInfo.tables[0] || '', controls: [] })}><span><LayoutTemplate size={20} /></span><strong>Form</strong><small>Enter records with a friendly layout</small></button>
                    <button className="database-create-card" disabled={!dbInfo.tables.length} title={!dbInfo.tables.length ? 'Create a table first' : ''} onClick={() => handleNewObject('report', 'Report', { tableName: dbInfo.tables[0] || '', title: 'Report' })}><span><FileText size={20} /></span><strong>Report</strong><small>Format and print your data</small></button>
                  </div>
                </section>
                <section className="database-home-section database-object-section">
                  <div className="database-home-section-heading"><div><h2>Tables</h2><p>Open a datasheet or switch to table design.</p></div><button className="text-action" onClick={() => setRibbonTab('Create')}>Create table →</button></div>
                  {dbInfo.tables.length ? <div className="database-table-list">{dbInfo.tables.map((table) => <div className="database-table-card" key={table}><span className="database-table-icon"><Table2 size={17} /></span><strong title={table}>{table}</strong><button className="btn-sec" onClick={() => openTab({ id: `data:${table}`, title: table, type: 'table-datasheet', name: table })}>Open datasheet</button><button className="btn-sec" onClick={() => openTab({ id: `design:${table}`, title: `${table} (Design)`, type: 'table-design', name: table })}>Design</button></div>)}</div> : <div className="database-empty-state"><span className="database-empty-icon"><Table2 size={23} /></span><div><strong>This database is ready for its first table</strong><p>Create a table to define fields, then open its datasheet to add records.</p></div><button className="btn-accent" onClick={() => handleNewTable()}>Create first table</button></div>}
                </section>
                {dbInfo.objects.length > 0 && <section className="database-home-section database-object-section"><div className="database-home-section-heading"><div><h2>Saved objects</h2><p>Continue working on an existing database object.</p></div></div><div className="database-table-list">{dbInfo.objects.map((object) => <button className="database-table-card database-object-card" key={`${object.kind}:${object.name}`} onClick={() => openTab({ id: `${object.kind}:${object.name}`, title: object.name, type: object.kind, name: object.name })}><span className="database-table-icon"><FileText size={17} /></span><strong>{object.name}</strong><small>{object.kind}</small><ChevronRight size={16} /></button>)}</div></section>}
              </div>
            ) : activeTab.type === 'table-datasheet' ? (
              <AccessDatasheet tableName={activeTab.name} setStatus={setStatusMsg} fieldAddRequest={fieldAddRequest} />
            ) : activeTab.type === 'table-design' ? (
              <AccessTableDesign tableName={activeTab.name} onSaved={refreshDb} setStatus={setStatusMsg} />
            ) : activeTab.type === 'query' ? (
              <AccessQueryDesigner name={activeTab.name} dbInfo={dbInfo} onSaved={refreshDb} setStatus={setStatusMsg} />
            ) : activeTab.type === 'form' ? (
              <FormView key={activeTab.id} tabId={activeTab.id} name={activeTab.name} dbInfo={dbInfo} onSaved={refreshDb} setStatus={setStatusMsg} registerNavigationGuard={registerTabNavigationGuard} />
            ) : activeTab.type === 'report' ? (
                <ReportView key={activeTab.id} name={activeTab.name} dbInfo={dbInfo} onSaved={refreshDb} setStatus={setStatusMsg} />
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
      )}

      <footer className="statusbar">
        <span>{statusMsg}</span>
        <span>Created by Samay Ghosh · {dbInfo ? `${dbInfo.tables.length} tables · ${(dbInfo.sizeBytes / 1024).toFixed(1)} KB` : 'No database'}</span>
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
      {vipThemeDialogOpen && (
        <div role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setVipThemeDialogOpen(false); }} style={{ position: 'fixed', inset: 0, background: 'rgba(8, 7, 14, 0.68)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1200, padding: 20 }}>
          <form role="dialog" aria-modal="true" aria-labelledby="vip-theme-title" onSubmit={unlockVipTheme} style={{ width: 'min(420px, 100%)', background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 16, padding: 24, boxShadow: '0 24px 70px rgba(0,0,0,.4)' }}>
            <p className="eyebrow" style={{ color: '#a66ad0' }}>MEMBERS EDITION</p>
            <h2 id="vip-theme-title" style={{ margin: '4px 0 8px' }}>Unlock Aurora</h2>
            <p style={{ color: 'var(--muted)', lineHeight: 1.55 }}>Enter the members-only PIN to open the VIP Aurora appearance. This unlock changes the look only; it does not grant account, database, or member permissions.</p>
            <label htmlFor="vip-theme-passphrase" style={{ display: 'block', margin: '16px 0 6px' }}>Member PIN</label>
            <input id="vip-theme-passphrase" type="password" inputMode="numeric" pattern="[0-9]{8}" maxLength={8} autoComplete="off" autoFocus required value={vipThemePassphrase} onChange={(event) => setVipThemePassphrase(event.target.value.replace(/\D/g, '').slice(0, 8))} placeholder="8-digit PIN" style={{ width: '100%', padding: 10, marginBottom: 10, letterSpacing: '.25em' }} />
            {vipThemeError && <p role="alert" style={{ color: '#d94f69', margin: '0 0 10px' }}>{vipThemeError}</p>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}><button type="button" className="btn-sec" onClick={() => setVipThemeDialogOpen(false)}>Cancel</button><button type="submit" className="btn-accent">Unlock theme</button></div>
          </form>
        </div>
      )}

      {vipBehindScenesOpen && theme === 'vip-aurora' && (
        <div role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setVipBehindScenesOpen(false); }} className="vip-behind-scenes-backdrop">
          <section role="dialog" aria-modal="true" aria-labelledby="vip-behind-scenes-title" className="vip-behind-scenes-dialog">
            <div className="vip-behind-scenes-heading"><div><p className="eyebrow">AURORA MEMBER ACCESS</p><h2 id="vip-behind-scenes-title">Behind the Studio</h2><p>A peek at how OpenAccess Studio is put together.</p></div><button className="btn-sec" onClick={() => setVipBehindScenesOpen(false)}>Close</button></div>
            <div className="vip-behind-scenes-grid">
              <article><span>01 / THE IDEA</span><h3>A workspace built around data</h3><p>OpenAccess Studio is an independent desktop database project inspired by familiar table, query, form, and report workflows. Its aviation identity represents bringing clear instruments and order to complex data.</p></article>
              <article><span>02 / THE ENGINE</span><h3>Two database paths</h3><p>SQLite powers native <code>.oadb</code> files. The Java adapter uses UCanAccess and Jackcess to work with supported <code>.accdb</code> and <code>.mdb</code> structures; Windows Access automation helps with import when ACE is unavailable.</p></article>
              <article><span>03 / THE INTERFACE</span><h3>Built for desktop workflows</h3><p>React renders the workspace inside Electron. The ribbon, navigation pane, document tabs, datasheet, designers, and status area are built as OpenAccess Studio components.</p></article>
              <article><span>04 / THE HONEST STATUS</span><h3>Compatibility is still growing</h3><p>Table data, supported schema, relationships, and saved query SQL can move between formats. Native Access forms, reports, macros, and VBA are not fully compatible, so this project does not claim complete Access parity yet.</p></article>
            </div>
            <footer>Independent implementation · No Microsoft source code or Access branding is included.</footer>
          </section>
        </div>
      )}

      {accessImportSummary && (
        <div role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setAccessImportSummary(null); }} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100, padding: 20 }}>
          <section role="dialog" aria-modal="true" aria-labelledby="access-import-title" style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 22, width: 'min(620px, 100%)', maxHeight: '80vh', overflow: 'auto', boxShadow: '0 16px 48px rgba(0,0,0,0.35)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}><div><p className="eyebrow">IMPORT REPORT</p><h2 id="access-import-title" style={{ margin: '4px 0 0' }}>Access import complete</h2></div><button className="btn-sec" onClick={() => setAccessImportSummary(null)}>Close</button></div>
            <p>Imported {accessImportSummary.tables?.length || 0} tables, {accessImportSummary.queries?.length || 0} queries and {accessImportSummary.relationships?.length || 0} relationships ({accessImportSummary.inserted || 0} records). Skipped {accessImportSummary.skippedTables?.length || 0} tables, {accessImportSummary.skippedQueries?.length || 0} queries and {accessImportSummary.skippedRelationships?.length || 0} relationships.</p>
            {!!accessImportSummary.tables?.length && <details open><summary>Imported tables</summary><ul>{accessImportSummary.tables.map((table: any) => <li key={typeof table === 'string' ? table : table.tableName}>{typeof table === 'string' ? table : `${table.sourceName} → ${table.tableName} (${table.rows} rows)`}</li>)}</ul></details>}
            {!!accessImportSummary.queries?.length && <details><summary>Imported queries</summary><ul>{accessImportSummary.queries.map((query: any) => <li key={query.name}>{query.sourceName} → {query.name}</li>)}</ul></details>}
            {!!accessImportSummary.skippedQueries?.length && <details open><summary>Skipped queries ({accessImportSummary.skippedQueries.length})</summary><ul>{accessImportSummary.skippedQueries.map((query: any, index: number) => <li key={`${query.sourceName || 'query'}-${index}`}>{query.sourceName || 'Unnamed query'}: {query.reason}</li>)}</ul></details>}
            {!!accessImportSummary.skippedTables?.length && <details open><summary>Skipped tables ({accessImportSummary.skippedTables.length})</summary><ul>{accessImportSummary.skippedTables.map((table: any, index: number) => <li key={`${table.sourceName || 'table'}-${index}`}>{table.sourceName || 'Unnamed table'}: {table.reason}</li>)}</ul></details>}
            {!!accessImportSummary.relationships?.length && <details open><summary>Imported relationships</summary><ul>{accessImportSummary.relationships.map((relation: any, index: number) => <li key={`${relation.sourceName || 'relationship'}-${index}`}>{relation.sourceName || `${relation.fromTable}.${relation.fromField} → ${relation.toTable}.${relation.toField}`} — {relation.native ? 'native, enforced in .accdb' : 'OpenAccess relationship metadata'}{relation.cascadeUpdates || relation.cascadeDeletes ? ` (cascade actions: ${relation.cascadeUpdates ? 'update ' : ''}${relation.cascadeDeletes ? 'delete' : ''})` : ''}</li>)}</ul></details>}
            {!!accessImportSummary.skippedRelationships?.length && <details open><summary>Skipped relationships ({accessImportSummary.skippedRelationships.length})</summary><ul>{accessImportSummary.skippedRelationships.map((relation: any, index: number) => <li key={`${relation.sourceName || 'skipped'}-${index}`}>{relation.sourceName || 'Unnamed relationship'}: {relation.reason}</li>)}</ul></details>}
            {!!accessImportSummary.warnings?.length && <details open><summary>Warnings</summary><ul>{accessImportSummary.warnings.map((warning: string, index: number) => <li key={index}>{warning}</li>)}</ul></details>}
          </section>
        </div>
      )}
      {shareDialogOpen && (
        <div role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShareDialogOpen(false); }} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100, padding: 20 }}>
          <section role="dialog" aria-modal="true" aria-labelledby="share-database-title" style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 22, width: 'min(440px, 100%)', boxShadow: '0 16px 48px rgba(0,0,0,0.35)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}><div><p className="eyebrow">SEND A DATABASE COPY</p><h2 id="share-database-title" style={{ margin: '4px 0 0' }}>Share this database</h2></div><button className="btn-sec" onClick={() => setShareDialogOpen(false)}>Close</button></div>
            <p>A separate .accdb or .oadb copy will be saved first. Your email or WhatsApp app will open with a message; attach the saved file before sending.</p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button className="btn-sec" onClick={() => setShareDialogOpen(false)}>Cancel</button>
              <button className="btn-sec" onClick={async () => { try { const result = await window.openAccess.shareDatabase('email'); if (result) setStatusMsg(`Share copy saved to ${result.backupPath}. Attach ${result.fileName} to the email.`); setShareDialogOpen(false); } catch (error: any) { setStatusMsg(`Could not prepare email share: ${error.message}`); } }}><Mail size={15} /> Email</button>
              <button className="btn-accent" onClick={async () => { try { const result = await window.openAccess.shareDatabase('whatsapp'); if (result) setStatusMsg(`Share copy saved to ${result.backupPath}. Attach ${result.fileName} in WhatsApp.`); setShareDialogOpen(false); } catch (error: any) { setStatusMsg(`Could not prepare WhatsApp share: ${error.message}`); } }}><Share2 size={15} /> WhatsApp</button>
            </div>
          </section>
        </div>
      )}
      {usersModal && (
        <UsersModal onClose={() => setUsersModal(false)} setStatus={setStatusMsg} />
      )}
      {loginModal && (
        <LoginModal adminOnly={adminLoginMode} onClose={() => setLoginModal(false)} onLogin={(u) => { setCurrentUser(u); setAdminUnlocked(u.role === 'admin'); setLoginModal(false); setStatusMsg(`Signed in as ${u.email}`); }} />
      )}
      {updateNoticeVisible && (
        <aside className="update-notice" role="status" aria-live="polite">
          <div className="update-notice-icon"><Download size={18} /></div>
          <div className="update-notice-copy">
            <strong>{updateState.status === 'downloaded' ? 'Update ready to install' : `OpenAccess Studio ${updateState.version ? `v${updateState.version}` : 'update'} is available`}</strong>
            <span>{updateState.status === 'downloaded' ? 'Restart the app to finish installing the update.' : updateState.status === 'downloading' ? `Downloading automatically · ${updateState.percent ?? 0}%` : 'Downloading in the background. You can keep working.'}</span>
            {updateState.status === 'downloading' && <progress max="100" value={updateState.percent ?? 0} />}
          </div>
          {updateState.status === 'downloaded' && <button className="btn-accent" onClick={async () => { await window.openAccess.installUpdate(); }}>Restart and Install</button>}
          <button className="update-notice-close" aria-label="Dismiss update notice" title="Dismiss" onClick={() => setDismissedUpdate(updateNoticeKey)}><X size={16} /></button>
        </aside>
      )}
      {reviewModal && (
        <ReviewModal defaultEmail={currentUser?.email || ''} onClose={() => setReviewModal(false)} onSubmitted={() => {
          setReviewModal(false);
          setStatusMsg('Review submitted. Thank you for your feedback.');
          if (adminUnlocked && currentUser?.role === 'admin') void loadAdminData().catch((error: any) => setStatusMsg(`Review submitted, but admin data could not refresh: ${error.message}`));
        }} />
      )}
      {changePwModal && currentUser && (
        <ChangePasswordModal email={currentUser.email} accessToken={currentUser.accessToken} onClose={() => setChangePwModal(false)} onChanged={() => { setChangePwModal(false); setStatusMsg('Password updated'); }} />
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
      {tablePropertiesTarget && dbInfo && (
        <TablePropertiesDialog
          tableName={tablePropertiesTarget}
          database={dbInfo}
          onClose={() => setTablePropertiesTarget(null)}
          onOpenDesign={() => {
            const tableName = tablePropertiesTarget;
            setTablePropertiesTarget(null);
            openTab({ id: `design:${tableName}`, title: `${tableName} (Design)`, type: 'table-design', name: tableName });
          }}
          onOpenRelationships={() => {
            setTablePropertiesTarget(null);
            openTab({ id: 'relationships', title: 'Relationships', type: 'relationships', name: 'Relationships' });
          }}
        />
      )}
      {databaseDocumenterOpen && dbInfo && <DatabaseDocumenterDialog database={dbInfo} onClose={() => setDatabaseDocumenterOpen(false)} onExported={(path) => { setStatusMsg(`Database documentation saved to ${path}`); setDatabaseDocumenterOpen(false); }} />}
    </div>
  );
}

function TablePropertiesDialog({ tableName, database, onClose, onOpenDesign, onOpenRelationships }: {
  tableName: string;
  database: DbInfo;
  onClose: () => void;
  onOpenDesign: () => void;
  onOpenRelationships: () => void;
}) {
  const [schema, setSchema] = useState<FieldDef[]>([]);
  const [rowCount, setRowCount] = useState<number | null>(null);
  const [relationships, setRelationships] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const dialogRef = useRef<HTMLElement>(null);

  useEffect(() => {
    dialogRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
      if (event.key === 'Tab' && dialogRef.current) {
        const controls = [...dialogRef.current.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')];
        if (!controls.length) return;
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    Promise.all([
      window.openAccess.getTableSchema(tableName),
      window.openAccess.getDatasheetPage(tableName, 1, 0),
      window.openAccess.listRelationships(),
    ]).then(([fields, page, links]) => {
      if (!current) return;
      setSchema(fields);
      setRowCount(page.total);
      setRelationships(links.filter((link) => link.from_table === tableName || link.to_table === tableName));
    }).catch((reason: any) => {
      if (current) setError(reason?.message || 'Could not read this table’s properties.');
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, [tableName]);

  const primaryKeys = schema.filter((field) => field.isPrimary).map((field) => field.name);

  return (
    <div className="table-properties-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section ref={dialogRef} className="table-properties-dialog" role="dialog" aria-modal="true" aria-labelledby="table-properties-title" tabIndex={-1}>
        <header className="table-properties-heading">
          <div><p className="eyebrow">TABLE PROPERTIES</p><h2 id="table-properties-title">{tableName}</h2><span>{database.name}</span></div>
          <button className="btn-sec" type="button" onClick={onClose}>Close</button>
        </header>
        {loading ? <div className="table-properties-loading" role="status">Reading table schema…</div> : error ? <div className="datasheet-error" role="alert">{error}</div> : (
          <>
            <dl className="table-properties-summary">
              <div><dt>Records</dt><dd>{rowCount?.toLocaleString() ?? '—'}</dd></div>
              <div><dt>Fields</dt><dd>{schema.length.toLocaleString()}</dd></div>
              <div><dt>Primary key</dt><dd>{primaryKeys.length ? primaryKeys.join(', ') : 'None defined'}</dd></div>
              <div><dt>Relationships</dt><dd>{relationships.length.toLocaleString()}</dd></div>
            </dl>
            <div className="table-properties-path"><strong>Database file</strong><span title={database.path}>{database.path}</span></div>
            <div className="table-properties-field-scroll">
              <table className="table-properties-fields">
                <thead><tr><th>Field</th><th>Data type</th><th>Size</th><th>Required</th><th>Default</th><th>Validation</th></tr></thead>
                <tbody>{schema.map((field) => <tr key={field.name}>
                  <th scope="row">{field.isPrimary && <span className="table-properties-primary-badge">PK</span>}{field.name}{field.description ? <small>{field.description}</small> : null}</th>
                  <td>{field.accessType || field.sqlType || 'Unknown'}</td>
                  <td>{field.fieldSize ?? '—'}</td>
                  <td>{field.required ? 'Yes' : 'No'}</td>
                  <td>{field.defaultValue || '—'}</td>
                  <td>{field.validationRule || '—'}</td>
                </tr>)}</tbody>
              </table>
            </div>
            <section className="table-properties-links" aria-labelledby="table-properties-links-title">
              <div><h3 id="table-properties-links-title">Relationships</h3><button className="text-action" type="button" onClick={onOpenRelationships}>Open relationship designer →</button></div>
              {relationships.length ? <ul>{relationships.map((link, index) => <li key={`${link.id ?? link.from_table}-${index}`}>
                {link.from_table}.{link.from_field} <span aria-hidden="true">→</span> {link.to_table}.{link.to_field}{link.enforce_ri ? <small>Referential integrity enforced</small> : <small>Referential integrity not enforced</small>}
              </li>)}</ul> : <p>This table has no saved relationships.</p>}
            </section>
          </>
        )}
        <footer className="table-properties-actions">
          <span>Read-only summary · edit field properties in Design View</span>
          <button className="btn-accent" type="button" onClick={onOpenDesign}>Open Design View</button>
        </footer>
      </section>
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

function ChangePasswordModal({ email, accessToken, onClose, onChanged }: { email: string; accessToken?: string; onClose: () => void; onChanged: () => void }) {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
      <form
        style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, padding: 22, width: 360 }}
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            if (accessToken) await updateCloudPassword(accessToken, pw);
            else await window.openAccess.changePassword(email, pw);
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

function LoginModal({ adminOnly, onClose, onLogin }: { adminOnly: boolean; onClose: () => void; onLogin: (u: AppUser) => void }) {
  const [isRegister, setIsRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [resetBusy, setResetBusy] = useState(false);
  const [needsEmailConfirmation, setNeedsEmailConfirmation] = useState(false);

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
      <form
        style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, padding: 22, width: 380 }}
        onSubmit={async (e) => {
          e.preventDefault();
          if (cooldown > 0) return;
          setErr('');
          setNeedsEmailConfirmation(false);
          try {
            if (adminOnly && !isSupabaseConfigured) throw new Error('Cloud Admin sign-in is not configured in this build. Set the Supabase project URL and publishable key, then rebuild.');
            if (isSupabaseConfigured) {
              if (adminOnly && isRegister) throw new Error('Use the existing verified administrator account. Registration is not available from Admin sign-in.');
              if (isRegister) {
                const result = await signUpCloud(email, password);
                if (result.emailConfirmationRequired) {
                  setErr('Account created. Check your email to confirm it, then sign in here.');
                  return;
                }
                if (result.session) onLogin(result.session);
              } else {
                const session = await signInCloud(email.trim(), password);
                if (adminOnly && session.role !== 'admin') {
                  setErr('Sign-in worked, but this is not recognized as the confirmed owner account. Confirm captainsamay@gmail.com, apply migration 202612090001_owner_admin_auth_fix.sql in this Supabase project, then sign out and sign in again.');
                  return;
                }
                onLogin(session);
              }
            } else if (isRegister) {
              await window.openAccess.createUser(email, password, 'user');
              onLogin({ email, role: 'user' });
            } else {
              const u = await window.openAccess.authenticateUser(email, password);
              onLogin({ email: u.username, role: u.role });
            }
          } catch (ex: any) {
            const message = String(ex?.message || 'Sign-in failed.');
            if (/email not confirmed|email_not_confirmed/i.test(message)) {
              setNeedsEmailConfirmation(true);
              setErr('This Supabase account has not confirmed its email yet. Resend the verification email, open its link, then sign in again.');
            } else {
              setErr(message.toLowerCase().includes('invalid login credentials')
                ? 'Supabase rejected this email/password. Check the account password or use Forgot password below.'
                : message);
            }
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
          <h3 style={{ margin: 0 }}>{isRegister ? 'Create Account' : adminOnly ? 'Administrator Sign In' : 'User Sign In'}</h3>
        </div>
        <p style={{ margin: '0 0 12px', color: 'var(--muted)', fontSize: 11 }}>{adminOnly ? 'Use the verified owner account configured for this Supabase project.' : isSupabaseConfigured ? 'Account stored securely in Supabase Auth.' : 'Local account mode. Cloud account sync is not configured in this build.'}</p>
        {err && <p style={{ color: '#c94f52', fontSize: 12 }}>{err}</p>}
        {needsEmailConfirmation && <button type="button" className="login-reset-link" disabled={resetBusy || !email.trim()} onClick={async () => {
          setResetBusy(true);
          try { await resendCloudConfirmation(email.trim()); setErr('Verification email sent. Open the link in your inbox, then return here and sign in.'); setNeedsEmailConfirmation(false); }
          catch (ex: any) { setErr(ex.message || 'Could not resend the verification email.'); }
          finally { setResetBusy(false); }
        }}>{resetBusy ? 'Sending verification email…' : 'Resend verification email'}</button>}
        <label style={{ display: 'block', marginBottom: 4 }}>Email ID</label>
        <input type="email" required style={{ width: '100%', marginBottom: 10 }} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" disabled={cooldown > 0} />
        <label style={{ display: 'block', marginBottom: 4 }}>Password</label>
        <input type="password" required style={{ width: '100%', marginBottom: 14 }} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" disabled={cooldown > 0} />
        {!isRegister && isSupabaseConfigured && <button type="button" className="login-reset-link" disabled={resetBusy || !email.trim()} onClick={async () => {
          setResetBusy(true); setErr('');
          try { await requestCloudPasswordReset(email.trim()); setErr('If that account exists, Supabase sent a password reset email. Check your inbox and spam folder.'); }
          catch (ex: any) { setErr(ex.message || 'Could not request a password reset.'); }
          finally { setResetBusy(false); }
        }}>{resetBusy ? 'Sending reset email…' : 'Forgot password? Send a reset email'}</button>}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          {adminOnly ? <span /> : <button type="button" className="btn-sec" onClick={() => setIsRegister((r) => !r)}>{isRegister ? 'Have an account? Sign In' : 'New user? Register'}</button>}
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
  const [submitting, setSubmitting] = useState(false);

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
      <form
        style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, padding: 22, width: 400 }}
        onSubmit={async (e) => {
          e.preventDefault();
          if (submitting) return;
          setSubmitting(true);
          try {
            if (!isSupabaseConfigured) throw new Error('Reviews cannot be submitted because cloud storage is not configured in this build.');
            await submitCloudReview({ email, rating, comment });
            onSubmitted();
          } catch (ex: any) { setErr(ex.message); }
          finally { setSubmitting(false); }
        }}
      >
        <h3 style={{ margin: '0 0 12px' }}>Leave a Review</h3>
        {err && <p style={{ color: '#c94f52', fontSize: 12 }}>{err}</p>}
        <p style={{ color: 'var(--muted)', fontSize: 12, margin: '0 0 10px' }}>Your review will be stored securely and visible to the OpenAccess Studio administrator.</p>
        <label style={{ display: 'block', marginBottom: 4 }}>Your email (optional)</label><input type="email" maxLength={254} style={{ width: '100%', marginBottom: 10 }} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
        <label style={{ display: 'block', marginBottom: 4 }}>Rating</label>
        <select style={{ width: '100%', marginBottom: 10 }} value={rating} onChange={(e) => setRating(Number(e.target.value))}>
          {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} Stars</option>)}
        </select>
        <label style={{ display: 'block', marginBottom: 4 }}>Review</label>
        <textarea rows={4} required maxLength={1500} style={{ width: '100%', marginBottom: 14 }} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Share your feedback..." />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn-sec" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-accent" disabled={submitting}>{submitting ? 'Submitting…' : 'Submit Review'}</button>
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

function RibbonGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="ribbon-group">
      <div className="ribbon-group-items">{children}</div>
      <span>{label}</span>
    </div>
  );
}

const FormView = React.memo(function FormView({ tabId, name, dbInfo, onSaved, setStatus, registerNavigationGuard }: { tabId: string; name: string; dbInfo: DbInfo; onSaved: () => Promise<void>; setStatus: (s: string) => void; registerNavigationGuard: (id: string, guard: (action: () => void) => void) => () => void }) {
  const pageSize = 200;
  const obj = dbInfo.objects.find((o) => o.kind === 'form' && o.name === name);
  const [tableName, setTableName] = useState<string>(obj?.definition?.tableName || dbInfo.tables[0] || '');
  const [mode, setMode] = useState<'design' | 'view' | 'split'>(obj?.definition?.controls?.length ? 'view' : 'design');
  const [splitOrientation, setSplitOrientation] = useState<'stacked' | 'side'>('stacked');
  const [rows, setRows] = useState<any[]>([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [pageOffset, setPageOffset] = useState(0);
  const [recordsLoading, setRecordsLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [schema, setSchema] = useState<FieldDef[]>([]);
  const [schemaLoaded, setSchemaLoaded] = useState(false);
  const [controls, setControls] = useState<FormControlDefinition[]>(obj?.definition?.controls || []);
  const [idx, setIdx] = useState(0);
  const [draft, setDraft] = useState<Record<string, any>>({});
  const [error, setError] = useState<string | null>(null);
  const [discardAction, setDiscardAction] = useState<(() => void) | null>(null);
  const discardDialogRef = useRef<HTMLElement | null>(null);
  const loadRequest = useRef(0);
  const isNewRecord = idx >= totalRecords;
  const current = isNewRecord ? null : rows[idx - pageOffset] || null;
  const missingControls = schemaLoaded ? controls.filter((control) => control.field && !schema.some((field) => field.name.toLocaleLowerCase('en-US') === control.field.toLocaleLowerCase('en-US'))) : [];
  const formControlItems: FormControlItem[] = [];
  controls.forEach((control, index) => {
    if (!control.field) {
      if (control.type === 'label' || control.type === 'button') formControlItems.push({ kind: 'unbound', control, index });
      return;
    }
    const field = schema.find((candidate) => candidate.name.toLocaleLowerCase('en-US') === control.field.toLocaleLowerCase('en-US'));
    if (field) formControlItems.push({ kind: 'bound', control, index, field });
  });
  const isDirty = isNewRecord
    ? schema.some((field) => Object.prototype.hasOwnProperty.call(draft, field.name) && (field.accessType !== 'Yes/No' ? String(draft[field.name] ?? '') !== '' : accessYesNoValue(draft[field.name])))
    : current ? schema.some((field) => !sameFormValue(field, draft[field.name], current[field.name])) : false;

  const navigateTo = (recordIndex: number) => {
    if (recordIndex === idx) return;
    if (isDirty) setDiscardAction(() => () => setIdx(recordIndex));
    else setIdx(recordIndex);
  };

  const requestDiscard = (action: () => void) => {
    if (isDirty) setDiscardAction(() => action);
    else action();
  };

  useEffect(() => registerNavigationGuard(tabId, (action) => requestDiscard(action)), [tabId, registerNavigationGuard, isDirty]);

  useEffect(() => {
    if (!discardAction) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = discardDialogRef.current;
    const buttons = dialog ? Array.from(dialog.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')) : [];
    buttons[0]?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setDiscardAction(null);
      } else if (event.key === 'Tab' && buttons.length) {
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [discardAction]);

  const loadRecords = async (recordIndex = idx) => {
    if (!tableName) return;
    const request = ++loadRequest.current;
    const offset = Math.floor(Math.max(0, recordIndex) / pageSize) * pageSize;
    setRecordsLoading(true);
    setError(null);
    try {
      const [fields, result] = await Promise.all([
        window.openAccess.getTableSchema(tableName),
        window.openAccess.getDatasheetPage(tableName, pageSize, offset)
      ]);
      if (request !== loadRequest.current) return;
      setSchema(fields);
      setSchemaLoaded(true);
      setRows(result.rows);
      setPageOffset(result.offset);
      setTotalRecords(result.total);
      setIdx((previous) => Math.min(previous, Math.max(0, result.total - 1)));
      return true;
    } catch (reason: any) {
      if (request === loadRequest.current) setError(reason.message || 'Could not load form records.');
      return false;
    } finally {
      if (request === loadRequest.current) setRecordsLoading(false);
    }
  };

  useEffect(() => {
    setIdx(0);
    setRows([]);
    setTotalRecords(0);
    setPageOffset(0);
    setSchemaLoaded(false);
    if (tableName) void loadRecords(0);
  }, [tableName]);

  useEffect(() => {
    if (tableName && !recordsLoading && idx < totalRecords && (idx < pageOffset || idx >= pageOffset + rows.length)) void loadRecords(idx);
  }, [idx, pageOffset, totalRecords, rows.length, tableName, recordsLoading]);

  useEffect(() => {
    if (current) setDraft({ ...current });
    else if (isNewRecord) setDraft({});
  }, [current, isNewRecord]);

  const updateControl = (index: number, update: Partial<(typeof controls)[number]>) => {
    setControls((previous) => previous.map((control, i) => i === index ? { ...control, ...update } : control));
  };

  const saveRecord = async () => {
    if (saving || recordsLoading) return;
    setError(null);
    setSaving(true);
    try {
      if (isNewRecord) {
        const record = normalizedFormRecord(draft, schema);
        const newIndex = totalRecords;
        const inserted = await window.openAccess.insertRow(tableName, record);
        const primary = schema.find((field) => field.isPrimary);
        const primaryValue = primary && Object.prototype.hasOwnProperty.call(record, primary.name) ? record[primary.name] : inserted.lastInsertRowid;
        let insertedIndex = newIndex;
        if (primary && primaryValue !== null && primaryValue !== undefined && primaryValue !== '') {
          try {
            const locatedIndex = await window.openAccess.getRecordIndex(tableName, primary.name, primaryValue);
            if (locatedIndex !== null && Number.isFinite(locatedIndex)) insertedIndex = locatedIndex;
          } catch { /* The saved row is still safe; fall back to the last page position. */ }
        }
        setIdx(insertedIndex);
        setTotalRecords((count) => count + 1);
        const loaded = await loadRecords(insertedIndex);
        setStatus(loaded ? 'New record saved' : 'New record saved; refresh the form to load it');
      } else if (current) {
        const changedFields = schema.filter((field) => !sameFormValue(field, draft[field.name], current[field.name]));
        const record = normalizedFormRecord(draft, schema, new Set(changedFields.map((field) => field.name)));
        const patch = Object.fromEntries(changedFields.map((field) => [field.name, record[field.name]]));
        if (Object.keys(patch).length === 0) { setStatus('No changes to save'); return; }
        const result = await window.openAccess.updateRow(tableName, current._rowid_, patch, current);
        if (!result.changes) throw new Error('This record was not updated. It may have changed or been removed; refresh and try again.');
        const loaded = await loadRecords(idx);
        if (!loaded) { setStatus('Record saved; refresh the form to load the latest values'); return; }
        setStatus('Record saved');
      } else setError('No record is loaded at this position. Refresh the form before saving.');
    } catch (e: any) {
      setError(e.message || 'Could not save the record');
    } finally {
      setSaving(false);
    }
  };

  const runFormCommand = (command: FormCommand | undefined) => {
    switch (command || 'save') {
      case 'save': void saveRecord(); break;
      case 'new': navigateTo(totalRecords); break;
      case 'first': navigateTo(0); break;
      case 'previous': navigateTo(Math.max(0, idx - 1)); break;
      case 'next': navigateTo(Math.min(totalRecords, idx + 1)); break;
      case 'last': navigateTo(Math.max(0, totalRecords - 1)); break;
    }
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
        <h3>Form: {name}</h3>
        <div style={{ display: 'flex', gap: 8 }}>
          <label>Record Source <select value={tableName} disabled={saving || recordsLoading} onChange={(e) => { const nextTable = e.currentTarget.value; if (nextTable !== tableName) requestDiscard(() => setTableName(nextTable)); }}>
            {dbInfo.tables.map((t) => <option key={t} value={t}>{t}</option>)}
          </select></label>
          <button className="btn-sec" disabled={saving || recordsLoading} onClick={() => requestDiscard(() => setMode((m) => (m === 'design' ? 'view' : 'design')))}>{mode === 'design' ? 'Form View' : 'Design View'}</button>
          {mode !== 'design' && <button className={mode === 'split' ? 'btn-accent' : 'btn-sec'} disabled={!tableName} onClick={() => setMode((currentMode) => currentMode === 'split' ? 'view' : 'split')}>{mode === 'split' ? 'Single Form' : 'Split Form'}</button>}
          {mode === 'split' && <button className="btn-sec" onClick={() => setSplitOrientation((orientation) => orientation === 'stacked' ? 'side' : 'stacked')}>{splitOrientation === 'stacked' ? 'Side by side' : 'Stacked'}</button>}
          {mode === 'design' ? (
            <button className="btn-accent" onClick={async () => { await window.openAccess.saveObject('form', name, { tableName, controls }); await onSaved(); setStatus(`Saved form design ${name}`); }}>Save Design</button>
          ) : (
            <button className="btn-accent" disabled={!tableName || recordsLoading || saving || (!isNewRecord && !current)} onClick={saveRecord}>{saving ? 'Saving…' : 'Save Record'}</button>
          )}
        </div>
      </div>
      {error && <div role="alert" style={{ color: '#9b1c1c', background: '#fde8e8', padding: 8, marginBottom: 10 }}>{error}</div>}
      {missingControls.length > 0 && <div role="status" style={{ color: 'var(--text)', background: 'var(--surface-2)', border: '1px solid var(--border)', padding: 8, marginBottom: 10 }}>{missingControls.length} saved field control(s) do not match this record source. They are preserved in the design; remove or replace them there.</div>}
      {mode === 'design' ? (
        <div className="form-designer-layout">
          <aside className="form-field-panel">
            <div className="designer-panel-heading"><h4>Field List</h4><small>{schema.length} fields</small></div>
            <p>Add fields to your layout. Drag-free controls can be reordered with the arrow buttons.</p>
            {schema.map((field) => {
              const included = controls.some((control) => Boolean(control.field) && control.field.toLocaleLowerCase('en-US') === field.name.toLocaleLowerCase('en-US'));
              return <button key={field.name} className="form-field-add" disabled={included} onClick={() => setControls((previous) => [...previous, { field: field.name, label: field.name, type: formControlTypeForAccessType(field.accessType) }])}><span>{included ? '✓' : '+'}</span><strong>{field.name}</strong><small>{field.accessType}</small></button>;
            })}
          </aside>
          <section className="form-canvas-wrap">
            <div className="designer-canvas-toolbar"><div><strong>Form canvas</strong><span>Bound to {tableName}</span></div><div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><span>{controls.length} controls</span><button className="btn-sec" onClick={() => setControls((previous) => [...previous, { field: '', label: 'Section heading', type: 'label' }])}>Add Label</button><button className="btn-sec" onClick={() => setControls((previous) => [...previous, { field: '', label: 'Save Record', type: 'button', action: 'save' }])}>Add Button</button></div></div>
            <div className="form-canvas">
              <header><strong>{name}</strong><small>FORM DESIGN</small></header>
              {controls.length === 0 ? <div className="form-canvas-empty"><LayoutTemplate size={24} /><strong>Your form is empty</strong><span>Add a field, label, or command button to start the layout.</span></div> : controls.map((control, i) => (
              <div className="form-control-card" key={`${control.field}-${i}`}>
                <div className="form-control-card-heading"><span className="form-control-grip" aria-hidden="true">⠿</span><span>{control.field ? `Bound field · ${control.field}` : control.type === 'button' ? 'Command button' : 'Unbound label'}</span><div className="form-control-move">
                  <button className="btn-sec" aria-label={`Move ${control.label || control.field || (control.type === 'button' ? 'Command button' : 'Label')} up`} disabled={i === 0} onClick={() => setControls((previous) => { const next = [...previous]; [next[i - 1], next[i]] = [next[i], next[i - 1]]; return next; })}>↑</button>
                  <button className="btn-sec" aria-label={`Move ${control.label || control.field || (control.type === 'button' ? 'Command button' : 'Label')} down`} disabled={i === controls.length - 1} onClick={() => setControls((previous) => { const next = [...previous]; [next[i + 1], next[i]] = [next[i], next[i + 1]]; return next; })}>↓</button>
                  <button className="btn-sec" aria-label={`Remove ${control.label || control.field || (control.type === 'button' ? 'Command button' : 'Label')}`} onClick={() => setControls((previous) => previous.filter((_, index) => index !== i))}>×</button>
                </div></div>
                <div className="form-control-config">
                  <label>Caption<input aria-label={`${control.label || control.field || (control.type === 'button' ? 'Command button' : 'Label')} caption`} value={control.label} onChange={(e) => updateControl(i, { label: e.target.value })} /></label>
                  <label>Control type<select aria-label={`${control.label || control.field || (control.type === 'button' ? 'Command button' : 'Label')} control type`} value={control.type} onChange={(e) => { const type = e.target.value as FormControlType; updateControl(i, { type, ...(type === 'label' ? { action: undefined } : {}) }); }}>
                    {control.field ? <><option value="text">Text Box</option><option value="textarea">Long Text Box</option><option value="number">Number</option><option value="date">Date/Time</option><option value="checkbox">Check Box</option></> : <><option value="label">Label</option><option value="button">Command Button</option></>}
                  </select></label>
                  {!control.field && control.type === 'button' && <label>Button action<select aria-label={`${control.label} action`} value={control.action || 'save'} onChange={(e) => updateControl(i, { action: e.target.value as FormCommand })}><option value="save">Save Record</option><option value="new">New Record</option><option value="first">First Record</option><option value="previous">Previous Record</option><option value="next">Next Record</option><option value="last">Last Record</option></select></label>}
                </div>
              </div>
              ))}
            </div>
          </section>
        </div>
      ) : (
        <>
          <div className={`form-split-view ${mode === 'split' ? `form-split-${splitOrientation}` : ''}`}>
          <div className="form-record-card">
            <div className="form-record-heading"><div><span className="eyebrow">DATA ENTRY FORM</span><strong>{name}</strong></div><span>Source · {tableName}</span></div>
            {formControlItems.map((item) => {
              const { control, index } = item;
              if (item.kind === 'unbound') {
                const controlId = `form-${name}-unbound-${index}`;
                return control.type === 'label'
                  ? <div key={controlId} className="form-unbound-label">{control.label || 'Label'}</div>
                  : <button key={controlId} type="button" className="btn-accent form-command-button" disabled={!tableName || recordsLoading || saving || ((control.action || 'save') === 'save' && !isNewRecord && !current)} onClick={() => runFormCommand(control.action)}>{control.label || 'Run command'}</button>;
              }
              const { field } = item;
              const fieldName = field.name;
              const readOnly = ['AutoNumber', 'Calculated', 'Attachment', 'OLE Object'].includes(field.accessType);
              const controlId = `form-${name}-${fieldName}-${index}`;
              const value = draft[fieldName];
              return <div key={controlId} style={{ display: 'grid', gridTemplateColumns: 'minmax(130px, 1fr) minmax(200px, 2fr)', gap: 12, alignItems: 'center', marginBottom: 10 }}>
                <label htmlFor={controlId} style={{ fontWeight: 600 }}>{control.label || control.field}</label>
                {control.type === 'checkbox' ? (
                  <input id={controlId} type="checkbox" checked={accessYesNoValue(value)} disabled={readOnly || recordsLoading || saving} onChange={(e) => setDraft((previous) => ({ ...previous, [fieldName]: e.target.checked ? 1 : 0 }))} />
                ) : control.type === 'textarea' ? (
                  <textarea id={controlId} rows={3} value={value ?? ''} disabled={readOnly || recordsLoading || saving} onChange={(e) => setDraft((previous) => ({ ...previous, [fieldName]: e.target.value }))} />
                ) : (
                  <input id={controlId} type={control.type === 'date' ? 'datetime-local' : control.type === 'number' ? 'number' : 'text'} step={control.type === 'date' ? '1' : undefined} value={['Attachment', 'OLE Object'].includes(field.accessType) ? (value ? '[Binary data]' : '') : control.type === 'date' ? formDateTimeValue(value) : value ?? ''} disabled={readOnly || recordsLoading || saving} onChange={(e) => setDraft((previous) => ({ ...previous, [fieldName]: e.target.value }))} />
                )}
              </div>;
            })}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, borderTop: '1px solid var(--border)', paddingTop: 12, marginTop: 12 }}>
              <button className="btn-sec" disabled={recordsLoading || saving || idx <= 0} onClick={() => navigateTo(0)}>|◀</button>
              <button className="btn-sec" disabled={recordsLoading || saving || idx <= 0} onClick={() => navigateTo(idx - 1)}>◀</button>
              <span>Record {isNewRecord ? 'New' : idx + 1} of {totalRecords}{recordsLoading ? ' · Loading…' : ''}</span>
              <button className="btn-sec" disabled={recordsLoading || saving || isNewRecord || idx >= totalRecords - 1} onClick={() => navigateTo(idx + 1)}>▶</button>
              <button className="btn-sec" disabled={recordsLoading || saving || totalRecords === 0 || idx === totalRecords - 1} onClick={() => navigateTo(totalRecords - 1)}>▶|</button>
              <button className="btn-sec" disabled={recordsLoading || saving || isNewRecord} onClick={() => navigateTo(totalRecords)}>New Record</button>
              <button className="btn-sec" disabled={!isDirty || recordsLoading || saving} onClick={() => setDraft(current ? { ...current } : {})}>Undo</button>
            </div>
          </div>
          {mode === 'split' && <section className="form-split-datasheet"><header><strong>Datasheet</strong><span>{rows.length ? `Showing ${pageOffset + 1}–${pageOffset + rows.length} of ${totalRecords}` : recordsLoading ? 'Loading records…' : totalRecords ? 'No records on this page' : 'No records'}</span></header><div className="form-split-grid-scroll"><table className="grid-table"><thead><tr><th className="form-row-selector" aria-label="Current record" />{schema.map((field) => <th key={field.name}>{field.name}</th>)}</tr></thead><tbody>{rows.map((record, rowIndex) => { const absoluteIndex = pageOffset + rowIndex; return <tr key={record._rowid_ ?? absoluteIndex} className={absoluteIndex === idx ? 'selected' : ''} tabIndex={recordsLoading ? -1 : 0} aria-disabled={recordsLoading} onClick={() => { if (!recordsLoading && !saving) navigateTo(absoluteIndex); }} onKeyDown={(event) => { if (!recordsLoading && !saving && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); navigateTo(absoluteIndex); } }}><td className="form-row-selector">{absoluteIndex === idx ? '›' : ''}</td>{schema.map((field) => <td key={field.name}>{String(record[field.name] ?? '')}</td>)}</tr>; })}</tbody></table></div></section>}
          </div>
          <p style={{ color: 'var(--muted)', fontSize: 12 }}>Changes are saved when you choose <strong>Save Record</strong>. Selecting a row in the datasheet changes the current form record.</p>
        </>
      )}
      {discardAction && (
        <div role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDiscardAction(null); }} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1200, padding: 20 }}>
          <section ref={discardDialogRef} role="alertdialog" aria-modal="true" aria-labelledby={`discard-form-title-${name}`} aria-describedby={`discard-form-description-${name}`} style={{ width: 'min(420px, 100%)', background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 12, padding: 22, boxShadow: '0 16px 48px rgba(0,0,0,0.35)' }}>
            <h3 id={`discard-form-title-${name}`} style={{ margin: '0 0 8px' }}>Discard unsaved changes?</h3>
            <p id={`discard-form-description-${name}`} style={{ margin: '0 0 20px', color: 'var(--muted)' }}>Your edits to this record have not been saved. Discard them and continue?</p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button className="btn-sec" onClick={() => setDiscardAction(null)}>Keep Editing</button>
              <button className="btn-accent" onClick={() => { const action = discardAction; setDraft(current ? { ...current } : {}); setDiscardAction(null); action?.(); }}>Discard Changes</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
});

const ReportView = React.memo(function ReportView({ name, dbInfo, onSaved, setStatus }: { name: string; dbInfo: DbInfo; onSaved: () => Promise<void>; setStatus: (message: string) => void }) {
  const pageSize = 100;
  const obj = dbInfo.objects.find((o) => o.kind === 'report' && o.name === name);
  const [tableName, setTableName] = useState<string>(obj?.definition?.tableName || dbInfo.tables[0] || '');
  const [title, setTitle] = useState<string>(obj?.definition?.title || name);
  const [selectedColumns, setSelectedColumns] = useState<string[]>(obj?.definition?.columns || []);
  const [sortBy, setSortBy] = useState<string>(obj?.definition?.sortBy || '');
  const [designMode, setDesignMode] = useState(false);
  const [rows, setRows] = useState<any[]>([]);
  const [schema, setSchema] = useState<FieldDef[]>([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [printRows, setPrintRows] = useState<any[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!tableName) return;
    let current = true;
    setLoading(true);
    setError('');
    Promise.all([
      window.openAccess.getTableSchema(tableName),
      window.openAccess.getReportPage(tableName, pageSize, page * pageSize, sortBy)
    ]).then(([fields, result]) => {
      if (!current) return;
      setSchema(fields);
      setRows(result.rows);
      setTotalRecords(result.total);
    }).catch((reason: any) => {
      if (current) setError(reason.message || 'Could not load the report preview.');
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, [tableName, page, sortBy]);

  const availableColumns = schema.map((field) => field.name);
  const cols = (selectedColumns.length ? selectedColumns : availableColumns).filter((column) => availableColumns.includes(column));
  const reportRows = printRows ?? rows;
  const totalPages = Math.max(1, Math.ceil(totalRecords / pageSize));
  const saveReport = async () => {
    await window.openAccess.saveObject('report', name, { tableName, title, columns: cols, sortBy });
    await onSaved();
    setStatus(`Saved report design ${name}`);
  };
  const printReport = async (asPdf: boolean) => {
    try {
      setLoading(true);
      const allRows = await window.openAccess.getRows(tableName, Math.max(totalRecords, 1));
      setPrintRows(allRows);
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      if (asPdf) {
        const result = await window.openAccess.exportPdf(name);
        if (result) setStatus(`Exported report to ${result.path}`);
      } else {
        window.print();
      }
    } catch (reason: any) {
      setError(reason.message || 'Could not prepare the report for printing.');
    } finally {
      setPrintRows(null);
      setLoading(false);
    }
  };

  return (
    <div>
      <div className="report-toolbar" style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10, gap: 12 }}>
        <h3 style={{ margin: 0 }}>Report {designMode ? 'Design' : 'Preview'}: {name}</h3>
        <div style={{ display: 'flex', gap: 8 }}>
          <select value={tableName} onChange={(e) => { setPage(0); setSelectedColumns([]); setSortBy(''); setTableName(e.target.value); }}>
            {dbInfo.tables.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <button className="btn-sec" onClick={() => setDesignMode((value) => !value)}>{designMode ? 'Preview' : 'Design View'}</button>
          <button className="btn-sec" onClick={saveReport}>Save Design</button>
          <button className="btn-accent" disabled={loading} onClick={() => printReport(true)}>Export PDF</button>
          <button className="btn-sec" disabled={loading} onClick={() => printReport(false)}>Print</button>
        </div>
      </div>
      {designMode && (
        <section style={{ border: '1px solid var(--border)', background: 'var(--surface-alt)', padding: 12, marginBottom: 14, display: 'grid', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <label>Report title <input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
            <label>Sort records by <select value={sortBy} onChange={(e) => { setPage(0); setSortBy(e.target.value); }}><option value="">(Table order)</option>{availableColumns.map((column) => <option key={column} value={column}>{column}</option>)}</select></label>
          </div>
          <div>
            <strong>Fields to include</strong>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 6 }}>
              {availableColumns.map((column) => (
                <label key={column}><input type="checkbox" checked={selectedColumns.length === 0 || selectedColumns.includes(column)} onChange={(e) => setSelectedColumns((previous) => {
                  const current = previous.length === 0 ? availableColumns : previous;
                  const next = e.target.checked ? [...current, column] : current.filter((value) => value !== column);
                  return next.length === availableColumns.length ? [] : next;
                })} /> {column}</label>
              ))}
            </div>
          </div>
          <p style={{ margin: 0, color: 'var(--muted)', fontSize: 12 }}>The preview updates as you change the report design. Save Design to keep it with this database.</p>
        </section>
      )}
      {error && <p role="alert" className="report-error">{error}</p>}
      <div className="report-paper" style={{ border: '1px solid var(--border)', padding: 20, background: 'var(--surface)' }}>
        <header style={{ borderBottom: '2px solid var(--accent)', paddingBottom: 10, marginBottom: 14 }}>
          <h1 style={{ margin: '0 0 4px', fontSize: 22 }}>{title}</h1>
          <span style={{ color: 'var(--muted)' }}>{tableName} · {printRows ? reportRows.length : totalRecords} records</span>
        </header>
        {loading && !printRows ? <p className="report-loading">Loading report preview…</p> : null}
        <table className="grid-table report-preview-table">
          <thead><tr>{cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>{reportRows.map((r, i) => <tr key={r._rowid_ ?? i}>{cols.map((c) => <td key={c}>{String(r[c] ?? '')}</td>)}</tr>)}</tbody>
        </table>
        <p style={{ marginTop: 12, color: 'var(--muted)' }}>Total Records: {printRows ? reportRows.length : totalRecords}</p>
      </div>
      {!printRows && <div className="report-pagination" aria-label="Report pages">
        <span>{loading ? 'Updating preview…' : `Page ${page + 1} of ${totalPages} · ${totalRecords.toLocaleString()} records`}</span>
        <div className="report-page-buttons">
          <button className="btn-sec" disabled={page === 0 || loading} onClick={() => setPage(0)}>First</button>
          <button className="btn-sec" disabled={page === 0 || loading} onClick={() => setPage((value) => Math.max(0, value - 1))}>Previous</button>
          <button className="btn-sec" disabled={page + 1 >= totalPages || loading} onClick={() => setPage((value) => Math.min(totalPages - 1, value + 1))}>Next</button>
          <button className="btn-sec" disabled={page + 1 >= totalPages || loading} onClick={() => setPage(totalPages - 1)}>Last</button>
        </div>
      </div>}
    </div>
  );
});

const MacroView = React.memo(function MacroView({ name, dbInfo, onSaved, onOpenTab, setStatus }: { name: string; dbInfo: DbInfo; onSaved: () => Promise<void>; onOpenTab: (t: OpenTab) => void; setStatus: (s: string) => void }) {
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
});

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
  return <RelationshipDesigner database={dbInfo} setStatus={setStatus} />;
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
          Note: Local accounts use salted scrypt hashes in the open database, but database files are not encrypted by OpenAccess Studio.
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
