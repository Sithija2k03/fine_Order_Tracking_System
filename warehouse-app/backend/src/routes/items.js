const express = require('express');
const router = express.Router();
const multer = require('multer');
const pool = require('../config/db');
const auth = require('../middleware/auth');
const { parseItemMaster } = require('../utils/itemMasterParser');

// Item master: item code ↔ item name, used to complete the digital sales order
// when the sales order report only carries one of the two.

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = /\.xlsx$/i.test(file.originalname);
    cb(ok ? null : new Error('Upload the item master as an Excel .xlsx file'), ok);
  },
});

router.get('/stats', async (req, res) => {
  try {
    const r = await pool.query('SELECT COUNT(*)::int AS count, MAX(updated_at) AS updated_at FROM item_master');
    res.json(r.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Search by code or name — used by checkers when adding an extra item, and by the admin list
router.get('/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const limit = Math.min(Number(req.query.limit) || 15, 100);
  try {
    if (!q) {
      const r = await pool.query('SELECT item_code, item_name, unit FROM item_master ORDER BY item_code LIMIT $1', [limit]);
      return res.json(r.rows);
    }
    const like = '%' + q.replace(/[%_\\]/g, m => '\\' + m) + '%';
    const r = await pool.query(
      `SELECT item_code, item_name, unit FROM item_master
        WHERE item_code ILIKE $1 OR item_name ILIKE $1
        ORDER BY (upper(item_code) = upper($2)) DESC, (item_code ILIKE $2 || '%') DESC, item_code
        LIMIT $3`,
      [like, q, limit]);
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Upload / refresh the item master. Existing codes are updated, new ones added,
// nothing is deleted (so an export of only some items is safe).
router.post('/upload', auth.admin, (req, res) => {
  upload.single('file')(req, res, async (uploadErr) => {
    if (uploadErr) return res.status(400).json({ error: uploadErr.message });
    if (!req.file) return res.status(400).json({ error: 'No file received' });
    let parsed;
    try { parsed = await parseItemMaster(req.file.buffer); }
    catch (err) { return res.status(400).json({ error: err.message }); }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const before = (await client.query('SELECT COUNT(*)::int AS n FROM item_master')).rows[0].n;
      const CHUNK = 5000;
      for (let i = 0; i < parsed.items.length; i += CHUNK) {
        const part = parsed.items.slice(i, i + CHUNK);
        await client.query(
          `INSERT INTO item_master (item_code, item_name, unit, updated_at)
           SELECT * , NOW() FROM unnest($1::text[], $2::text[], $3::text[])
           ON CONFLICT (item_code) DO UPDATE
             SET item_name = EXCLUDED.item_name,
                 unit = COALESCE(NULLIF(EXCLUDED.unit, ''), item_master.unit),
                 updated_at = NOW()`,
          [part.map(x => x.code), part.map(x => x.name), part.map(x => x.unit)]);
      }
      const after = (await client.query('SELECT COUNT(*)::int AS n FROM item_master')).rows[0].n;
      await client.query('COMMIT');
      res.json({
        total: parsed.items.length,
        added: after - before,
        updated: parsed.items.length - (after - before),
        skipped: parsed.skipped,
        sheet: parsed.sheet,
        columns: parsed.columns,
        count: after,
      });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      res.status(500).json({ error: err.message });
    } finally {
      client.release();
    }
  });
});

module.exports = router;
