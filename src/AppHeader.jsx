import React, { useEffect, useState } from 'react';
import { Bell, Settings, ChevronDown, LogOut, KeyRound, Sun, Moon, Monitor, LayoutDashboard, Wallet, Users, GraduationCap, X, RefreshCw, ShieldCheck } from 'lucide-react';
import NotificationCenter from './NotificationCenter.jsx';

export default function AppHeader({ supabase, session, role, activeView, onNavigate, onSignOut, onChangePassword, onRefresh }) {
  const [theme, setTheme] = useState(() => localStorage.getItem('amaze-theme') || 'system');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const displayName = session?.user?.user_metadata?.full_name || session?.user?.email || 'User';
  const initials = displayName.split(/[ @._-]/).filter(Boolean).slice(0, 2).map(part => part[0]?.toUpperCase()).join('') || 'U';
  const roleName = ({ admin: 'Administrator', accounts: 'Accounts', staff: 'Staff' })[role] || 'User';

  useEffect(() => {
    const apply = () => {
      const resolved = theme === 'system'
        ? (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
        : theme;
      document.documentElement.dataset.theme = resolved;
      localStorage.setItem('amaze-theme', theme);
    };
    apply();
    if (theme !== 'system' || !window.matchMedia) return undefined;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = event => {
      document.documentElement.dataset.theme = event.matches ? 'dark' : 'light';
    };
    media.addEventListener?.('change', listener);
    return () => media.removeEventListener?.('change', listener);
  }, [theme]);

  const nav = role === 'admin'
    ? [{ id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard }, { id: 'admin', label: 'Admin', icon: ShieldCheck }, { id: 'accounts', label: 'Accounts', icon: Wallet }]
    : role === 'accounts'
      ? [{ id: 'accounts', label: 'Accounts', icon: Wallet }, { id: 'attendance', label: 'My Attendance & Leave', icon: Users }]
      : [{ id: 'dashboard', label: 'My workspace', icon: LayoutDashboard }, { id: 'admission', label: 'Student Admissions', icon: GraduationCap }, { id: 'attendance', label: 'Attendance & Leave', icon: Users }];

  return <>
    <header className="amaze-topbar">
      <a className="amaze-topbar-brand" href="#" onClick={event => { event.preventDefault(); onNavigate(role === 'admin' ? 'dashboard' : role === 'accounts' ? 'accounts-tab:collections' : 'dashboard'); }}>
        <img src="/amaze-logo-4x.png" alt="" /><span><strong>Amaze</strong><small>coding solutions</small></span>
      </a>
      <nav className="amaze-role-nav" aria-label="Workspace navigation">
        {nav.map(item => <button key={item.id} className={(activeView === item.id || activeView === 'accounts' && item.id.startsWith('accounts-tab:')) ? 'active' : ''} onClick={() => onNavigate(item.id)}><item.icon size={16}/><span>{item.label}</span></button>)}
      </nav>
      <div className="amaze-header-actions">
        {session?.user?.id && <NotificationCenter supabase={supabase} currentUserId={session.user.id} onNavigate={url => onNavigate(url)} />}
        <button className="amaze-icon-action" onClick={() => { setSettingsOpen(true); setProfileOpen(false); }} title="Settings" aria-label="Settings"><Settings size={19}/></button>
        <div className="amaze-profile-wrap">
          <button className="amaze-profile-trigger" onClick={() => { setProfileOpen(value => !value); setSettingsOpen(false); }} aria-expanded={profileOpen}>
            <span className="amaze-avatar">{initials}</span><span className="amaze-profile-name">{displayName}</span><ChevronDown size={15}/>
          </button>
          {profileOpen && <>
            <button className="amaze-dismiss-layer" aria-label="Close profile menu" onClick={() => setProfileOpen(false)} />
            <div className="amaze-profile-menu">
              <div className="amaze-profile-summary"><span className="amaze-avatar large">{initials}</span><span><strong>{displayName}</strong><small>{roleName}</small></span></div>
              <button onClick={() => { setProfileOpen(false); onChangePassword(); }}><KeyRound size={16}/>Change password</button>
              <button onClick={() => { setProfileOpen(false); onSignOut(); }} className="danger"><LogOut size={16}/>Sign out</button>
            </div>
          </>}
        </div>
      </div>
    </header>
    {settingsOpen && <>
      <button className="amaze-settings-backdrop" aria-label="Close settings" onClick={() => setSettingsOpen(false)} />
      <aside className="amaze-settings-drawer" role="dialog" aria-modal="true" aria-label="Settings">
        <header><div><small>AMAZE ADMIN</small><h2>Settings</h2><p>Manage your workspace preferences</p></div><button className="amaze-icon-action" onClick={() => setSettingsOpen(false)} aria-label="Close settings"><X size={18}/></button></header>
        <section><h3>Appearance</h3><p>Choose how Amaze Admin looks on this device.</p><div className="amaze-theme-choices">
          <button className={theme === 'light' ? 'selected' : ''} onClick={() => setTheme('light')}><Sun size={18}/><strong>Light</strong><small>Bright and clear</small></button>
          <button className={theme === 'dark' ? 'selected' : ''} onClick={() => setTheme('dark')}><Moon size={18}/><strong>Dark</strong><small>Low-light interface</small></button>
          <button className={theme === 'system' ? 'selected' : ''} onClick={() => setTheme('system')}><Monitor size={18}/><strong>System</strong><small>Follow device</small></button>
        </div></section>
        <section><h3>Account & security</h3><p>{session?.user?.email || 'Signed-in account'}</p><button className="amaze-settings-row" onClick={() => { setSettingsOpen(false); onChangePassword(); }}><KeyRound size={16}/>Change password <span>›</span></button></section>
        <section><h3>Workspace</h3><p>Available destinations for your {roleName.toLowerCase()} role.</p>
          {nav.map(item => <button key={item.id} className="amaze-settings-row" onClick={() => { setSettingsOpen(false); onNavigate(item.id); }}><item.icon size={16}/>{item.label}<span>›</span></button>)}
          {role === 'staff' && <button className="amaze-settings-row" onClick={() => { setSettingsOpen(false); onNavigate('dashboard'); }}><Users size={16}/>Attendance & leave<span>›</span></button>}
        </section>
        <section><h3>Notifications</h3><p>In-app notification centre is enabled for this account. Notification visibility is controlled by your assigned role and database permissions.</p></section>
        <section><h3>Session</h3><button className="amaze-settings-row" onClick={() => { setSettingsOpen(false); onRefresh?.(); }}><RefreshCw size={16}/>Refresh workspace<span>›</span></button><button className="amaze-settings-row danger" onClick={() => { setSettingsOpen(false); onSignOut(); }}><LogOut size={16}/>Sign out<span>›</span></button></section>
        <footer>Theme preference is saved in this browser. Account access and data permissions remain enforced by Supabase.</footer>
      </aside>
    </>}
  </>;
}
