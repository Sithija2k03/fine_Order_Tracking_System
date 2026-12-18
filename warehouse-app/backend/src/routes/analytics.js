const express = require('express');
const router = express.Router();
const pool = require('../config/db');
const auth = require('../middleware/auth');

// ─────────────────────────────────────────────────────────────────────
// Analytics (admin / super admin)
// GET /api/analytics?from=YYYY-MM-DD&to=YYYY-MM-DD&department=machinery|assembly|all
//
// Times are measured from the timestamps (not stored durations):
//   pick  = picker_start → picker_end      (ignored if missing or > 8 h)
//   check = checker_start → checker_end    (ignored if missing or > 8 h)
//   total = picker_start → checker_end     (ignored if missing or > 24 h)
// Dates are Sri Lanka time.
// ─────────────────────────────────────────────────────────────────────

const TZ = 'Asia/Colombo';
const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));

router.get('/', auth.admin, async (req, res) => {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: TZ });
  const to = isDate(req.query.to) ? req.query.to : today;
  const from = isDate(req.query.from) ? req.query.from : to;
  const dept = ['machinery', 'assembly'].includes(req.query.department) ? req.query.department : null;

  // One base set of orders for every query below
  const BASE = `
    WITH o AS (
      SELECT o.*,
        (o.created_at AT TIME ZONE '${TZ}')::date AS day,
        CASE WHEN o.picker_end > o.picker_start AND o.picker_end - o.picker_start < interval '8 hours'
             THEN EXTRACT(EPOCH FROM o.picker_end - o.picker_start) END AS pick_s,
        CASE WHEN o.checker_end > o.checker_start AND o.checker_end - o.checker_start < interval '8 hours'
             THEN EXTRACT(EPOCH FROM o.checker_end - o.checker_start) END AS check_s,
        CASE WHEN o.checker_end > o.picker_start AND o.checker_end - o.picker_start < interval '24 hours'
             THEN EXTRACT(EPOCH FROM o.checker_end - o.picker_start) END AS total_s,
        COALESCE(NULLIF(btrim(o.size), ''), '—') AS sz,
        COALESCE(NULLIF(btrim(o.delivery_type), ''), 'Not set') AS dtype,
        COALESCE(lc.lines, 0) AS lines, COALESCE(lc.qty, 0) AS qty,
        COALESCE(lc.short, 0) AS short, COALESCE(lc.cut, 0) AS cut, COALESCE(lc.extra, 0) AS extra,
        CASE WHEN o.carton_weight IS NULL THEN NULL
             WHEN o.carton_weight_unit = 'g' THEN o.carton_weight / 1000 ELSE o.carton_weight END AS weight_kg
      FROM orders o
      LEFT JOIN LATERAL (
        SELECT COUNT(*) FILTER (WHERE NOT l.is_extra)::int AS lines,
               COALESCE(SUM(l.qty) FILTER (WHERE NOT l.is_extra), 0)::float AS qty,
               COUNT(*) FILTER (WHERE l.picked_qty IS NOT NULL AND l.picked_qty < l.qty)::int AS short,
               COUNT(*) FILTER (WHERE l.check_status = 'cut')::int AS cut,
               COUNT(*) FILTER (WHERE l.is_extra)::int AS extra
          FROM order_lines l WHERE l.order_id = o.id::text) lc ON true
      WHERE o.created_at >= ($1::date)::timestamp AT TIME ZONE '${TZ}'
        AND o.created_at <  ($2::date + 1)::timestamp AT TIME ZONE '${TZ}'
        AND ($3::text IS NULL OR o.department = $3::text)
    )`;
  const params = [from, to, dept];
  const q = (sql) => pool.query(BASE + sql, params).then(r => r.rows);
  const avg = (x) => `ROUND(AVG(${x}))::int`;

  try {
    const [summary, status, daily, bySize, byDelivery, byCustomer, byHour, pickers, pickerSize, checkers, checkerSize] = await Promise.all([
      q(`SELECT COUNT(*)::int AS orders,
                COUNT(*) FILTER (WHERE status = 'DONE')::int AS done,
                COUNT(*) FILTER (WHERE status = 'CANCELLED')::int AS cancelled,
                COUNT(*) FILTER (WHERE status NOT IN ('DONE', 'CANCELLED'))::int AS open,
                ${avg('pick_s')} AS avg_pick_s, ${avg('check_s')} AS avg_check_s, ${avg('total_s')} AS avg_total_s,
                COALESCE(SUM(lines), 0)::int AS lines, COALESCE(SUM(qty), 0)::float AS qty,
                COALESCE(SUM(cut), 0)::int AS cut, COALESCE(SUM(short), 0)::int AS short, COALESCE(SUM(extra), 0)::int AS extra,
                COALESCE(SUM(cartons), 0)::int AS cartons, ROUND(COALESCE(SUM(weight_kg), 0)::numeric, 1)::float AS weight_kg,
                COUNT(DISTINCT NULLIF(btrim(customer_name), ''))::int AS customers
           FROM o`),
      q(`SELECT status::text AS status, COUNT(*)::int AS n FROM o GROUP BY 1`),
      q(`SELECT TO_CHAR(day, 'YYYY-MM-DD') AS day, COUNT(*)::int AS orders,
                COUNT(*) FILTER (WHERE status = 'DONE')::int AS done,
                COUNT(*) FILTER (WHERE status = 'CANCELLED')::int AS cancelled
           FROM o GROUP BY day ORDER BY day`),
      q(`SELECT sz AS size, COUNT(*)::int AS orders, COUNT(*) FILTER (WHERE status = 'DONE')::int AS done,
                ${avg('pick_s')} AS avg_pick_s, ${avg('check_s')} AS avg_check_s,
                ROUND(AVG(lines)::numeric, 1)::float AS avg_lines
           FROM o WHERE status <> 'CANCELLED' GROUP BY sz
          ORDER BY CASE sz WHEN 'S' THEN 1 WHEN 'M' THEN 2 WHEN 'L' THEN 3 ELSE 4 END`),
      q(`SELECT dtype AS delivery_type, COUNT(*)::int AS orders, COUNT(*) FILTER (WHERE status = 'DONE')::int AS done,
                ${avg('total_s')} AS avg_total_s, ${avg('pick_s')} AS avg_pick_s
           FROM o WHERE status <> 'CANCELLED' GROUP BY dtype ORDER BY orders DESC`),
      q(`SELECT COALESCE(NULLIF(btrim(customer_name), ''), 'Unknown') AS customer,
                COUNT(*)::int AS orders, COALESCE(SUM(lines), 0)::int AS lines, COALESCE(SUM(qty), 0)::float AS qty,
                COALESCE(SUM(cartons), 0)::int AS cartons, COALESCE(SUM(cut), 0)::int AS cut,
                MODE() WITHIN GROUP (ORDER BY dtype) AS usual_delivery
           FROM o WHERE status <> 'CANCELLED' GROUP BY 1 ORDER BY orders DESC, lines DESC LIMIT 15`),
      q(`SELECT EXTRACT(HOUR FROM picker_end AT TIME ZONE '${TZ}')::int AS hour, COUNT(*)::int AS picked
           FROM o WHERE picker_end IS NOT NULL GROUP BY 1 ORDER BY 1`),
      q(`SELECT p.id::text AS id, p.name, COUNT(*)::int AS assigned,
                COUNT(*) FILTER (WHERE o.picker_end IS NOT NULL)::int AS picked,
                ${avg('o.pick_s')} AS avg_pick_s,
                COALESCE(SUM(o.lines) FILTER (WHERE o.picker_end IS NOT NULL), 0)::int AS lines,
                COALESCE(SUM(o.short), 0)::int AS short, COALESCE(SUM(o.cut), 0)::int AS cut,
                ROUND((SUM(o.lines) FILTER (WHERE o.pick_s IS NOT NULL) * 3600.0
                       / NULLIF(SUM(o.pick_s), 0))::numeric, 1)::float AS lines_per_hour
           FROM o JOIN pickers p ON p.id = o.picker_id
          WHERE o.status <> 'CANCELLED'
          GROUP BY p.id, p.name ORDER BY picked DESC, p.name`),
      q(`SELECT o.picker_id::text AS id, o.sz AS size, COUNT(*)::int AS n, ${avg('o.pick_s')} AS avg_pick_s
           FROM o WHERE o.picker_id IS NOT NULL AND o.pick_s IS NOT NULL GROUP BY 1, 2`),
      q(`SELECT c.id::text AS id, c.name,
                COUNT(*) FILTER (WHERE o.checker_id = c.id)::int AS checked,
                COUNT(*) FILTER (WHERE o.checker2_id = c.id)::int AS second_checks,
                ${avg('o.check_s')} AS avg_check_s,
                COALESCE(SUM(o.lines) FILTER (WHERE o.checker_id = c.id), 0)::int AS lines,
                COALESCE(SUM(o.cut) FILTER (WHERE o.checker_id = c.id), 0)::int AS cut,
                COALESCE(SUM(o.extra) FILTER (WHERE o.checker_id = c.id), 0)::int AS extra,
                COALESCE(SUM(o.cartons) FILTER (WHERE o.checker_id = c.id), 0)::int AS cartons
           FROM o JOIN checkers c ON c.id = o.checker_id OR c.id = o.checker2_id
          WHERE o.status = 'DONE'
          GROUP BY c.id, c.name ORDER BY checked DESC, c.name`),
      q(`SELECT o.checker_id::text AS id, o.sz AS size, COUNT(*)::int AS n, ${avg('o.check_s')} AS avg_check_s
           FROM o WHERE o.checker_id IS NOT NULL AND o.check_s IS NOT NULL AND o.status = 'DONE' GROUP BY 1, 2`),
    ]);

    const bySizeFor = (rows, id, key) => Object.fromEntries(rows.filter(r => r.id === id).map(r => [r.size, { n: r.n, avg_s: r[key] }]));
    res.json({
      range: { from, to, department: dept || 'all' },
      summary: summary[0],
      status,
      daily,
      by_size: bySize,
      by_delivery: byDelivery,
      by_customer: byCustomer,
      by_hour: byHour,
      pickers: pickers.map(p => ({ ...p, by_size: bySizeFor(pickerSize, p.id, 'avg_pick_s') })),
      checkers: checkers.map(c => ({ ...c, by_size: bySizeFor(checkerSize, c.id, 'avg_check_s') })),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
