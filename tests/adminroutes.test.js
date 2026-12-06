const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../server/routes/admin.js'), 'utf8');

// Admin: email + pengumuman. Manager: + statistik/log/user/limit/suspend/redeem. Sisanya wajib owner.
test('rute admin: pembagian izin per role', () => {
  const re = /^(?:router\.(?:get|post|put|patch|delete)|update)\(\s*'([^']+)',\s*\.\.\.(\w+)/gm;
  const managerOk = [
    ['GET /stats', /^\/stats$/], ['users', /^\/users(\/:uid(\/(limit|suspend|activate))?)?$/], ['logs', /^\/logs$/],
    ['redeem list/create', /^\/redeem$/],
  ];
  let m, seen = 0;
  while ((m = re.exec(src))) {
    seen++;
    const [full, route, guard] = m;
    const isRole = /\/users\/:uid\/role$/.test(route);
    if (/^\/(emails|announcements)(\/|$)/.test(route)) assert.ok(['isAdmin', 'isModerator'].includes(guard), route);
    else if (!isRole && managerOk.some(([, rx]) => rx.test(route)) && !/delete\(/.test(full) && !/\/redeem\/:id/.test(route)) assert.equal(guard, 'isManager', 'harus manager: ' + route + ' (' + guard + ')');
    else assert.equal(guard, 'isOwner', 'harus owner: ' + route + ' (' + guard + ')');
  }
  assert.ok(seen > 30);
});

test('rute admin: ubah role tetap hanya owner', () => {
  assert.match(src, /update\('\/users\/:uid\/role', \.\.\.isOwner/);
});
