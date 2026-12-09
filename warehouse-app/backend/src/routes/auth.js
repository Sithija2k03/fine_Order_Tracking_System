const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const auth = require('../middleware/auth');
const migrate = require('../config/migrate');

const ROLES = ['superadmin', 'admin', 'checker', 'picker'];

// Login (every role uses the same login page). Username is not case-sensitive.
router.post('/login', async (req, res) => {
  const { username, password } = req.body;
  try {
    const result = await pool.query(
      'SELECT * FROM users WHERE lower(username::text) = lower($1::text) ORDER BY (username::text = $1::text) DESC LIMIT 1', [String(username || '').trim()]
    );
    const user = result.rows[0];
    if (!user) return res.status(401).json({ error: 'Invalid credentials' });

    const valid = await bcrypt.compare(String(password || ''), user.password_hash);
    if (!valid) return res.status(401).json({ error: 'Invalid credentials' });

    const role = ROLES.includes(user.role) ? user.role : 'admin';
    const token = jwt.sign(
      { id: user.id, username: user.username, role },
      process.env.JWT_SECRET,
      { expiresIn: '12h' }
    );

    res.json({ token, username: user.username, role });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Setup check — which starting accounts exist and whether creating them failed.
// Shows no passwords or hashes.
router.get('/setup-status', async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT username, role FROM users WHERE lower(username::text) IN ('sithija', 'picker', 'checker')`);
    res.json({ accounts: r.rows, seed: migrate.seedStatus });
  } catch (err) {
    res.status(500).json({ error: err.message, seed: migrate.seedStatus });
  }
});

// ── User accounts (super admin only) ──────────────────────────────────
const superOnly = auth.allow();   // only superadmin passes an empty list

router.get('/users', superOnly, async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT id::text AS id, username, role, created_at FROM users ORDER BY
         CASE role WHEN 'superadmin' THEN 0 WHEN 'admin' THEN 1 WHEN 'checker' THEN 2 ELSE 3 END, lower(username)`);
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/users', superOnly, async (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  const role = req.body.role;
  if (!/^[A-Za-z0-9._@-]{3,40}$/.test(username)) return res.status(400).json({ error: 'Username: 3–40 letters, numbers or . _ @ -' });
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
  if (!ROLES.includes(role)) return res.status(400).json({ error: 'Choose a role' });
  try {
    const exists = await pool.query('SELECT 1 FROM users WHERE lower(username::text) = lower($1::text)', [username]);
    if (exists.rows[0]) return res.status(409).json({ error: 'That username is already taken' });
    const hash = await bcrypt.hash(password, 10);
    const r = await pool.query(
      (await migrate.insertUserSql(false)) + ' RETURNING id::text AS id, username, role, created_at', [username, hash, role]);
    res.status(201).json(r.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Change a user's role and/or password
router.patch('/users/:id', superOnly, async (req, res) => {
  const { role, password } = req.body;
  if (role !== undefined && !ROLES.includes(role)) return res.status(400).json({ error: 'Invalid role' });
  if (password !== undefined && String(password).length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
  if (role !== undefined && role !== 'superadmin' && String(req.params.id) === String(req.user.id)) {
    return res.status(400).json({ error: 'You cannot remove your own super admin role' });
  }
  try {
    const hash = password !== undefined ? await bcrypt.hash(String(password), 10) : null;
    const r = await pool.query(
      `UPDATE users SET role = COALESCE($2::text, role), password_hash = COALESCE($3::text, password_hash)
        WHERE id::text = $1 RETURNING id::text AS id, username, role, created_at`,
      [req.params.id, role ?? null, hash]);
    if (!r.rows[0]) return res.status(404).json({ error: 'User not found' });
    res.json(r.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/users/:id', superOnly, async (req, res) => {
  if (String(req.params.id) === String(req.user.id)) return res.status(400).json({ error: 'You cannot delete your own account' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Approvals keep the approver's name (approved_by_name); just drop the link
    await client.query('SAVEPOINT a');
    try { await client.query(`UPDATE orders SET approved_by = NULL WHERE approved_by::text = $1`, [req.params.id]); }
    catch { await client.query('ROLLBACK TO SAVEPOINT a'); }
    const r = await client.query('DELETE FROM users WHERE id::text = $1 RETURNING username', [req.params.id]);
    if (!r.rows[0]) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'User not found' }); }
    await client.query('COMMIT');
    res.json({ ok: true });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    res.status(err.code === '23503' ? 409 : 500).json({
      error: err.code === '23503' ? 'This user is linked to other records. Change the password or role instead.' : err.message });
  } finally {
    client.release();
  }
});

module.exports = router;
