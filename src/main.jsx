import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createClient } from '@supabase/supabase-js';
import * as XLSX from 'xlsx';
import { ArrowDownToLine, CalendarDays, CalendarCheck, Check, Clock3, GraduationCap, LayoutDashboard, LogOut, UsersRound, Wallet, UserPlus, X } from 'lucide-react';
import './style.css';
import AdmissionModule from './AdmissionModule.jsx';
import AccountsModule from './AccountsModule.jsx';
import NotificationCenter from './NotificationCenter.jsx';
import AppHeader from './AppHeader.jsx';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const supabase = url && key ? createClient(url, key) : null;

function attendanceReportRows(rows) {
  return (rows || []).map(item => ({ Date: item.attendance_date || '', 'Student Code': item.students?.student_code || '', Student: item.students?.full_name || '', Status: (item.attendance_status || '').replaceAll('_', ' '), 'Check In': item.check_in ? time(item.check_in) : '', 'Check Out': item.check_out ? time(item.check_out) : '', Remarks: item.remarks || '' }));
}
function attendanceReportSummary(rows, fromDate, toDate) {
  const statuses = ['present','absent','late','half_day','leave'];
  const result = { 'Report period': (fromDate || 'All historical records') + ' to ' + (toDate || 'Present'), 'Records included': rows.length, 'Unique students': new Set(rows.map(row => row.student_id).filter(Boolean)).size };
  statuses.forEach(status => { result[status.replace('_',' ') + ' records'] = rows.filter(row => row.attendance_status === status).length; });
  result['Other / unclassified'] = rows.filter(row => !statuses.includes(row.attendance_status)).length;
  return result;
}
function safeCsvCell(value) {
  const text = String(value ?? '');
  const guarded = /^\s*[=+@-]/.test(text) ? "'" + text : text;
  return '"' + guarded.replaceAll('"','""') + '"';
}
function runAttendanceReportAudit() {
  const fixture = [
    { student_id:'s1', attendance_date:'2026-11-01', attendance_status:'present', students:{student_code:'A001',full_name:'Test One'}, remarks:'On time' },
    { student_id:'s1', attendance_date:'2026-11-02', attendance_status:'absent', students:{student_code:'A001',full_name:'Test One'}, remarks:'' },
    { student_id:'s2', attendance_date:'2026-11-02', attendance_status:'half_day', students:{student_code:'A002',full_name:'Test Two'}, remarks:'=HYPERLINK("bad")' }
  ];
  const summary=attendanceReportSummary(fixture,'2026-11-01','2026-11-02');
  const detail=attendanceReportRows(fixture);
  const checks=[['record count',summary['Records included']===3],['unique students',summary['Unique students']===2],['present count',summary['present records']===1],['absent count',summary['absent records']===1],['half-day count',summary['half day records']===1],['detail row count',detail.length===3],['formula-safe CSV cell',safeCsvCell('=1+1').startsWith('"\'=')],['quote escaping',safeCsvCell('A "quoted" remark')==='"A ""quoted"" remark"']];
  return {passed:checks.filter(([,ok])=>ok).length,total:checks.length,checks};
}

function AmazeBrand({ compact = false }) {
  return <span className={`amaze-brand ${compact ? 'compact' : ''}`} aria-label="Amaze Coding Solutions">
    <img className="amaze-brand-symbol" src="/amaze-logo-4x.png" alt="Amaze logo" />
    <span className="amaze-brand-copy"><strong>Amaze</strong><span>coding solutions</span></span>
  </span>;
}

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

function indiaDate(value = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(value).reduce((result, part) => {
    if (part.type !== 'literal') result[part.type] = part.value;
    return result;
  }, {});
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function indiaTimeInput(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(value));
}

function indiaDateTimeToIso(dateValue, timeValue) {
  return dateValue && timeValue ? new Date(`${dateValue}T${timeValue}:00+05:30`).toISOString() : null;
}

