const express = require('express');
const router = express.Router();
const pool = require('../config/db');
const auth = require('../middleware/auth');
const multer = require('multer');
const { parseSalesOrderReport } = require('../utils/salesOrderParser');
const { buildSignoffWorkbook } = require('../utils/signoffReport');

// Report uploads are kept in memory only — nothing is written to disk.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },   // 10 MB
  fileFilter: (req, file, cb) => {
    const ok = /\.xlsx$/i.test(file.originalname);
    cb(ok ? null : new Error('Please upload the report as an Excel .xlsx file'), ok);
  },
});

// ─── GET ROUTES (named before /:id) ──────────────────────────────────

// Get all orders
router.get('/', auth.staff, async (req, res) => {
  const { department, date } = req.query;
  const filterDate = date || new Date().toISOString().split('T')[0];
  try {
    // Range instead of DATE(created_at) = … so the created_at index is used
    let whereClause = "WHERE o.created_at >= $1::date AND o.created_at < $1::date + 1";
    const params = [filterDate];

    if (department) {
      whereClause += ' AND o.department = $2';
      params.push(department);
    }

    const query = `
      SELECT 
        o.*,
        p.name  AS picker_name,
        c.name  AS checker_name,
        c2.name AS checker2_name,
        TO_CHAR(o.picking_duration,  'HH24:MI:SS') AS picking_time,
        TO_CHAR(o.idle_duration,     'HH24:MI:SS') AS idle_time,
        TO_CHAR(o.checking_duration, 'HH24:MI:SS') AS checking_time,
        TO_CHAR(o.total_duration,    'HH24:MI:SS') AS total_time,
        COALESCE(lc.line_count, 0)  AS line_count,
        COALESCE(lc.lines_done, 0)  AS lines_done,
        COALESCE(lc.lines_short, 0) AS lines_short,
        COALESCE(lc.lines_cut, 0)   AS lines_cut,
        COALESCE(lc.lines_extra, 0) AS lines_extra
      FROM orders o
      -- one pass over each order's lines instead of three separate counts
      LEFT JOIN LATERAL (
        SELECT COUNT(*)::int AS line_count,
               COUNT(*) FILTER (WHERE l.picked_qty IS NOT NULL)::int AS lines_done,
               COUNT(*) FILTER (WHERE l.picked_qty IS NOT NULL AND l.picked_qty < l.qty)::int AS lines_short,
               COUNT(*) FILTER (WHERE l.check_status = 'cut')::int AS lines_cut,
               COUNT(*) FILTER (WHERE l.is_extra)::int AS lines_extra
          FROM order_lines l WHERE l.order_id = o.id::text
      ) lc ON true
      LEFT JOIN pickers  p  ON o.picker_id   = p.id
      LEFT JOIN checkers c  ON o.checker_id  = c.id
      LEFT JOIN checkers c2 ON o.checker2_id = c2.id
      ${whereClause}
      ORDER BY o.created_at DESC
    `;
    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Search SO numbers across ALL dates (the Orders page date filter doesn't apply).
// GET /orders/search?q=1290&department=assembly → newest first, max 30
router.get('/search', auth.staff, async (req, res) => {
  const q = String(req.query.q || '').trim();
  const { department } = req.query;
  if (q.length < 2) return res.json([]);
  try {
    const params = ['%' + q.replace(/[%_\\]/g, m => '\\' + m) + '%'];
    if (department) params.push(department);
    const result = await pool.query(
      `SELECT o.id, o.so_number, o.status, o.size, o.delivery_type, o.department,
              o.customer_name, o.approved, o.created_at,
              TO_CHAR(o.created_at, 'YYYY-MM-DD') AS order_date,   -- same day boundary as the Orders date filter
              p.name AS picker_name
         FROM orders o LEFT JOIN pickers p ON p.id = o.picker_id
        WHERE o.so_number ILIKE $1 ${department ? 'AND o.department = $2' : ''}
        ORDER BY o.created_at DESC
        LIMIT 30`,
      params);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Completed (checked) orders for reprinting — any date.
// GET /orders/completed?q=&from=YYYY-MM-DD&to=YYYY-MM-DD&department=
router.get('/completed', auth.staff, async (req, res) => {
  const q = String(req.query.q || '').trim();
  const { department, from, to } = req.query;
  const params = [];
  const where = [`o.status = 'DONE'`];
  if (q) {
    params.push('%' + q.replace(/[%_\\]/g, m => '\\' + m) + '%');
    where.push(`(o.so_number ILIKE $${params.length} OR o.customer_name ILIKE $${params.length})`);
  }
  if (department) { params.push(department); where.push(`o.department = $${params.length}`); }
  if (from) { params.push(from); where.push(`COALESCE(o.checker_end, o.created_at) >= $${params.length}::date`); }
  if (to)   { params.push(to);   where.push(`COALESCE(o.checker_end, o.created_at) <  $${params.length}::date + 1`); }
  try {
    const r = await pool.query(
      `SELECT o.id, o.so_number, o.customer_name, o.delivery_type, o.size, o.cartons, o.approved,
              o.carton_weight::float AS carton_weight, o.carton_weight_unit,
              o.created_at, o.checker_end, TO_CHAR(o.created_at, 'YYYY-MM-DD') AS order_date,
              p.name AS picker_name, c.name AS checker_name, c2.name AS checker2_name,
              TO_CHAR(o.checking_duration, 'HH24:MI:SS') AS checking_time,
              (o.check_notes IS NOT NULL) AS has_notes,
              COALESCE(lc.lines, 0) AS line_count, COALESCE(lc.cut, 0) AS lines_cut, COALESCE(lc.extra, 0) AS lines_extra
         FROM orders o
         LEFT JOIN pickers  p  ON p.id  = o.picker_id
         LEFT JOIN checkers c  ON c.id  = o.checker_id
         LEFT JOIN checkers c2 ON c2.id = o.checker2_id
         LEFT JOIN LATERAL (
           SELECT COUNT(*)::int AS lines,
                  COUNT(*) FILTER (WHERE l.check_status = 'cut')::int AS cut,
                  COUNT(*) FILTER (WHERE l.is_extra)::int AS extra
             FROM order_lines l WHERE l.order_id = o.id::text) lc ON true
        WHERE ${where.join(' AND ')}
        ORDER BY COALESCE(o.checker_end, o.created_at) DESC
        LIMIT 200`,
      params);
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Excel export: picker sign-off sheet (with signature images + HOD column) and order details
router.get('/export-xlsx', auth.staff, async (req, res) => {
  const date = req.query.date || new Date().toISOString().split('T')[0];
  const { department } = req.query;
  try {
    const wb = await buildSignoffWorkbook({ date, department });
    const buffer = await wb.xlsx.writeBuffer();
    const deptName = department === 'assembly' ? 'Accessories' : department === 'machinery' ? 'Machinery' : 'All';
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="Picker_Signoff_${deptName}_${date}.xlsx"`);
    res.send(Buffer.from(buffer));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Export orders — named route, MUST be before /:id
router.get('/export', auth.admin, async (req, res) => {
  const { date, department } = req.query;
  try {
    const result = await pool.query(`
      SELECT
        o.so_number                                  AS "SO Number",
        o.status                                     AS "Status",
        o.size                                       AS "Order Size",
        o.delivery_type                              AS "Delivery Type",
        o.department                                 AS "Department",
        p.name                                       AS "Picker Name",
        TO_CHAR(o.picker_start, 'HH24:MI:SS')       AS "Pick Start",
        TO_CHAR(o.picker_end,   'HH24:MI:SS')       AS "Pick End",
        TO_CHAR(o.picking_duration, 'HH24:MI:SS')   AS "Picking Duration",
        TO_CHAR(o.idle_start, 'HH24:MI:SS')         AS "Idle Start",
        TO_CHAR(o.idle_end,   'HH24:MI:SS')         AS "Idle End",
        TO_CHAR(o.idle_duration, 'HH24:MI:SS')      AS "Idle Time",
        c.name                                       AS "Checker Name",
        c2.name                                      AS "Checker 2 Name",
        TO_CHAR(o.checker_start, 'HH24:MI:SS')      AS "Check Start",
        TO_CHAR(o.checker_end,   'HH24:MI:SS')      AS "Check End",
        TO_CHAR(o.checking_duration, 'HH24:MI:SS')  AS "Checking Duration",
        TO_CHAR(o.total_duration, 'HH24:MI:SS')     AS "Total Duration",
        DATE(o.created_at)                           AS "Date"
      FROM orders o
      LEFT JOIN pickers  p  ON o.picker_id   = p.id
      LEFT JOIN checkers c  ON o.checker_id  = c.id
      LEFT JOIN checkers c2 ON o.checker2_id = c2.id
      WHERE DATE(o.created_at) = $1
        ${department ? 'AND o.department = $2' : ''}
      ORDER BY o.created_at ASC
    `, department ? [date || new Date().toISOString().split('T')[0], department]
                  : [date || new Date().toISOString().split('T')[0]]);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Approved orders — named route, MUST be before /:id
// Approved orders — named route, MUST be before /:id
router.get('/approved', auth.admin, async (req, res) => {
  const { date, department } = req.query;
  try {
    const result = await pool.query(`
      SELECT
        o.so_number                                  AS "SO Number",
        o.status                                     AS "Status",
        o.size                                       AS "Order Size",
        o.delivery_type                              AS "Delivery Type",
        o.department                                 AS "Department",
        p.name                                       AS "Picker Name",
        TO_CHAR(o.picker_start, 'HH24:MI:SS')       AS "Pick Start",
        TO_CHAR(o.picker_end,   'HH24:MI:SS')       AS "Pick End",
        TO_CHAR(o.picking_duration, 'HH24:MI:SS')   AS "Picking Duration",
        TO_CHAR(o.idle_start, 'HH24:MI:SS')         AS "Idle Start",
        TO_CHAR(o.idle_end,   'HH24:MI:SS')         AS "Idle End",
        TO_CHAR(o.idle_duration, 'HH24:MI:SS')      AS "Idle Time",
        c.name                                       AS "Checker Name",
        c2.name                                      AS "Checker 2 Name",
        TO_CHAR(o.checker_start, 'HH24:MI:SS')      AS "Check Start",
        TO_CHAR(o.checker_end,   'HH24:MI:SS')      AS "Check End",
        TO_CHAR(o.checking_duration, 'HH24:MI:SS')  AS "Checking Duration",
        TO_CHAR(o.total_duration, 'HH24:MI:SS')     AS "Total Duration",
        TO_CHAR(o.approved_at, 'HH24:MI:SS')        AS "Approved At",
        o.approved_by_name                           AS "Approved By",
        DATE(o.created_at)                           AS "Date"
      FROM orders o
      LEFT JOIN pickers  p  ON o.picker_id   = p.id
      LEFT JOIN checkers c  ON o.checker_id  = c.id
      LEFT JOIN checkers c2 ON o.checker2_id = c2.id
      WHERE o.approved = true
        AND DATE(o.created_at) = $1
        ${department ? 'AND o.department = $2' : ''}
      ORDER BY o.approved_at ASC
    `, department ? [date || new Date().toISOString().split('T')[0], department]
                  : [date || new Date().toISOString().split('T')[0]]);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── POST ────────────────────────────────────────────────────────────

router.post('/', auth.admin, async (req, res) => {
  const { so_number, size, delivery_type, department } = req.body;
  try {
    const result = await pool.query(
      `INSERT INTO orders (so_number, size, delivery_type, department) 
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [so_number, size, delivery_type, department]
    );
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── SALES ORDER REPORT UPLOAD ───────────────────────────────────────
// Step 1: upload the ERP report as-is → returns one row per sales order
//         (blank rows filled down, G → Giving, size suggested). Saves nothing.
router.post('/upload/preview', auth.admin, (req, res) => {
  upload.single('file')(req, res, async (uploadErr) => {
    if (uploadErr) {
      const msg = uploadErr.code === 'LIMIT_FILE_SIZE' ? 'File is too large (max 10 MB)' : uploadErr.message;
      return res.status(400).json({ error: msg });
    }
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

    const { department } = req.query;
    try {
      const parsed = await parseSalesOrderReport(req.file.buffer);

      // Flag orders that are already in the system for this department
      const existing = await pool.query(
        `SELECT o.id::text AS id, o.so_number, o.status, DATE(o.created_at) AS created_date, p.name AS picker_name,
                (SELECT COUNT(*) FROM order_lines l WHERE l.order_id = o.id::text)::int AS line_count
           FROM orders o
           LEFT JOIN pickers p ON p.id = o.picker_id
          WHERE o.so_number = ANY($1) ${department ? 'AND o.department = $2' : ''}`,
        department ? [parsed.orders.map(o => o.so_number), department]
                   : [parsed.orders.map(o => o.so_number)]
      );
      const already = new Map(existing.rows.map(r => [r.so_number, r]));
      const stored = await storedLines(pool, existing.rows.map(r => r.id)).catch(() => new Map());

      res.json({
        ...parsed,
        orders: parsed.orders.map(o => ({
          ...o,
          already_exists: already.has(o.so_number),
          existing_status: already.get(o.so_number)?.status || null,
          existing_picker: already.get(o.so_number)?.picker_name || null,
          existing_line_count: already.has(o.so_number) ? already.get(o.so_number).line_count : null,
          // Item list in the system differs from the report and nothing has been ticked yet → can be refreshed
          items_changed: already.has(o.so_number)
            ? lineSig(stored.get(already.get(o.so_number).id) || []) !== lineSig(reportItems(o.items)) : false,
          items_locked: already.has(o.so_number)
            ? (stored.get(already.get(o.so_number).id) || []).some(l => l.picked_qty !== null) : false,
        })),
      });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });
});

// Compare an order's stored item list with the report's, to know whether it needs refreshing
const lineSig = (rows) => rows.map(r =>
  [r.code ?? r.item_code ?? '', r.item ?? r.description ?? '', Number(r.qty) || 0, r.unit || '', r.location || ''].join('|')
).join('\n');
const reportItems = (items) => (Array.isArray(items) ? items.filter(it => it && (it.item || it.qty || it.code)) : [])
  .map(it => ({ code: it.code || '', item: String(it.item || '').slice(0, 300), qty: Number(it.qty) || 0, unit: it.unit || '', location: it.location || '' }));

async function storedLines(db, orderIds) {
  if (!orderIds.length) return new Map();
  const r = await db.query(
    `SELECT order_id, item_code, description, qty::float AS qty, unit, location, picked_qty
       FROM order_lines WHERE order_id = ANY($1::text[]) ORDER BY order_id, line_no`, [orderIds]);
  const m = new Map();
  for (const row of r.rows) {
    if (!m.has(row.order_id)) m.set(row.order_id, []);
    m.get(row.order_id).push(row);
  }
  return m;
}

const optNum = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const validDate = (d) => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null);

// Insert item lines for one order (the picker's digital sales order)
async function insertLines(client, orderId, rawItems) {
  const items = Array.isArray(rawItems) ? rawItems.filter(it => it && (it.item || it.qty || it.code)) : [];
  if (!items.length) return 0;
  await client.query(
    `INSERT INTO order_lines (order_id, line_no, item_code, description, qty, unit, location, price, amount)
     SELECT $1, n, c, d, q, u, l, pr, am
       FROM unnest($2::int[], $3::text[], $4::text[], $5::numeric[], $6::text[], $7::text[], $8::numeric[], $9::numeric[])
            AS t(n, c, d, q, u, l, pr, am)`,
    [String(orderId),
     items.map((_, i) => i + 1),
     items.map(it => it.code || null),
     items.map(it => String(it.item || '').slice(0, 300)),
     items.map(it => Number(it.qty) || 0),
     items.map(it => it.unit || null),
     items.map(it => it.location || null),
     items.map(it => optNum(it.price)),
     items.map(it => optNum(it.amount))]);
  return items.length;
}

// Real column types of orders.picker_id / orders.status (uuid / text / enum…), read once,
// so set-based inserts can cast to them whatever the live schema uses.
let orderColTypes = null;
async function getOrderColTypes(db) {
  if (orderColTypes) return orderColTypes;
  const r = await db.query(
    `SELECT attname, format_type(atttypid, atttypmod) AS t FROM pg_attribute
      WHERE attrelid = 'orders'::regclass AND attname IN ('picker_id', 'status')`);
  const m = Object.fromEntries(r.rows.map(x => [x.attname, x.t]));
  orderColTypes = { picker_id: m.picker_id || 'text', status: m.status || 'text' };
  return orderColTypes;
}

// Insert item lines for many orders in a single statement
async function insertManyLines(client, groups) {
  const rows = [];
  for (const g of groups) {
    if (!g.orderId) continue;
    const items = Array.isArray(g.items) ? g.items.filter(it => it && (it.item || it.qty || it.code)) : [];
    items.forEach((it, i) => rows.push([g.orderId, i + 1, it.code || null, String(it.item || '').slice(0, 300),
      Number(it.qty) || 0, it.unit || null, it.location || null, optNum(it.price), optNum(it.amount)]));
  }
  if (!rows.length) return 0;
  await client.query(
    `INSERT INTO order_lines (order_id, line_no, item_code, description, qty, unit, location, price, amount)
     SELECT * FROM unnest($1::text[], $2::int[], $3::text[], $4::text[], $5::numeric[], $6::text[], $7::text[], $8::numeric[], $9::numeric[])`,
    [0, 1, 2, 3, 4, 5, 6, 7, 8].map(k => rows.map(r => r[k])));
  return rows.length;
}

// Step 2: create the orders the admin confirmed in the preview.
// Body: { department, orders: [{ so_number, size, delivery_type, picker_id? }] }
// Orders already in the system for this department are skipped, not duplicated.
// Also accepts `backfill: [{ so_number, items, customer, salesman }]` — orders already in
// the system that have no item list yet get one (nothing else about them changes).
router.post('/bulk', auth.admin, async (req, res) => {
  const { department } = req.body;
  const orders = Array.isArray(req.body.orders) ? req.body.orders : [];
  const backfill = Array.isArray(req.body.backfill) ? req.body.backfill : [];
  if (!department) return res.status(400).json({ error: 'Department is required' });
  if (!orders.length && !backfill.length) return res.status(400).json({ error: 'No orders to import' });

  const invalid = orders.filter(o => !o.so_number || !o.size || !o.delivery_type);
  if (invalid.length) {
    return res.status(400).json({
      error: `Size and delivery type are required — missing for ${invalid.map(o => o.so_number || '(blank SO)').join(', ')}`,
    });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // ── 1. New orders: ONE insert for all of them (was one round trip per order) ──
    const soNumbers = orders.map(o => String(o.so_number).trim().toUpperCase());
    const existing = await client.query(
      'SELECT so_number FROM orders WHERE department = $1 AND so_number = ANY($2)',
      [department, soNumbers]
    );
    const skip = new Set(existing.rows.map(r => r.so_number));
    const skipped = [];
    const toCreate = [];
    for (const o of orders) {
      const so = String(o.so_number).trim().toUpperCase();
      if (skip.has(so)) { skipped.push(so); continue; }
      skip.add(so);                                    // same SO twice in one upload
      toCreate.push({ ...o, so });
    }

    let created = [];
    if (toCreate.length) {
      // created_at: the first order in the report gets the latest timestamp, so the
      // newest upload sits on top of the Orders list in the report's own order.
      const n = toCreate.length;
      const ct = await getOrderColTypes(client);
      const ins = await client.query(
        `INSERT INTO orders (so_number, size, delivery_type, department, picker_id, status,
                             customer_name, sales_rep, customer_address, customer_phone, order_type,
                             report_date, created_at)
         SELECT t.so, t.size, t.dt, $1, t.pid::${ct.picker_id},
                (CASE WHEN t.pid IS NULL THEN 'UNASSIGNED' ELSE 'ASSIGNED' END)::${ct.status},
                t.cust, t.rep, t.addr, t.phone, t.otype, t.rdate,
                clock_timestamp() + (($2::int - t.ord) * interval '1 millisecond')
           FROM unnest($3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[],
                       $9::text[], $10::text[], $11::text[], $12::date[])
                WITH ORDINALITY AS t(so, size, dt, pid, cust, rep, addr, phone, otype, rdate, ord)
         RETURNING *`,
        [department, n,
         toCreate.map(o => o.so), toCreate.map(o => o.size), toCreate.map(o => o.delivery_type),
         toCreate.map(o => o.picker_id || null), toCreate.map(o => o.customer || null),
         toCreate.map(o => o.salesman || null), toCreate.map(o => o.address || null),
         toCreate.map(o => o.phone || null), toCreate.map(o => o.order_type || null),
         toCreate.map(o => validDate(o.date))]);
      const idBySo = new Map(ins.rows.map(r => [r.so_number, String(r.id)]));
      const bySo = new Map(ins.rows.map(r => [r.so_number, r]));
      created = toCreate.map(o => bySo.get(o.so)).filter(Boolean);

      // ── 2. All their item lines: ONE insert ──
      await insertManyLines(client, toCreate.map(o => ({ orderId: idBySo.get(o.so), items: o.items })));
    }

    // ── 3. Existing orders' item lists: add if missing / refresh if the report differs and
    //       the picker hasn't ticked anything. Read everything once, write in 3 statements.
    let backfilled = 0;
    const wanted = backfill
      .map(b => ({ ...b, so: String(b.so_number || '').trim().toUpperCase(), incoming: reportItems(b.items) }))
      .filter(b => b.so && b.incoming.length);
    if (wanted.length) {
      const found = await client.query(
        `SELECT DISTINCT ON (so_number) id::text AS id, so_number
           FROM orders WHERE department = $1 AND so_number = ANY($2)
          ORDER BY so_number, created_at DESC`,
        [department, wanted.map(b => b.so)]);
      const idBySo = new Map(found.rows.map(r => [r.so_number, r.id]));
      const current = await storedLines(client, found.rows.map(r => r.id));

      const refresh = wanted.filter(b => {
        const id = idBySo.get(b.so);
        if (!id) return false;
        const cur = current.get(id) || [];
        if (cur.some(l => l.picked_qty !== null)) return false;        // picking under way — leave it
        return lineSig(cur) !== lineSig(b.incoming);
      });

      if (refresh.length) {
        const ids = refresh.map(b => idBySo.get(b.so));
        await client.query('DELETE FROM order_lines WHERE order_id = ANY($1::text[])', [ids]);
        await insertManyLines(client, refresh.map(b => ({ orderId: idBySo.get(b.so), items: b.items })));
        await client.query(
          `UPDATE orders o
              SET customer_name    = COALESCE(t.cust,  o.customer_name),
                  sales_rep        = COALESCE(t.rep,   o.sales_rep),
                  customer_address = COALESCE(t.addr,  o.customer_address),
                  customer_phone   = COALESCE(t.phone, o.customer_phone),
                  order_type       = COALESCE(t.otype, o.order_type),
                  report_date      = COALESCE(t.rdate, o.report_date)
             FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::date[])
                  AS t(id, cust, rep, addr, phone, otype, rdate)
            WHERE o.id::text = t.id`,
          [ids, refresh.map(b => b.customer || null), refresh.map(b => b.salesman || null),
           refresh.map(b => b.address || null), refresh.map(b => b.phone || null),
           refresh.map(b => b.order_type || null), refresh.map(b => validDate(b.date))]);
        backfilled = refresh.length;
      }
    }

    await client.query('COMMIT');
    res.json({ created: created.length, skipped, backfilled, orders: created });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

// ─── PATCH ROUTES ────────────────────────────────────────────────────
// IMPORTANT: Routes with longer specific suffixes MUST come before shorter ones.
// e.g. /:id/start-checking-with-second  before  /:id/start-checking
//      /:id/start-checking-2            before  /:id/start-checking
//      /:id/end-checking-2              before  /:id/end-checking

// Mark orders as cancelled (keeps them in the list, out of pickers' and checkers' queues)
// Body: { order_ids: [...] }
router.patch('/cancel', auth.admin, async (req, res) => {
  const { order_ids } = req.body;
  if (!Array.isArray(order_ids) || !order_ids.length) return res.status(400).json({ error: 'No orders selected' });
  try {
    const result = await pool.query(
      `UPDATE orders
          SET status_before_cancel = status, status = 'CANCELLED',
              cancelled_at = NOW(), cancelled_by = $2, updated_at = NOW()
        WHERE id::text = ANY($1::text[]) AND status <> 'CANCELLED'
        RETURNING id`,
      [order_ids.map(String), req.user?.username || null]
    );
    res.json({ cancelled: result.rowCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Undo a cancellation — the order goes back to the status it had before
router.patch('/restore', auth.admin, async (req, res) => {
  const { order_ids } = req.body;
  if (!Array.isArray(order_ids) || !order_ids.length) return res.status(400).json({ error: 'No orders selected' });
  try {
    const result = await pool.query(
      `UPDATE orders
          SET status = COALESCE(status_before_cancel, CASE WHEN picker_id IS NULL THEN 'UNASSIGNED' ELSE 'ASSIGNED' END),
              status_before_cancel = NULL, cancelled_at = NULL, cancelled_by = NULL, updated_at = NOW()
        WHERE id::text = ANY($1::text[]) AND status = 'CANCELLED'
        RETURNING id`,
      [order_ids.map(String)]
    );
    res.json({ restored: result.rowCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Unassign orders — take them back from the picker.
// ASSIGNED orders go straight back to UNASSIGNED. PICKING orders are also allowed:
// their picking start time is cleared (the picking timer starts again on re-assign).
// Orders already PICKED or further along can't be unassigned.
// Body: { order_ids: [...] }
router.patch('/unassign', auth.staff, async (req, res) => {
  const { order_ids } = req.body;
  if (!Array.isArray(order_ids) || !order_ids.length) return res.status(400).json({ error: 'No orders selected' });
  try {
    const result = await pool.query(
      `UPDATE orders
          SET picker_id = NULL, status = 'UNASSIGNED',
              picker_start = NULL, picker_end = NULL, updated_at = NOW()
        WHERE id::text = ANY($1::text[]) AND status IN ('ASSIGNED','PICKING')
        RETURNING id`,
      [order_ids.map(String)]
    );
    // Picking starts over, so clear any items already ticked off
    if (result.rowCount) {
      await pool.query(`UPDATE order_lines SET picked_qty = NULL, picked_at = NULL WHERE order_id = ANY($1::text[])`,
        [result.rows.map(r => String(r.id))]).catch(() => {});
    }
    res.json({ unassigned: result.rowCount, skipped: order_ids.length - result.rowCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Assign many orders to one picker in a single request (multi-select on the Orders page)
// Body: { order_ids: [...], picker_id }
router.patch('/assign-bulk', auth.staff, async (req, res) => {
  const { order_ids, picker_id } = req.body;
  if (!picker_id) return res.status(400).json({ error: 'Choose a picker' });
  if (!Array.isArray(order_ids) || !order_ids.length) return res.status(400).json({ error: 'No orders selected' });
  try {
    const result = await pool.query(
      `UPDATE orders SET picker_id = $1, status = 'ASSIGNED', updated_at = NOW()
        WHERE id::text = ANY($2::text[]) AND status IN ('UNASSIGNED','ASSIGNED')
        RETURNING id`,
      [picker_id, order_ids.map(String)]
    );
    res.json({ updated: result.rowCount, skipped: order_ids.length - result.rowCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Assign picker
router.patch('/:id/assign', auth.staff, async (req, res) => {
  const { picker_id } = req.body;
  try {
    const result = await pool.query(
      `UPDATE orders SET picker_id = $1, status = 'ASSIGNED', updated_at = NOW()
       WHERE id = $2 AND status IN ('UNASSIGNED','ASSIGNED') RETURNING *`,
      [picker_id, req.params.id]
    );
    if (!result.rows[0]) return res.status(400).json({ error: 'Cannot reassign after picking started' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Digital sales order (pick list / check list) ─────────────────────
// Order header + item lines. Public like the picker dashboard.
// Item code / name missing on the report are completed from the item master.
const NORM = (x) => `upper(regexp_replace(btrim(${x}), '\\s+', ' ', 'g'))`;
// Item codes compared without spaces, dashes, dots or case ("FE-0570" = "fe 0570" = "FE0570")
const CODEKEY = (x) => `upper(regexp_replace(${x}, '[^A-Za-z0-9]', '', 'g'))`;
// The report sometimes carries the item CODE in the description column (and no
// separate code). So: the code is l.item_code, or else the description when it
// matches a master code or looks like one (letters + digits, no spaces).
const CODE_LIKE = `'^[A-Za-z]{1,6}[-/ .]?[0-9]{2,}[A-Za-z0-9/-]*$'`;
const SHEET_LINES_SQL = `
  SELECT l.id, l.line_no,
         COALESCE(mc.item_code, s.code, mn.item_code)                       AS item_code,
         COALESCE(NULLIF(s.name, ''), mc.item_name, '')                     AS description,
         COALESCE(NULLIF(btrim(l.unit), ''), mc.unit, mn.unit)            AS unit,
         l.qty::float AS qty, l.location,
         l.picked_qty::float AS picked_qty, l.picked_at,
         l.check_status, l.checked_at, l.is_extra, l.added_by,
         l.checked_qty::float AS checked_qty, l.price::float AS price, l.amount::float AS amount,
         (mc.item_code IS NOT NULL OR mn.item_code IS NOT NULL)            AS from_master
    FROM order_lines l
    LEFT JOIN LATERAL (
      SELECT m.item_code, m.item_name, m.unit FROM item_master m
       WHERE ${CODEKEY('m.item_code')} = ${CODEKEY("COALESCE(NULLIF(btrim(l.item_code), ''), btrim(l.description))")}
         AND COALESCE(NULLIF(btrim(l.item_code), ''), NULLIF(btrim(l.description), '')) IS NOT NULL
       ORDER BY (upper(m.item_code) = upper(COALESCE(NULLIF(btrim(l.item_code), ''), btrim(l.description)))) DESC
       LIMIT 1) mc ON true
    CROSS JOIN LATERAL (
      SELECT
        CASE WHEN NULLIF(btrim(l.item_code), '') IS NOT NULL THEN btrim(l.item_code)
             WHEN mc.item_code IS NOT NULL OR btrim(l.description) ~ ${CODE_LIKE} THEN btrim(l.description)
        END AS code,
        CASE WHEN NULLIF(btrim(l.item_code), '') IS NULL
              AND (mc.item_code IS NOT NULL OR btrim(l.description) ~ ${CODE_LIKE}) THEN ''
             ELSE btrim(COALESCE(l.description, ''))
        END AS name) s
    LEFT JOIN LATERAL (
      SELECT m.item_code, m.item_name, m.unit FROM item_master m
       WHERE s.code IS NULL AND mc.item_code IS NULL
         AND NULLIF(s.name, '') IS NOT NULL
         AND ${NORM('m.item_name')} = ${NORM('s.name')}
       LIMIT 1) mn ON true
   WHERE l.order_id = $1
   ORDER BY l.is_extra, l.line_no`;

router.get('/:id/sheet', async (req, res) => {
  try {
    const order = await pool.query(
      `SELECT o.id, o.so_number, o.status, o.size, o.delivery_type, o.department,
              o.customer_name, o.sales_rep, o.customer_address, o.customer_phone, o.order_type,
              o.report_date, o.cartons, o.check_notes, o.created_at, o.updated_at,
              o.carton_weight::float AS carton_weight, o.carton_weight_unit,
              o.picker_start, o.picker_end, o.picker_id, p.name AS picker_name,
              o.checker_id::text AS checker_id, c.name AS checker_name,
              o.checker2_id::text AS checker2_id, c2.name AS checker2_name,
              o.needs_second_checker, o.checker_start, o.checker_end, o.checker2_end,
              o.approved, o.approved_by_name,
              TO_CHAR(o.picking_duration,  'HH24:MI:SS') AS picking_time,
              TO_CHAR(o.checking_duration, 'HH24:MI:SS') AS checking_time,
              TO_CHAR(o.total_duration,    'HH24:MI:SS') AS total_time
         FROM orders o
         LEFT JOIN pickers  p  ON p.id  = o.picker_id
         LEFT JOIN checkers c  ON c.id  = o.checker_id
         LEFT JOIN checkers c2 ON c2.id = o.checker2_id
        WHERE o.id::text = $1`,
      [req.params.id]);
    if (!order.rows[0]) return res.status(404).json({ error: 'Order not found' });
    const lines = await pool.query(SHEET_LINES_SQL, [req.params.id]);
    res.json({ order: order.rows[0], lines: lines.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Checking on the digital sales order ──────────────────────────────
// Only the order's checker (1st or 2nd) may change it, and only while CHECKING.
async function checkerGuard(orderId, checkerId) {
  const r = await pool.query(
    `SELECT status, checker_id::text AS c1, checker2_id::text AS c2 FROM orders WHERE id::text = $1`, [orderId]);
  const o = r.rows[0];
  if (!o) return { code: 404, error: 'Order not found' };
  if (!checkerId || (o.c1 !== String(checkerId) && o.c2 !== String(checkerId))) return { code: 403, error: 'You are not checking this order' };
  if (o.status !== 'CHECKING') return { code: 400, error: 'This order is not being checked' };
  return null;
}
const cleanText = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const toWeight = (v) => (v === '' || v === null || v === undefined ? null
  : Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) < 1e7 ? Number(v) : undefined);
const toWeightUnit = (u) => (u === 'g' ? 'g' : 'kg');
const toCartons = (v) => (v === '' || v === null || v === undefined ? null
  : Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) < 10000 ? Number(v) : undefined);

// Mark an item: status 'ok' (picked correctly), 'cut' (not supplied) or null (undo).
// Optional `qty`: a different quantity approved at checking (e.g. limited stock).
// Send qty: null to go back to the ordered quantity.
router.patch('/:id/check-lines/:lineId', async (req, res) => {
  const { checker_id } = req.body;
  const status = req.body.status ?? null;
  if (![null, 'ok', 'cut'].includes(status)) return res.status(400).json({ error: 'Invalid status' });
  const hasQty = Object.prototype.hasOwnProperty.call(req.body, 'qty');
  const qty = hasQty && req.body.qty !== null && req.body.qty !== '' ? Number(req.body.qty) : null;
  if (hasQty && qty !== null && (!Number.isFinite(qty) || qty < 0)) return res.status(400).json({ error: 'Enter a quantity of 0 or more' });
  try {
    const bad = await checkerGuard(req.params.id, checker_id);
    if (bad) return res.status(bad.code).json({ error: bad.error });
    const r = await pool.query(
      `UPDATE order_lines
          SET check_status = $3,
              checked_at   = CASE WHEN $3::text IS NULL THEN NULL ELSE NOW() END,
              checked_qty  = CASE WHEN $3::text = 'cut' THEN NULL
                                  WHEN $4::boolean THEN NULLIF($5::numeric, qty)
                                  ELSE checked_qty END
        WHERE id = $2 AND order_id = $1
        RETURNING id, check_status, checked_at, checked_qty::float AS checked_qty`,
      [req.params.id, req.params.lineId, status, hasQty, qty]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Item not found' });
    res.json(r.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Add an item that was not on the sales order. Body: { checker_id, item_code, description, qty, unit }
router.post('/:id/extra-lines', async (req, res) => {
  const { checker_id } = req.body;
  let code = cleanText(req.body.item_code, 100);
  let name = cleanText(req.body.description, 300);
  let unit = cleanText(req.body.unit, 30);
  const qty = Number(req.body.qty);
  if (!code && !name) return res.status(400).json({ error: 'Enter the item code or the item name' });
  if (!Number.isFinite(qty) || qty <= 0) return res.status(400).json({ error: 'Enter a quantity above 0' });
  try {
    const bad = await checkerGuard(req.params.id, checker_id);
    if (bad) return res.status(bad.code).json({ error: bad.error });
    // Fill the missing half from the item master
    const m = await pool.query(
      `SELECT item_code, item_name, unit FROM item_master
        WHERE ($1 <> '' AND ${CODEKEY('item_code')} = ${CODEKEY('$1')}) OR ($1 = '' AND ${NORM('item_name')} = ${NORM('$2')})
        LIMIT 1`, [code, name]);
    if (m.rows[0]) { code = code || m.rows[0].item_code; name = name || m.rows[0].item_name; unit = unit || m.rows[0].unit || ''; }
    const who = await pool.query('SELECT name FROM checkers WHERE id::text = $1', [String(checker_id)]);
    const r = await pool.query(
      `INSERT INTO order_lines (order_id, line_no, item_code, description, qty, unit, is_extra, added_by, check_status, checked_at)
       VALUES ($1, (SELECT COALESCE(MAX(line_no), 0) + 1 FROM order_lines WHERE order_id = $1),
               NULLIF($2, ''), $3, $4, NULLIF($5, ''), true, $6, 'ok', NOW())
       RETURNING id`,
      [req.params.id, code, name, qty, unit, who.rows[0]?.name || null]);
    const line = await pool.query(SHEET_LINES_SQL.replace('WHERE l.order_id = $1', 'WHERE l.order_id = $1 AND l.id = $2'), [req.params.id, r.rows[0].id]);
    res.status(201).json(line.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/:id/extra-lines/:lineId', async (req, res) => {
  const checker_id = req.body?.checker_id || req.query.checker_id;
  try {
    const bad = await checkerGuard(req.params.id, checker_id);
    if (bad) return res.status(bad.code).json({ error: bad.error });
    const r = await pool.query('DELETE FROM order_lines WHERE id = $2 AND order_id = $1 AND is_extra RETURNING id',
      [req.params.id, req.params.lineId]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Item not found' });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Save cartons / notes while checking (draft — also sent again on finish)
router.patch('/:id/check-info', async (req, res) => {
  const { checker_id } = req.body;
  const cartons = toCartons(req.body.cartons);
  if (cartons === undefined) return res.status(400).json({ error: 'Cartons must be a whole number' });
  try {
    const bad = await checkerGuard(req.params.id, checker_id);
    if (bad) return res.status(bad.code).json({ error: bad.error });
    const weight = toWeight(req.body.carton_weight);
    if (weight === undefined) return res.status(400).json({ error: 'Enter the weight as a number' });
    const r = await pool.query(
      `UPDATE orders SET cartons = $2, check_notes = NULLIF($3, ''), carton_weight = $4, carton_weight_unit = $5, updated_at = NOW()
        WHERE id::text = $1 RETURNING cartons, check_notes, carton_weight::float AS carton_weight, carton_weight_unit`,
      [req.params.id, cartons, String(req.body.notes ?? '').trim().slice(0, 2000), weight, toWeightUnit(req.body.carton_weight_unit)]);
    res.json(r.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Finish checking from the digital sales order (1st or 2nd checker), saving cartons + notes.
// The finish time is kept in checker_end (and checker2_end for the 2nd checker).
router.patch('/:id/finish-checking', async (req, res) => {
  const { checker_id } = req.body;
  const cartons = toCartons(req.body.cartons);
  if (cartons === undefined) return res.status(400).json({ error: 'Cartons must be a whole number' });
  const weight = toWeight(req.body.carton_weight);
  if (weight === undefined) return res.status(400).json({ error: 'Enter the weight as a number' });
  try {
    const bad = await checkerGuard(req.params.id, checker_id);
    if (bad) return res.status(bad.code).json({ error: bad.error });
    const r = await pool.query(
      `UPDATE orders
          SET status       = 'DONE',
              checker_end  = NOW(),
              checker2_end = CASE WHEN checker2_id::text = $2 THEN NOW() ELSE checker2_end END,
              cartons      = $3,
              check_notes  = NULLIF($4, ''),
              carton_weight      = $5,
              carton_weight_unit = $6,
              updated_at   = NOW()
        WHERE id::text = $1 AND status = 'CHECKING'
        RETURNING *`,
      [req.params.id, String(checker_id), cartons, String(req.body.notes ?? '').trim().slice(0, 2000), weight, toWeightUnit(req.body.carton_weight_unit)]);
    if (!r.rows[0]) return res.status(400).json({ error: 'Cannot finish checking' });
    res.json(r.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Tick an item as collected (picked_qty = qty), record a short pick (0 ≤ picked_qty < qty),
// or untick it (picked_qty = null). Only the assigned picker, only while PICKING.
// Body: { picker_id, picked_qty }
router.patch('/:id/lines/:lineId', async (req, res) => {
  const { picker_id } = req.body;
  const raw = req.body.picked_qty;
  try {
    const check = await pool.query(
      `SELECT status, picker_id::text AS picker_id FROM orders WHERE id::text = $1`, [req.params.id]);
    const o = check.rows[0];
    if (!o) return res.status(404).json({ error: 'Order not found' });
    if (o.picker_id !== String(picker_id)) return res.status(403).json({ error: 'This order is not assigned to you' });
    if (o.status !== 'PICKING') return res.status(400).json({ error: 'Tap Start Picking first' });

    const result = await pool.query(
      `UPDATE order_lines
          SET picked_qty = CASE WHEN $3::numeric IS NULL THEN NULL ELSE LEAST(GREATEST($3::numeric, 0), qty) END,
              picked_at  = CASE WHEN $3::numeric IS NULL THEN NULL ELSE NOW() END
        WHERE id = $2 AND order_id = $1
        RETURNING id, qty::float AS qty, picked_qty::float AS picked_qty, picked_at`,
      [req.params.id, req.params.lineId, raw === null || raw === undefined || raw === '' ? null : Number(raw)]);
    if (!result.rows[0]) return res.status(404).json({ error: 'Item not found' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Start picking
router.patch('/:id/start-picking', async (req, res) => {
  const { picker_id } = req.body;
  try {
    const result = await pool.query(
      `UPDATE orders 
       SET status = 'PICKING', picker_start = NOW(), updated_at = NOW()
       WHERE id = $1 AND picker_id = $2 AND status = 'ASSIGNED' RETURNING *`,
      [req.params.id, picker_id]
    );
    if (!result.rows[0]) return res.status(400).json({ error: 'Cannot start picking' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Start / finish picking for several orders at once (picker's dashboard).
// Body: { picker_id, ids: [...], action: 'start' | 'finish' }
// Finishing also works for orders the picker never started (start time = finish time).
router.post('/picking-bulk', async (req, res) => {
  const { picker_id, action } = req.body;
  const ids = Array.isArray(req.body.ids) ? req.body.ids.map(String).slice(0, 500) : [];
  if (!picker_id || !ids.length) return res.status(400).json({ error: 'No orders selected' });
  if (!['start', 'finish'].includes(action)) return res.status(400).json({ error: 'Invalid action' });
  try {
    const r = action === 'start'
      ? await pool.query(
          `UPDATE orders SET status = 'PICKING', picker_start = NOW(), updated_at = NOW()
            WHERE id::text = ANY($1::text[]) AND picker_id::text = $2 AND status = 'ASSIGNED'
            RETURNING id::text AS id`, [ids, String(picker_id)])
      : await pool.query(
          `UPDATE orders SET status = 'PICKED', picker_start = COALESCE(picker_start, NOW()),
                  picker_end = NOW(), idle_start = NOW(), updated_at = NOW()
            WHERE id::text = ANY($1::text[]) AND picker_id::text = $2 AND status IN ('ASSIGNED', 'PICKING')
            RETURNING id::text AS id`, [ids, String(picker_id)]);
    res.json({ updated: r.rowCount, ids: r.rows.map(x => x.id) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// End picking
router.patch('/:id/end-picking', async (req, res) => {
  const { picker_id } = req.body;
  // Optional "No of Carton" from the digital sales order
  const cartons = Number.isInteger(Number(req.body.cartons)) && Number(req.body.cartons) > 0 ? Number(req.body.cartons) : null;
  try {
    const result = await pool.query(
      `UPDATE orders 
       SET status     = 'PICKED', 
           picker_end = NOW(),
           idle_start = NOW(),
           cartons    = COALESCE($3, cartons),
           updated_at = NOW()
       WHERE id = $1 AND picker_id = $2 AND status = 'PICKING' RETURNING *`,
      [req.params.id, picker_id, cartons]
    );
    if (!result.rows[0]) return res.status(400).json({ error: 'Cannot end picking' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Checking routes — LONGEST suffix first ───────────────────────────

// 1. Start checking WITH 2nd checker flag (atomic — single DB call)
router.patch('/:id/start-checking-with-second', async (req, res) => {
  const { checker_id } = req.body;
  try {
    const result = await pool.query(
      `UPDATE orders 
       SET status               = 'CHECKING',
           checker_id           = $1,
           checker_start        = NOW(),
           picker_end           = CASE WHEN status = 'PICKING' THEN NOW() ELSE picker_end END,
           idle_start           = CASE WHEN status = 'PICKING' THEN NOW() ELSE idle_start END,
           idle_end             = NOW(),
           needs_second_checker = true,
           updated_at           = NOW()
       WHERE id = $2 AND status IN ('UNASSIGNED','ASSIGNED','PICKING','PICKED') RETURNING *`,
      [checker_id, req.params.id]
    );
    if (!result.rows[0]) return res.status(400).json({ error: 'Order not ready for checking' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. Start checking as 2nd checker
router.patch('/:id/start-checking-2', async (req, res) => {
  const { checker_id } = req.body;
  try {
    const order = await pool.query(
      'SELECT checker_id, needs_second_checker, status FROM orders WHERE id = $1',
      [req.params.id]
    );
    if (!order.rows[0]) return res.status(404).json({ error: 'Order not found' });
    if (order.rows[0].status !== 'CHECKING') {
      return res.status(400).json({ error: 'Order is not currently being checked' });
    }
    if (!order.rows[0].needs_second_checker) {
      return res.status(400).json({ error: 'Order does not need a second checker' });
    }
    if (order.rows[0].checker_id === checker_id) {
      return res.status(400).json({ error: 'You are already the first checker on this order' });
    }
    const result = await pool.query(
      `UPDATE orders 
       SET checker2_id    = $1,
           checker2_start = NOW(),
           updated_at     = NOW()
       WHERE id = $2 AND needs_second_checker = true AND checker2_id IS NULL RETURNING *`,
      [checker_id, req.params.id]
    );
    if (!result.rows[0]) return res.status(400).json({ error: 'Failed to join — another checker may have already joined' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. End checking as 2nd checker
router.patch('/:id/end-checking-2', async (req, res) => {
  const { checker_id } = req.body;
  try {
    const result = await pool.query(
      `UPDATE orders 
       SET status       = 'DONE',
           checker2_end = NOW(),
           checker_end  = NOW(),
           updated_at   = NOW()
       WHERE id = $1 AND checker2_id = $2 AND status = 'CHECKING' RETURNING *`,
      [req.params.id, checker_id]
    );
    if (!result.rows[0]) return res.status(400).json({ error: 'Cannot end checking as 2nd checker' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Start checking — single checker (no 2nd needed)
router.patch('/:id/start-checking', async (req, res) => {
  const { checker_id } = req.body;
  try {
    const result = await pool.query(
      `UPDATE orders 
       SET status        = 'CHECKING',
           checker_id    = $1,
           checker_start = NOW(),
           picker_end    = CASE WHEN status = 'PICKING' THEN NOW() ELSE picker_end END,
           idle_start    = CASE WHEN status = 'PICKING' THEN NOW() ELSE idle_start END,
           idle_end      = NOW(),
           updated_at    = NOW()
       WHERE id = $2 AND status IN ('UNASSIGNED','ASSIGNED','PICKING','PICKED') RETURNING *`,
      [checker_id, req.params.id]
    );
    if (!result.rows[0]) return res.status(400).json({ error: 'Order not ready for checking' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 5. End checking — checker 1
router.patch('/:id/end-checking', async (req, res) => {
  const { checker_id } = req.body;
  try {
    const result = await pool.query(
      `UPDATE orders 
       SET status      = 'DONE',
           checker_end = NOW(),
           updated_at  = NOW()
       WHERE id = $1 AND checker_id = $2 AND status = 'CHECKING' RETURNING *`,
      [req.params.id, checker_id]
    );
    if (!result.rows[0]) return res.status(400).json({ error: 'Cannot end checking' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 6. Approve order
router.patch('/:id/approve', auth.admin, async (req, res) => {
  try {
    const approverId   = req.user.id;
    const approverName = req.user.username;

    const result = await pool.query(
      `UPDATE orders 
       SET approved         = true,
           approved_at      = NOW(),
           approved_by      = $1,
           approved_by_name = $2,
           updated_at       = NOW()
       WHERE id = $3 AND status IN ('PICKED','DONE') RETURNING *`,
      [approverId, approverName, req.params.id]
    );
    if (!result.rows[0]) return res.status(400).json({ error: 'Order must be PICKED or DONE before approving' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── DELETE ──────────────────────────────────────────────────────────

// Delete orders inside a transaction. Rows in other tables that point at these
// orders (e.g. audit_logs) are removed first — otherwise Postgres refuses the
// delete with a foreign-key error, which is why deleting used to fail.
async function deleteOrders(client, ids, includeStarted) {
  const allowed = await client.query(
    `SELECT id::text AS id FROM orders
      WHERE id::text = ANY($1::text[]) ${includeStarted ? '' : "AND status IN ('UNASSIGNED','ASSIGNED')"}`,
    [ids.map(String)]
  );
  const okIds = allowed.rows.map(r => r.id);
  if (!okIds.length) return { deleted: 0, skipped: ids.length };

  const refs = await client.query(
    `SELECT c.conrelid::regclass::text AS tbl, quote_ident(a.attname) AS col
       FROM pg_constraint c
       JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
      WHERE c.contype = 'f' AND c.confrelid = 'orders'::regclass`
  );
  for (const r of refs.rows) {
    await client.query(`DELETE FROM ${r.tbl} WHERE ${r.col}::text = ANY($1::text[])`, [okIds]);
  }
  const hasLines = await client.query(`SELECT to_regclass('public.order_lines') IS NOT NULL AS ok`);
  if (hasLines.rows[0].ok) await client.query(`DELETE FROM order_lines WHERE order_id = ANY($1::text[])`, [okIds]);
  const del = await client.query('DELETE FROM orders WHERE id::text = ANY($1::text[])', [okIds]);
  return { deleted: del.rowCount, skipped: ids.length - del.rowCount };
}

async function runDelete(ids, includeStarted) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await deleteOrders(client, ids, includeStarted);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// Bulk delete. Body: { order_ids: [...], include_started?: boolean }
// Without include_started only UNASSIGNED / ASSIGNED orders are deleted.
router.post('/bulk-delete', auth.admin, async (req, res) => {
  const { order_ids, include_started } = req.body;
  if (!Array.isArray(order_ids) || !order_ids.length) return res.status(400).json({ error: 'No orders selected' });
  try {
    res.json(await runDelete(order_ids, !!include_started));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete one order (not yet started)
router.delete('/:id', auth.admin, async (req, res) => {
  try {
    const check = await pool.query('SELECT status FROM orders WHERE id = $1', [req.params.id]);
    if (!check.rows[0]) return res.status(404).json({ error: 'Order not found' });
    if (!['UNASSIGNED', 'ASSIGNED'].includes(check.rows[0].status)) {
      return res.status(400).json({ error: 'Cannot delete order that has started' });
    }
    await runDelete([req.params.id], false);
    res.json({ message: 'Order deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;