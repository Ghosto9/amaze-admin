import React, { useCallback, useEffect, useState } from 'react';

const TABLE_LABELS = { students: 'Student', courses: 'Course', student_attendance: 'Student attendance', leave_requests: 'Leave request', attendance: 'Staff attendance' };

function recordLabel(row, table) {
  if (!row) return 'Record';
  if (table === 'students') return [row.student_code, row.full_name].filter(Boolean).join(' — ') || row.id;
  if (table === 'courses') return [row.course_code, row.course_name].filter(Boolean).join(' — ') || row.id;
  return row.id;
}

export default function ArchiveModule({ supabase, session, onBack }) {
  const [students, setStudents] = useState([]);
  const [courses, setCourses] = useState([]);
  const [archives, setArchives] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const isAdmin = session?.user?.app_metadata?.role === 'admin';

  const refresh = useCallback(async () => {
    if (!isAdmin || !supabase) return;
    setBusy(true); setError('');
    const [studentResult, courseResult, archiveResult] = await Promise.all([
      supabase.from('students').select('id,student_code,full_name,phone,email,auth_user_id').order('full_name').limit(500),
      supabase.from('courses').select('id,course_code,course_name,list_fee,is_active').order('course_name').limit(500),
      supabase.from('archived_records').select('id,source_table,source_record_id,record_snapshot,archive_reason,archived_by,archived_at,restored_by,restored_at').order('archived_at', { ascending: false }).limit(500)
    ]);
    setBusy(false);
    const firstError = studentResult.error || courseResult.error || archiveResult.error;
    if (firstError) { setError(firstError.message); return; }
    setStudents(studentResult.data || []);
    setCourses(courseResult.data || []);
    setArchives(archiveResult.data || []);
  }, [isAdmin, supabase]);

  useEffect(() => { refresh(); }, [refresh]);

  async function archiveRecord(table, row) {
    if (!isAdmin || busy) return;
    const label = recordLabel(row, table);
    if (!window.confirm(`Archive this ${TABLE_LABELS[table]}?\n\n${label}\n\nIt will be removed from the active register but can be restored by Admin.`)) return;
    const reason = window.prompt('Enter the reason for archiving this record:');
    if (reason === null) return;
    if (!reason.trim()) { setError('An archive reason is required.'); return; }
    setBusy(true); setError(''); setNotice('');
    const { data, error: actionError } = await supabase.rpc('admin_archive_record', {
      p_source_table: table,
      p_source_record_id: row.id,
      p_archive_reason: reason.trim()
    });
    setBusy(false);
    if (actionError) { setError(actionError.message); return; }
    setNotice(`${label} archived. Archive reference: ${data}`);
    await refresh();
  }

  async function restoreRecord(item) {
    if (!isAdmin || busy) return;
    const label = recordLabel(item.record_snapshot, item.source_table);
    if (!window.confirm(`Restore this archived record to the active register?\n\n${label}`)) return;
    setBusy(true); setError(''); setNotice('');
    const { data, error: actionError } = await supabase.rpc('admin_restore_record', { p_archive_id: item.id });
    setBusy(false);
    if (actionError) { setError(actionError.message); return; }
    setNotice(`${label} restored successfully. Record ID: ${data}`);
    await refresh();
  }

  if (!isAdmin) return <section className="table-card"><h2>Access restricted</h2><p>Only Admin can access archived records.</p></section>;

  return <main className="archive-workspace">
    <div className="page-heading">
      <div><p className="eyebrow">ADMIN CONTROL CENTRE</p><h1>Archive &amp; Recovery</h1><p className="subhead">Archive unused student and course records. Restore archived records when needed.</p></div>
      <button className="secondary" onClick={onBack}>Back to Admin Dashboard</button>
    </div>
    {error && <p className="message error" role="alert">{error}</p>}
    {notice && <p className="message success" role="status">{notice}</p>}
    <section className="table-card dashboard-role-panel">
      <div className="table-heading"><div><h2>Unused student records</h2><p>Only students without a login, admission, attendance or assignment history can be archived.</p></div><button className="secondary" onClick={refresh} disabled={busy}>Refresh</button></div>
      <div className="table-scroll"><table><thead><tr><th>Student code</th><th>Name</th><th>Phone</th><th>Email</th><th>Action</th></tr></thead><tbody>
        {students.length ? students.map(row=><tr key={row.id}><td>{row.student_code}</td><td>{row.full_name}</td><td>{row.phone || '—'}</td><td>{row.email || '—'}</td><td><button type="button" className="secondary" disabled={busy || Boolean(row.auth_user_id)} onClick={()=>archiveRecord('students',row)}>Archive</button>{row.auth_user_id && <small> Login-linked record</small>}</td></tr>) : <tr><td colSpan={5}>No active student records.</td></tr>}
      </tbody></table></div>
    </section>
    <section className="table-card dashboard-role-panel">
      <div className="table-heading"><div><h2>Unused course records</h2><p>Courses with any admission history cannot be archived. Deactivate those courses instead.</p></div></div>
      <div className="table-scroll"><table><thead><tr><th>Course code</th><th>Course name</th><th>List fee</th><th>Status</th><th>Action</th></tr></thead><tbody>
        {courses.length ? courses.map(row=><tr key={row.id}><td>{row.course_code}</td><td>{row.course_name}</td><td>₹{Number(row.list_fee || 0).toLocaleString('en-IN')}</td><td>{row.is_active ? 'Active' : 'Inactive'}</td><td><button type="button" className="secondary" disabled={busy} onClick={()=>archiveRecord('courses',row)}>Archive</button></td></tr>) : <tr><td colSpan={5}>No active course records.</td></tr>}
      </tbody></table></div>
    </section>
    <section className="table-card dashboard-role-panel">
      <div className="table-heading"><div><h2>Archived records</h2><p>Admin-only recovery history. Restored records remain in this history.</p></div><span className="record-count">{archives.length} entries</span></div>
      <div className="table-scroll"><table><thead><tr><th>Record type</th><th>Record</th><th>Reason</th><th>Archived at</th><th>Status</th><th>Action</th></tr></thead><tbody>
        {archives.length ? archives.map(item=><tr key={item.id}><td>{TABLE_LABELS[item.source_table] || item.source_table}</td><td>{recordLabel(item.record_snapshot,item.source_table)}</td><td>{item.archive_reason}</td><td>{new Date(item.archived_at).toLocaleString('en-IN')}</td><td>{item.restored_at ? `Restored ${new Date(item.restored_at).toLocaleString('en-IN')}` : 'Archived'}</td><td>{!item.restored_at ? <button type="button" className="secondary" disabled={busy} onClick={()=>restoreRecord(item)}>Restore</button> : '—'}</td></tr>) : <tr><td colSpan={6}>No archived records yet.</td></tr>}
      </tbody></table></div>
    </section>
    <section className="table-card dashboard-role-panel"><h2>Protected records</h2><p>Admissions, receipts, fee dues, payment allocations, expenses and bank reconciliation records cannot be archived through this screen. Use the relevant correction, cancellation, void or reversal workflow to preserve financial and operational history.</p></section>
  </main>;
}
