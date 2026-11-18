import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, CheckCheck, X, Wallet, GraduationCap, Banknote, CalendarCheck, Users, Info } from 'lucide-react';
import './notification-center.css';

const moduleLabels = { accounts: 'Accounts', admissions: 'Admissions', fees: 'Fees', attendance: 'Attendance', students: 'Students', system: 'System' };
const moduleIcons = { accounts: Wallet, admissions: GraduationCap, fees: Banknote, attendance: CalendarCheck, students: Users, system: Info };
const priorityLabels = { critical: 'Critical', action_required: 'Action required', information: 'Information' };
const timeLabel = value => value ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(value)) : '';

export default function NotificationCenter({ supabase, currentUserId, onNavigate }) {
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);
  const bellRef = useRef(null);
  const [mobilePanelStyle, setMobilePanelStyle] = useState(null);

  const getMobilePopoverStyle = () => {
    if (typeof window === 'undefined' || window.innerWidth > 600 || !bellRef.current) return undefined;
    const rect = bellRef.current.getBoundingClientRect();
    return {
      position: 'fixed',
      top: `${Math.max(8, rect.bottom + 8)}px`,
      right: `${Math.max(12, window.innerWidth - rect.right)}px`,
      width: `min(430px, calc(100vw - 24px))`,
      maxWidth: `calc(100vw - 24px)`,
    };
  };
  const unread = useMemo(() => items.filter(item => !item.read_at).length, [items]);
  const visibleItems = useMemo(() => items.filter(item => filter === 'all' || (filter === 'unread' ? !item.read_at : item.priority === 'critical' || item.priority === 'action_required')), [items, filter]);

  useEffect(() => {
    if (!supabase || !currentUserId) return undefined;
    let active = true;
    const load = async () => {
      const { data, error: queryError } = await supabase.from('notifications')
        .select('id, recipient_id, actor_id, module, event_type, title, message, priority, entity_table, entity_id, action_url, read_at, created_at')
        .eq('recipient_id', currentUserId).order('created_at', { ascending: false }).limit(50);
      if (!active) return;
      if (queryError) setError(queryError.message);
      else { setItems(data || []); setError(''); }
      setLoading(false);
    };
    load();
    const channel = supabase.channel(`notifications:${currentUserId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `recipient_id=eq.${currentUserId}` }, payload => {
        if (!active) return;
        if (payload.eventType === 'INSERT') {
          const item = payload.new;
          setItems(current => [item, ...current.filter(existing => existing.id !== item.id)].slice(0, 50));
          setToast(item);
        } else if (payload.eventType === 'UPDATE') {
          setItems(current => current.map(item => item.id === payload.new.id ? { ...item, ...payload.new } : item));
        } else if (payload.eventType === 'DELETE') {
          setItems(current => current.filter(item => item.id !== payload.old.id));
        }
      })
      .subscribe(status => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setError('Live notifications are temporarily unavailable. Refresh to retry.');
      });
    return () => { active = false; supabase.removeChannel(channel); };
  }, [supabase, currentUserId]);

  async function markRead(item) {
    if (item.read_at) return true;
    const readAt = new Date().toISOString();
    const { error: updateError } = await supabase.from('notifications').update({ read_at: readAt }).eq('id', item.id).eq('recipient_id', currentUserId);
    if (updateError) { setError(updateError.message); return false; }
    setItems(current => current.map(row => row.id === item.id ? { ...row, read_at: readAt } : row));
    return true;
  }

  async function openItem(item) {
    // Navigate immediately even if marking the notification read fails.
    setOpen(false);
    setToast(null);
    if (item.action_url && onNavigate) onNavigate(item.action_url);
    await markRead(item);
  }

  async function markAllRead() {
    const readAt = new Date().toISOString();
    const { error: updateError } = await supabase.from('notifications').update({ read_at: readAt }).eq('recipient_id', currentUserId).is('read_at', null);
    if (updateError) { setError(updateError.message); return; }
    setItems(current => current.map(item => item.read_at ? item : { ...item, read_at: readAt }));
  }

  return <div className="notification-center">
    <button ref={bellRef} type="button" className="notification-center-bell" onClick={() => { setOpen(value => { const next = !value; if (next) setMobilePanelStyle(getMobilePopoverStyle()); else setMobilePanelStyle(null); return next; }); setToast(null); }} aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} aria-expanded={open} title="Notifications">
      <Bell size={19} />{unread > 0 && <span className="notification-center-count">{unread > 99 ? '99+' : unread}</span>}
    </button>
    {toast && !open && <div className="notification-center-toast" role="status" style={getMobilePopoverStyle()}>
      <span className="notification-toast-dot" />
      <span><strong>{toast.title}</strong><small>{toast.message}</small></span>
      <button type="button" onClick={() => setToast(null)} aria-label="Dismiss notification"><X size={15} /></button>
    </div>}
    {open && <section className="notification-center-panel" aria-label="Notification centre" style={mobilePanelStyle || undefined}>
      <header className="notification-center-heading">
        <div><strong>Notification Centre</strong><small>{unread} unread · {items.length} recent</small></div>
        <div className="notification-center-heading-actions">
          <button type="button" onClick={markAllRead} disabled={!unread} title="Mark all as read"><CheckCheck size={17} /></button>
          <button type="button" onClick={() => setOpen(false)} aria-label="Close notifications"><X size={17} /></button>
        </div>
      </header>
      <nav className="notification-center-filters" aria-label="Notification filters">
        <button type="button" className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>All</button>
        <button type="button" className={filter === 'unread' ? 'active' : ''} onClick={() => setFilter('unread')}>Unread</button>
        <button type="button" className={filter === 'action' ? 'active' : ''} onClick={() => setFilter('action')}>Action required</button>
      </nav>
      {error && <p className="notification-center-error">{error}</p>}
      <div className="notification-center-list">
        {loading ? <div className="notification-center-empty">Loading notifications…</div>
          : visibleItems.length === 0 ? <div className="notification-center-empty"><Bell size={22} /><span>No notifications in this view.</span></div>
          : visibleItems.map(item => {
            const Icon = moduleIcons[item.module] || Info;
            return <button type="button" key={item.id} className={`notification-center-item ${item.read_at ? 'is-read' : 'is-unread'}`} onClick={() => openItem(item)}>
              <span className={`notification-center-icon module-${item.module}`}><Icon size={17} /></span>
              <span className="notification-center-copy">
                <span className="notification-center-item-top"><strong>{item.title}</strong>{!item.read_at && <i aria-label="Unread" />}</span>
                <span className="notification-center-message">{item.message}</span>
                <span className="notification-center-meta"><span>{moduleLabels[item.module] || item.module} · {priorityLabels[item.priority] || 'Information'}</span><time>{timeLabel(item.created_at)}</time></span>
              </span>
            </button>;
          })}
      </div>
      <footer className="notification-center-footer">Role-based updates from across Amaze Admin</footer>
    </section>}
  </div>;
}
