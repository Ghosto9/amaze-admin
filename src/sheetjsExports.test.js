import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';

function rowsToSheet(headers, rows) {
  const sheet = XLSX.utils.aoa_to_sheet([headers]);
  if (rows.length) {
    XLSX.utils.sheet_add_json(sheet, rows, { header: headers, skipHeader: true, origin: 'A2' });
  }
  return sheet;
}

test('SheetJS exposes every API used by Amaze exports', () => {
  for (const name of ['aoa_to_sheet', 'json_to_sheet', 'sheet_add_json', 'book_new',
    'book_append_sheet', 'sheet_to_csv', 'encode_cell']) {
    assert.equal(typeof XLSX.utils[name], 'function', name);
  }
  assert.equal(typeof XLSX.writeFile, 'function');
  assert.equal(typeof XLSX.write, 'function');
});

test('Attendance workbook preserves headers, Excel date serials and duration formats', () => {
  const data = [
    ['Staff name', 'Clock in', 'Clock out', 'Total attendance hours'],
    ['Sample Staff', 46300.5, 46300.875, 0.375],
  ];
  const sheet = XLSX.utils.aoa_to_sheet(data);
  for (const [cell, format] of [['B2', 'dd mmm yyyy, hh:mm:ss'], ['C2', 'dd mmm yyyy, hh:mm:ss'], ['D2', '[h]:mm:ss']]) {
    sheet[cell].z = format;
    assert.equal(sheet[cell].z, format);
  }
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Attendance');
  assert.deepEqual(book.SheetNames, ['Attendance']);
  assert.equal(sheet.A1.v, 'Staff name');
  assert.equal(sheet.B2.v, 46300.5);
  assert.equal(sheet.D2.v, 0.375);
  assert.ok(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }).length > 0);
});

test('Accounts report supports six named sheets, numeric amounts and empty datasets', () => {
  const book = XLSX.utils.book_new();
  const addSheet = (name, rows) => XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), name);
  addSheet('Collections', [{ Receipt: 'R-001', Amount: 1500 }]);
  addSheet('Outstanding', []);
  addSheet('Expenses', [{ Party: 'Vendor', Amount: 250 }]);
  addSheet('Receipt Corrections', []);
  addSheet('Profit and Loss', [{ Line: 'Net operating result', Amount: 1250 }]);
  addSheet('Bank Reconciliation', []);
  assert.deepEqual(book.SheetNames, ['Collections', 'Outstanding', 'Expenses', 'Receipt Corrections', 'Profit and Loss', 'Bank Reconciliation']);
  assert.equal(book.Sheets.Collections.B2.v, 1500);
  assert.equal(book.Sheets.Expenses.B2.v, 250);
  assert.equal(book.Sheets['Profit and Loss'].B2.v, 1250);
  assert.equal(book.Sheets.Outstanding['!ref'], 'A1');
  assert.ok(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }).length > 0);
});

test('Admission workbook preserves fixed headers and row order with blank datasets', () => {
  const headers = ['Admission Number', 'Student Name', 'Course Fee', 'Pending Balance'];
  const sheet = rowsToSheet(headers, [
    { 'Admission Number': 'ADM-001', 'Student Name': 'Sample Student', 'Course Fee': 7000, 'Pending Balance': 3500 },
    { 'Admission Number': 'ADM-002', 'Student Name': 'Second Student', 'Course Fee': 10000, 'Pending Balance': 0 },
  ]);
  assert.deepEqual(headers.map((_, i) => sheet[XLSX.utils.encode_cell({ r: 0, c: i })].v), headers);
  assert.equal(sheet.B2.v, 'Sample Student');
  assert.equal(sheet.C2.v, 7000);
  assert.equal(sheet.D3.v, 0);
  const empty = rowsToSheet(headers, []);
  assert.equal(empty['!ref'], 'A1:D1');
  const csv = XLSX.utils.sheet_to_csv(sheet);
  assert.match(csv, /Admission Number,Student Name,Course Fee,Pending Balance/);
  assert.match(csv, /ADM-001,Sample Student,7000,3500/);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Admission Register');
  assert.ok(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }).length > 0);
});

test('CSV escaping remains safe for commas, quotes and line breaks', () => {
  const escapeCsv = value => `"${String(value ?? '').replaceAll('"', '""')}"`;
  assert.equal(escapeCsv('A, B'), '"A, B"');
  assert.equal(escapeCsv('He said "yes"'), '"He said ""yes"""');
  assert.equal(escapeCsv(null), '""');
});
