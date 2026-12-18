const pool = require('./db');

// Runs when the server starts. Every statement is idempotent
// (IF NOT EXISTS), so it is safe on every deploy — no manual SQL in Neon needed.
// Starting accounts — created only if the username does not exist yet.
// Passwords are stored as bcrypt hashes; change them from the Users page.
const SEED_USERS = [
  ['Sithija', '$2b$10$sLm/euGVeZ2Y76Vlplu0RuyF81L7RKFobP1.MnKXUKmKM4w7A3HTi', 'superadmin'],
  ['Picker',  '$2b$10$A7R1sVj3bm/Ok5HKvRN1XuJmMy1fg0.HKaVbTeuccvhEL6VfPtB1K', 'picker'],
  ['Checker', '$2b$10$/EAg02UsuL5/y33ZvyKf9u2gZXlfDssSrmgVHmyLHpSaQ9fc8RNiS', 'checker'],
];

// Outcome of the last seeding run — shown by GET /api/auth/setup-status
const seedStatus = { ranAt: null, error: null, created: [] };

// Works whatever the users.id column is (uuid / integer, with or without a default)
async function newUserIdSql() {
  const r = await pool.query(
    `SELECT data_type, column_default FROM information_schema.columns
      WHERE table_name = 'users' AND column_name = 'id' AND table_schema = current_schema()`);
  const col = r.rows[0];
  if (!col || col.column_default) return null;            // database fills it in
  if (col.data_type === 'uuid') return 'gen_random_uuid()';
  if (/int|numeric/.test(col.data_type)) return '(SELECT COALESCE(MAX(id), 0) + 1 FROM users)';
  return 'md5(random()::text)';
}

// Other required columns the users table may have (e.g. name, email, is_active):
// fill them with a sensible value so a new account can always be inserted.
async function extraUserColumns() {
  const r = await pool.query(
    `SELECT column_name, data_type FROM information_schema.columns
      WHERE table_name = 'users' AND table_schema = current_schema()
        AND is_nullable = 'NO' AND column_default IS NULL
        AND column_name NOT IN ('id', 'username', 'password_hash', 'role')`);
  return r.rows.map(c => {
    const t = c.data_type;
    const v = /char|text/.test(t) ? (/mail/i.test(c.column_name) ? `lower($1::text) || '@local'` : '$1::text')
      : t === 'boolean' ? (/active|enabled/i.test(c.column_name) ? 'true' : 'false')
      : /timestamp|date/.test(t) ? 'NOW()'
      : /int|numeric|double|real/.test(t) ? '0'
      : t === 'uuid' ? 'gen_random_uuid()'
      : `NULL`;
    return { col: `"${c.column_name}"`, val: v };
  });
}

// Builds "INSERT INTO users (...) SELECT ..." for $1 username, $2 hash, $3 role
async function insertUserSql(whereNotExists) {
  const idSql = await newUserIdSql();
  const extra = await extraUserColumns();
  const cols = [...(idSql ? ['id'] : []), 'username', 'password_hash', 'role', ...extra.map(e => e.col)];
  // Explicit ::text casts — username may be VARCHAR, and $1 is used in several places
  const vals = [...(idSql ? [idSql] : []), '$1::text', '$2::text', '$3::text', ...extra.map(e => e.val)];
  return `INSERT INTO users (${cols.join(', ')}) SELECT ${vals.join(', ')}`
    + (whereNotExists ? ` WHERE NOT EXISTS (SELECT 1 FROM users WHERE lower(username::text) = lower($1::text))` : '');
}

// One-off changes that must run only once (not on every restart)
async function runOnce(key, fn) {
  await pool.query('CREATE TABLE IF NOT EXISTS app_once (key TEXT PRIMARY KEY, done_at TIMESTAMPTZ NOT NULL DEFAULT NOW())');
  const r = await pool.query('INSERT INTO app_once (key) VALUES ($1) ON CONFLICT DO NOTHING RETURNING key', [key]);
  if (r.rowCount) await fn();
}