function workedMilliseconds(row, currentTime = new Date()) {
  if (!row) return 0;
  const start = new Date(row.clock_in).getTime();
  const end = row.clock_out ? new Date(row.clock_out).getTime() : currentTime.getTime();
  return Math.max(0, end - start);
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
  const [showPassword, setShowPassword] = useState(false);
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
  const role = session?.user?.app_metadata?.role;
  const isAdmin = role === 'admin';
  const isStaff = role === 'staff';
  const isAccounts = role === 'accounts';
  const isStudent = role === 'student';
  // Admin landing page is the Dashboard; Admission and Attendance are separate workspaces.
  const [activeView, setActiveView] = useState('dashboard');
  const [accountsInitialTab, setAccountsInitialTab] = useState('overview');
  const [staffForm, setStaffForm] = useState({ full_name: '', email: '', temporary_password: '' });
  const [staffUsers, setStaffUsers] = useState([]);
  const [studentRows, setStudentRows] = useState([]);
  const [studentAttendanceRows, setStudentAttendanceRows] = useState([]);
  const [studentAttendanceForm, setStudentAttendanceForm] = useState(() => ({
    student_id: '', attendance_date: indiaDate(), attendance_status: 'present',
    check_in: '', check_out: '', remarks: '',
  }));
  const [editingStudentAttendanceId, setEditingStudentAttendanceId] = useState('');
  // Blank From date means all historical records; To date defaults to today (IST).
  const [attendanceFromDate, setAttendanceFromDate] = useState('');
  const [attendanceToDate, setAttendanceToDate] = useState(() => indiaDate());
  const [attendanceStudentFilter, setAttendanceStudentFilter] = useState('');
  const [attendanceStatusFilter, setAttendanceStatusFilter] = useState('');
  const [studentForm, setStudentForm] = useState({ student_code: '', full_name: '', phone: '', email: '' });
  const [showPasswordPanel, setShowPasswordPanel] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [resetTarget, setResetTarget] = useState(null);
  const [adminResetPassword, setAdminResetPassword] = useState('');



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
    if (loadError) { setError(loadError.message); return; }
    const attendanceRows = data ?? [];
    if (isAdmin) {
      // Student accounts must never appear in Admin/Team attendance.
      // Resolve by the students.auth_user_id relationship, not by name.
      const { data: studentAccounts, error: studentLookupError } = await supabase
        .from('students').select('auth_user_id').not('auth_user_id', 'is', null);
      if (studentLookupError) {
        setError('Could not verify student accounts. Team attendance is hidden until this check succeeds.');
        setRows([]);
        return;
      }
      const studentUserIds = new Set((studentAccounts ?? []).map((student) => student.auth_user_id).filter(Boolean));
      setRows(attendanceRows.filter((row) => !studentUserIds.has(row.user_id)));
    } else {
      setRows(attendanceRows);
    }
  }


  async function loadStaffUsers() {
    if (!supabase || !session || !isAdmin) return;
    const { data, error: loadError } = await supabase.functions.invoke('admin-list-staff');
    if (loadError) {
      let message = loadError.message || 'Could not load Staff accounts.';
      try {
        const payload = loadError.context && typeof loadError.context.clone === 'function' ? await loadError.context.clone().json() : null;
        if (payload?.error) message = payload.error;
      } catch {}
      setError(message);
    } else {
      setStaffUsers(data?.staff ?? []);
    }
  }

  async function loadStudents() {
    if (!supabase || !session || !isAdmin) return;
    const { data, error: loadError } = await supabase.from('students')
      .select('id,auth_user_id,student_code,full_name,phone,email,created_at')
      .order('full_name').limit(1000);
    if (loadError) setError(loadError.message);
    else setStudentRows(data ?? []);
  }


  function getFilteredStudentAttendance() {
    return studentAttendanceRows.filter(item => (!attendanceStudentFilter || item.student_id === attendanceStudentFilter) && (!attendanceStatusFilter || item.attendance_status === attendanceStatusFilter));
  }
  function auditStudentAttendanceReport() {
    const audit=runAttendanceReportAudit();
    const failed=audit.checks.filter(([,ok])=>!ok);
    if(failed.length){setError('Excel report audit failed: '+failed.map(([name])=>name).join(', ')+'.');return false;}
    setError('');setNotice('Excel report audit passed: '+audit.passed+'/'+audit.total+' synthetic-data checks. No live records were changed.');return true;
  }
  function exportStudentAttendanceXlsx() {
    if(!auditStudentAttendanceReport())return;
    const rows=getFilteredStudentAttendance(), detail=attendanceReportRows(rows), summary=attendanceReportSummary(rows,attendanceFromDate,attendanceToDate);
    const workbook=XLSX.utils.book_new();
    const summarySheet=XLSX.utils.aoa_to_sheet([['AMAZE CODING SOLUTIONS','STUDENT ATTENDANCE REPORT'],['Generated at',time(new Date())],...Object.entries(summary),[],['Applied student filter',attendanceStudentFilter?(studentRows.find(student=>student.id===attendanceStudentFilter)?.full_name||attendanceStudentFilter):'All students'],['Applied status filter',attendanceStatusFilter||'All statuses'],['Source','Existing Supabase student_attendance records; read-only export'],['Note','Includes all records loaded for the selected date range; records are fetched in pages.']]);
    summarySheet['!cols']=[{wch:30},{wch:58}];XLSX.utils.book_append_sheet(workbook,summarySheet,'Summary');
    const detailSheet=XLSX.utils.json_to_sheet(detail);detailSheet['!cols']=[{wch:14},{wch:18},{wch:28},{wch:18},{wch:24},{wch:24},{wch:42}];XLSX.utils.book_append_sheet(workbook,detailSheet,'Attendance Records');
    const registerSheet=XLSX.utils.json_to_sheet(studentRows.map(student=>({'Student Code':student.student_code||'','Student Name':student.full_name||'',Phone:student.phone||'',Email:student.email||'','Attendance Records in Report':rows.filter(item=>item.student_id===student.id).length})));registerSheet['!cols']=[{wch:18},{wch:28},{wch:18},{wch:32},{wch:28}];XLSX.utils.book_append_sheet(workbook,registerSheet,'Student Register');
    XLSX.writeFile(workbook,'amaze-student-attendance-'+attendanceFromDate+'-to-'+attendanceToDate+'.xlsx');setError('');setNotice('Excel report exported: '+rows.length+' attendance records.');
  }
  function exportStudentAttendanceCsv() {
    if(!auditStudentAttendanceReport())return;
    const rows=getFilteredStudentAttendance(), detail=attendanceReportRows(rows), headers=['Date','Student Code','Student','Status','Check In','Check Out','Remarks'];
    const csv=[headers,...detail.map(row=>headers.map(header=>row[header]??''))].map(line=>line.map(safeCsvCell).join(',')).join('\\r\\n');
    const blob=new Blob(['\\uFEFF',csv],{type:'text/csv;charset=utf-8'}), url=URL.createObjectURL(blob), link=document.createElement('a');link.href=url;link.download='amaze-student-attendance-'+attendanceFromDate+'-to-'+attendanceToDate+'.csv';link.click();URL.revokeObjectURL(url);setError('');setNotice('CSV report exported: '+rows.length+' attendance records.');
  }
  function editStudentAttendance(row) {
    setStudentAttendanceForm({
      student_id: row.student_id,
      attendance_date: row.attendance_date,
      attendance_status: row.attendance_status || 'present',
      check_in: indiaTimeInput(row.check_in),
      check_out: indiaTimeInput(row.check_out),
      remarks: row.remarks || '',
    });
    setEditingStudentAttendanceId(row.id);
    setError('');
    setNotice('Editing the selected student attendance record.');
  }

  function cancelStudentAttendanceEdit() {
    setEditingStudentAttendanceId('');
    setStudentAttendanceForm({
      student_id: '', attendance_date: indiaDate(), attendance_status: 'present',
      check_in: '', check_out: '', remarks: '',
    });
    setError('');
    setNotice('');
  }

  async function loadStudentAttendance(fromDate = attendanceFromDate, toDate = attendanceToDate) {
    if (!supabase || !session || !isAdmin) return;
    if (fromDate && toDate && fromDate > toDate) {
      setError('From date cannot be later than To date.');
      return;
    }
    setError('');
    setBusy(true);
    let attendanceQuery = supabase.from('student_attendance')
      .select('id,student_id,attendance_date,check_in,check_out,attendance_status,remarks,students(full_name,student_code)');
    if (fromDate) attendanceQuery = attendanceQuery.gte('attendance_date', fromDate);
    if (toDate) attendanceQuery = attendanceQuery.lte('attendance_date', toDate);

    // Fetch in stable 1,000-row pages so "all historical" is not silently capped.
    const pageSize = 1000;
    const allAttendanceRows = [];
    let loadError = null;
    for (let offset = 0; ; offset += pageSize) {
      const { data, error: pageError } = await attendanceQuery
        .order('attendance_date', { ascending: false })
        .order('id', { ascending: true })
        .range(offset, offset + pageSize - 1);
      if (pageError) { loadError = pageError; break; }
      allAttendanceRows.push(...(data ?? []));
      if (!data || data.length < pageSize) break;
    }
    setBusy(false);
    if (loadError) setError(loadError.message);
    else {
      setStudentAttendanceRows(allAttendanceRows);
      setNotice(`Attendance records loaded: ${allAttendanceRows.length} records from ${fromDate || 'all history'} to ${toDate || 'present'}.`);
    }
  }

  async function saveStudentAttendance(event) {
    event.preventDefault();
    if (!isAdmin || !session?.user?.id) {
      setError('Only Admin can mark or update student attendance.');
      return;
    }
    const form = studentAttendanceForm;
    if (!form.student_id || !form.attendance_date) {
      setError('Select a student and attendance date.');
      return;
    }
    if (form.check_out && !form.check_in) {
      setError('Enter check-in time before entering check-out time.');
      return;
    }
    const checkIn = indiaDateTimeToIso(form.attendance_date, form.check_in);
    const checkOut = indiaDateTimeToIso(form.attendance_date, form.check_out);
    if (checkIn && checkOut && new Date(checkOut) < new Date(checkIn)) {
      setError('Check-out time cannot be earlier than check-in time.');
      return;
    }

    setError('');
    setNotice('');
    setBusy(true);
    const { data: existing, error: lookupError } = await supabase.from('student_attendance')
      .select('id').eq('student_id', form.student_id).eq('attendance_date', form.attendance_date).maybeSingle();
    if (lookupError) {
      setBusy(false);
      setError('Could not check for an existing attendance record: ' + lookupError.message);
      return;
    }
    if (existing && existing.id !== editingStudentAttendanceId) {
      setBusy(false);
      setError('A record already exists for this student and date. Use Edit in the attendance table to update it.');
      return;
    }
    if (editingStudentAttendanceId && (!existing || existing.id !== editingStudentAttendanceId)) {
      setBusy(false);
      setError('The record being edited could not be verified. Refresh the attendance list and try again.');
      return;
    }

    const payload = {
      student_id: form.student_id,
      attendance_date: form.attendance_date,
      attendance_status: form.attendance_status,
      check_in: checkIn,
      check_out: checkOut,
      remarks: form.remarks.trim() || null,
      marked_by: session.user.id,
      updated_at: new Date().toISOString(),
    };
    const saveQuery = editingStudentAttendanceId
      ? supabase.from('student_attendance').update(payload).eq('id', editingStudentAttendanceId)
      : supabase.from('student_attendance').insert(payload);
    const { data: saved, error: saveError } = await saveQuery.select('id').maybeSingle();
    setBusy(false);
    if (saveError) {
      setError('Could not save student attendance: ' + saveError.message);
      return;
    }
    if (!saved?.id) {
      setError('The database did not confirm the attendance save. Refresh and verify before retrying.');
      return;
    }

    const savedDate = form.attendance_date;
    const savedStudent = form.student_id;
    setEditingStudentAttendanceId('');
    setStudentAttendanceForm({ ...form, check_in: form.check_in, check_out: form.check_out });
    setAttendanceFromDate(savedDate);
    setAttendanceToDate(savedDate);
    setAttendanceStudentFilter(savedStudent);
    await loadStudentAttendance(savedDate, savedDate);
    setNotice('Student attendance saved successfully. The student portal will show this record.');
  }

  useEffect(() => {
    if (isAdmin && activeView === 'staff') loadStaffUsers();
  }, [session, isAdmin, activeView]);

  useEffect(() => {
    if (isAdmin && (activeView === 'student-management' || activeView === 'student-attendance')) loadStudents();
    if (isAdmin && activeView === 'student-attendance') loadStudentAttendance();
  }, [session, isAdmin, activeView]);

  async function loadLeaveRows() {
    if (!supabase || !session) return;
    const { data, error: loadError } = await supabase.from('leave_requests').select('*').order('created_at', { ascending: false }).limit(300);
    if (loadError) setError(loadError.message);
    else setLeaveRows(data ?? []);
  }

  useEffect(() => { if (isAdmin || isStaff || isAccounts) { loadRows(); loadLeaveRows(); } }, [session, isAdmin, isStaff, isAccounts]);
  useEffect(() => { if (isAdmin) loadStaffUsers(); }, [session, isAdmin]);
  useEffect(() => { if (isAccounts && activeView === 'dashboard') setActiveView('accounts'); }, [isAccounts, activeView]);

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

  async function changeOwnPassword(event) {
    event.preventDefault();
    setError(''); setNotice('');
    if (newPassword.length < 12) { setError('New password must be at least 12 characters.'); return; }
    if (newPassword !== confirmNewPassword) { setError('The new passwords do not match.'); return; }
    setBusy(true);
    const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
    setBusy(false);
    if (updateError) { setError(updateError.message); return; }
    setNewPassword(''); setConfirmNewPassword('');
    setShowPasswordPanel(false);
    setNotice('Password changed successfully.');
  }

  async function resetPassword() {
    setError(''); setNotice('');
    const email = name.trim().toLowerCase();
    if (!email) {
      setError('Enter your email address first, then select Forgot password.');
      return;
    }
    setBusy(true);
    const redirectTo = window.location.origin;
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
    setBusy(false);
    if (resetError) setError(resetError.message);
    else setNotice('If this email belongs to an account, a password reset link has been sent.');
  }

  async function clockIn() {
    if (!session?.user?.id || busy) return;
    setError(''); setNotice(''); setBusy(true);
    // Recheck the database before inserting so a stale screen cannot create a second open shift.
    const { data: openShift, error: checkError } = await supabase.from('attendance')
      .select('id').eq('user_id', session.user.id).is('clock_out', null).limit(1).maybeSingle();
    if (checkError) {
      setBusy(false);
      setError('Could not verify your current attendance. Please refresh and try again.');
      return;
    }
    if (openShift) {
      setBusy(false);
      setNotice('You already have an active shift. Clock out before starting another.');
      await loadRows();
      return;
    }
    const staffName = session.user.user_metadata?.full_name?.trim() || session.user.app_metadata?.full_name?.trim() || (session.user.email?.toLowerCase() === 'amazejobsinfo@gmail.com' ? 'Dr. Bharathi' : session.user.email);
    const { error: actionError } = await supabase.from('attendance').insert({ user_id: session.user.id, staff_name: staffName });
    setBusy(false);
    if (actionError) setError(actionError.message);
    else { setNotice('You are clocked in.'); await loadRows(); }
  }

  async function clockOut() {
    const active = rows.find((row) => row.user_id === session.user.id && !row.clock_out);
    if (!active) return;
    setError(''); setBusy(true);
    const { error: actionError } = await supabase.from('attendance').update({ clock_out: new Date().toISOString() }).eq('id', active.id).eq('user_id', session.user.id);
    setBusy(false);
    if (actionError) setError(actionError.message);
    else { setNotice('You are clocked out.'); await loadRows(); }
  }

  async function submitLeave(event) {
    event.preventDefault();
    const reason = leaveReason.trim();
    if (!reason) { setError('Please enter a reason for your leave request.'); return; }
    setError(''); setNotice(''); setBusy(true);
    const staffName = session.user.user_metadata?.full_name?.trim() || session.user.app_metadata?.full_name?.trim() || (session.user.email?.toLowerCase() === 'amazejobsinfo@gmail.com' ? 'Dr. Bharathi' : session.user.email);
    const { error: actionError } = await supabase.from('leave_requests').insert({
      user_id: session.user.id,
      staff_name: staffName,
      leave_type: leaveType,
      start_date: leaveStart,
      end_date: leaveEnd,
      reason,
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

  function navigateTo(view) {
    setError('');
    setNotice('');
    setActiveView(view);
  }

  function navigateSharedHeader(destination) {
    if (typeof destination !== 'string') return;
    if (destination.startsWith('/')) { handleNotificationNavigate(destination); return; }
    if (destination === 'accounts-tab:overview' || destination.startsWith('accounts-tab:')) {
      setAccountsInitialTab(destination.split(':')[1] || 'overview');
      navigateTo('accounts');
      return;
    }
    if (isAdmin && ['dashboard','admin','accounts','attendance','staff','student-management','student-attendance','admission'].includes(destination)) navigateTo(destination);
    else if (isStaff && ['dashboard','attendance','admission'].includes(destination)) navigateTo(destination);
    else if (isAccounts && destination === 'attendance') navigateTo('attendance');
    else if (isAccounts && destination === 'accounts') navigateTo('accounts');
    else if (isAccounts && destination.startsWith('accounts')) handleNotificationNavigate('/accounts?tab=collections');
  }

  function handleNotificationNavigate(actionUrl) {
    if (typeof actionUrl !== 'string') return;
    const [path, query = ''] = actionUrl.split('?');
    const params = new URLSearchParams(query);
    if (path === '/accounts') {
      const tab = params.get('tab');
      setAccountsInitialTab(['overview', 'collections', 'outstanding', 'expenses', 'profit-loss', 'reconciliation', 'reports'].includes(tab) ? tab : 'overview');
      if (isAdmin) navigateTo('accounts');
      return;
    }
    if (path === '/admin' && isAdmin) {
      const view = params.get('view');
      // Notification links may target a specific Admin workspace. Keep the
      // destination allowlisted so arbitrary URLs cannot change application state.
      if (view === 'attendance') navigateTo('attendance');
      else navigateTo('admin');
      return;
    }
    if (path === '/attendance') {
      navigateTo('dashboard');
    }
  }

  async function createStaff(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    const { data, error: createError } = await supabase.functions.invoke('admin-create-staff', {
      body: {
        full_name: staffForm.full_name.trim(),
        email: staffForm.email.trim().toLowerCase(),
        temporary_password: staffForm.temporary_password,
      },
    });
    setBusy(false);
    if (createError) {
      let message = 'Could not create staff account. Please try again.';
      try {
        const response = createError.context;
        const payload = response && typeof response.clone === 'function' ? await response.clone().json() : null;
        if (createError.status === 409 || /already|registered|exists/i.test(payload?.error || '')) {
          message = 'This email is already registered. Use another email or check the existing account.';
        } else if (payload?.error) {
          message = payload.error;
        } else if (createError.message && !/non-2xx status code/i.test(createError.message)) {
          message = createError.message;
        }
      } catch {
        if (createError.status === 409) message = 'This email is already registered. Use another email or check the existing account.';
      }
      setError(message);
      return;
    }
    if (data?.error) {
      setError(data.error);
      return;
    }
    setNotice(`Staff account created for ${data.email}. Share the temporary password securely.`);
    await loadStaffUsers();
    setStaffForm({ full_name: '', email: '', temporary_password: '' });
  }


  async function adminResetPasswordForUser(event) {
    event.preventDefault();
    if (!isAdmin || !resetTarget) return;
    setError(''); setNotice('');
    if (adminResetPassword.length < 12) { setError('Temporary password must be at least 12 characters.'); return; }
    setBusy(true);
    const { data, error: resetError } = await supabase.functions.invoke('admin-reset-user-password', {
      body: { user_id: resetTarget.id, new_password: adminResetPassword },
    });
    setBusy(false);
    if (resetError || data?.error) {
      setError(data?.error || resetError?.message || 'Could not reset this password.');
      return;
    }
    setNotice(`Password reset for ${resetTarget.full_name || resetTarget.email}. Share the temporary password securely.`);
    setResetTarget(null);
    setAdminResetPassword('');
  }

  async function createStudent(event) {
    event.preventDefault();
    if (!isAdmin) return;
    setError(''); setNotice(''); setBusy(true);
    const payload = {
      student_code: studentForm.student_code.trim(),
      full_name: studentForm.full_name.trim(),
      phone: studentForm.phone.trim() || null,
      email: studentForm.email.trim() || null,
    };
    const { error: insertError } = await supabase.from('students').insert(payload);
    setBusy(false);
    if (insertError) {
      setError(insertError.code === '23505' ? 'That student code is already registered.' : insertError.message);
      return;
    }
    setNotice('Student record saved.');
    setStudentForm({ student_code: '', full_name: '', phone: '', email: '' });
    await loadStudents();
  }

  const ownActiveRow = rows.find((row) => row.user_id === session?.user?.id && !row.clock_out) ?? null;
  const ownActive = Boolean(ownActiveRow);
  const todaysCount = useMemo(() => rows.filter((row) => indiaDate(new Date(row.clock_in)) === indiaDate(now)).length, [rows, now]);

  function exportCsv() {
    const csv = [
      ['Staff name', 'Clock in', 'Clock out', 'Total attendance hours'],
      ...rows.map((row) => {
        const end = row.clock_out ? new Date(row.clock_out) : now;
        const totalMs = Math.max(0, end.getTime() - new Date(row.clock_in).getTime());
        return [row.staff_name, time(row.clock_in), time(row.clock_out), durationLabel(totalMs)];
      }),
    ].map((line) => line.map(escapeCsv).join(',')).join('\r\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
    link.download = `attendance-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  function exportXlsx() {
    const headers = ['Staff name', 'Clock in', 'Clock out', 'Total attendance hours'];
    const data = [
      headers,
      ...rows.map((row) => {
        const end = row.clock_out ? new Date(row.clock_out) : now;
        const totalMs = Math.max(0, end.getTime() - new Date(row.clock_in).getTime());
        return [row.staff_name || '', excelDateTime(row.clock_in), excelDateTime(row.clock_out), totalMs / 86400000];
      }),
    ];
    const worksheet = XLSX.utils.aoa_to_sheet(data);
    for (let r = 1; r < data.length; r += 1) {
      for (const c of [1, 2]) {
        const cell = worksheet[XLSX.utils.encode_cell({ r, c })];
        if (cell && typeof cell.v === 'number') cell.z = 'dd mmm yyyy, hh:mm:ss';
      }
      const hoursCell = worksheet[XLSX.utils.encode_cell({ r, c: 3 })];
      if (hoursCell && typeof hoursCell.v === 'number') hoursCell.z = '[h]:mm:ss';
    }
    worksheet['!cols'] = [{ wch: 22 }, { wch: 24 }, { wch: 24 }, { wch: 24 }];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Attendance');
    XLSX.writeFile(workbook, `attendance-${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  if (!supabase) return <main className="setup"><AmazeBrand /><h1>One place to clock in.</h1><p>Add your Supabase project URL and publishable key to <code>.env</code>, then start the app. Setup steps are in the README.</p></main>;

  if (!session) return <main className="login-wrap"><section className="login-card">
    <AmazeBrand />
    <h1>Sign in</h1>
    <form onSubmit={signIn}>
      <label>Email<input type="email" autoComplete="username" required value={name} onChange={(event) => setName(event.target.value)} placeholder="you@company.com" /></label>
      <label>Password
        <div className="password-field">
          <input type={showPassword ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Your password" />
          <button type="button" className="password-visibility" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? 'Hide' : 'Show'}</button>
        </div>
      </label>
      {error && <p className="message error">{error}</p>}
      {notice && <p className="message success">{notice}</p>}
      <div className="login-actions"><button type="button" className="forgot-password" onClick={resetPassword} disabled={busy}>Forgot password?</button></div>
      <button className="primary full" disabled={busy}>{busy ? 'Please wait…' : 'Sign in'}</button>
    </form>
  </section></main>;

  if (!isAdmin && !isStaff && !isStudent && !isAccounts) return <main className="admission-page"><AmazeBrand compact /><h1>Access unavailable</h1><p>Your account does not have an enabled application role. Contact the administrator.</p><button className="admission-quiet" onClick={signOut}>Sign out</button></main>;
  if (isStudent) return <AdmissionModule supabase={supabase} session={session} onSignOut={signOut} />;

  // Staff users land on a dedicated workspace instead of the attendance log.
  if (isStaff && activeView !== 'attendance') return <main className="app-shell">
    <AppHeader supabase={supabase} session={session} role="staff" activeView="dashboard" onNavigate={navigateSharedHeader} onSignOut={signOut} onChangePassword={() => { setError(''); setNotice(''); setShowPasswordPanel(true); }} onRefresh={() => window.location.reload()} />
    <section className="content">
      {activeView === 'admission' ? <AdmissionModule supabase={supabase} session={session} onSignOut={signOut} onBackToAdmin={() => setActiveView('dashboard')} embedded /> : <>
      {showPasswordPanel && <section className="table-card dashboard-role-panel password-change-panel"><div className="table-heading"><div><h2>Change your password</h2><p>Set a new password for your current login. Minimum 12 characters.</p></div><button type="button" className="secondary" onClick={() => setShowPasswordPanel(false)}>Close</button></div><form className="staff-create-form" onSubmit={changeOwnPassword}><label>New password<input type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={newPassword} onChange={e=>setNewPassword(e.target.value)} /></label><label>Confirm new password<input type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={confirmNewPassword} onChange={e=>setConfirmNewPassword(e.target.value)} /></label><button className="primary" disabled={busy}>{busy ? 'Updating…' : 'Update password'}</button></form></section>}
      <div className="page-heading"><div><p className="eyebrow">STAFF WORKSPACE</p><h1>Staff Dashboard</h1><p className="subhead">Your attendance, working hours and leave requests.</p></div></div>
      <section className="table-card dashboard-role-panel"><h2>Welcome to Amaze</h2><p>Use the workspace navigation and your profile menu to manage your attendance, submit leave requests and update your password.</p><div className="dashboard-quick-actions"><button type="button" className="primary" onClick={() => navigateTo('attendance')}>Open attendance &amp; leave</button><button type="button" className="secondary" onClick={() => { setError(''); setNotice(''); setActiveView('admission'); }}>Open Course, Admission, Fees &amp; Payments</button></div></section>
      {error && <p className="message error">{error}</p>}{notice && <p className="message success">{notice}</p>}
      </>}
    </section>
  </main>;

  return <main className="app-shell">
    <AppHeader supabase={supabase} session={session} role={isAdmin ? 'admin' : isAccounts ? 'accounts' : 'staff'} activeView={activeView} onNavigate={navigateSharedHeader} onSignOut={signOut} onChangePassword={() => { setError(''); setNotice(''); setShowPasswordPanel(true); }} onRefresh={() => window.location.reload()} />
    <section className="content">
      {isAccounts && activeView === 'accounts' && <AccountsModule supabase={supabase} session={session} onBack={signOut} onBackLabel="Sign out" initialTab={accountsInitialTab} onNotificationNavigate={handleNotificationNavigate} sharedHeader />}
      {!(isAccounts && activeView === 'accounts') && <>
      {showPasswordPanel && <section className="table-card dashboard-role-panel password-change-panel"><div className="table-heading"><div><h2>Change your password</h2><p>Set a new password for your current login. Minimum 12 characters.</p></div><button type="button" className="secondary" onClick={() => setShowPasswordPanel(false)}>Close</button></div><form className="staff-create-form" onSubmit={changeOwnPassword}><label>New password<input type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={newPassword} onChange={e=>setNewPassword(e.target.value)} /></label><label>Confirm new password<input type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={confirmNewPassword} onChange={e=>setConfirmNewPassword(e.target.value)} /></label><button className="primary" disabled={busy}>{busy ? 'Updating…' : 'Update password'}</button></form></section>}
      {isAdmin && activeView === 'admin' ? <>
        <div className="page-heading"><div><p className="eyebrow">ADMIN CONTROL CENTRE</p><h1>Admin Dashboard</h1><p className="subhead">Manage staff, attendance and institute operations from one place.</p></div><button className="secondary" onClick={() => navigateTo('dashboard')}>Back to all dashboards</button></div>
        <div className="admin-dashboard-grid">
          <button type="button" className="admin-dashboard-card" onClick={() => navigateTo('staff')}><span className="dashboard-card-icon"><UsersRound size={22} /></span><span className="dashboard-card-title">Staff Management</span><span className="dashboard-card-description">Add staff accounts and manage staff access.</span><span className="dashboard-card-link">Open Staff Management →</span></button>
          <button type="button" className="admin-dashboard-card" onClick={() => navigateTo('attendance')}><span className="dashboard-card-icon"><CalendarCheck size={22} /></span><span className="dashboard-card-title">Staff Attendance</span><span className="dashboard-card-description">Monitor staff clock-ins, clock-outs, working hours and leave.</span><span className="dashboard-card-link">Open Staff Attendance →</span></button>
          <button type="button" className="admin-dashboard-card" onClick={() => navigateTo('student-management')}><span className="dashboard-card-icon"><GraduationCap size={22} /></span><span className="dashboard-card-title">Student Management</span><span className="dashboard-card-description">Register students and manage student profiles.</span><span className="dashboard-card-link">Open Student Management →</span></button>
          <button type="button" className="admin-dashboard-card" onClick={() => navigateTo('student-attendance')}><span className="dashboard-card-icon"><CalendarDays size={22} /></span><span className="dashboard-card-title">Student Attendance</span><span className="admin-dashboard-card-description">Mark and review student attendance records.</span><span className="dashboard-card-link">Open Student Attendance →</span></button>
          <button type="button" className="admin-dashboard-card" onClick={() => navigateTo('admission')}><span className="dashboard-card-icon"><GraduationCap size={22} /></span><span className="dashboard-card-title">Course and Admission Management</span><span className="dashboard-card-description">Manage courses, student admissions and admission history.</span><span className="dashboard-card-link">Open Courses and Admissions →</span></button>
          <button type="button" className="admin-dashboard-card" onClick={() => navigateTo('admission')}><span className="dashboard-card-icon"><Wallet size={22} /></span><span className="dashboard-card-title">Fees, Payments and Reports</span><span className="dashboard-card-description">Review fee schedules, receipts, allocations and available exports.</span><span className="dashboard-card-link">Open Fees and Payments →</span></button>
        </div>
      </> : isAdmin && activeView === 'student-management' ? <>
        <div className="page-heading"><div><p className="eyebrow">ADMIN CONTROL CENTRE</p><h1>Student Management</h1><p className="subhead">Register students and review their saved profiles.</p></div><button className="secondary" onClick={() => navigateTo('admin')}>Back to Admin Dashboard</button></div>
        {error && <p className="message error">{error}</p>}{notice && <p className="message success">{notice}</p>}
        <section className="table-card dashboard-role-panel">
          <div className="table-heading"><div><h2>Register student</h2><p>Student profiles are saved in the existing Supabase students table.</p></div><span className="record-count">{studentRows.length} students</span></div>
          <form className="staff-create-form" onSubmit={createStudent}>
            <label>Student code<input required maxLength={60} value={studentForm.student_code} onChange={e=>setStudentForm({...studentForm,student_code:e.target.value})} placeholder="e.g. AMAZE001" /></label>
            <label>Full name<input required maxLength={160} value={studentForm.full_name} onChange={e=>setStudentForm({...studentForm,full_name:e.target.value})} placeholder="Student full name" /></label>
            <label>Phone<input maxLength={30} value={studentForm.phone} onChange={e=>setStudentForm({...studentForm,phone:e.target.value})} placeholder="Phone number" /></label>
            <label>Email<input type="email" maxLength={254} value={studentForm.email} onChange={e=>setStudentForm({...studentForm,email:e.target.value})} placeholder="Optional email" /></label>
            <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save student'}</button>
          </form>
        </section>
        <section className="table-card dashboard-role-panel"><div className="table-heading"><div><h2>Student directory</h2><p>Records read directly from Supabase.</p></div><button className="secondary" onClick={loadStudents}>Refresh</button></div>
          <div className="table-scroll"><table><thead><tr><th>STUDENT CODE</th><th>FULL NAME</th><th>PHONE</th><th>EMAIL</th><th>LOGIN LINK</th></tr></thead><tbody>
            {studentRows.length===0 ? <tr><td className="empty" colSpan={5}>No student records in Supabase yet.</td></tr> : studentRows.map(student=><tr key={student.id}><td>{student.student_code}</td><td>{student.full_name}</td><td>{student.phone || '—'}</td><td>{student.email||'—'}</td><td>{student.auth_user_id ? 'Linked' : 'Not linked'}</td></tr>)}
          </tbody></table></div>
        </section>
      </> : isAdmin && activeView === 'student-attendance' ? <>
        <div className="page-heading"><div><p className="eyebrow">ADMIN CONTROL CENTRE · ADMIN-ONLY ENTRY</p><h1>Student Attendance Dashboard</h1><p className="subhead">Admin can mark and update student attendance. Other roles cannot create or change these records.</p></div><button className="secondary" onClick={() => navigateTo('admin')}>Back to Admin Dashboard</button></div>
        {error && <p className="message error">{error}</p>}{notice && <p className="message success">{notice}</p>}
        <section className="table-card dashboard-role-panel student-attendance-workspace">
          <div className="student-attendance-section-head"><div><span className="section-kicker">ADMIN-ONLY ENTRY</span><h2>{editingStudentAttendanceId ? 'Update student attendance' : 'Mark student attendance'}</h2><p>One record per student per date. Saving an existing date requires selecting Edit from the records table.</p></div><span className="record-count">{studentRows.length} students in register</span></div>
          <form className="student-attendance-form" onSubmit={saveStudentAttendance}>
            <label>Student<select required disabled={!!editingStudentAttendanceId} value={studentAttendanceForm.student_id} onChange={e=>setStudentAttendanceForm({...studentAttendanceForm,student_id:e.target.value})}><option value="">Choose student</option>{studentRows.map(student=><option key={student.id} value={student.id}>{student.student_code} — {student.full_name}</option>)}</select></label>
            <label>Attendance date<input required disabled={!!editingStudentAttendanceId} type="date" value={studentAttendanceForm.attendance_date} onChange={e=>setStudentAttendanceForm({...studentAttendanceForm,attendance_date:e.target.value})}/></label>
            <label>Status<select required value={studentAttendanceForm.attendance_status} onChange={e=>setStudentAttendanceForm({...studentAttendanceForm,attendance_status:e.target.value})}>{['present','absent','late','half_day','leave'].map(status=><option key={status} value={status}>{status.replace('_',' ')}</option>)}</select></label>
            <label>Check-in time (optional)<input type="time" value={studentAttendanceForm.check_in} onChange={e=>setStudentAttendanceForm({...studentAttendanceForm,check_in:e.target.value})}/></label>
            <label>Check-out time (optional)<input type="time" value={studentAttendanceForm.check_out} onChange={e=>setStudentAttendanceForm({...studentAttendanceForm,check_out:e.target.value})}/></label>
            <label className="student-field-remarks">Remarks (optional)<input type="text" maxLength={500} value={studentAttendanceForm.remarks} onChange={e=>setStudentAttendanceForm({...studentAttendanceForm,remarks:e.target.value})} placeholder="Add a note if required"/></label>
            <div className="student-attendance-submit"><button type="submit" className="primary" disabled={busy || !studentAttendanceForm.student_id || !studentAttendanceForm.attendance_date}>{busy ? 'Saving…' : editingStudentAttendanceId ? 'Update attendance' : 'Save attendance'}</button>{editingStudentAttendanceId && <button type="button" className="secondary" onClick={cancelStudentAttendanceEdit}>Cancel edit</button>}</div>
          </form>
          <div className="student-attendance-divider"/>
          <div className="student-attendance-section-head"><div><span className="section-kicker">ATTENDANCE OVERVIEW</span><h2>Student attendance summary</h2><p>Summary reflects the currently loaded date range.</p></div><span className="record-count">{studentRows.length} students in register</span></div>
          <div className="student-attendance-admin-metrics">
            <article><span>Students</span><strong>{studentRows.length}</strong></article>
            <article><span>Attendance records</span><strong>{studentAttendanceRows.length}</strong></article>
            <article><span>Present records</span><strong>{studentAttendanceRows.filter(item => item.attendance_status === 'present').length}</strong></article>
            <article><span>Absent records</span><strong>{studentAttendanceRows.filter(item => item.attendance_status === 'absent').length}</strong></article>
          </div>
          <div className="student-attendance-record-toolbar"><strong>Attendance records</strong><span className="record-count">{studentAttendanceRows.length} {studentAttendanceRows.length === 1 ? 'record' : 'records'} loaded</span></div>
          <div className="student-attendance-report-actions"><button type="button" className="secondary" onClick={auditStudentAttendanceReport}>Audit Excel report</button><button type="button" className="secondary" onClick={exportStudentAttendanceCsv}>Export CSV</button><button type="button" className="primary" onClick={exportStudentAttendanceXlsx}><ArrowDownToLine size={16}/> Export Excel report (.xlsx)</button></div>
          <div className="student-attendance-filter-panel">
            <div className="student-attendance-filters">
              <label>From date (optional)<input type="date" value={attendanceFromDate} max={attendanceToDate} onChange={e=>setAttendanceFromDate(e.target.value)} /></label>
              <label>To date<input type="date" value={attendanceToDate} min={attendanceFromDate} onChange={e=>setAttendanceToDate(e.target.value)} /></label>
              <label>Student<select value={attendanceStudentFilter} onChange={e=>setAttendanceStudentFilter(e.target.value)}><option value="">All students</option>{studentRows.map(student=><option key={student.id} value={student.id}>{student.full_name} · {student.student_code}</option>)}</select></label>
              <label>Status<select value={attendanceStatusFilter} onChange={e=>setAttendanceStatusFilter(e.target.value)}><option value="">All statuses</option>{['present','absent','late','half_day','leave'].map(status=><option key={status} value={status}>{status.replace('_',' ')}</option>)}</select></label>
            </div>
            <div className="student-attendance-filter-actions"><button type="button" className="primary" disabled={busy || !attendanceToDate} onClick={()=>loadStudentAttendance(attendanceFromDate,attendanceToDate)}>{busy?'Loading…':'Apply date range'}</button><button type="button" className="secondary" disabled={busy} onClick={()=>loadStudentAttendance(attendanceFromDate,attendanceToDate)}>{busy?'Loading…':'Refresh'}</button></div>
          </div>
          <div className="table-scroll student-attendance-table"><table><thead><tr><th>DATE</th><th>STUDENT CODE</th><th>STUDENT</th><th>STATUS</th><th>REMARKS</th><th>ACTION</th></tr></thead><tbody>
            {studentAttendanceRows.filter(item => (!attendanceStudentFilter || item.student_id === attendanceStudentFilter) && (!attendanceStatusFilter || item.attendance_status === attendanceStatusFilter)).length===0 ? <tr><td className="empty" colSpan={6}>No attendance records match the selected filters.</td></tr> : studentAttendanceRows.filter(item => (!attendanceStudentFilter || item.student_id === attendanceStudentFilter) && (!attendanceStatusFilter || item.attendance_status === attendanceStatusFilter)).map(item=><tr key={item.id}><td>{item.attendance_date}</td><td>{item.students?.student_code||'—'}</td><td>{item.students?.full_name||'—'}</td><td><span className="student-attendance-status">{(item.attendance_status||'').replace('_',' ')}</span></td><td className="student-attendance-remarks">{item.remarks||'—'}</td><td><button type="button" className="secondary" onClick={()=>editStudentAttendance(item)}>Edit</button></td></tr>)}
          </tbody></table></div>
          <p className="privacy-note">Only Admin can create or update student attendance. Students can read their own linked records; Staff and Accounts cannot mark or edit student attendance.</p>
        </section>
      </> : isAdmin && activeView === 'admission' ? <AdmissionModule supabase={supabase} session={session} onSignOut={signOut} onBackToAdmin={() => navigateTo('admin')} embedded /> : isAdmin && activeView === 'accounts' ? <AccountsModule supabase={supabase} session={session} onBack={() => navigateTo('dashboard')} onBackLabel="Back to launcher" initialTab={accountsInitialTab} /> : isAdmin && activeView === 'student' ? <>
        <div className="page-heading"><div><p className="eyebrow">ADMIN VIEW · STUDENT ROLE</p><h1>Student Dashboard</h1><p className="subhead">Student dashboard entry point for administrative review.</p></div><button className="secondary" onClick={() => navigateTo('dashboard')}>Back to launcher</button></div>
        <section className="table-card dashboard-role-panel"><h2>Student workspace</h2><p>Student sign-ins continue to see only their own linked admission, fee and attendance information. Admin does not impersonate a student from this screen.</p></section>
      </> : isAdmin && activeView === 'staff' ? <>
        <div className="page-heading"><div><p className="eyebrow">ADMIN VIEW · STAFF ROLE</p><h1>Staff Dashboard</h1><p className="subhead">Add staff accounts and review team attendance activity.</p></div><button className="secondary" onClick={() => navigateTo('admin')}>Back to Admin Dashboard</button></div>
        {error && <p className="message error">{error}</p>}{notice && <p className="message success">{notice}</p>}
        <section className="table-card dashboard-role-panel">
          <div className="table-heading"><div><h2><UserPlus size={17} /> Add staff account</h2><p>Create a secure Staff login. The account is assigned the Staff role by the server.</p></div></div>
          <form className="staff-create-form" onSubmit={createStaff}>
            <label>Staff full name<input required maxLength={120} value={staffForm.full_name} onChange={e => { setError(''); setNotice(''); setStaffForm({...staffForm, full_name:e.target.value}); }} placeholder="Full name" /></label>
            <label>Staff email<input required type="email" maxLength={254} value={staffForm.email} onChange={e => { setError(''); setNotice(''); setStaffForm({...staffForm, email:e.target.value}); }} placeholder="staff@example.com" /></label>
            <label>Temporary password<input required type="password" minLength={12} value={staffForm.temporary_password} onChange={e => { setError(''); setNotice(''); setStaffForm({...staffForm, temporary_password:e.target.value}); }} placeholder="At least 12 characters" /></label>
            <button className="primary" disabled={busy}><UserPlus size={16} /> {busy ? 'Creating…' : 'Create staff account'}</button>
          </form>
        </section>
        {resetTarget && <section className="table-card dashboard-role-panel"><div className="table-heading"><div><h2>Reset Staff password</h2><p>Set a new temporary password for {resetTarget.full_name || resetTarget.email}.</p></div><button className="secondary" type="button" onClick={() => { setResetTarget(null); setAdminResetPassword(''); }}>Cancel</button></div><form className="staff-create-form" onSubmit={adminResetPasswordForUser}><label>New temporary password<input type="password" required minLength={12} maxLength={128} autoComplete="new-password" value={adminResetPassword} onChange={e=>setAdminResetPassword(e.target.value)} placeholder="At least 12 characters" /></label><button className="primary" disabled={busy}>{busy ? 'Resetting…' : 'Reset password'}</button></form></section>}
        <section className="table-card dashboard-role-panel"><div className="table-heading"><div><h2>Staff directory</h2><p>Active Staff-role accounts from Supabase Authentication.</p></div><button className="secondary" onClick={loadStaffUsers}>Refresh</button></div>
          <div className="table-scroll"><table><thead><tr><th>STAFF NAME</th><th>EMAIL</th><th>CREATED</th><th>LAST SIGN IN</th><th>ACTION</th></tr></thead><tbody>
            {staffUsers.length===0 ? <tr><td className="empty" colSpan={4}>No Staff-role accounts found.</td></tr> : staffUsers.map(user=><tr key={user.id}><td>{user.full_name||'—'}</td><td>{user.email}</td><td>{user.created_at?new Date(user.created_at).toLocaleDateString():'—'}</td><td>{user.last_sign_in_at?new Date(user.last_sign_in_at).toLocaleString():'Never'}</td><td><button type="button" className="secondary" onClick={() => { setResetTarget(user); setAdminResetPassword(''); }}>Reset password</button></td></tr>)}
          </tbody></table></div>
        </section>
      </> : isAdmin && activeView === 'dashboard' ? <>
        <div className="page-heading"><div><p className="eyebrow">ADMIN OVERVIEW</p><h1>Dashboard</h1><p className="subhead">A central view of your institute operations.</p></div></div>
        <div className="admin-dashboard-grid">
          <button type="button" className="admin-dashboard-card" onClick={() => navigateTo('admin')}><span className="dashboard-card-icon"><LayoutDashboard size={22} /></span><span className="dashboard-card-title">Admin Dashboard</span><span className="dashboard-card-description">Staff, attendance, students, admissions and institute administration.</span><span className="dashboard-card-link">Open Admin Dashboard →</span></button>
          <button type="button" className="admin-dashboard-card" onClick={() => navigateTo('accounts')}><span className="dashboard-card-icon"><Wallet size={22} /></span><span className="dashboard-card-title">Accounts Dashboard</span><span className="dashboard-card-description">Accounts and finance workspace.</span><span className="dashboard-card-link">Open Accounts Dashboard →</span></button>
        </div>

      </> : <>
      <div className="page-heading"><div><p className="eyebrow">{new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(now)}</p><h1>{isAdmin ? 'Team attendance' : 'Your attendance'}</h1><p className="subhead">{isAdmin ? 'Admin and Staff attendance only. Student attendance is managed separately.' : 'Your Staff attendance and leave records.'}</p></div>{isAdmin && <div className="export-actions"><button className="secondary" onClick={() => navigateTo('admin')}>Back to Admin Dashboard</button><button className="secondary export-button" onClick={exportXlsx}><ArrowDownToLine size={17} /> Export Excel (.xlsx)</button></div>}</div>
      {error && <p className="message error">{error}</p>}{notice && <p className="message success">{notice}</p>}
      <section className="hero-card"><div><span className="status-pill"><span className="status-dot" />{ownActive ? 'Currently clocked in' : 'Not clocked in'}</span><p className="live-time">{timeOnly(now)}</p><p className="subhead">{ownActive ? `Net work time today: ${durationLabel(workedMilliseconds(ownActiveRow, now))}` : 'Ready to start your shift?'}</p></div><div className="clock-actions">{ownActive ? <button className="primary clock-button" disabled={busy} onClick={clockOut}>Clock out <LogOut size={18} /></button> : <button className="primary clock-button" disabled={busy} onClick={clockIn}>Clock in <Clock3 size={18} /></button>}</div></section>
      <div className="stats"><article className="stat-card"><span className="stat-icon"><UsersRound size={18} /></span><div><p className="stat-value">{todaysCount}</p><p className="stat-label">{isAdmin ? 'Team clock-ins today' : 'Clock-ins today'}</p></div></article><article className="stat-card"><span className="stat-icon"><Clock3 size={18} /></span><div><p className="stat-value">{rows.filter((row) => row.user_id === session.user.id).length}</p><p className="stat-label">Your recorded shifts</p></div></article></div>
      <section className="leave-card">
        <div className="table-heading leave-heading"><div><h2><CalendarDays size={17} /> Leave requests</h2><p>{isAdmin ? 'Review time-off requests from your team' : 'Request planned or emergency time off'}</p></div><span className="record-count">{leaveRows.filter((item) => item.status === 'pending').length} pending</span></div>
        <form className="leave-form" onSubmit={submitLeave}>
          <label>Leave type<select value={leaveType} onChange={(event) => setLeaveType(event.target.value)}><option value="annual">Annual leave</option><option value="sick">Sick leave</option><option value="emergency">Emergency leave</option><option value="other">Other</option></select></label>
          <label>From<input type="date" required value={leaveStart} onChange={(event) => setLeaveStart(event.target.value)} /></label>
          <label>To<input type="date" required min={leaveStart || undefined} value={leaveEnd} onChange={(event) => setLeaveEnd(event.target.value)} /></label>
          <label className="reason-field">Reason<input required value={leaveReason} onChange={(event) => setLeaveReason(event.target.value)} maxLength={500} placeholder="Enter the reason for your request" /></label>
          <button className="primary leave-submit" disabled={busy || !leaveStart || !leaveEnd}><CalendarDays size={16} /> Submit request</button>
        </form>
        <div className="table-scroll"><table><thead><tr>{isAdmin && <><th>STAFF MEMBER</th><th>ROLE</th></>}<th>TYPE</th><th>DATES</th><th>REASON</th><th>STATUS</th>{isAdmin && <th>REVIEW</th>}</tr></thead><tbody>
          {leaveRows.length === 0 ? <tr><td className="empty" colSpan={isAdmin ? 7 : 4}>No leave requests yet.</td></tr> : leaveRows.filter(request => !isAdmin || request.user_id === session.user.id || staffUsers.some(user => user.id === request.user_id)).map((request) => <tr key={request.id}>
            {isAdmin && <><td>{request.staff_name}</td><td><span className="role-pill">{request.user_id === session.user.id ? 'Admin' : 'Staff'}</span></td></>}<td>{({ annual: 'Annual', sick: 'Sick', emergency: 'Emergency', other: 'Other' })[request.leave_type] || request.leave_type}</td>
            <td>{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${request.start_date}T00:00:00Z`))}{request.end_date !== request.start_date && <> – {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${request.end_date}T00:00:00Z`))}</>}</td>
            <td className="leave-reason">{request.reason || '—'}</td><td><span className={`leave-status ${request.status}`}>{request.status}</span></td>
            {isAdmin && <td>{request.status === 'pending' && request.user_id !== session.user.id ? <div className="review-actions"><button className="approve" disabled={busy} onClick={() => reviewLeave(request, 'approved')} title="Approve" aria-label="Approve"><Check size={16} /></button><button className="reject" disabled={busy} onClick={() => reviewLeave(request, 'rejected')} title="Reject" aria-label="Reject"><X size={16} /></button></div> : request.status === 'pending' ? <span className="reviewed-date">Self-review unavailable</span> : request.reviewed_at ? <span className="reviewed-date">{time(request.reviewed_at)}</span> : '—'}</td>}
          </tr>)}
        </tbody></table></div>
      </section>
      <section className="table-card attendance-table-card"><div className="table-heading"><div><h2>{isAdmin ? 'Recent team activity' : 'Recent shifts'}</h2><p>{isAdmin ? 'Latest clock-ins from your team' : 'Your latest clock-in and clock-out times'}</p></div><span className="record-count">{rows.length} records</span></div><div className="attendance-table-scroll" role="region" aria-label="Recent team activity; scroll horizontally from the Date column"><table className={`attendance-records ${isAdmin ? 'is-admin' : 'is-staff'}`}><thead><tr>{isAdmin && <><th className="staff-col">STAFF MEMBER</th><th>ROLE</th></>}<th className="date-col">DATE</th><th>CLOCK IN</th><th>CLOCK OUT</th><th>TOTAL ATTENDANCE</th><th>NET WORKING HOURS</th><th>STATUS</th></tr></thead><tbody>{rows.length === 0 ? <tr><td className="empty" colSpan={isAdmin ? 8 : 6}>No attendance records yet.</td></tr> : rows.map((row) => <tr key={row.id}>{isAdmin && <><td className="staff-col"><span className="person"><span className="avatar tiny">{(row.staff_name || '?')[0].toUpperCase()}</span>{row.staff_name}</span></td><td><span className="role-pill">{row.user_id === session.user.id ? 'Admin' : 'Staff'}</span></td></>}<td className="date-col">{new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(new Date(row.clock_in))}</td><td>{timeOnly(new Date(row.clock_in))}</td><td>{row.clock_out ? timeOnly(new Date(row.clock_out)) : '—'}</td><td>{durationLabel(Math.max(0, (row.clock_out ? new Date(row.clock_out).getTime() : now.getTime()) - new Date(row.clock_in).getTime()))}</td><td className="hours-cell">{durationLabel(workedMilliseconds(row, now))}</td><td><span className={`row-status ${row.clock_out ? 'complete' : 'working'}`}><span />{row.clock_out ? 'Complete' : 'Working'}</span></td></tr>)}</tbody></table></div></section>
      <p className="privacy-note">Times are saved in your team attendance log.</p>
      </>}
      </>}
    </section>
  </main>;
}

createRoot(document.getElementById('root')).render(<React.StrictMode><App /></React.StrictMode>);

