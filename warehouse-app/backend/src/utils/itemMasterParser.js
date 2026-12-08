const ExcelJS = require('exceljs');

// ─────────────────────────────────────────────────────────────────────
// Item master parser
//
// Reads an item list exported from the ERP (one row per item) and returns
// { code, name, unit } for every item. The header row is found automatically
// (title rows above it are fine) and column names are matched loosely, so
// "Item Code", "Alias" (BusyWin's name for the code), "Code" etc. all work.
// ─────────────────────────────────────────────────────────────────────

const COLUMNS = {
  code: ['itemcode', 'code', 'alias', 'productcode', 'partno', 'partnumber', 'sku', 'itemno', 'itemnumber', 'modelno', 'model'],
  name: ['itemname', 'name', 'description', 'itemdescription', 'productname', 'itemdetails', 'item', 'particulars', 'product'],
  unit: ['unit', 'uom', 'mainunit', 'units'],
};

const keyOf = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

function cellValue(cell) {
  const v = cell?.value;
  if (v === null || v === undefined) return null;
  if (typeof v === 'object' && !(v instanceof Date)) {
    if ('result' in v) return v.result ?? null;
    if (Array.isArray(v.richText)) return v.richText.map(t => t.text).join('');
    if ('text' in v) return v.text;
    return null;
  }
  return v;
}
const clean = (v) => (v === null || v === undefined ? '' : String(v).replace(/\s+/g, ' ').trim());

function findHeader(sheet) {
  const maxScan = Math.min(sheet.rowCount, 30);
  for (let r = 1; r <= maxScan; r++) {
    const map = {};
    sheet.getRow(r).eachCell({ includeEmpty: false }, (cell, col) => {
      const k = keyOf(cellValue(cell));
      for (const [field, aliases] of Object.entries(COLUMNS)) {
        // earlier alias in the list = better match (e.g. "Item Code" beats "Model")
        const rank = aliases.indexOf(k);
        if (rank >= 0 && (map[field] === undefined || rank < map[field].rank)) map[field] = { col, rank, label: clean(cellValue(cell)) };
      }
    });
    if (map.code && map.name && map.code.col !== map.name.col) return { headerRow: r, map };
  }
  return null;
}

async function parseItemMaster(buffer) {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buffer); }
  catch { throw new Error('Could not read the file. Upload the item master as an Excel (.xlsx) file.'); }

  let sheet = null, header = null;
  for (const ws of wb.worksheets) {
    const h = findHeader(ws);
    if (h) { sheet = ws; header = h; break; }
  }
  if (!sheet) throw new Error('Could not find an item code column and an item name column. The first rows should include headings such as "Item Code" (or "Alias") and "Item Name".');

  const { headerRow, map } = header;
  const items = new Map();   // code (upper) → item, last one wins
  let skipped = 0;
  for (let r = headerRow + 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const code = clean(cellValue(row.getCell(map.code.col)));
    const name = clean(cellValue(row.getCell(map.name.col)));
    if (!code || !name) { if (code || name) skipped++; continue; }
    items.set(code.toUpperCase(), {
      code: code.slice(0, 100),
      name: name.slice(0, 300),
      unit: map.unit ? clean(cellValue(row.getCell(map.unit.col))).slice(0, 30) : '',
    });
  }
  if (!items.size) throw new Error('No items were found under the item code and item name columns.');
  return {
    items: [...items.values()],
    skipped,
    sheet: sheet.name,
    columns: { code: map.code.label, name: map.name.label, unit: map.unit?.label || null },
  };
}

module.exports = { parseItemMaster };
