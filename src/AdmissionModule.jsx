import React, { useCallback, useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import './admission.css';

function AmazeAdmissionBrand() {
  return <div className="admission-brand" aria-label="Amaze Coding Solutions">
    <img src="/amaze-logo-4x.png" alt="Amaze logo" />
    <span><strong>Amaze</strong><small>coding solutions</small></span>
  </div>;
}

const emptySchedule = [{ installment_number: 1, amount_due: '', due_date: '', installment_label: 'Installment 1' }];

export default function AdmissionModule({ supabase, session, onSignOut, onBackToAdmin, embedded = false }) {
  const isAdmin = session?.user?.app_metadata?.role === 'admin';
  const isStaff = session?.user?.app_metadata?.role === 'staff';
  const canManageAdmissions = isAdmin || isStaff;
  const isStudent = session?.user?.app_metadata?.role === 'student';
  const [students, setStudents] = useState([]);
  const [staffOptions, setStaffOptions] = useState([]);
  const [responsibilityHistory, setResponsibilityHistory] = useState([]);
  const [assignedStaffId, setAssignedStaffId] = useState('');
  const [courses, setCourses] = useState([]);
  const [admissions, setAdmissions] = useState([]);
  const [payments, setPayments] = useState([]);
  const [dues, setDues] = useState([]);
  const [allocations, setAllocations] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [studentForm, setStudentForm] = useState({ student_code: '', full_name: '', phone: '', email: '' });
  const [courseForm, setCourseForm] = useState({ course_code: '', course_name: '', list_fee: '', duration_days: '' });
  const [admissionForm, setAdmissionForm] = useState({ admission_number: '', student_id: '', course_id: '', admission_date: new Date().toISOString().slice(0, 10), course_fee: '', expected_end_date: '' });
  const [schedule, setSchedule] = useState(emptySchedule);
  const [receiptForm, setReceiptForm] = useState({ admission_id: '', receipt_number: '', amount_received: '', payment_mode: 'cash', transaction_reference: '' });
  const [allocationForm, setAllocationForm] = useState({ payment_id: '', fee_due_id: '', amount: '' });
  const [studentSearch, setStudentSearch] = useState('');
  const [courseSearch, setCourseSearch] = useState('');
  const [admissionSearch, setAdmissionSearch] = useState('');
  const [correctionForm, setCorrectionForm] = useState({ payment_id: '', correction_type: 'data_correction', reason: '', details: '{}', replacement_payment_id: '' });

  const refresh = useCallback(async () => {
    if (!supabase) return;
    setError('');
    if (canManageAdmissions) {
      const [s, c, a, p, d, l] = await Promise.all([
        supabase.from('students').select('id,student_code,full_name,phone,email').order('full_name').limit(500),
        supabase.from('courses').select('id,course_code,course_name,list_fee,is_active').order('course_name').limit(500),
        supabase.from('admissions').select('id,admission_number,student_id,course_id,admission_date,course_fee,status,expected_end_date,students(full_name,student_code),courses(course_name,course_code)').order('created_at', { ascending: false }).limit(500),
        supabase.from('payments').select('id,receipt_number,admission_id,amount_received,payment_date,payment_mode,transaction_reference,remarks').order('payment_date', { ascending: false }).limit(500),
        supabase.from('v_fee_due_balances').select('*').limit(1000),
        supabase.from('payment_allocations').select('*').order('created_at', { ascending: false }).limit(1000),
      ]);
      const firstError = [s,c,a,p,d,l].find(x => x.error)?.error;
      if (firstError) { setError(firstError.message); return; }
      setStudents(s.data ?? []); setCourses(c.data ?? []); setAdmissions(a.data ?? []);
      setPayments(p.data ?? []); setDues(d.data ?? []); setAllocations(l.data ?? []);
      if (isAdmin) {
        const staffResult = await supabase.rpc('admin_list_active_staff');
        if (staffResult.error) { setError(staffResult.error.message); return; }
        setStaffOptions(staffResult.data ?? []);
        const historyResult = await supabase.rpc('admin_list_student_responsibility_history');
        if (historyResult.error) { setError(historyResult.error.message); return; }
        setResponsibilityHistory(historyResult.data ?? []);
      } else { setStaffOptions([]); setResponsibilityHistory([]); }
    } else if (isStudent) {
      const [a,p,d,l] = await Promise.all([
        supabase.from('admissions').select('id,admission_number,admission_date,course_fee,status,expected_end_date,students(full_name,student_code),courses(course_name,course_code)').order('admission_date', { ascending: false }),
        supabase.from('payments').select('id,receipt_number,admission_id,amount_received,payment_date,payment_mode,remarks').order('payment_date', { ascending: false }),
        supabase.from('v_fee_due_balances').select('*'),
        supabase.from('payment_allocations').select('id,payment_id,fee_due_id,admission_id,entry_type,amount_allocated,created_at').order('created_at', { ascending: false }),
      ]);
      const firstError = [a,p,d,l].find(x => x.error)?.error;
      if (firstError) { setError(firstError.message); return; }
      setAdmissions(a.data ?? []); setPayments(p.data ?? []); setDues(d.data ?? []); setAllocations(l.data ?? []);
    }
  }, [supabase, isAdmin, isStaff, canManageAdmissions, isStudent]);

  useEffect(() => { refresh(); }, [refresh]);

  async function runAction(action, success) {
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await action();
      if (result?.error) throw result.error;
      setNotice(success);
      await refresh();
      return true;
    } catch (e) {
      setError(e?.message || 'The request failed.');
      return false;
    } finally { setBusy(false); }
  }

  const normalizePhone = value => String(value || '').replace(/\D/g, '');
  const normalizeEmail = value => String(value || '').trim().toLowerCase();
  const possibleStudentMatches = students.filter(s => (studentForm.student_code.trim() && normalizeEmail(s.student_code) === normalizeEmail(studentForm.student_code)) || (studentForm.phone.trim() && normalizePhone(s.phone) && normalizePhone(s.phone) === normalizePhone(studentForm.phone)) || (studentForm.email.trim() && normalizeEmail(s.email) && normalizeEmail(s.email) === normalizeEmail(studentForm.email)));
  const filteredStudents = students.filter(s => [s.student_code,s.full_name,s.phone,s.email].join(' ').toLowerCase().includes(studentSearch.toLowerCase()));
  const filteredCourses = courses.filter(c => c.is_active && [c.course_code,c.course_name].join(' ').toLowerCase().includes(courseSearch.toLowerCase()));
  const selectedAdmissionStudent = students.find(s => s.id === admissionForm.student_id);
  const selectedAdmissionCourse = courses.find(c => c.id === admissionForm.course_id);
  const selectedReceiptAdmission = admissions.find(a => a.id === receiptForm.admission_id);
  const selectedPayment = payments.find(p => p.id === allocationForm.payment_id);
  const selectedDue = dues.find(d => d.fee_due_id === allocationForm.fee_due_id);
  const allocatedForPayment = selectedPayment ? allocations.filter(x => x.payment_id === selectedPayment.id && x.entry_type === 'allocation').reduce((n,x) => n + Number(x.amount_allocated || 0),0) : 0;
  const receiptRemaining = selectedPayment ? Math.max(0,Number(selectedPayment.amount_received || 0)-allocatedForPayment) : 0;
  const dueRemaining = selectedDue ? Math.max(0,Number(selectedDue.balance_amount || 0)) : 0;
  const allocationMaximum = Math.min(receiptRemaining,dueRemaining);
  const filteredAdmissions = admissions.filter(a => [a.admission_number,a.students?.full_name,a.students?.student_code,a.courses?.course_name].join(' ').toLowerCase().includes(admissionSearch.toLowerCase()));

  async function addStudent(e) {
    e.preventDefault();
    if (!canManageAdmissions) return;
    if (possibleStudentMatches.length) { setError('A possible duplicate student exists. Select the existing student in Create admission instead of creating another record.'); return; }
    if (isAdmin && !assignedStaffId) { setError('Select a responsible Staff member.'); return; }
    const args = {
      p_student_code: studentForm.student_code.trim(),
      p_full_name: studentForm.full_name.trim(),
      p_phone: studentForm.phone.trim() || null,
      p_email: studentForm.email.trim() || null,
      p_staff_user_id: isAdmin ? assignedStaffId : session.user.id,
    };
    if (await runAction(() => supabase.rpc('admission_create_student_atomic', args), 'Student created and Staff responsibility recorded.')) {
      setStudentForm({ student_code: '', full_name: '', phone: '', email: '' });
      setAssignedStaffId('');
    }
  }
  async function addCourse(e) {
    e.preventDefault();
    if (!isAdmin) return;
    const payload = { ...courseForm, list_fee: Number(courseForm.list_fee), duration_days: courseForm.duration_days ? Number(courseForm.duration_days) : null };
    if (await runAction(() => supabase.from('courses').insert(payload), 'Course added.')) setCourseForm({ course_code: '', course_name: '', list_fee: '', duration_days: '' });
  }
  async function createAdmission(e) {
    e.preventDefault();
    if (!canManageAdmissions) return;
    const fee = Number(admissionForm.course_fee);
    if (isStaff && selectedAdmissionCourse && fee < Number(selectedAdmissionCourse.list_fee || 0)) {
      setError('Staff cannot apply a discount. Ask an Admin to approve and create the discounted admission.');
      return;
    }
    const rows = fee === 0 ? [] : schedule.map((x, i) => ({ installment_number: i + 1, amount_due: Number(x.amount_due), due_date: x.due_date, installment_label: x.installment_label || null }));
    const totalCents = rows.reduce((sum, row) => sum + Math.round(row.amount_due * 100), 0);
    if (!Number.isFinite(fee) || fee < 0 || (fee > 0 && (!rows.length || rows.some(row => !Number.isFinite(row.amount_due) || row.amount_due <= 0 || !row.due_date))) || totalCents !== Math.round(fee * 100)) {
      setError('Installment amounts must be positive and total exactly equal to the course fee. A zero-fee admission must have no installments.');
      return;
    }
    const args = { p_admission_number: admissionForm.admission_number.trim(), p_student_id: admissionForm.student_id, p_course_id: admissionForm.course_id, p_admission_date: admissionForm.admission_date, p_course_fee: fee, p_installments: rows, p_expected_end_date: admissionForm.expected_end_date || null };
    if (await runAction(() => supabase.rpc('admission_create_with_schedule', args), 'Admission created with its schedule.')) {
      setAdmissionForm({ ...admissionForm, admission_number: '', student_id: '', course_id: '', course_fee: '', expected_end_date: '' });
      setSchedule(emptySchedule);
    }
  }
  async function addReceipt(e) {
    e.preventDefault();
    if (!canManageAdmissions) return;
    const admission = admissions.find(x => x.id === receiptForm.admission_id);
    if (!admission) { setError('Choose an admission.'); return; }
    const payload = { ...receiptForm, student_id: admission.student_id, amount_received: Number(receiptForm.amount_received), payment_date: new Date().toISOString() };
    if (await runAction(() => supabase.from('payments').insert(payload), 'Receipt recorded.')) setReceiptForm({ ...receiptForm, receipt_number: '', amount_received: '', transaction_reference: '' });
  }
  async function allocate(e) {
    e.preventDefault();
    if (!canManageAdmissions) return;
    const payment = payments.find(p => p.id === allocationForm.payment_id);
    const due = dues.find(d => d.fee_due_id === allocationForm.fee_due_id);
    const allocated = payment ? allocations.filter(x => x.payment_id === payment.id && x.entry_type === 'allocation').reduce((n,x)=>n+Number(x.amount_allocated||0),0) : 0;
    const receiptBalance = payment ? Number(payment.amount_received||0)-allocated : 0;
    const installmentBalance = due ? Number(due.balance_amount||0) : 0;
    const amount = Number(allocationForm.amount);
    if (!payment || !due || payment.admission_id !== due.admission_id) { setError('Receipt and installment must belong to the same admission.'); return; }
    if (!Number.isFinite(amount) || amount <= 0 || amount > receiptBalance + 0.001 || amount > installmentBalance + 0.001) { setError('Allocation exceeds the remaining receipt or installment balance.'); return; }
    if (await runAction(() => supabase.rpc('admission_allocate_payment', { p_payment_id: allocationForm.payment_id, p_fee_due_id: allocationForm.fee_due_id, p_amount: Number(allocationForm.amount) }), 'Payment allocated.')) setAllocationForm({ ...allocationForm, amount: '' });
  }
  async function recordReceiptCorrection(e) {
    e.preventDefault();
    if (!isAdmin) return;
    let details;
    try { details = JSON.parse(correctionForm.details || '{}'); } catch { setError('Correction details must be valid JSON.'); return; }
    if (!details || Array.isArray(details) || typeof details !== 'object') { setError('Correction details must be a JSON object.'); return; }
    const args = { p_payment_id: correctionForm.payment_id, p_correction_type: correctionForm.correction_type, p_reason: correctionForm.reason, p_correction_details: details, p_replacement_payment_id: correctionForm.replacement_payment_id || null };
    await runAction(() => supabase.rpc('admission_record_receipt_correction', args), 'Receipt correction event recorded. Original receipt remains unchanged.');
  }

  const ADMISSION_EXPORT_HEADERS = [
    'Admission Number', 'Student Code', 'Student Name', 'Course Code', 'Course',
    'Admission Date', 'Course Fee', 'Scheduled Fee',
    'Paid', 'Pending Balance', 'Admission Status'
  ];
  const FEE_SUMMARY_HEADERS = [
    'Admission Number', 'Student', 'Course', 'Course Fee', 'Scheduled Fee',
    'Total Paid', 'Pending Balance', 'Next Due Date', 'Installments'
  ];
  const RECEIPT_HEADERS = [
    'Receipt Number', 'Admission Number', 'Amount Received', 'Payment Date',
    'Payment Mode', 'Transaction Reference', 'Remarks'
  ];
  const ALLOCATION_HEADERS = [
    'Admission Number', 'Receipt Number', 'Entry Type', 'Amount Allocated',
    'Fee Due ID', 'Created At'
  ];

  function admissionExportRows() {
    return admissions.map(a => {
      const relatedDues = dues.filter(d => d.admission_id === a.id);
      const totalDue = relatedDues.reduce((sum, d) => sum + Number(d.amount_due || 0), 0);
      const totalPaid = relatedDues.reduce((sum, d) => sum + Number(d.paid_amount || 0), 0);
      const balance = relatedDues.reduce((sum, d) => sum + Number(d.balance_amount || 0), 0);
      return {
        'Admission Number': a.admission_number || '',
        'Student Code': a.students?.student_code || '',
        'Student Name': a.students?.full_name || '',
        'Course Code': a.courses?.course_code || '',
        'Course': a.courses?.course_name || '',
        'Admission Date': a.admission_date || '',
        'Course Fee': Number(a.course_fee || 0),
        'Scheduled Fee': totalDue,
        'Paid': totalPaid,
        'Pending Balance': balance,
        'Admission Status': a.status || ''
      };
    });
  }

  function rowsToSheet(headers, rows) {
    const sheet = XLSX.utils.aoa_to_sheet([headers]);
    if (rows.length) {
      XLSX.utils.sheet_add_json(sheet, rows, { header: headers, skipHeader: true, origin: 'A2' });
    }
    return sheet;
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    // Delay revocation so browsers finish consuming the download URL.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportAdmissionCsv() {
    try {
      const csv = XLSX.utils.sheet_to_csv(rowsToSheet(ADMISSION_EXPORT_HEADERS, admissionExportRows()));
      // UTF-8 BOM is emitted as a single character, not as a separately encoded byte sequence.
      downloadBlob(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' }), 'amaze-admission-register.csv');
    } catch (e) {
      setError(e?.message || 'CSV export failed.');
    }
  }

  function exportAdmissionWorkbook() {
    try {
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, rowsToSheet(ADMISSION_EXPORT_HEADERS, admissionExportRows()), 'Admission Register');

      const feeSummary = admissions.map(a => {
        const relatedDues = dues.filter(d => d.admission_id === a.id);
        const totalDue = relatedDues.reduce((sum, d) => sum + Number(d.amount_due || 0), 0);
        const totalPaid = relatedDues.reduce((sum, d) => sum + Number(d.paid_amount || 0), 0);
        const balance = relatedDues.reduce((sum, d) => sum + Number(d.balance_amount || 0), 0);
        const nextDue = relatedDues.filter(d => Number(d.balance_amount || 0) > 0 && d.due_date).map(d => d.due_date).sort()[0] || '';
        return {
          'Admission Number': a.admission_number || '',
          'Student': a.students?.full_name || '',
          'Course': a.courses?.course_name || '',
          'Course Fee': Number(a.course_fee || 0),
          'Scheduled Fee': totalDue,
          'Total Paid': totalPaid,
          'Pending Balance': balance,
          'Next Due Date': nextDue,
          'Installments': relatedDues.length
        };
      });
      XLSX.utils.book_append_sheet(workbook, rowsToSheet(FEE_SUMMARY_HEADERS, feeSummary), 'Fee Summary');

      const receiptRows = payments.map(p => ({
        'Receipt Number': p.receipt_number || '',
        'Admission Number': admissions.find(a => a.id === p.admission_id)?.admission_number || '',
        'Amount Received': Number(p.amount_received || 0),
        'Payment Date': p.payment_date || '',
        'Payment Mode': p.payment_mode || '',
        'Transaction Reference': p.transaction_reference || '',
        'Remarks': p.remarks || ''
      }));
      XLSX.utils.book_append_sheet(workbook, rowsToSheet(RECEIPT_HEADERS, receiptRows), 'Receipts');

      const allocationRows = allocations.map(x => ({
        'Admission Number': admissions.find(a => a.id === x.admission_id)?.admission_number || '',
        'Receipt Number': payments.find(p => p.id === x.payment_id)?.receipt_number || '',
        'Entry Type': x.entry_type || '',
        'Amount Allocated': Number(x.amount_allocated || 0),
        'Fee Due ID': x.fee_due_id || '',
        'Created At': x.created_at || ''
      }));
      XLSX.utils.book_append_sheet(workbook, rowsToSheet(ALLOCATION_HEADERS, allocationRows), 'Payment Allocations');
      XLSX.writeFile(workbook, 'amaze-admission-finance-report.xlsx');
    } catch (e) {
      setError(e?.message || 'Excel export failed.');
    }
  }

  if (!canManageAdmissions && !isStudent) return <main className="admission-page"><AmazeAdmissionBrand /><h1>Admission access unavailable</h1><p>This area is limited to authorized Admin, Staff and Student roles.</p><button onClick={onSignOut}>Sign out</button></main>;

  const myAdmissionIds = new Set(admissions.map(x => x.id));
  const visiblePayments = payments.filter(x => myAdmissionIds.has(x.admission_id));
  const visibleDues = dues.filter(x => myAdmissionIds.has(x.admission_id));
  const visibleAllocations = allocations.filter(x => myAdmissionIds.has(x.admission_id));
  return <main className={embedded ? "admission-embedded" : "admission-page"}>
    {embedded && canManageAdmissions && <div className="admission-embedded-toolbar"><div><p className="admission-eyebrow">ADMIN CONTROL CENTRE</p><h1>Course, Admission, Fees and Payments</h1><p>Manage student admissions, receipts, fee allocations and reports.</p></div><button type="button" className="admission-quiet" onClick={onBackToAdmin}>Back to Admin Dashboard</button></div>}
    {!embedded && <header className="admission-header"><div className="admission-title-block"><AmazeAdmissionBrand /><span className="admission-eyebrow">AMAZE ADMISSION</span><h1>{canManageAdmissions ? 'Admission management' : 'My admissions'}</h1><p>{canManageAdmissions ? 'Student, course, fee and receipt records' : 'Your course, fee schedule and receipt history'}</p></div><div className="admission-header-actions">{isAdmin && <nav className="admission-workspace-nav" aria-label="Admin workspaces"><button type="button" className="admission-nav-button" onClick={onDashboard}>Dashboard</button><button type="button" className="admission-nav-button active" aria-current="page">Admission</button><button type="button" className="admission-nav-button" onClick={onAttendance}>Attendance</button></nav>}<button className="admission-quiet" onClick={onSignOut}>Sign out</button></div></header>}
    {error && <div className="admission-alert error" role="alert">{error}</div>}{notice && <div className="admission-alert success" role="status">{notice}</div>}
    {canManageAdmissions ? <>
      <section className="admission-panel"><h2>Students and courses</h2><div className="admission-grid">
        <form onSubmit={addStudent}><h3>Add student</h3><input required placeholder="Student code" value={studentForm.student_code} onChange={e=>setStudentForm({...studentForm,student_code:e.target.value})}/><input required placeholder="Full name" value={studentForm.full_name} onChange={e=>setStudentForm({...studentForm,full_name:e.target.value})}/><input required placeholder="Phone" value={studentForm.phone} onChange={e=>setStudentForm({...studentForm,phone:e.target.value})}/><input type="email" placeholder="Email" value={studentForm.email} onChange={e=>setStudentForm({...studentForm,email:e.target.value})}/>{possibleStudentMatches.length>0 && <div className="admission-autofill-warning"><strong>Possible duplicate student</strong>{possibleStudentMatches.map(s=><div key={s.id}>{s.student_code} — {s.full_name} · {s.phone||s.email||'No contact'}</div>)}</div>}{isAdmin ? <select required value={assignedStaffId} onChange={e=>setAssignedStaffId(e.target.value)}><option value="">Select responsible Staff</option>{staffOptions.map(person=><option key={person.user_id} value={person.user_id}>{person.display_name} ({person.email})</option>)}</select> : <p className="admission-muted">Responsible Staff: your signed-in account</p>}<button disabled={busy || (isAdmin && staffOptions.length===0)}>Save student</button>{isAdmin && staffOptions.length===0 && <small>No active Staff accounts available.</small>}</form>
        {isAdmin && <form onSubmit={addCourse}><h3>Add course</h3><input required placeholder="Course code" value={courseForm.course_code} onChange={e=>setCourseForm({...courseForm,course_code:e.target.value})}/><input required placeholder="Course name" value={courseForm.course_name} onChange={e=>setCourseForm({...courseForm,course_name:e.target.value})}/><input required type="number" min="0" step="0.01" placeholder="List fee" value={courseForm.list_fee} onChange={e=>setCourseForm({...courseForm,list_fee:e.target.value})}/><input type="number" min="1" step="1" placeholder="Duration days" value={courseForm.duration_days} onChange={e=>setCourseForm({...courseForm,duration_days:e.target.value})}/><button disabled={busy}>Save course</button></form>}
      </div></section>
            <section className="admission-panel"><h2>Create admission</h2><form className="admission-grid" onSubmit={createAdmission}>
        <input required placeholder="Admission number" value={admissionForm.admission_number} onChange={e=>setAdmissionForm({...admissionForm,admission_number:e.target.value})}/>
        <div className="admission-field-with-search"><input placeholder="Search student code, name, phone or email" value={studentSearch} onChange={e=>setStudentSearch(e.target.value)}/><select required value={admissionForm.student_id} onChange={e=>setAdmissionForm({...admissionForm,student_id:e.target.value})}><option value="">Choose existing student</option>{filteredStudents.map(s=><option key={s.id} value={s.id}>{s.student_code} — {s.full_name}</option>)}</select>{selectedAdmissionStudent && <div className="admission-autofill-summary"><strong>Student details</strong><span>{selectedAdmissionStudent.full_name} · {selectedAdmissionStudent.student_code}</span><small>{selectedAdmissionStudent.phone||'No phone'} · {selectedAdmissionStudent.email||'No email'}</small></div>}</div>
        <div className="admission-field-with-search"><input placeholder="Search active course" value={courseSearch} onChange={e=>setCourseSearch(e.target.value)}/><select required value={admissionForm.course_id} onChange={e=>{const c=courses.find(x=>x.id===e.target.value);const fee=c?String(c.list_fee):'';const end=c?.duration_days&&admissionForm.admission_date?(()=>{const dt=new Date(admissionForm.admission_date+'T12:00:00');dt.setDate(dt.getDate()+Number(c.duration_days));return dt.toISOString().slice(0,10)})():'';setAdmissionForm({...admissionForm,course_id:e.target.value,course_fee:fee,expected_end_date:end});setSchedule(c&&Number(c.list_fee)>0?[{installment_number:1,amount_due:fee,due_date:admissionForm.admission_date,installment_label:'Installment 1'}]:emptySchedule)}}><option value="">Choose active course</option>{filteredCourses.map(c=><option key={c.id} value={c.id}>{c.course_code} — {c.course_name}</option>)}</select>{selectedAdmissionCourse && <div className="admission-autofill-summary"><strong>Course defaults</strong><span>Standard fee ₹{Number(selectedAdmissionCourse.list_fee||0).toLocaleString('en-IN')}</span><small>Duration: {selectedAdmissionCourse.duration_days||'Not set'} days. Admission fee is editable.</small></div>}</div>
        <input required type="date" value={admissionForm.admission_date} onChange={e=>{const date=e.target.value;const c=selectedAdmissionCourse;const end=c?.duration_days?(()=>{const dt=new Date(date+'T12:00:00');dt.setDate(dt.getDate()+Number(c.duration_days));return dt.toISOString().slice(0,10)})():admissionForm.expected_end_date;setAdmissionForm({...admissionForm,admission_date:date,expected_end_date:end});if(schedule.length===1)setSchedule([{...schedule[0],due_date:date}])}}/>
        <input required type="number" min="0" step="0.01" placeholder="Admission fee (editable)" value={admissionForm.course_fee} onChange={e=>{const fee=e.target.value;setAdmissionForm({...admissionForm,course_fee:fee});if(schedule.length===1)setSchedule([{...schedule[0],amount_due:fee}])}}/><input type="date" aria-label="Expected end date" value={admissionForm.expected_end_date} onChange={e=>setAdmissionForm({...admissionForm,expected_end_date:e.target.value})}/>
        {Number(admissionForm.course_fee)>0 && <div className="schedule-editor"><h3>Installments</h3>{schedule.map((row,i)=><div className="schedule-row" key={i}><input aria-label="Installment label" placeholder="Label" value={row.installment_label} onChange={e=>setSchedule(schedule.map((x,j)=>j===i?{...x,installment_label:e.target.value}:x))}/><input aria-label="Amount due" required type="number" min="0.01" step="0.01" placeholder="Amount" value={row.amount_due} onChange={e=>setSchedule(schedule.map((x,j)=>j===i?{...x,amount_due:e.target.value}:x))}/><input aria-label="Due date" required type="date" value={row.due_date} onChange={e=>setSchedule(schedule.map((x,j)=>j===i?{...x,due_date:e.target.value}:x))}/>{schedule.length>1&&<button type="button" className="admission-quiet" onClick={()=>setSchedule(schedule.filter((_,j)=>j!==i))}>Remove</button>}</div>)}<button type="button" className="admission-quiet" onClick={()=>setSchedule([...schedule,{installment_number:schedule.length+1,amount_due:'',due_date:'',installment_label:`Installment ${schedule.length+1}`}])}>Add installment</button></div>}
        <button disabled={busy || !students.length || !courses.length}>Create admission</button>
      </form></section>
      <section className="admission-panel"><h2>Record receipt and allocate</h2><div className="admission-grid"><form onSubmit={addReceipt}><h3>New receipt</h3><select required value={receiptForm.admission_id} onChange={e=>setReceiptForm({...receiptForm,admission_id:e.target.value})}><option value="">Choose admission</option>{admissions.filter(a=>a.status!=='cancelled').map(a=><option key={a.id} value={a.id}>{a.admission_number} — {a.students?.full_name||''} — {a.courses?.course_name||''}</option>)}</select>{selectedReceiptAdmission && <div className="admission-autofill-summary"><strong>Receipt linked to admission</strong><span>{selectedReceiptAdmission.students?.full_name||'Student'} · {selectedReceiptAdmission.courses?.course_name||'Course'}</span><small>Course fee ₹{Number(selectedReceiptAdmission.course_fee||0).toLocaleString('en-IN')}</small></div>}<input required placeholder="Receipt number" value={receiptForm.receipt_number} onChange={e=>setReceiptForm({...receiptForm,receipt_number:e.target.value})}/><input required type="number" min="0.01" step="0.01" placeholder="Amount received" value={receiptForm.amount_received} onChange={e=>setReceiptForm({...receiptForm,amount_received:e.target.value})}/><select value={receiptForm.payment_mode} onChange={e=>setReceiptForm({...receiptForm,payment_mode:e.target.value})}>{['cash','upi','bank_transfer','card','cheque','other'].map(x=><option key={x}>{x}</option>)}</select><input placeholder="Transaction reference" value={receiptForm.transaction_reference} onChange={e=>setReceiptForm({...receiptForm,transaction_reference:e.target.value})}/><button disabled={busy}>Record receipt</button></form>
        <form onSubmit={allocate}><h3>Allocate receipt</h3><select required value={allocationForm.payment_id} onChange={e=>setAllocationForm({payment_id:e.target.value,fee_due_id:'',amount:''})}><option value="">Choose receipt</option>{payments.filter(p=>{const a=admissions.find(x=>x.id===p.admission_id);return a&&a.status!=='cancelled'}).map(p=><option key={p.id} value={p.id}>{p.receipt_number} — ₹{p.amount_received}</option>)}</select>{selectedPayment && <div className="admission-autofill-summary"><strong>Receipt balance</strong><span>₹{receiptRemaining.toLocaleString('en-IN')} remaining</span><small>{admissions.find(a=>a.id===selectedPayment.admission_id)?.admission_number||''}</small></div>}<select required value={allocationForm.fee_due_id} onChange={e=>{const d=dues.find(x=>x.fee_due_id===e.target.value);const max=Math.min(receiptRemaining,Number(d?.balance_amount||0));setAllocationForm({...allocationForm,fee_due_id:e.target.value,amount:max>0?max.toFixed(2):''})}}><option value="">Choose outstanding installment</option>{dues.filter(d=>selectedPayment&&d.admission_id===selectedPayment.admission_id&&Number(d.balance_amount)>0).map(d=><option key={d.fee_due_id} value={d.fee_due_id}>#{d.installment_number} {d.installment_label||''} · balance ₹{d.balance_amount}</option>)}</select>{selectedDue && <div className="admission-autofill-summary"><strong>Installment balance</strong><span>₹{dueRemaining.toLocaleString('en-IN')}</span><small>Maximum allocation ₹{allocationMaximum.toLocaleString('en-IN')}</small></div>}<input required type="number" min="0.01" step="0.01" placeholder="Amount" value={allocationForm.amount} onChange={e=>setAllocationForm({...allocationForm,amount:e.target.value})}/><button disabled={busy}>Allocate payment</button></form></div></section>
      <section className="admission-panel admission-export-panel"><div className="admission-export-heading"><div><h2>Admissions</h2><p className="admission-note">Export the admission register and fee summary. Excel also includes receipts and payment allocations.</p><input className="admission-search" placeholder="Search admission, student or course" value={admissionSearch} onChange={e=>setAdmissionSearch(e.target.value)}/></div><div className="admission-export-actions"><button type="button" className="admission-quiet" onClick={exportAdmissionCsv}>Export CSV</button><button type="button" className="admission-export-primary" onClick={exportAdmissionWorkbook}>Export Excel (.xlsx)</button></div></div><div className="admission-table-wrap"><table><thead><tr><th>Admission</th><th>Student</th><th>Course</th><th>Course fee</th><th>Paid</th><th>Balance</th><th>Status</th></tr></thead><tbody>{filteredAdmissions.map(a=>{const ds=dues.filter(d=>d.admission_id===a.id);const paid=ds.reduce((n,d)=>n+Number(d.paid_amount||0),0);const bal=ds.reduce((n,d)=>n+Number(d.balance_amount||0),0);return <tr key={a.id}><td>{a.admission_number}</td><td>{a.students?.full_name||a.student_id}</td><td>{a.courses?.course_name||a.course_id}</td><td>₹{Number(a.course_fee||0).toLocaleString('en-IN')}</td><td>₹{paid.toLocaleString('en-IN')}</td><td>₹{bal.toLocaleString('en-IN')}</td><td>{a.status}</td></tr>})}</tbody></table></div></section>
       <section className="admission-panel"><h2>Allocation ledger</h2><div className="admission-table-wrap"><table><thead><tr><th>Admission</th><th>Student</th><th>Course</th><th>Receipt</th><th>Installment</th><th>Type</th><th>Amount</th><th>Created</th></tr></thead><tbody>{allocations.map(x=>{const a=admissions.find(v=>v.id===x.admission_id);const d=dues.find(v=>v.fee_due_id===x.fee_due_id);return <tr key={x.id}><td>{a?.admission_number||x.admission_id}</td><td>{a?.students?.full_name||'—'}</td><td>{a?.courses?.course_name||'—'}</td><td>{payments.find(p=>p.id===x.payment_id)?.receipt_number||x.payment_id}</td><td>{d?.installment_label||d?.installment_number||'—'}</td><td>{x.entry_type}</td><td>₹{Number(x.amount_allocated||0).toLocaleString('en-IN')}</td><td>{x.created_at}</td></tr>})}</tbody></table></div></section>{isAdmin && <section className="admission-panel"><h2>Student responsibility history</h2><div className="admission-table-wrap"><table><thead><tr><th>Student</th><th>Responsible Staff</th><th>Assigned by</th><th>Assigned at</th><th>Status</th></tr></thead><tbody>{responsibilityHistory.map(item=><tr key={item.assignment_id}><td>{item.student_code} — {item.student_name}</td><td>{item.staff_name} ({item.staff_email})</td><td>{item.assigned_by_email || "—"}</td><td>{new Date(item.assigned_at).toLocaleString()}</td><td>{item.unassigned_at ? "Previous assignment" : "Active"}</td></tr>)}</tbody></table>{responsibilityHistory.length===0 && <p>No assignment history yet.</p>}</div></section>}
      {isAdmin && <section className="admission-panel"><h2>Receipt corrections</h2><form className="admission-grid" onSubmit={recordReceiptCorrection}><select required value={correctionForm.payment_id} onChange={e=>setCorrectionForm({...correctionForm,payment_id:e.target.value})}><option value="">Choose original receipt</option>{payments.map(p=><option key={p.id} value={p.id}>{p.receipt_number}</option>)}</select><select value={correctionForm.correction_type} onChange={e=>setCorrectionForm({...correctionForm,correction_type:e.target.value})}><option value="data_correction">Data correction</option><option value="void_evidence">Void evidence</option><option value="refund_evidence">Refund evidence</option></select><input required placeholder="Reason" value={correctionForm.reason} onChange={e=>setCorrectionForm({...correctionForm,reason:e.target.value})}/><input placeholder="Replacement receipt ID (optional)" value={correctionForm.replacement_payment_id} onChange={e=>setCorrectionForm({...correctionForm,replacement_payment_id:e.target.value})}/><textarea aria-label="Correction details JSON" value={correctionForm.details} onChange={e=>setCorrectionForm({...correctionForm,details:e.target.value})}/><button disabled={busy}>Record correction event</button></form><p className="admission-note">This appends an audit event only; it never edits the receipt or records a cash refund.</p></section>}

    </> : <>
      <section className="admission-panel"><h2>Admission history</h2><div className="admission-table-wrap"><table><thead><tr><th>Admission</th><th>Course</th><th>Date</th><th>Course fee</th><th>Status</th></tr></thead><tbody>{admissions.map(a=><tr key={a.id}><td>{a.admission_number}</td><td>{a.courses?.course_name||'—'}</td><td>{a.admission_date}</td><td>{a.course_fee}</td><td>{a.status}</td></tr>)}</tbody></table></div></section>
      <section className="admission-panel"><h2>Fee schedule and balance</h2><div className="admission-table-wrap"><table><thead><tr><th>Installment</th><th>Due date</th><th>Due</th><th>Paid</th><th>Balance</th><th>Status</th></tr></thead><tbody>{visibleDues.map(d=><tr key={d.fee_due_id}><td>{d.installment_label||d.installment_number}</td><td>{d.due_date}</td><td>{d.amount_due}</td><td>{d.paid_amount}</td><td>{d.balance_amount}</td><td>{d.status}</td></tr>)}</tbody></table></div></section>
      <section className="admission-panel"><h2>Receipts</h2><div className="admission-table-wrap"><table><thead><tr><th>Receipt</th><th>Date</th><th>Mode</th><th>Amount</th></tr></thead><tbody>{visiblePayments.map(p=><tr key={p.id}><td>{p.receipt_number}</td><td>{new Date(p.payment_date).toLocaleDateString()}</td><td>{p.payment_mode}</td><td>{p.amount_received}</td></tr>)}</tbody></table></div></section>
       <section className="admission-panel"><h2>Allocation history</h2><div className="admission-table-wrap"><table><thead><tr><th>Type</th><th>Amount</th><th>Created</th></tr></thead><tbody>{visibleAllocations.map(a=><tr key={a.id}><td>{a.entry_type}</td><td>{a.amount_allocated}</td><td>{a.created_at}</td></tr>)}</tbody></table></div></section>
    </>}
  </main>;
}
