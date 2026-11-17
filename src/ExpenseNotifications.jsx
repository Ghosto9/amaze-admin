import React, { useEffect, useState } from 'react';
import { Bell, ReceiptText, X } from 'lucide-react';

function formatAmount(value) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number(value || 0));
}

function formatSubmittedAt(value) {
  if (!value) return 'Just submitted';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(value));
}

export default function ExpenseNotifications({ supabase, currentUserId }) {
  const [expenses, setExpenses] = useState([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [latestAlert, setLatestAlert] = useState(null);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    if (!supabase || !currentUserId) return undefined;
    let active = true;

    async function loadPendingExpenses() {
      const { data, error } = await supabase
        .from('expenses')
        .select('id, expense_date, party, purpose, category, amount, approval_status, status, created_by, created_at')
        .eq('approval_status', 'pending')
        .eq('status', 'submitted')
        .order('created_at', { ascending: false })
        .limit(20);

      if (!active) return;
      if (error) setLoadError(error.message);
      else {
        setExpenses(data || []);
        setLoadError('');
      }
    }

    loadPendingExpenses();

    const channel = supabase
      .channel('admin-expense-notifications')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'expenses' },
        (payload) => {
          if (!active) return;
          if (payload.eventType === 'INSERT') {
            const expense = payload.new;
            // The admin's own expense is not an incoming approval notification.
            if (
              expense.created_by !== currentUserId &&
              expense.approval_status === 'pending' &&
              expense.status === 'submitted'
            ) {
              setExpenses((current) => [
                expense,
                ...current.filter((item) => item.id !== expense.id),
              ].slice(0, 20));
              setUnread((count) => count + 1);
              setLatestAlert(expense);
            }
          } else if (payload.eventType === 'UPDATE') {
            const expense = payload.new;
            if (expense.approval_status !== 'pending' || expense.status !== 'submitted') {
              setExpenses((current) => current.filter((item) => item.id !== expense.id));
            } else if (expense.created_by !== currentUserId) {
              setExpenses((current) => [
                expense,
                ...current.filter((item) => item.id !== expense.id),
              ].slice(0, 20));
            }
          } else if (payload.eventType === 'DELETE') {
            setExpenses((current) => current.filter((item) => item.id !== payload.old.id));
          }
        },
      )
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setLoadError('Live expense updates are temporarily unavailable. Refresh to retry.');
        }
      });

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [supabase, currentUserId]);

  function togglePanel() {
    setOpen((value) => !value);
    setUnread(0);
    setLatestAlert(null);
  }

  return (
    <div className="expense-notifications">
      <button
        type="button"
        className="notification-bell"
        onClick={togglePanel}
        aria-label={unread ? `Expense notifications, ${unread} unread` : 'Expense notifications'}
        aria-expanded={open}
        title="Expense notifications"
      >
        <Bell size={19} />
        {unread > 0 && <span className="notification-count">{unread > 99 ? '99+' : unread}</span>}
      </button>

      {latestAlert && !open && (
        <div className="expense-live-toast" role="status">
          <span className="toast-icon"><ReceiptText size={17} /></span>
          <span><strong>New expense submitted</strong><small>{latestAlert.party} · {formatAmount(latestAlert.amount)}</small></span>
          <button type="button" onClick={() => setLatestAlert(null)} aria-label="Dismiss notification"><X size={15} /></button>
        </div>
      )}

      {open && (
        <section className="expense-notification-panel" aria-label="Expense approval notifications">
          <div className="expense-notification-heading">
            <div><strong>Expense approvals</strong><small>{expenses.length} pending submissions</small></div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close notifications"><X size={17} /></button>
          </div>
          {loadError && <p className="expense-notification-error">{loadError}</p>}
          <div className="expense-notification-list">
            {expenses.length === 0 ? (
              <div className="expense-notification-empty"><ReceiptText size={22} /><span>No pending expense submissions.</span></div>
            ) : expenses.map((expense) => (
              <article className="expense-notification-item" key={expense.id}>
                <div className="expense-notification-item-top">
                  <strong>{expense.party}</strong>
                  <b>{formatAmount(expense.amount)}</b>
                </div>
                <p>{expense.purpose}</p>
                <div className="expense-notification-meta">
                  <span>{expense.category}</span>
                  <time dateTime={expense.created_at}>{formatSubmittedAt(expense.created_at)}</time>
                </div>
              </article>
            ))}
          </div>
          <p className="expense-notification-foot">Live updates are active while this Admin page is open.</p>
        </section>
      )}
    </div>
  );
}
