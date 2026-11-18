import React, { useCallback, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import './accounts.css';

const money = value => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(value || 0));
const dateLabel = value => value ? new Date(value).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }) : '—';
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

export default function AccountsModule({ supabase, session, onBack, onBackLabel = 'Back to Dashboard' }) {
  const role = session?.user?.app_metadata?.role;
  const isAdmin = role === 'admin';
  const isAccounts = role === 'accounts';
  const [tab, setTab] = useState('overview');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [admissions, setAdmissions] = useState([]);
  const [students, setStudents] = useState([]);
  const [courses, setCourses] = useState([]);
  const [payments, setPayments] = useState([]);
  const [dues, setDues] = useState([]);
  const [allocations, setAllocations] = useState([]);
  const [corrections, setCorrections] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [expenseSchemaReady, setExpenseSchemaReady] = useState(false);
  const [reviewNote, setReviewNote] = useState('');
  const [bankRows, setBankRows] = useState([]);
  const [expenseForm, setExpenseForm] = useState({ expense_date: today(), party: '', purpose: '', category: 'Office', amount: '', mode: 'cash', invoice_ref: '', approval_status: 'pending', bank_upi_ref: '', gst_applicable: false, document_status: 'pending', status: 'draft', remarks: '' });
  const [bankForm, setBankForm] = useState({ transaction_date: today(), description: '', amount: '', direction: 'debit', payment_mode: 'bank_transfer', transaction_reference: '' });

  const refresh = useCallback(async () => {
    if (!supabase) return;
    setBusy(true); setError(''); setNotice('');
    const pageSize = 1000;
    const fetchAll = async (buildQuery, orders) => {
      const rows = [];
      for (let offset = 0; ; offset += pageSize) {
        let query = buildQuery();
        for (const order of orders) query = query.order(order.column, { ascending: order.ascending });
        const { data, error: queryError } = await query.range(offset, offset + pageSize - 1);
        if (queryError) throw queryError;
        const batch = data || [];
        rows.push(...batch);
        if (batch.length < pageSize) return rows;
      }
    };
    try {
      const [a, p, d, l, c, e, b, s, courses] = await Promise.all([
        fetchAll(() => supabase.from('admissions').select('id,admission_number,student_id,course_id,admission_date,course_fee,status,expected_end_date'), [{ column: 'admission_date', ascending: false }, { column: 'id', ascending: true }]),
        fetchAll(() => supabase.from('payments').select('id,receipt_number,admission_id,student_id,amount_received,payment_date,payment_mode,transaction_reference,remarks'), [{ column: 'payment_date', ascending: false }, { column: 'id', ascending: true }]),
        fetchAll(() => supabase.from('v_fee_due_balances').select('fee_due_id,admission_id,installment_number,installment_label,due_date,amount_due,paid_amount,balance_amount,status'), [{ column: 'due_date', ascending: true }, { column: 'fee_due_id', ascending: true }]),
        fetchAll(() => supabase.from('payment_allocations').select('id,payment_id,fee_due_id,admission_id,entry_type,amount_allocated,created_at'), [{ column: 'created_at', ascending: false }, { column: 'id', ascending: true }]),
        fetchAll(() => supabase.from('payment_receipt_corrections').select('id,payment_id,correction_type,reason,replacement_payment_id,created_at'), [{ column: 'created_at', ascending: false }, { column: 'id', ascending: true }]),
        fetchAll(() => supabase.from('expenses').select('*'), [{ column: 'expense_date', ascending: false }, { column: 'id', ascending: true }]),
        fetchAll(() => supabase.from('bank_statement_entries').select('*'), [{ column: 'transaction_date', ascending: false }, { column: 'id', ascending: true }]),
        fetchAll(() => supabase.from('v_accounts_student_reference').select('id,student_code,full_name'), [{ column: 'full_name', ascending: true }, { column: 'id', ascending: true }]),
        fetchAll(() => supabase.from('courses').select('id,course_code,course_name'), [{ column: 'course_name', ascending: true }, { column: 'id', ascending: true }]),
      ]);
      setAdmissions(a); setPayments(p); setDues(d); setAllocations(l); setCorrections(c);
      setExpenses(e); setBankRows(b); setStudents(s); setCourses(courses);
      setExpenseSchemaReady(true);
    } catch (loadError) {
      setAdmissions([]); setPayments([]); setDues([]); setAllocations([]); setCorrections([]);
      setExpenses([]); setBankRows([]); setStudents([]); setCourses([]);
      setExpenseSchemaReady(false);
      setError(`Finance data could not be loaded completely: ${loadError?.message || 'Unknown error'}`);
    } finally {
      setBusy(false);
    }
  }, [supabase]);

  useEffect(() => { refresh(); }, [refresh]);

  const admissionById = useMemo(() => new Map(admissions.map(row => [row.id, row])), [admissions]);
  const studentById = useMemo(() => new Map(students.map(row => [row.id, row])), [students]);
  const courseById = useMemo(() => new Map(courses.map(row => [row.id, row])), [courses]);
  const paymentById = useMemo(() => new Map(payments.map(row => [row.id, row])), [payments]);
  const totalCollections = payments.reduce((sum, row) => sum + Number(row.amount_received || 0), 0);
  const totalOutstanding = dues.reduce((sum, row) => sum + Math.max(0, Number(row.balance_amount || 0)), 0);
  const approvedExpenses = expenses.filter(row => row.status === 'posted' && row.approval_status === 'approved');
  const totalExpenses = approvedExpenses.reduce((sum, row) => sum + Number(row.amount || 0), 0);
  const pendingExpenseCount = expenses.filter(row => row.approval_status === 'pending' && row.status === 'submitted').length;
  const approvedExpenseCount = expenses.filter(row => row.approval_status === 'approved').length;
  const rejectedExpenseCount = expenses.filter(row => row.approval_status === 'rejected').length;
  const netResult = totalCollections - totalExpenses;
  const unmatchedBank = bankRows.filter(row => row.match_status === 'unmatched').length;

  async function saveExpense(event) {
    event.preventDefault();
    if (!isAdmin && !isAccounts) return;
    if (!(Number(expenseForm.amount) > 0)) { setError('Enter an expense amount greater than zero.'); return; }
    setBusy(true); setError(''); setNotice('');
    const payload = { ...expenseForm, amount: Number(expenseForm.amount), approval_status: 'pending', status: 'submitted', created_by: session.user.id };
    delete payload.rejection_reason;
    // Return the persisted row so the UI never reports success based only on an HTTP status.
    const { data: insertedExpense, error: saveError } = await supabase
      .from('expenses')
      .insert(payload)
      .select('id, expense_date, party, purpose, category, amount, mode, approval_status, status, created_by, created_at')
      .single();
    if (saveError) {
      setBusy(false);
      setError(`Expense submission failed: ${saveError.message}`);
      return;
    }
    if (!insertedExpense?.id ||
        insertedExpense.created_by !== session.user.id ||
        insertedExpense.approval_status !== 'pending' ||
        insertedExpense.status !== 'submitted') {
      setBusy(false);
      setError('The server accepted the submission but did not return a verifiable pending expense. Do not submit it again until the register is refreshed.');
      return;
    }

    // Verify visibility through the same authenticated client used by the Admin approval workflow.
    const { data: visibleExpense, error: verifyError } = await supabase
      .from('expenses')
      .select('id, created_by, approval_status, status')
      .eq('id', insertedExpense.id)
      .maybeSingle();
    if (verifyError || !visibleExpense ||
        visibleExpense.created_by !== session.user.id ||
        visibleExpense.approval_status !== 'pending' ||
        visibleExpense.status !== 'submitted') {
      setBusy(false);
      setError(verifyError
        ? `Expense ${insertedExpense.id} was created, but register verification failed: ${verifyError.message}`
        : `Expense ${insertedExpense.id} was created, but is not visible in the expense register. Contact Admin; do not resubmit.`);
      await refresh();
      return;
    }

    setExpenseForm({ ...expenseForm, party: '', purpose: '', amount: '', invoice_ref: '', bank_upi_ref: '', remarks: '' });
    await refresh();
    setBusy(false);
    setNotice(`Expense ${insertedExpense.id} was saved and verified as pending Admin approval. It will not enter financial reports until approved and posted.`);
  }


  async function reviewExpense(expense, decision) {
    if (!isAdmin || expense.created_by === session.user.id) {
      setError('A different Admin must review an expense entered by you.');
      return;
    }
    if (decision === 'rejected' && !reviewNote.trim()) {
      setError('Enter a rejection reason before rejecting this expense.');
      return;
    }
    setBusy(true); setError(''); setNotice('');
    const { data: reviewedExpense, error: reviewError } = await supabase.from('expenses').update({
      approval_status: decision,
      reviewed_by: session.user.id,
      reviewed_at: new Date().toISOString(),
      rejection_reason: decision === 'rejected' ? reviewNote.trim() : null
    }).eq('id', expense.id).eq('approval_status', 'pending').eq('status', 'submitted')
      .select('id,approval_status,reviewed_by,status').maybeSingle();
    setBusy(false);
    if (reviewError || !reviewedExpense || reviewedExpense.approval_status !== decision || reviewedExpense.reviewed_by !== session.user.id) {
      setError(reviewError ? reviewError.message : 'Expense review was not returned as verified. Refresh the register before retrying.');
      await refresh();
      return;
    }
    setReviewNote('');
    setNotice(decision === 'approved' ? 'Expense approved. It can now be posted.' : 'Expense rejected with the recorded reason.');
    await refresh();
  }

  async function postExpense(expense) {
    if (!isAdmin || expense.created_by === session.user.id || expense.approval_status !== 'approved') return;
    setBusy(true); setError(''); setNotice('');
    const { data: postedExpense, error: postError } = await supabase.from('expenses').update({ status: 'posted' })
      .eq('id', expense.id).eq('approval_status', 'approved').eq('status', 'submitted')
      .select('id,approval_status,status').maybeSingle();
    setBusy(false);
    if (postError || !postedExpense || postedExpense.status !== 'posted' || postedExpense.approval_status !== 'approved') {
      setError(postError ? postError.message : 'Expense posting was not returned as verified. Refresh before retrying.');
      await refresh();
      return;
    }
    setNotice('Approved expense posted to management reports.');
    await refresh();
  }

  async function saveBankEntry(event) {
    event.preventDefault();
    if (!isAdmin) return;
    if (!(Number(bankForm.amount) > 0)) { setError('Enter a transaction amount greater than zero.'); return; }
    setBusy(true); setError(''); setNotice('');
    const { data: insertedBank, error: saveError } = await supabase.from('bank_statement_entries').insert({
      ...bankForm, amount: Number(bankForm.amount), created_by: session.user.id, match_status: 'unmatched'
    }).select('id,created_by,match_status').single();
    if (saveError) { setBusy(false); setError(saveError.message); return; }
    const { data: verifiedBank, error: verifyBankError } = await supabase.from('bank_statement_entries')
      .select('id,created_by,match_status').eq('id', insertedBank?.id).maybeSingle();
    setBusy(false);
    if (verifyBankError || !verifiedBank || verifiedBank.created_by !== session.user.id || verifiedBank.match_status !== 'unmatched') {
      setError(verifyBankError ? `Statement entry was created but verification failed: ${verifyBankError.message}` : 'Statement entry may have been created but could not be verified. Refresh before retrying.');
      await refresh();
      return;
    }
    setNotice('Bank statement entry saved and verified for reconciliation.');
    setBankForm({ ...bankForm, description: '', amount: '', transaction_reference: '' });
    await refresh();
  }

  function exportReport() {
    const workbook = XLSX.utils.book_new();
    const addSheet = (name, rows) => {
      const sheet = XLSX.utils.json_to_sheet(rows);
      XLSX.utils.book_append_sheet(workbook, sheet, name);
    };
    addSheet('Collections', payments.map(p => ({
      Receipt: p.receipt_number, Date: p.payment_date, Admission: admissionById.get(p.admission_id)?.admission_number || '',
      Student: studentById.get(admissionById.get(p.admission_id)?.student_id)?.full_name || '', Mode: p.payment_mode,
      Amount: Number(p.amount_received || 0), Reference: p.transaction_reference || ''
    })));
    addSheet('Outstanding', dues.map(d => ({
      Admission: admissionById.get(d.admission_id)?.admission_number || '',
      Student: studentById.get(admissionById.get(d.admission_id)?.student_id)?.full_name || '',
      Installment: d.installment_label || d.installment_number, DueDate: d.due_date,
      Due: Number(d.amount_due || 0), Paid: Number(d.paid_amount || 0), Balance: Number(d.balance_amount || 0)
    })));
    addSheet('Expenses', expenses.map(e => ({
      Date: e.expense_date, Party: e.party, Purpose: e.purpose, Category: e.category,
      Amount: Number(e.amount || 0), Mode: e.mode, Approval: e.approval_status, Status: e.status
    })));
    addSheet('Payment Allocations', allocations.map(x => ({
      Receipt: paymentById.get(x.payment_id)?.receipt_number || '', Admission: admissionById.get(x.admission_id)?.admission_number || '',
      EntryType: x.entry_type, Amount: Number(x.amount_allocated || 0), FeeDueId: x.fee_due_id || '', CreatedAt: x.created_at
    })));
    addSheet('Receipt Corrections', corrections.map(c => ({
      PaymentId: c.payment_id, Type: c.correction_type, Reason: c.reason, ReplacementPaymentId: c.replacement_payment_id || '', CreatedAt: c.created_at
    })));
    addSheet('Bank Statement', bankRows.map(r => ({
      Date: r.transaction_date, Description: r.description, Reference: r.transaction_reference || '',
      Direction: r.direction, Amount: Number(r.amount || 0), MatchStatus: r.match_status
    })));
    XLSX.writeFile(workbook, 'amaze-accounts-report.xlsx');
  }

  if (!isAdmin && !isAccounts) return <main className="accounts-page"><h1>Accounts access unavailable</h1><p>This workspace is limited to Admin and Accounts roles.</p></main>;
  const tabs = [
    ['overview','Overview'], ['collections','Collections'], ['outstanding','Outstanding'],
    ['expenses','Expenses'], ['profit-loss','Profit & Loss'], ['reconciliation','Bank Reconciliation'], ['reports','Reports']
  ];

  return <main className="accounts-page">
    <header className="accounts-header">
      <div><p className="accounts-eyebrow">AMAZE ACCOUNTS</p><h1>Accounts Dashboard</h1><p>Financial operations, expense control and reporting</p></div>
      <div className="accounts-header-actions"><button className="accounts-button quiet" onClick={onBack}>{onBackLabel}</button><button className="accounts-button" onClick={refresh} disabled={busy}>Refresh</button></div>
    </header>
    {error && <div className="accounts-alert error" role="alert">{error}</div>}
    {notice && <div className="accounts-alert" role="status">{notice}</div>}
    
    <nav className="accounts-tabs" aria-label="Accounts modules">{tabs.map(([key,label])=><button key={key} className={tab===key?'active':''} onClick={()=>setTab(key)}>{label}</button>)}</nav>
    {tab==='overview' && (isAccounts ? <>
      <section className="accounts-kpis">
        <article><span>Expenses submitted</span><strong>{expenses.length}</strong><small>Your accessible expense register</small></article>
        <article><span>Pending approval</span><strong>{pendingExpenseCount}</strong><small>Awaiting Admin review</small></article>
        <article><span>Approved expenses</span><strong>{approvedExpenseCount}</strong><small>Reviewed by Admin</small></article>
        <article><span>Rejected expenses</span><strong>{rejectedExpenseCount}</strong><small>Review outcome recorded</small></article>
      </section>
      <section className="accounts-panel"><div className="accounts-panel-heading"><div><h2>Accounts workspaces</h2><p>Open the expense register or view modules awaiting separate finance permissions.</p></div></div><div className="accounts-module-grid">
        <button onClick={()=>setTab('expenses')}><strong>Expenses</strong><span>Manually enter expenses and track Admin approval</span><b>Open module →</b></button>
        {tabs.slice(1).map(([key,label])=><button key={key} onClick={()=>setTab(key)}><strong>{label}</strong><span>{key==='collections'?'Receipt register and payment modes':key==='outstanding'?'Installments and balances':key==='expenses'?'Expense register and approvals':key==='profit-loss'?'Management operating summary':key==='reconciliation'?'Bank statement register':'Exports and audit history'}</span><b>Open module →</b></button>)}
      </div></section>
    </> : <>
      <section className="accounts-kpis">
        <article><span>Total collections</span><strong>{money(totalCollections)}</strong><small>Recorded receipts</small></article>
        <article><span>Outstanding fees</span><strong>{money(totalOutstanding)}</strong><small>Open installment balances</small></article>
        <article><span>Approved expenses</span><strong>{money(totalExpenses)}</strong><small>Posted expenses only</small></article>
        <article><span>Net operating result</span><strong>{money(netResult)}</strong><small>Collections less approved expenses</small></article>
      </section>
      <section className="accounts-panel"><div className="accounts-panel-heading"><div><h2>Financial workspaces</h2><p>Open a module to review its register and controls.</p></div></div><div className="accounts-module-grid">{tabs.slice(1).map(([key,label])=><button key={key} onClick={()=>setTab(key)}><strong>{label}</strong><span>{key==='collections'?'Receipts and payment modes':key==='outstanding'?'Installments and overdue balances':key==='expenses'?'Expense register and approvals':key==='profit-loss'?'Income and operating result':key==='reconciliation'?'Statement matching and exceptions':'Exports and audit history'}</span><b>Open module →</b></button>)}</div></section>
    </>)}
    {tab==='collections' && <section className="accounts-panel"><div className="accounts-panel-heading"><div><h2>Collections register</h2><p>Receipt history is read from the existing payments ledger.</p></div><strong>{money(totalCollections)}</strong></div><div className="accounts-table-wrap"><table><thead><tr><th>Receipt</th><th>Date</th><th>Student</th><th>Admission</th><th>Mode</th><th>Amount</th><th>Reference</th></tr></thead><tbody>{payments.map(p=><tr key={p.id}><td>{p.receipt_number}</td><td>{dateLabel(p.payment_date)}</td><td>{studentById.get(admissionById.get(p.admission_id)?.student_id || p.student_id)?.full_name || '—'}</td><td>{admissionById.get(p.admission_id)?.admission_number || '—'}</td><td>{p.payment_mode}</td><td>{money(p.amount_received)}</td><td>{p.transaction_reference || '—'}</td></tr>)}</tbody></table>{!payments.length&&<p className="accounts-empty">No receipts found.</p>}</div></section>}
    {tab==='outstanding' && <section className="accounts-panel"><div className="accounts-panel-heading"><div><h2>Outstanding fee register</h2><p>Installment balances come from the existing fee balance view.</p></div><strong>{money(totalOutstanding)}</strong></div><div className="accounts-table-wrap"><table><thead><tr><th>Student</th><th>Admission</th><th>Installment</th><th>Due date</th><th>Due</th><th>Paid</th><th>Balance</th></tr></thead><tbody>{dues.filter(d=>Number(d.balance_amount||0)>0).map(d=><tr key={d.fee_due_id}><td>{studentById.get(admissionById.get(d.admission_id)?.student_id)?.full_name||'—'}</td><td>{admissionById.get(d.admission_id)?.admission_number||'—'}</td><td>{d.installment_label||d.installment_number||'—'}</td><td>{dateLabel(d.due_date)}</td><td>{money(d.amount_due)}</td><td>{money(d.paid_amount)}</td><td>{money(d.balance_amount)}</td></tr>)}</tbody></table>{!dues.length&&<p className="accounts-empty">No installment balances found.</p>}</div></section>}
    {tab==='expenses' && <section className="accounts-panel"><div className="accounts-panel-heading"><div><h2>Expense register</h2><p>Separate expense ledger; it does not alter student receipts or fee balances.</p></div><strong>{money(totalExpenses)}</strong></div>{(isAdmin||isAccounts)&&expenseSchemaReady&&<form className="accounts-form" onSubmit={saveExpense}><label>Date<input type="date" required value={expenseForm.expense_date} onChange={e=>setExpenseForm({...expenseForm,expense_date:e.target.value})}/></label><label>Party<input required value={expenseForm.party} onChange={e=>setExpenseForm({...expenseForm,party:e.target.value})} placeholder="Vendor / payee"/></label><label>Purpose<input required value={expenseForm.purpose} onChange={e=>setExpenseForm({...expenseForm,purpose:e.target.value})} placeholder="Expense purpose"/></label><label>Category<select required value={expenseForm.category} onChange={e=>setExpenseForm({...expenseForm,category:e.target.value})}>{['Rent','Salaries','Utilities','Internet & Mobile','Travel','Office Supplies','Training & Education','Marketing','Maintenance','Bank Charges','Taxes & Compliance','Other'].map(x=><option key={x}>{x}</option>)}</select></label><label>Amount<input required type="number" min="0.01" step="0.01" value={expenseForm.amount} onChange={e=>setExpenseForm({...expenseForm,amount:e.target.value})}/></label><label>Mode<select value={expenseForm.mode} onChange={e=>setExpenseForm({...expenseForm,mode:e.target.value})}>{['cash','upi','bank_transfer','card','cheque','other'].map(x=><option key={x} value={x}>{x.replace('_',' ')}</option>)}</select></label><label>Invoice reference<input value={expenseForm.invoice_ref} onChange={e=>setExpenseForm({...expenseForm,invoice_ref:e.target.value})}/></label><label>Bank / UPI reference<input value={expenseForm.bank_upi_ref} onChange={e=>setExpenseForm({...expenseForm,bank_upi_ref:e.target.value})}/></label><label>GST applicable<select value={String(expenseForm.gst_applicable)} onChange={e=>setExpenseForm({...expenseForm,gst_applicable:e.target.value==='true'})}><option value="false">No</option><option value="true">Yes</option></select></label><label>Document status<select value={expenseForm.document_status} onChange={e=>setExpenseForm({...expenseForm,document_status:e.target.value})}>{['pending','received','verified','not_applicable'].map(x=><option key={x}>{x}</option>)}</select></label><label>Approval workflow<input value="Submitted for Admin approval" readOnly /></label><label>Remarks<input value={expenseForm.remarks} onChange={e=>setExpenseForm({...expenseForm,remarks:e.target.value})}/></label><button className="accounts-button" disabled={busy}>Submit expense for approval</button></form>}<div className="accounts-table-wrap"><table><thead><tr><th>Date</th><th>Party</th><th>Purpose</th><th>Category</th><th>Amount</th><th>Mode</th><th>Approval</th><th>Status</th><th>Action</th></tr></thead><tbody>{expenses.map(e=><tr key={e.id}><td>{dateLabel(e.expense_date)}</td><td>{e.party}</td><td>{e.purpose}</td><td>{e.category}</td><td>{money(e.amount)}</td><td>{e.mode}</td><td>{e.approval_status}{e.rejection_reason ? ` · ${e.rejection_reason}` : ''}</td><td>{e.status}</td><td>{isAdmin && e.created_by !== session.user.id && e.status === 'submitted' && e.approval_status === 'pending' ? <div className="accounts-row-actions"><input aria-label="Review note" placeholder="Rejection reason" value={reviewNote} onChange={event=>setReviewNote(event.target.value)} /><button className="accounts-button" disabled={busy} onClick={()=>reviewExpense(e,'approved')}>Approve</button><button className="accounts-button danger" disabled={busy} onClick={()=>reviewExpense(e,'rejected')}>Reject</button></div> : isAdmin && e.created_by !== session.user.id && e.status === 'submitted' && e.approval_status === 'approved' ? <button className="accounts-button" disabled={busy} onClick={()=>postExpense(e)}>Post expense</button> : '—'}</td></tr>)}</tbody></table>{!expenseSchemaReady&&<p className="accounts-empty">Expense register migration is not installed yet. Manual entry is disabled until the database is ready.</p>}{expenseSchemaReady&&!expenses.length&&<p className="accounts-empty">No expenses have been entered yet.</p>}</div></section>}
    {tab==='profit-loss' && <section className="accounts-panel"><div className="accounts-panel-heading"><div><h2>Profit & Loss overview</h2><p>Operational summary based on recorded collections and approved, posted expenses.</p></div></div><div className="accounts-pl"><div><span>Collections</span><strong>{money(totalCollections)}</strong></div><div><span>Approved expenses</span><strong>{money(totalExpenses)}</strong></div><div><span>Net result</span><strong>{money(netResult)}</strong></div></div><p className="accounts-note">This is a management summary, not a statutory profit-and-loss statement. GST, accruals, refunds and non-cash adjustments require separate accounting treatment.</p></section>}
    {tab==='reconciliation' && <section className="accounts-panel"><div className="accounts-panel-heading"><div><h2>Bank reconciliation</h2><p>Record statement lines and match them against receipts or approved expenses.</p></div><strong>{unmatchedBank} unmatched</strong></div>{isAdmin&&<form className="accounts-form" onSubmit={saveBankEntry}><label>Date<input type="date" required value={bankForm.transaction_date} onChange={e=>setBankForm({...bankForm,transaction_date:e.target.value})}/></label><label>Description<input required value={bankForm.description} onChange={e=>setBankForm({...bankForm,description:e.target.value})}/></label><label>Amount<input type="number" min="0.01" step="0.01" required value={bankForm.amount} onChange={e=>setBankForm({...bankForm,amount:e.target.value})}/></label><label>Direction<select value={bankForm.direction} onChange={e=>setBankForm({...bankForm,direction:e.target.value})}><option value="debit">Debit</option><option value="credit">Credit</option></select></label><label>Mode<select value={bankForm.payment_mode} onChange={e=>setBankForm({...bankForm,payment_mode:e.target.value})}><option value="bank_transfer">Bank transfer</option><option value="upi">UPI</option><option value="cheque">Cheque</option><option value="card">Card</option><option value="other">Other</option></select></label><label>Transaction reference<input value={bankForm.transaction_reference} onChange={e=>setBankForm({...bankForm,transaction_reference:e.target.value})}/></label><button className="accounts-button" disabled={busy}>Add statement line</button></form>}<div className="accounts-table-wrap"><table><thead><tr><th>Date</th><th>Description</th><th>Reference</th><th>Direction</th><th>Amount</th><th>Match status</th></tr></thead><tbody>{bankRows.map(r=><tr key={r.id}><td>{dateLabel(r.transaction_date)}</td><td>{r.description}</td><td>{r.transaction_reference||'—'}</td><td>{r.direction}</td><td>{money(r.amount)}</td><td>{r.match_status}</td></tr>)}</tbody></table>{!bankRows.length&&<p className="accounts-empty">Bank statement schema is pending. Reconciliation remains inactive until the migration is installed.</p>}</div></section>}
    {tab==='reports' && <section className="accounts-panel"><div className="accounts-panel-heading"><div><h2>Accounts reports</h2><p>Export existing receipts, installment balances, expenses and receipt correction history.</p></div><button className="accounts-button" onClick={exportReport}>Export Excel workbook</button></div><div className="accounts-report-list"><p><strong>Collections:</strong> {payments.length} receipts · {money(totalCollections)}</p><p><strong>Outstanding:</strong> {dues.filter(d=>Number(d.balance_amount||0)>0).length} open installments · {money(totalOutstanding)}</p><p><strong>Allocations:</strong> {allocations.length} allocation ledger entries</p><p><strong>Receipt corrections:</strong> {corrections.length} correction events</p><p><strong>Expenses:</strong> {expenses.length} expense entries</p><p><strong>Bank statement:</strong> {bankRows.length} statement lines</p></div></section>}
    <footer className="accounts-footer">{role} view · Financial access is enforced by Supabase Row Level Security.</footer>
  </main>;
}
