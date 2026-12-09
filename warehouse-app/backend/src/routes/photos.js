const express = require('express');
const router = express.Router();
const pool = require('../config/db');
const auth = require('../middleware/auth');

// Profile photos for pickers and checkers.
// Stored in their own table (role + person id) so the people lists stay light:
// lists only carry `photo_at` (a version number) and the image itself is
// fetched once from /api/photos/:role/:id?v=<photo_at> and cached by the browser.

const ROLES = { picker: 'pickers', checker: 'checkers' };
const MAX_BYTES = 400 * 1024;

router.get('/:role/:id', async (req, res) => {
  if (!ROLES[req.params.role]) return res.status(404).end();
  try {
    const r = await pool.query(
      'SELECT mime, data FROM person_photos WHERE role = $1 AND person_id = $2',
      [req.params.role, req.params.id]);
    if (!r.rows[0]) return res.status(404).end();
    res.set('Content-Type', r.rows[0].mime);
    // The URL changes whenever the photo changes (?v=…), so it can be cached for good
    res.set('Cache-Control', req.query.v ? 'public, max-age=31536000, immutable' : 'no-cache');
    res.send(r.rows[0].data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Upload / replace (admin only). Body: { image: "data:image/jpeg;base64,…" }
router.put('/:role/:id', auth.admin, async (req, res) => {
  const table = ROLES[req.params.role];
  if (!table) return res.status(400).json({ error: 'Unknown role' });
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(req.body?.image || '');
  if (!m) return res.status(400).json({ error: 'Send a JPEG, PNG or WebP image' });
  const data = Buffer.from(m[2], 'base64');
  if (data.length > MAX_BYTES) return res.status(413).json({ error: 'Photo is too large (max 400 KB)' });
  try {
    const person = await pool.query(`SELECT 1 FROM ${table} WHERE id::text = $1`, [req.params.id]);
    if (!person.rows[0]) return res.status(404).json({ error: 'Person not found' });
    const r = await pool.query(
      `INSERT INTO person_photos (role, person_id, mime, data, updated_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (role, person_id) DO UPDATE SET mime = EXCLUDED.mime, data = EXCLUDED.data, updated_at = NOW()
       RETURNING (EXTRACT(EPOCH FROM updated_at) * 1000)::bigint AS photo_at`,
      [req.params.role, req.params.id, m[1], data]);
    res.json({ photo_at: Number(r.rows[0].photo_at) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/:role/:id', auth.admin, async (req, res) => {
  if (!ROLES[req.params.role]) return res.status(400).json({ error: 'Unknown role' });
  try {
    await pool.query('DELETE FROM person_photos WHERE role = $1 AND person_id = $2', [req.params.role, req.params.id]);
    res.json({ photo_at: null });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
