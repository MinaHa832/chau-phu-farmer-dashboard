'use strict';

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const vendor = path.resolve(path.dirname(require.resolve('@electric-sql/pglite')), '.');
const target = path.join(root, '_guest');
const sql = [
  'scripts/guest-auth.sql',
  'supabase/migrations/202611260001_shared_portal.sql',
  'supabase/seed.sql',
  'supabase/migrations/202611260002_shared_demo.sql',
  'supabase/demo-seed.sql',
  'supabase/migrations/202611270001_roles_flow_notices.sql',
  'supabase/migrations/202611290001_delivery_compliance.sql',
  'supabase/migrations/202611290002_risk_cases.sql',
  'supabase/migrations/202611290003_case_safety.sql',
  'supabase/migrations/202611290004_delivery_gate_read_model.sql',
  'scripts/guest-seed.sql'
];

fs.mkdirSync(target, { recursive: true });
fs.cpSync(vendor, target, {
  recursive: true,
  filter: file => fs.statSync(file).isDirectory() || /\.(?:js|wasm|data)$/.test(file)
});
if (!fs.existsSync(path.join(target, 'index.js'))) throw Error('PGlite browser module is missing');
fs.writeFileSync(path.join(target, 'setup.sql'), sql.map(file => fs.readFileSync(path.join(root, file), 'utf8')).join('\n'));

const index = path.join(root, 'index.html');
const html = fs.readFileSync(index, 'utf8');
const retiredFooter = '<div class="sidebar-mini">현장 운영 판단에는 사용 금지</div>';
if (html.includes(retiredFooter)) fs.writeFileSync(index, html.replace(retiredFooter, ''));
