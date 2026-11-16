import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createClient } from '@supabase/supabase-js';
import * as XLSX from 'xlsx';
import { ArrowDownToLine, CalendarDays, Check, Clock3, LogOut, UsersRound, X } from 'lucide-react';
import './style.css';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const supabase = url && key ? createClient(url, key) : null;

function time(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(value));
}

function timeOnly(value) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(value);
}

function indiaDateTimeLocal(value) {
  if (!value) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(value)).reduce((result, part) => {
    if (part.type !== 'literal') result[part.type] = part.value;
    return result;
  }, {});
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

function indiaLocalToIso(value) {
  if (!value) return null;
  return new Date(`${value}:00+05:30`).toISOString();
}

function lunchMilliseconds(row, currentTime = new Date()) {
  if (!row?.lunch_start) return 0;
  const start = new Date(row.lunch_start).getTime();
  const end = row.lunch_end ? new Date(row.lunch_end).getTime() : (row.clock_out ? new Date(row.clock_out).getTime() : currentTime.getTime());
  return Math.max(0, end - start);
}

function workedMilliseconds(row, currentTime = new Date()) {
  if (!row) return 0;
  const start = new Date(row.clock_in).getTime();
  const end = row.clock_out ? new Date(row.clock_out).getTime() : currentTime.getTime();
  const lunch = row.lunch_start ? Math.max(0, Math.min(end, new Date(row.lunch_end || end).getTime()) - Math.max(start, new Date(row.lunch_start).getTime())) : 0;
  return Math.max(0, end - start - lunch);
}

function durationLabel(milliseconds) {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = String(Math.floor(totalSeconds / 3600)).padStart(2, '0');
  const minutes = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, '0');
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return `${hours}:${minutes}:${seconds}`;
}

function escapeCsv(value) {
  const text = String(value ?? '');
  return `"${text.replaceAll('"', '""')}"`;
}

function excelDateTime(value) {
  if (!value) return null;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(value)).reduce((result, part) => {
    if (part.type !== 'literal') result[part.type] = Number(part.value);
    return result;
  }, {});
  const utcMillis = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return utcMillis / 86400000 + 25569;
}

