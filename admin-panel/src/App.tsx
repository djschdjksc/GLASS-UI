import React, { useEffect, useMemo, useState } from 'react';
import {
  ShieldCheck,
  UserPlus,
  Users,
  Activity,
  Copy,
  Eye,
  EyeOff,
  RefreshCw,
  LogOut,
  Trash2,
  KeyRound,
  Ban,
  CheckCircle2,
  Search,
  Sparkles
} from 'lucide-react';
import { supabase, type AppUser } from './lib/supabase';

const ADMIN_SESSION_KEY = 'glass_admin_session_v1';
const DEFAULT_ADMIN_ID = 'admin';
const DEFAULT_ADMIN_PASS = 'admin123';

export default function App() {
  const [adminUser, setAdminUser] = useState<string | null>(() => localStorage.getItem(ADMIN_SESSION_KEY));
  const [loginId, setLoginId] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [loginErr, setLoginErr] = useState('');

  const [tab, setTab] = useState<'users' | 'tracking'>('users');
  const [users, setUsers] = useState<AppUser[]>([]);
  const [bills, setBills] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [toast, setToast] = useState('');

  // Create User form
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [prefix, setPrefix] = useState('');
  const [role, setRole] = useState<'Staff' | 'Owner'>('Staff');
  const [accessScope, setAccessScope] = useState<'Both' | 'Desktop' | 'Mobile'>('Both');
  const [saving, setSaving] = useState(false);

  // List controls
  const [search, setSearch] = useState('');
  const [visiblePassIds, setVisiblePassIds] = useState<Record<string, boolean>>({});

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2800);
  };

  const fetchAll = async () => {
    setLoading(true);
    try {
      const cutoffIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      // Auto-prune logs older than 24h or beyond latest 50
      supabase.from('bill_change_logs').delete().lt('changed_at', cutoffIso).then(async () => {
        const { data: excess } = await supabase.from('bill_change_logs').select('id').order('changed_at', { ascending: false }).range(50, 500);
        if (excess && excess.length > 0) {
          await supabase.from('bill_change_logs').delete().in('id', excess.map((r: any) => r.id));
        }
      });

      const [uRes, bRes, lRes] = await Promise.all([
        supabase.from('app_users').select('*').order('created_at', { ascending: false }),
        supabase.from('bills').select('id, token, date, party, doc_type, total, created_by, last_modified_by, updated_at').order('updated_at', { ascending: false }).limit(300),
        supabase.from('bill_change_logs').select('*').gte('changed_at', cutoffIso).order('changed_at', { ascending: false }).limit(50)
      ]);

      if (uRes.error) {
        if (uRes.error.code === 'PGRST205' || uRes.error.message.includes('app_users')) {
          setSchemaMissing(true);
        } else {
          showToast('Users load error: ' + uRes.error.message);
        }
      } else {
        setSchemaMissing(false);
        setUsers((uRes.data || []) as AppUser[]);
      }

      if (!bRes.error && bRes.data) setBills(bRes.data);
      if (!lRes.error && lRes.data) setLogs(lRes.data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (adminUser) fetchAll();
  }, [adminUser]);

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const uid = loginId.trim().toLowerCase();
    const pwd = loginPass.trim();

    // 1. Check Owner user in Supabase app_users
    const { data } = await supabase
      .from('app_users')
      .select('*')
      .eq('username', uid)
      .eq('password', pwd)
      .eq('role', 'Owner')
      .eq('is_active', true)
      .maybeSingle();

    if (data) {
      localStorage.setItem(ADMIN_SESSION_KEY, data.full_name);
      setAdminUser(data.full_name);
      setLoginErr('');
      return;
    }

    // 2. Fallback to bootstrap admin/admin123 ONLY if no Owner user exists in app_users yet
    const { count } = await supabase
      .from('app_users')
      .select('id', { count: 'exact', head: true })
      .eq('role', 'Owner')
      .eq('is_active', true);

    if ((!count || count === 0) && uid === DEFAULT_ADMIN_ID && pwd === DEFAULT_ADMIN_PASS) {
      localStorage.setItem(ADMIN_SESSION_KEY, 'Owner Admin (Bootstrap)');
      setAdminUser('Owner Admin (Bootstrap)');
      setLoginErr('');
      return;
    }

    setLoginErr(count && count > 0
      ? 'Invalid Owner ID or Password.'
      : 'Invalid Admin ID or Password (First-time setup: admin / admin123)');
  };

  const generatePassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
    setPassword(out);
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = fullName.trim();
    const cleanUser = username.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
    const cleanPass = password.trim();
    const cleanPrefix = (prefix.trim() || cleanName.split(' ')[0] || cleanUser).toUpperCase().replace(/[^A-Z0-9]/g, '');

    if (!cleanName || !cleanUser || !cleanPass) {
      showToast('Full Name, User ID aur Password zaroori hai');
      return;
    }

    setSaving(true);
    try {
      const row: AppUser = {
        id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        username: cleanUser,
        password: cleanPass,
        full_name: cleanName,
        prefix: cleanPrefix,
        role,
        access_scope: accessScope,
        is_active: true,
        updated_at: new Date().toISOString()
      };

      const { error } = await supabase.from('app_users').insert(row);
      if (error) {
        showToast('Error: ' + error.message);
      } else {
        showToast(`User "${cleanUser}" create ho gaya!`);
        setFullName('');
        setUsername('');
        setPassword('');
        setPrefix('');
        fetchAll();
      }
    } finally {
      setSaving(false);
    }
  };

  const toggleUserActive = async (u: AppUser) => {
    const { error } = await supabase
      .from('app_users')
      .update({ is_active: !u.is_active, updated_at: new Date().toISOString() })
      .eq('id', u.id);
    if (!error) {
      showToast(`${u.username} ${!u.is_active ? 'Activated' : 'Blocked'}`);
      fetchAll();
    }
  };

  const resetUserPassword = async (u: AppUser) => {
    const nextPass = window.prompt(`"${u.full_name}" (${u.username}) ka naya password daalein:`, u.password);
    if (!nextPass || !nextPass.trim()) return;
    const { error } = await supabase
      .from('app_users')
      .update({ password: nextPass.trim(), updated_at: new Date().toISOString() })
      .eq('id', u.id);
    if (!error) {
      showToast(`Password updated for ${u.username}`);
      fetchAll();
    }
  };

  const deleteUser = async (u: AppUser) => {
    if (!window.confirm(`User "${u.username}" ko delete karna hai?`)) return;
    const { error } = await supabase.from('app_users').delete().eq('id', u.id);
    if (!error) {
      showToast(`User ${u.username} deleted`);
      fetchAll();
    }
  };

  const copyCredentials = async (u: AppUser) => {
    const text = `Glass App Login Credentials\nName: ${u.full_name}\nUser ID: ${u.username}\nPassword: ${u.password}\nAccess: ${u.access_scope}`;
    await navigator.clipboard.writeText(text);
    showToast(`Credentials copied for ${u.username}!`);
  };

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.full_name.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        u.prefix.toLowerCase().includes(q)
    );
  }, [users, search]);

  const userActivityStats = useMemo(() => {
    const map = new Map<string, { name: string; created: number; modified: number; orders: number; lastAt: string }>();
    bills.forEach((b) => {
      const creator = (b.created_by || b.last_modified_by || 'Unknown').trim();
      const modifier = (b.last_modified_by || creator).trim();
      const isOrder = (b.doc_type || '').toUpperCase().includes('ORDER');

      if (!map.has(creator)) map.set(creator, { name: creator, created: 0, modified: 0, orders: 0, lastAt: b.updated_at || '' });
      const cEntry = map.get(creator)!;
      cEntry.created += 1;
      if (isOrder) cEntry.orders += 1;
      if (b.updated_at && b.updated_at > cEntry.lastAt) cEntry.lastAt = b.updated_at;

      if (modifier !== creator) {
        if (!map.has(modifier)) map.set(modifier, { name: modifier, created: 0, modified: 0, orders: 0, lastAt: b.updated_at || '' });
        const mEntry = map.get(modifier)!;
        mEntry.modified += 1;
        if (b.updated_at && b.updated_at > mEntry.lastAt) mEntry.lastAt = b.updated_at;
      }
    });
    return Array.from(map.values()).sort((a, b) => b.created - a.created);
  }, [bills]);

  if (!adminUser) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
        <div className="glass-card" style={{ width: '100%', maxWidth: '400px', padding: '28px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
            <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: 'linear-gradient(135deg, #38bdf8, #2563eb)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <ShieldCheck size={22} color="#fff" />
            </div>
            <div>
              <div style={{ fontSize: '18px', fontWeight: 800 }}>Owner Admin Panel</div>
              <div style={{ fontSize: '12px', color: 'var(--muted)' }}>User ID, Password & Activity Control</div>
            </div>
          </div>

          <form onSubmit={handleAdminLogin} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <input className="glass-input" placeholder="Admin ID (default: admin)" value={loginId} onChange={(e) => setLoginId(e.target.value)} autoFocus />
            <input className="glass-input" type="password" placeholder="Password (default: admin123)" value={loginPass} onChange={(e) => setLoginPass(e.target.value)} />
            {loginErr && <div style={{ fontSize: '12px', color: 'var(--red)' }}>{loginErr}</div>}
            <button type="submit" className="btn btn-primary" style={{ justifyContent: 'center', padding: '12px' }}>
              Sign In to Admin Panel
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: '1160px', margin: '0 auto', padding: '20px 16px 40px' }}>
      {/* Header */}
      <header className="glass-card" style={{ padding: '14px 18px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px', marginBottom: '16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <ShieldCheck size={24} color="#38bdf8" />
          <div>
            <div style={{ fontSize: '17px', fontWeight: 800 }}>Glass Admin Control Center</div>
            <div style={{ fontSize: '12px', color: 'var(--muted)' }}>Logged in as {adminUser} • Supabase Live</div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button type="button" className={`btn ${tab === 'users' ? 'btn-primary' : ''}`} onClick={() => setTab('users')}>
            <Users size={15} /> Users ({users.length})
          </button>
          <button type="button" className={`btn ${tab === 'tracking' ? 'btn-primary' : ''}`} onClick={() => setTab('tracking')}>
            <Activity size={15} /> Activity & Tracking
          </button>
          <button type="button" className="btn" onClick={fetchAll}>
            <RefreshCw size={14} /> {loading ? 'Loading...' : 'Refresh'}
          </button>
          <button type="button" className="btn btn-danger" onClick={() => { localStorage.removeItem(ADMIN_SESSION_KEY); setAdminUser(null); }}>
            <LogOut size={14} /> Logout
          </button>
        </div>
      </header>

      {toast && (
        <div style={{ position: 'fixed', top: '20px', right: '20px', zIndex: 90, background: '#0f172a', border: '1px solid #38bdf8', padding: '10px 16px', borderRadius: '12px', fontSize: '13px', fontWeight: 600 }}>
          {toast}
        </div>
      )}

      {schemaMissing && (
        <div className="glass-card" style={{ padding: '16px', marginBottom: '16px', borderColor: 'rgba(251, 191, 36, 0.5)', background: 'rgba(245, 158, 11, 0.1)' }}>
          <div style={{ fontWeight: 700, color: '#fbbf24', marginBottom: '6px' }}>Supabase me `app_users` table abhi create nahi hui hai</div>
          <div style={{ fontSize: '13px', color: '#e2e8f0' }}>
            Apne Supabase Dashboard → SQL Editor me <code>E:\GLASS-UI\server\supabase_schema.sql</code> run karein, phir Refresh dabayein.
          </div>
        </div>
      )}

      {tab === 'users' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '16px', alignItems: 'start' }}>
          {/* Create User Form */}
          <div className="glass-card" style={{ padding: '18px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '15px', fontWeight: 700, marginBottom: '14px' }}>
              <UserPlus size={18} color="#38bdf8" /> Create New User (Desktop & Phone)
            </div>

            <form onSubmit={handleCreateUser} style={{ display: 'flex', flexDirection: 'column', gap: '11px' }}>
              <input
                className="glass-input"
                placeholder="Full Name (e.g. Rohit Verma) *"
                value={fullName}
                onChange={(e) => {
                  const v = e.target.value;
                  setFullName(v);
                  if (!prefix) setPrefix((v.split(' ')[0] || '').toUpperCase().replace(/[^A-Z0-9]/g, ''));
                }}
                required
              />
              <input
                className="glass-input"
                placeholder="User ID / Login Username (e.g. rohit) *"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  className="glass-input"
                  placeholder="Password *"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button type="button" className="btn" onClick={generatePassword} title="Generate random password">
                  <Sparkles size={14} /> Auto
                </button>
              </div>
              <input
                className="glass-input"
                placeholder="Bill Token Prefix (e.g. ROHIT)"
                value={prefix}
                onChange={(e) => setPrefix(e.target.value.toUpperCase())}
              />

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <select className="glass-input" value={role} onChange={(e) => setRole(e.target.value as any)}>
                  <option value="Staff">Role: Staff</option>
                  <option value="Owner">Role: Owner</option>
                </select>
                <select className="glass-input" value={accessScope} onChange={(e) => setAccessScope(e.target.value as any)}>
                  <option value="Both">Access: Desktop + Phone</option>
                  <option value="Desktop">Access: Desktop Only</option>
                  <option value="Mobile">Access: Phone Only</option>
                </select>
              </div>

              <button type="submit" className="btn btn-primary" style={{ justifyContent: 'center', padding: '11px', marginTop: '4px' }} disabled={saving}>
                {saving ? 'Creating...' : 'Create User & Save to Cloud'}
              </button>
            </form>
          </div>

          {/* Users List */}
          <div className="glass-card" style={{ padding: '18px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', marginBottom: '14px' }}>
              <div style={{ fontSize: '15px', fontWeight: 700 }}>All Users ({filteredUsers.length})</div>
              <div style={{ position: 'relative', width: '210px' }}>
                <Search size={14} color="#94a3b8" style={{ position: 'absolute', left: '10px', top: '11px' }} />
                <input className="glass-input" placeholder="Search user..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ paddingLeft: '30px', paddingTop: '8px', paddingBottom: '8px' }} />
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {filteredUsers.length === 0 ? (
                <div style={{ color: 'var(--muted)', fontSize: '13px', padding: '20px 0', textAlign: 'center' }}>
                  Abhi koi user nahi hai. Left form se pehla user banayein.
                </div>
              ) : (
                filteredUsers.map((u) => {
                  const showP = !!visiblePassIds[u.id];
                  return (
                    <div key={u.id} style={{ padding: '12px', borderRadius: '12px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderLeft: `3px solid ${u.is_active ? '#6ee7b7' : '#fda4af'}` }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px', flexWrap: 'wrap' }}>
                        <div>
                          <div style={{ fontWeight: 700, fontSize: '14px' }}>
                            {u.full_name} <span style={{ fontSize: '11px', color: '#38bdf8' }}>@{u.username}</span>
                          </div>
                          <div style={{ fontSize: '11.5px', color: 'var(--muted)', marginTop: '2px' }}>
                            Prefix: <strong>{u.prefix}</strong> • {u.role} • {u.access_scope} •{' '}
                            <span style={{ color: u.is_active ? '#6ee7b7' : '#fda4af' }}>{u.is_active ? 'Active' : 'Blocked'}</span>
                          </div>
                          <div style={{ fontSize: '12px', marginTop: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ color: 'var(--muted)' }}>Password:</span>
                            <code style={{ background: 'rgba(15,23,42,0.8)', padding: '2px 7px', borderRadius: '6px' }}>
                              {showP ? u.password : '••••••'}
                            </code>
                            <button type="button" className="btn" style={{ padding: '3px 6px' }} onClick={() => setVisiblePassIds((p) => ({ ...p, [u.id]: !p[u.id] }))}>
                              {showP ? <EyeOff size={12} /> : <Eye size={12} />}
                            </button>
                          </div>
                        </div>

                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          <button type="button" className="btn" style={{ padding: '6px 9px', fontSize: '12px' }} onClick={() => copyCredentials(u)} title="Copy ID & Password">
                            <Copy size={13} /> Copy
                          </button>
                          <button type="button" className="btn" style={{ padding: '6px 9px', fontSize: '12px' }} onClick={() => resetUserPassword(u)} title="Reset Password">
                            <KeyRound size={13} />
                          </button>
                          <button type="button" className="btn" style={{ padding: '6px 9px', fontSize: '12px', color: u.is_active ? '#fbbf24' : '#6ee7b7' }} onClick={() => toggleUserActive(u)} title={u.is_active ? 'Block User' : 'Activate User'}>
                            {u.is_active ? <Ban size={13} /> : <CheckCircle2 size={13} />}
                          </button>
                          <button type="button" className="btn btn-danger" style={{ padding: '6px 9px', fontSize: '12px' }} onClick={() => deleteUser(u)} title="Delete User">
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'tracking' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '16px' }}>
          <div className="glass-card" style={{ padding: '18px' }}>
            <div style={{ fontSize: '15px', fontWeight: 700, marginBottom: '12px' }}>User-wise Bill & Order Tracking</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {userActivityStats.map((st) => (
                <div key={st.name} style={{ padding: '10px 12px', borderRadius: '10px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '13.5px' }}>{st.name}</div>
                    <div style={{ fontSize: '11px', color: 'var(--muted)' }}>
                      Last Active: {st.lastAt ? new Date(st.lastAt).toLocaleString() : '-'}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', fontSize: '12px' }}>
                    <div style={{ color: '#6ee7b7', fontWeight: 700 }}>{st.created} Bills</div>
                    <div style={{ color: '#fbbf24', fontSize: '11px' }}>{st.orders} Orders • {st.modified} Edits</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="glass-card" style={{ padding: '18px' }}>
            <div style={{ fontSize: '15px', fontWeight: 700, marginBottom: '12px' }}>Recent Audit & Change Logs</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '460px', overflowY: 'auto' }}>
              {logs.length === 0 ? (
                <div style={{ color: 'var(--muted)', fontSize: '13px' }}>Abhi koi change log nahi mila.</div>
              ) : (
                logs.map((l) => (
                  <div key={l.id} style={{ padding: '9px 11px', borderRadius: '10px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)', fontSize: '12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                      <span>{l.user_name} • #{l.bill_token}</span>
                      <span style={{ color: '#38bdf8', fontSize: '11px' }}>{l.change_type}</span>
                    </div>
                    <div style={{ color: 'var(--muted)', marginTop: '3px' }}>
                      {l.field_name}: <span style={{ color: '#fda4af' }}>{l.old_value}</span> → <span style={{ color: '#6ee7b7' }}>{l.new_value}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
