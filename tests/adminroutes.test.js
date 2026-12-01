const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../server/routes/admin.js'), 'utf8');

// Admin hanya boleh: email + pengumuman. Semua rute lain wajib owner.
test('rute admin: selain email & pengumuman wajib owner', () => {
  const re = /^(?:router\.(?:get|post|put|patch|delete)|update)\(\s*'([^']+)',\s*\.\.\.(\w+)/gm;
  let m, seen = 0;
  while ((m = re.exec(src))) {
    seen++;
    const [, route, guard] = m;
    const adminOk = /^\/(emails|announcements)(\/|$)/.test(route);
    if (adminOk) assert.ok(['isAdmin', 'isModerator'].includes(guard), route);
    else assert.equal(guard, 'isOwner', 'harus owner: ' + route + ' (' + guard + ')');
  }
  assert.ok(seen > 30);
});