function App() {
  const [session, setSession] = useState(null);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [rows, setRows] = useState([]);
  const [leaveRows, setLeaveRows] = useState([]);
  const [leaveType, setLeaveType] = useState('annual');
  const [leaveStart, setLeaveStart] = useState('');
  const [leaveEnd, setLeaveEnd] = useState('');
  const [leaveReason, setLeaveReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [now, setNow] = useState(new Date());
  const [correctionTarget, setCorrectionTarget] = useState(null);
  const [correctedClockOut, setCorrectedClockOut] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');
  const [correctionRows, setCorrectionRows] = useState([]);
  const isAdmin = session?.user?.app_metadata?.role === 'admin';

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, value) => setSession(value));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  async function loadRows() {
    if (!supabase || !session) return;
    const query = supabase.from('attendance').select('*').order('clock_in', { ascending: false }).limit(300);
    const { data, error: loadError } = await query;
    if (loadError) setError(loadError.message);
    else setRows(data ?? []);
  }

  async function loadLeaveRows() {
    if (!supabase || !session) return;
    const { data, error: loadError } = await supabase.from('leave_requests').select('*').order('created_at', { ascending: false }).limit(300);
    if (loadError) setError(loadError.message);
    else setLeaveRows(data ?? []);
  }

  async function loadCorrectionRows() {
    if (!supabase || !session || !isAdmin) return;
    const { data, error: loadError } = await supabase
      .from('attendance_corrections')
      .select('*')
      .order('corrected_at', { ascending: false })
      .limit(300);
    if (loadError) setError(loadError.message);
    else setCorrectionRows(data ?? []);
  }

  useEffect(() => {
    loadRows();
    loadLeaveRows();
    if (isAdmin) loadCorrectionRows();
    else setCorrectionRows([]);
  }, [session, isAdmin]);

  async function signOut() {
    setError('');
    setNotice('');
    setBusy(true);
    const { error: signOutError } = await supabase.auth.signOut();
    setBusy(false);

    // The app may retain a stale React session after Supabase has already
    // lost its persisted session. Treat that case as already signed out.
    if (signOutError && !/auth session missing/i.test(signOutError.message || '')) {
      setError(`Could not sign out: ${signOutError.message}`);
      return;
    }

    setSession(null);
    setRows([]);
    setLeaveRows([]);
    setPassword('');
    setNotice(signOutError ? 'Your session had already expired. You are now signed out.' : 'You have signed out successfully.');
  }

  async function signIn(event) {
    event.preventDefault(); setError(''); setBusy(true);
    const { error: signInError } = await supabase.auth.signInWithPassword({ email: name.trim(), password });
    setBusy(false);
    if (signInError) setError(signInError.message);
  }

  async function clockIn() {
    setError(''); setBusy(true);
    const staffName = session.user.user_metadata?.full_name?.trim() || session.user.app_metadata?.full_name?.trim() || (session.user.email?.toLowerCase() === 'amazejobsinfo@gmail.com' ? 'Dr. Bharathi' : session.user.email);
    const { error: actionError } = await supabase.from('attendance').insert({ user_id: session.user.id, staff_name: staffName });
    setBusy(false);
    if (actionError) setError(actionError.message);
    else { setNotice('You are clocked in.'); await loadRows(); }
  }

  async function clockOut() {
    const active = rows.find((row) => row.user_id === session.user.id && !row.clock_out);
    if (!active) return;
    if (active.lunch_start && !active.lunch_end) { setNotice('End your lunch break before clocking out.'); return; }
    setError(''); setBusy(true);
    const { error: actionError } = await supabase.from('attendance').update({ clock_out: new Date().toISOString() }).eq('id', active.id);
    setBusy(false);
    if (actionError) setError(actionError.message);
    else { setNotice('You are clocked out.'); await loadRows(); }
  }

  function openClockOutCorrection(row) {
    setError('');
    setNotice('');
    setCorrectionTarget(row);
    setCorrectedClockOut(indiaDateTimeLocal(row.clock_out));
    setCorrectionReason('');
  }

  async function submitClockOutCorrection(event) {
    event.preventDefault();
    if (!correctionTarget || !correctedClockOut || !correctionReason.trim()) return;
    setError('');
    setNotice('');
    setBusy(true);
    const { error: correctionError } = await supabase.rpc('admin_correct_attendance_clock_out', {
      p_attendance_id: correctionTarget.id,
      p_corrected_clock_out: indiaLocalToIso(correctedClockOut),
      p_correction_reason: correctionReason.trim(),
    });
    setBusy(false);
    if (correctionError) {
      setError(correctionError.message);
      return;
    }
    setCorrectionTarget(null);
    setCorrectedClockOut('');
    setCorrectionReason('');
    setNotice('Clock-out corrected. The original time and correction details are saved in the audit history.');
    await Promise.all([loadRows(), loadCorrectionRows()]);
  }

  async function startLunch() {
    const active = rows.find((row) => row.user_id === session.user.id && !row.clock_out);
    if (!active || active.lunch_start) return;
    setError(''); setNotice(''); setBusy(true);
    const { error: actionError } = await supabase.from('attendance').update({ lunch_start: new Date().toISOString() }).eq('id', active.id).is('lunch_start', null);
    setBusy(false);
    if (actionError) setError(actionError.message);
    else { setNotice('Lunch break started.'); await loadRows(); }
  }

  async function endLunch() {
    const active = rows.find((row) => row.user_id === session.user.id && !row.clock_out);
    if (!active?.lunch_start || active.lunch_end) return;
    setError(''); setNotice(''); setBusy(true);
    const { error: actionError } = await supabase.from('attendance').update({ lunch_end: new Date().toISOString() }).eq('id', active.id).is('lunch_end', null);
    setBusy(false);
    if (actionError) setError(actionError.message);
    else { setNotice('Lunch break ended.'); await loadRows(); }
  }

  async function submitLeave(event) {
    event.preventDefault();
    setError(''); setNotice(''); setBusy(true);
    const staffName = session.user.user_metadata?.full_name?.trim() || session.user.app_metadata?.full_name?.trim() || (session.user.email?.toLowerCase() === 'amazejobsinfo@gmail.com' ? 'Dr. Bharathi' : session.user.email);
    const { error: actionError } = await supabase.from('leave_requests').insert({
      user_id: session.user.id,
      staff_name: staffName,
      leave_type: leaveType,
      start_date: leaveStart,
      end_date: leaveEnd,
      reason: leaveReason.trim() || null,
    });
    setBusy(false);
    if (actionError) setError(actionError.message);
    else {
      setNotice('Leave request sent to your manager.');
      setLeaveStart(''); setLeaveEnd(''); setLeaveReason('');
      await loadLeaveRows();
    }
  }

  async function reviewLeave(request, status) {
    setError(''); setNotice(''); setBusy(true);
    const { error: actionError } = await supabase.from('leave_requests').update({
      status, reviewed_at: new Date().toISOString(), reviewed_by: session.user.id,
    }).eq('id', request.id).eq('status', 'pending');
    setBusy(false);
    if (actionError) setError(actionError.message);
    else { setNotice(`Leave request ${status}.`); await loadLeaveRows(); }
  }

  const ownActive = rows.some((row) => row.user_id === session?.user?.id && !row.clock_out);
  const ownActiveRow = rows.find((row) => row.user_id === session?.user?.id && !row.clock_out);
  const todaysCount = useMemo(() => rows.filter((row) => new Date(row.clock_in).toDateString() === now.toDateString()).length, [rows, now]);

  function exportCsv() {
    const csv = [
      ['Staff name', 'Clock in', 'Lunch out', 'Lunch in', 'Clock out', 'Total attendance hours', 'Lunch duration hours', 'Net working hours'],
      ...rows.map((row) => {
        const end = row.clock_out ? new Date(row.clock_out) : now;
        const totalMs = Math.max(0, end.getTime() - new Date(row.clock_in).getTime());
        return [
          row.staff_name,
          time(row.clock_in),
          time(row.lunch_start),
          time(row.lunch_end),
          time(row.clock_out),
          durationLabel(totalMs),
          durationLabel(lunchMilliseconds(row, end)),
          durationLabel(workedMilliseconds(row, end)),
        ];
      }),
    ].map((line) => line.map(escapeCsv).join(',')).join('\r\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
    link.download = `attendance-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  function exportXlsx() {
    const headers = ['Staff name', 'Clock in', 'Lunch out', 'Lunch in', 'Clock out', 'Total attendance hours', 'Lunch duration hours', 'Net working hours'];
    const data = [
      headers,
      ...rows.map((row) => {
        const end = row.clock_out ? new Date(row.clock_out) : now;
        const totalMs = Math.max(0, end.getTime() - new Date(row.clock_in).getTime());
        return [
          row.staff_name || '',
          excelDateTime(row.clock_in),
          excelDateTime(row.lunch_start),
          excelDateTime(row.lunch_end),
          excelDateTime(row.clock_out),
          totalMs / 86400000,
          lunchMilliseconds(row, end) / 86400000,
          workedMilliseconds(row, end) / 86400000,
        ];
      }),
    ];
    const worksheet = XLSX.utils.aoa_to_sheet(data);
    for (let r = 1; r < data.length; r += 1) {
      for (const c of [1, 2, 3, 4]) {
        const cell = worksheet[XLSX.utils.encode_cell({ r, c })];
        if (cell && typeof cell.v === 'number') cell.z = 'dd mmm yyyy, hh:mm:ss';
      }
      for (const c of [5, 6, 7]) {
        const cell = worksheet[XLSX.utils.encode_cell({ r, c })];
        if (cell && typeof cell.v === 'number') cell.z = '[h]:mm:ss';
      }
    }
    worksheet['!cols'] = [
      { wch: 22 }, { wch: 24 }, { wch: 24 }, { wch: 24 },
      { wch: 24 }, { wch: 24 }, { wch: 22 }, { wch: 22 },
    ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Attendance');
    XLSX.writeFile(workbook, `attendance-${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  if (!supabase) return <main className="setup"><div className="brand-mark"><Clock3 /></div><h1>One place to clock in.</h1><p>Add your Supabase project URL and publishable key to <code>.env</code>, then start the app. Setup steps are in the README.</p></main>;

  if (!session) return <main className="login-wrap"><section className="login-card">
    <div className="brand-mark"><Clock3 /></div><p className="eyebrow">TEAM ATTENDANCE</p><h1>Welcome back</h1><p className="subhead">Sign in to record your shift.</p>
    <form onSubmit={signIn}>
      <label>Email<input type="email" autoComplete="username" required value={name} onChange={(event) => setName(event.target.value)} placeholder="you@company.com" /></label>
      <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Your password" /></label>
      {error && <p className="message error">{error}</p>}
      <button className="primary full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form><p className="login-foot">Ask your administrator for an account.</p>
  </section><p className="copyright">Simple attendance for your team</p></main>;

  return <main className="app-shell">
    <header className="topbar"><a className="wordmark" href="#"><span className="brand-mark small"><Clock3 /></span> <span>Attendance</span></a><div className="user-menu"><span className="avatar">{(session.user.user_metadata?.full_name || session.user.email || 'S')[0].toUpperCase()}</span><span className="user-email">{session.user.user_metadata?.full_name || session.user.email}</span><button type="button" className="icon-button" onClick={signOut} disabled={busy} aria-label="Sign out" title="Sign out">{busy ? <span aria-hidden="true">…</span> : <LogOut size={18} />}</button></div></header>
    <section className="content">
      <div className="page-heading"><div><p className="eyebrow">{new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(now)}</p><h1>{isAdmin ? 'Team attendance' : 'Your attendance'}</h1><p className="subhead">Keep your workday on record.</p></div>{isAdmin && <div className="export-actions"><button className="secondary export-button" onClick={exportXlsx}><ArrowDownToLine size={17} /> Export Excel (.xlsx)</button></div>}</div>
      {error && <p className="message error">{error}</p>}{notice && <p className="message success">{notice}</p>}
      <section className="hero-card"><div><span className="status-pill"><span className="status-dot" />{ownActiveRow?.lunch_start && !ownActiveRow.lunch_end ? 'On lunch break' : ownActive ? 'Currently clocked in' : 'Not clocked in'}</span><p className="live-time">{timeOnly(now)}</p><p className="subhead">{ownActive ? `Net work time today: ${durationLabel(workedMilliseconds(ownActiveRow, now))}` : 'Ready to start your shift?'}</p></div><div className="clock-actions">{ownActive ? <>{ownActiveRow?.lunch_start && !ownActiveRow.lunch_end ? <button className="secondary clock-button" disabled={busy} onClick={endLunch}>End lunch</button> : <>{!ownActiveRow?.lunch_start && <button className="secondary clock-button" disabled={busy} onClick={startLunch}>Start lunch</button>}<button className="primary clock-button" disabled={busy} onClick={clockOut}>Clock out <LogOut size={18} /></button></>}</> : <button className="primary clock-button" disabled={busy} onClick={clockIn}>Clock in <Clock3 size={18} /></button>}</div></section>
      <div className="stats"><article className="stat-card"><span className="stat-icon"><UsersRound size={18} /></span><div><p className="stat-value">{todaysCount}</p><p className="stat-label">{isAdmin ? 'Team clock-ins today' : 'Clock-ins today'}</p></div></article><article className="stat-card"><span className="stat-icon"><Clock3 size={18} /></span><div><p className="stat-value">{rows.filter((row) => row.user_id === session.user.id).length}</p><p className="stat-label">Your recorded shifts</p></div></article></div>
      <section className="leave-card">
        <div className="table-heading leave-heading"><div><h2><CalendarDays size={17} /> Leave requests</h2><p>{isAdmin ? 'Review time-off requests from your team' : 'Request planned or emergency time off'}</p></div><span className="record-count">{leaveRows.filter((item) => item.status === 'pending').length} pending</span></div>
        <form className="leave-form" onSubmit={submitLeave}>
          <label>Leave type<select value={leaveType} onChange={(event) => setLeaveType(event.target.value)}><option value="annual">Annual leave</option><option value="sick">Sick leave</option><option value="emergency">Emergency leave</option><option value="other">Other</option></select></label>
          <label>From<input type="date" required value={leaveStart} onChange={(event) => setLeaveStart(event.target.value)} /></label>
          <label>To<input type="date" required min={leaveStart || undefined} value={leaveEnd} onChange={(event) => setLeaveEnd(event.target.value)} /></label>
          <label className="reason-field">Reason (optional)<input value={leaveReason} onChange={(event) => setLeaveReason(event.target.value)} maxLength={500} placeholder="Add a short note" /></label>
          <button className="primary leave-submit" disabled={busy || !leaveStart || !leaveEnd}><CalendarDays size={16} /> Submit request</button>
        </form>
        <div className="table-scroll"><table><thead><tr>{isAdmin && <th>STAFF MEMBER</th>}<th>TYPE</th><th>DATES</th><th>REASON</th><th>STATUS</th>{isAdmin && <th>REVIEW</th>}</tr></thead><tbody>
          {leaveRows.length === 0 ? <tr><td className="empty" colSpan={isAdmin ? 6 : 4}>No leave requests yet.</td></tr> : leaveRows.map((request) => <tr key={request.id}>
            {isAdmin && <td>{request.staff_name}</td>}<td>{({ annual: 'Annual', sick: 'Sick', emergency: 'Emergency', other: 'Other' })[request.leave_type] || request.leave_type}</td>
            <td>{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${request.start_date}T00:00:00Z`))}{request.end_date !== request.start_date && <> – {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${request.end_date}T00:00:00Z`))}</>}</td>
            <td className="leave-reason">{request.reason || '—'}</td><td><span className={`leave-status ${request.status}`}>{request.status}</span></td>
            {isAdmin && <td>{request.status === 'pending' && request.user_id !== session.user.id ? <div className="review-actions"><button className="approve" disabled={busy} onClick={() => reviewLeave(request, 'approved')} title="Approve" aria-label="Approve"><Check size={16} /></button><button className="reject" disabled={busy} onClick={() => reviewLeave(request, 'rejected')} title="Reject" aria-label="Reject"><X size={16} /></button></div> : request.status === 'pending' ? <span className="reviewed-date">Self-review unavailable</span> : request.reviewed_at ? <span className="reviewed-date">{time(request.reviewed_at)}</span> : '—'}</td>}
          </tr>)}
        </tbody></table></div>
      </section>
      <section className="table-card"><div className="table-heading"><div><h2>{isAdmin ? 'Recent team activity' : 'Recent shifts'}</h2><p>{isAdmin ? 'Latest clock-ins from your team' : 'Your latest clock-in and clock-out times'}</p></div><span className="record-count">{rows.length} records</span></div><div className="table-scroll"><table><thead><tr>{isAdmin && <th>STAFF MEMBER</th>}<th>DATE</th><th>CLOCK IN</th><th>LUNCH OUT</th><th>LUNCH IN</th><th>CLOCK OUT</th><th>TOTAL ATTENDANCE</th><th>LUNCH DURATION</th><th>NET WORKING HOURS</th><th>STATUS</th>{isAdmin && <th>ACTION</th>}</tr></thead><tbody>{rows.length === 0 ? <tr><td className="empty" colSpan={isAdmin ? 11 : 9}>No attendance records yet.</td></tr> : rows.map((row) => <tr key={row.id}>{isAdmin && <td><span className="person"><span className="avatar tiny">{(row.staff_name || '?')[0].toUpperCase()}</span>{row.staff_name}</span></td>}<td>{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(row.clock_in))}</td><td>{time(row.clock_in)}</td><td>{time(row.lunch_start)}</td><td>{time(row.lunch_end)}</td><td>{time(row.clock_out)}</td><td>{durationLabel(Math.max(0, (row.clock_out ? new Date(row.clock_out).getTime() : now.getTime()) - new Date(row.clock_in).getTime()))}</td><td>{row.lunch_start ? durationLabel(lunchMilliseconds(row, row.clock_out ? new Date(row.clock_out) : now)) : 'Not recorded'}</td><td className="hours-cell">{durationLabel(workedMilliseconds(row, now))}</td><td><span className={`row-status ${row.clock_out ? 'complete' : 'working'}`}><span />{row.clock_out ? 'Complete' : row.lunch_start && !row.lunch_end ? 'On lunch' : 'Working'}</span></td>{isAdmin && <td><button type="button" className="secondary correction-open" onClick={() => openClockOutCorrection(row)}>Correct time</button></td>}</tr>)}</tbody></table></div></section>
      {isAdmin && <section className="table-card correction-history-card"><div className="table-heading"><div><h2>Clock-out correction history</h2><p>Original values are retained; every correction is traceable.</p></div><span className="record-count">{correctionRows.length} corrections</span></div><div className="table-scroll"><table><thead><tr><th>STAFF MEMBER</th><th>ORIGINAL CLOCK OUT</th><th>CORRECTED CLOCK OUT</th><th>REASON</th><th>CORRECTED BY</th><th>CORRECTED AT</th></tr></thead><tbody>{correctionRows.length === 0 ? <tr><td className="empty" colSpan={6}>No clock-out corrections have been made.</td></tr> : correctionRows.map((item) => { const staff = rows.find((row) => row.id === item.attendance_id)?.staff_name || item.attendance_id.slice(0, 8); return <tr key={item.id}><td>{staff}</td><td>{time(item.original_clock_out)}</td><td>{time(item.corrected_clock_out)}</td><td className="correction-reason">{item.correction_reason}</td><td>{item.corrected_by === session.user.id ? `You (${session.user.email || 'Admin'})` : `Admin · ${item.corrected_by.slice(0, 8)}`}</td><td>{time(item.corrected_at)}</td></tr>; })}</tbody></table></div></section>}
      {isAdmin && correctionTarget && <div className="correction-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setCorrectionTarget(null); }}><section className="correction-dialog" role="dialog" aria-modal="true" aria-labelledby="correction-title"><div className="correction-dialog-heading"><div><p className="eyebrow">ADMIN ATTENDANCE CONTROL</p><h2 id="correction-title">Correct clock-out time</h2><p className="subhead">{correctionTarget.staff_name} · Clock-in {time(correctionTarget.clock_in)}</p></div><button type="button" className="icon-button" aria-label="Close correction form" onClick={() => setCorrectionTarget(null)} disabled={busy}><X size={19} /></button></div><form onSubmit={submitClockOutCorrection}><label>Actual clock-out time<input type="datetime-local" required value={correctedClockOut} onChange={(event) => setCorrectedClockOut(event.target.value)} /></label><label>Correction reason<textarea required rows={3} maxLength={1000} value={correctionReason} onChange={(event) => setCorrectionReason(event.target.value)} placeholder="Explain why the clock-out time needs correction." /></label><p className="correction-original">Current stored clock-out: <strong>{time(correctionTarget.clock_out)}</strong><br />The original value will remain in the correction audit history.</p><div className="correction-dialog-actions"><button type="button" className="secondary" disabled={busy} onClick={() => setCorrectionTarget(null)}>Cancel</button><button type="submit" className="primary" disabled={busy || !correctedClockOut || !correctionReason.trim()}>{busy ? 'Saving…' : 'Save audited correction'}</button></div></form></section></div>}
      <p className="privacy-note">Times are saved in your team attendance log.</p>
    </section>
  </main>;
}

createRoot(document.getElementById('root')).render(<React.StrictMode><App /></React.StrictMode>);

