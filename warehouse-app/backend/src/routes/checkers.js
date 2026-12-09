const express = require('express');
const router = express.Router();
const pool = require('../config/db');
const auth = require('../middleware/auth');

// Get checkers by department (public)
router.get('/', async (req, res) => {
  const { department } = req.query;
  try {
    const result = await pool.query(
      `SELECT c.id, c.name, c.department, (EXTRACT(EPOCH FROM ph.updated_at) * 1000)::bigint AS photo_at
         FROM checkers c
         LEFT JOIN person_photos ph ON ph.role = 'checker' AND ph.person_id = c.id::text
        WHERE c.active = true AND c.department = $1 ORDER BY c.name`,
      [department || 'machinery']
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Add checker (admin only)
router.post('/', auth.admin, async (req, res) => {
  const { name, department } = req.body;
  try {
    const result = await pool.query(
      'INSERT INTO checkers (name, department) VALUES ($1, $2) RETURNING *',
      [name, department]
    );
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete checker (admin only)
router.delete('/:id', auth.admin, async (req, res) => {
  try {
    await pool.query('UPDATE checkers SET active = false WHERE id = $1', [req.params.id]);
    res.json({ message: 'Checker removed' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get checker dashboard data
router.get('/:id/orders', async (req, res) => {
  try {
    const q_checker = pool.query(
      `SELECT c.name, (EXTRACT(EPOCH FROM ph.updated_at) * 1000)::bigint AS photo_at FROM checkers c
         LEFT JOIN person_photos ph ON ph.role = 'checker' AND ph.person_id = c.id::text
        WHERE c.id = $1`, [req.params.id]
    );

    // Every open order of the checker's department (last 7 days) can be checked —
    // whether or not the picker pressed start / finish. Picked ones come first.
    const q_available = pool.query(
      `SELECT o.id, o.so_number, o.status, o.size, o.delivery_type, o.customer_name,
              TO_CHAR(o.created_at, 'YYYY-MM-DD') AS order_date,
              (SELECT COUNT(*) FROM order_lines l WHERE l.order_id = o.id::text AND l.picked_qty IS NOT NULL AND l.picked_qty < l.qty)::int AS lines_short,
              (SELECT COUNT(*) FROM order_lines l WHERE l.order_id = o.id::text AND l.picked_qty IS NULL)::int AS lines_unchecked,
              (SELECT COUNT(*) FROM order_lines l WHERE l.order_id = o.id::text)::int AS line_count,
              o.needs_second_checker, o.checker_id,
              p.name AS picker_name,
              c.name AS checker1_name
       FROM orders o
       JOIN checkers me ON me.id::text = $1
       LEFT JOIN pickers p ON o.picker_id = p.id
       LEFT JOIN checkers c ON o.checker_id = c.id
       WHERE o.status IN ('UNASSIGNED', 'ASSIGNED', 'PICKING', 'PICKED')
         AND o.department = me.department
         AND o.created_at >= CURRENT_DATE - 6
       ORDER BY CASE o.status WHEN 'PICKED' THEN 0 WHEN 'PICKING' THEN 1 WHEN 'ASSIGNED' THEN 2 ELSE 3 END,
                (o.delivery_type IN ('Pronto', 'Transport')) DESC,
                o.picker_end ASC NULLS LAST, o.so_number`,
      [req.params.id]
    );

    // Orders needing second checker (PICKED, needs_second_checker=true, no checker2 yet)
    const q_needSecond = pool.query(
      `SELECT o.id, o.so_number, o.status, o.size, o.delivery_type,
              (SELECT COUNT(*) FROM order_lines l WHERE l.order_id = o.id::text AND l.picked_qty IS NOT NULL AND l.picked_qty < l.qty)::int AS lines_short,
              (SELECT COUNT(*) FROM order_lines l WHERE l.order_id = o.id::text AND l.picked_qty IS NULL)::int AS lines_unchecked,
              (SELECT COUNT(*) FROM order_lines l WHERE l.order_id = o.id::text)::int AS line_count,
              o.needs_second_checker, o.checker_id,
              p.name AS picker_name,
              c.name AS checker1_name
       FROM orders o
       LEFT JOIN pickers p ON o.picker_id = p.id
       LEFT JOIN checkers c ON o.checker_id = c.id
       WHERE o.status = 'CHECKING'
         AND o.needs_second_checker = true
         AND o.checker2_id IS NULL
         AND o.checker_id != $1
         AND DATE(o.created_at) = CURRENT_DATE
       ORDER BY o.picker_end ASC`,
      [req.params.id]
    );

    // Orders this checker is currently checking (as checker 1)
    const q_mine = pool.query(
      `SELECT o.id, o.so_number, o.status, o.size, o.delivery_type,
              (SELECT COUNT(*) FROM order_lines l WHERE l.order_id = o.id::text AND l.picked_qty IS NOT NULL AND l.picked_qty < l.qty)::int AS lines_short,
              (SELECT COUNT(*) FROM order_lines l WHERE l.order_id = o.id::text AND l.picked_qty IS NULL)::int AS lines_unchecked,
              (SELECT COUNT(*) FROM order_lines l WHERE l.order_id = o.id::text)::int AS line_count,
              o.needs_second_checker, o.checker2_id,
              p.name AS picker_name,
              c2.name AS checker2_name
       FROM orders o
       LEFT JOIN pickers p ON o.picker_id = p.id
       LEFT JOIN checkers c2 ON o.checker2_id = c2.id
       WHERE o.checker_id = $1 AND o.status = 'CHECKING'
         AND DATE(o.created_at) = CURRENT_DATE`,
      [req.params.id]
    );

    // Orders this checker is checking as checker 2
    const q_mineAsChecker2 = pool.query(
      `SELECT o.id, o.so_number, o.status, o.size, o.delivery_type,
              (SELECT COUNT(*) FROM order_lines l WHERE l.order_id = o.id::text AND l.picked_qty IS NOT NULL AND l.picked_qty < l.qty)::int AS lines_short,
              (SELECT COUNT(*) FROM order_lines l WHERE l.order_id = o.id::text AND l.picked_qty IS NULL)::int AS lines_unchecked,
              (SELECT COUNT(*) FROM order_lines l WHERE l.order_id = o.id::text)::int AS line_count,
              o.needs_second_checker,
              p.name AS picker_name,
              c1.name AS checker1_name
       FROM orders o
       LEFT JOIN pickers p ON o.picker_id = p.id
       LEFT JOIN checkers c1 ON o.checker_id = c1.id
       WHERE o.checker2_id = $1 AND o.status = 'CHECKING'
         AND DATE(o.created_at) = CURRENT_DATE`,
      [req.params.id]
    );

    // Done orders
    const q_done = pool.query(
      `SELECT o.id, o.so_number, o.status, o.size, o.delivery_type,
              (SELECT COUNT(*) FROM order_lines l WHERE l.order_id = o.id::text AND l.picked_qty IS NOT NULL AND l.picked_qty < l.qty)::int AS lines_short,
              (SELECT COUNT(*) FROM order_lines l WHERE l.order_id = o.id::text AND l.picked_qty IS NULL)::int AS lines_unchecked,
              (SELECT COUNT(*) FROM order_lines l WHERE l.order_id = o.id::text)::int AS line_count,
              p.name AS picker_name
       FROM orders o
       LEFT JOIN pickers p ON o.picker_id = p.id
       WHERE (o.checker_id = $1 OR o.checker2_id = $1)
         AND o.status = 'DONE'
         AND DATE(o.created_at) = CURRENT_DATE
       ORDER BY o.checker_end DESC`,
      [req.params.id]
    );

    // All six queries run in parallel instead of one after another
    const [checker, available, needSecond, mine, mineAsChecker2, done] = await Promise.all(
      [q_checker, q_available, q_needSecond, q_mine, q_mineAsChecker2, q_done]
    );
    if (!checker.rows[0]) return res.status(404).json({ error: 'Checker not found' });

    res.json({
      checkerName: checker.rows[0].name,
      photoAt: checker.rows[0].photo_at ? Number(checker.rows[0].photo_at) : null,
      availableOrders: available.rows,
      needSecondChecker: needSecond.rows,
      myOrders: mine.rows,
      myOrdersAsChecker2: mineAsChecker2.rows,
      doneOrders: done.rows
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;