async function seedUsers() {
  seedStatus.ranAt = new Date().toISOString();
  seedStatus.error = null;
  seedStatus.created = [];
  try {
    const sql = await insertUserSql(true);
    for (const [u, h, role] of SEED_USERS) {
      const r = await pool.query(sql + ' RETURNING username', [u, h, role]);
      if (r.rowCount) seedStatus.created.push(u);
    }
    // "Sithija" already existed as an admin login → make it the super admin with the
    // requested password, once. Later password / role changes from the Users page stay.
    await runOnce('sithija-superadmin-v1', async () => {
      const [, hash] = SEED_USERS[0];
      const r = await pool.query(
        `UPDATE users SET role = 'superadmin', password_hash = $1::text
          WHERE lower(username::text) = 'sithija' RETURNING username`, [hash]);
      if (r.rowCount) seedStatus.created.push('Sithija (upgraded to super admin)');
    });
  } catch (err) {
    seedStatus.error = err.message;
    throw err;
  }
}

const STATEMENTS = [
  // Picker acknowledgement signatures — one row per signature taken.
  // IDs are stored as text so this works whatever type the existing tables use.
  `CREATE TABLE IF NOT EXISTS picker_signoffs (
     id          SERIAL PRIMARY KEY,
     picker_id   TEXT        NOT NULL,
     picker_name TEXT,
     department  TEXT        NOT NULL,
     order_ids   TEXT[]      NOT NULL,
     so_numbers  TEXT[]      NOT NULL,
     signature   TEXT        NOT NULL,
     signed_by   TEXT,
     signed_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  `CREATE INDEX IF NOT EXISTS idx_signoffs_picker   ON picker_signoffs (picker_id, signed_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_signoffs_orders   ON picker_signoffs USING GIN (order_ids)`,

  // Cancelled orders: remember who/when and the status before cancelling (for Restore)
  `ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ`,
  `ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancelled_by TEXT`,
  `ALTER TABLE orders ADD COLUMN IF NOT EXISTS status_before_cancel TEXT`,
  // If the status column is a Postgres enum, add the new value
  `DO $$
   DECLARE t regtype;
   BEGIN
     SELECT a.atttypid::regtype INTO t FROM pg_attribute a
      WHERE a.attrelid = 'orders'::regclass AND a.attname = 'status';
     IF EXISTS (SELECT 1 FROM pg_type WHERE oid = t AND typtype = 'e') THEN
       EXECUTE format('ALTER TYPE %s ADD VALUE IF NOT EXISTS %L', t, 'CANCELLED');
     END IF;
   END $$`,
  // If a CHECK constraint limits status values and doesn't allow CANCELLED, widen it
  `DO $$
   DECLARE r record;
   BEGIN
     FOR r IN SELECT conname FROM pg_constraint
               WHERE conrelid = 'orders'::regclass AND contype = 'c'
                 AND pg_get_constraintdef(oid) ILIKE '%status%'
                 AND pg_get_constraintdef(oid) ILIKE '%UNASSIGNED%'
                 AND pg_get_constraintdef(oid) NOT ILIKE '%CANCELLED%'
     LOOP
       EXECUTE format('ALTER TABLE orders DROP CONSTRAINT %I', r.conname);
       EXECUTE format('ALTER TABLE orders ADD CONSTRAINT %I CHECK (status IN '
         '(''UNASSIGNED'',''ASSIGNED'',''PICKING'',''PICKED'',''CHECKING'',''DONE'',''CANCELLED'')) NOT VALID', r.conname);
     END LOOP;
   END $$`,

  // Sales order lines — the digital pick list (one row per item)
  `ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_name TEXT`,
  `ALTER TABLE orders ADD COLUMN IF NOT EXISTS sales_rep TEXT`,
  `ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_address TEXT`,
  `ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_phone TEXT`,
  `ALTER TABLE orders ADD COLUMN IF NOT EXISTS order_type TEXT`,
  `ALTER TABLE orders ADD COLUMN IF NOT EXISTS report_date DATE`,
  `ALTER TABLE orders ADD COLUMN IF NOT EXISTS cartons INT`,
  `CREATE TABLE IF NOT EXISTS order_lines (
     id          SERIAL PRIMARY KEY,
     order_id    TEXT        NOT NULL,
     line_no     INT         NOT NULL,
     item_code   TEXT,
     description TEXT        NOT NULL,
     qty         NUMERIC     NOT NULL DEFAULT 0,
     unit        TEXT,
     location    TEXT,
     picked_qty  NUMERIC,
     picked_at   TIMESTAMPTZ
   )`,
  `CREATE INDEX IF NOT EXISTS idx_order_lines_order ON order_lines (order_id, line_no)`,

  // Item master (code ↔ name) — completes the digital sales order.
  // Codes are stored as given; lookups compare upper-cased codes / normalised names.
  `CREATE TABLE IF NOT EXISTS item_master (
     item_code  TEXT PRIMARY KEY,
     item_name  TEXT NOT NULL,
     unit       TEXT,
     updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  `CREATE INDEX IF NOT EXISTS idx_item_master_code_up ON item_master (upper(item_code))`,
  `CREATE INDEX IF NOT EXISTS idx_item_master_codekey ON item_master (upper(regexp_replace(item_code, '[^A-Za-z0-9]', '', 'g')))`,
  `CREATE INDEX IF NOT EXISTS idx_item_master_name_norm ON item_master (upper(regexp_replace(btrim(item_name), '\\s+', ' ', 'g')))`,

  // Checking on the digital sales order: per-item result, extra items, notes
  `ALTER TABLE order_lines ADD COLUMN IF NOT EXISTS check_status TEXT`,      // 'ok' | 'cut' | null
  `ALTER TABLE order_lines ADD COLUMN IF NOT EXISTS checked_at TIMESTAMPTZ`,
  `ALTER TABLE order_lines ADD COLUMN IF NOT EXISTS is_extra BOOLEAN NOT NULL DEFAULT false`,
  `ALTER TABLE order_lines ADD COLUMN IF NOT EXISTS added_by TEXT`,
  `ALTER TABLE orders ADD COLUMN IF NOT EXISTS check_notes TEXT`,
  `ALTER TABLE orders ADD COLUMN IF NOT EXISTS carton_weight NUMERIC`,
  `ALTER TABLE orders ADD COLUMN IF NOT EXISTS carton_weight_unit TEXT`,
  `ALTER TABLE order_lines ADD COLUMN IF NOT EXISTS checked_qty NUMERIC`,   // qty approved at checking, if changed
  `ALTER TABLE order_lines ADD COLUMN IF NOT EXISTS price NUMERIC`,
  `ALTER TABLE order_lines ADD COLUMN IF NOT EXISTS amount NUMERIC`,

  // User roles: superadmin | admin | checker | picker (existing logins are admins)
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'admin'`,
  `DO $$
   DECLARE c record;
   BEGIN
     FOR c IN SELECT conname FROM pg_constraint
               WHERE conrelid = 'users'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%role%'
     LOOP
       EXECUTE format('ALTER TABLE users DROP CONSTRAINT %I', c.conname);
     END LOOP;
     IF (SELECT data_type FROM information_schema.columns
          WHERE table_name = 'users' AND column_name = 'role' AND table_schema = current_schema()) <> 'text' THEN
       ALTER TABLE users ALTER COLUMN role DROP DEFAULT;
       ALTER TABLE users ALTER COLUMN role TYPE TEXT USING role::text;
       ALTER TABLE users ALTER COLUMN role SET DEFAULT 'admin';
     END IF;
   END $$`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW()`,
  // Profile photos for pickers / checkers (role = 'picker' | 'checker')
  `CREATE TABLE IF NOT EXISTS person_photos (
     role       TEXT        NOT NULL,
     person_id  TEXT        NOT NULL,
     mime       TEXT        NOT NULL,
     data       BYTEA       NOT NULL,
     updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     PRIMARY KEY (role, person_id)
   )`,

  // Speed up the daily dashboards
  `CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders (created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_orders_picker_id  ON orders (picker_id)`,
  `CREATE INDEX IF NOT EXISTS idx_orders_status     ON orders (status)`,
];

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

module.exports = async function migrate(attempt = 1) {
  try {
    await pool.query('SELECT 1');   // database reachable? (Neon may be waking up)
  } catch (err) {
    if (attempt >= 6) return console.error('⚠️  Migrations skipped — database unreachable:', err.message);
    await sleep(5000 * attempt);
    return migrate(attempt + 1);
  }

  let failed = 0;
  for (const sql of STATEMENTS) {
    try {
      await pool.query(sql);
    } catch (err) {
      failed++;
      console.error('⚠️  Migration step failed:', err.message);
    }
  }
  try { await seedUsers(); } catch (err) { failed++; console.error('⚠️  Seeding users failed:', err.message); }
  console.log(failed ? `⚠️  Migrations finished with ${failed} error(s)` : '✅ Database migrations checked');
};
module.exports.newUserIdSql = newUserIdSql;
module.exports.insertUserSql = insertUserSql;
module.exports.seedStatus = seedStatus;
