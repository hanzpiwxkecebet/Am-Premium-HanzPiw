const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../server/routes/admin.js'), 'utf8');

// Admin: email + pengumuman. Manager: + statistik/log/user/limit/suspend/redeem. Sisanya wajib owner.
test('rute admin: pembagian izin per menu', () => {
  const re = /^(?:router\.(?:get|post|put|patch|delete)|update)\(\s*'([^']+)',\s*\.\.\.(\w+(?:\([^)]*\))?)/gm;
  const want = [
    [/^\/stats$/, "menu('overview')"], [/^\/logs$/, "menu('logs')"], [/^\/users\/:uid\/role$/, "menu('staff')"],
    [/^\/users(\/:uid)?$/, "anyMenu('users', 'staff')"], [/^\/users\/:uid\/(limit|suspend|activate)$/, "menu('users')"],
    [/^\/redeem/, "menu('redeem')"], [/^\/emails/, "menu('emails')"], [/^\/announcements/, "menu('announce')"],
    [/^\/(community|level)/, "menu('community')"], [/^\/ops/, "menu('ops')"], [/^\/stats\/daily$/, "menu('ops')"],
    [/^\/(songs|lyrics)/, "menu('audio')"], [/^\/team$/, "menu('staff')"], [/^\/(wa-alert|ai)/, "menu('system')"],
    [/^\/system\/reset-/, "menu('danger')"],
  ];
  let m, seen = 0;
  while ((m = re.exec(src))) {
    seen++;
    const [, route, guard] = m;
    assert.notEqual(guard, 'isManager', route);
    assert.notEqual(guard, 'isAdmin', route);
    const hit = want.find(([rx]) => rx.test(route));
    if (hit) assert.equal(guard, hit[1], route + ' (' + guard + ')');
    else assert.match(guard, /^(menu|anyMenu)\(/, 'semua rute harus pakai izin menu: ' + route + ' (' + guard + ')');
  }
  assert.ok(seen > 30);
});

test('rute admin: ubah role tetap hanya owner', () => {
  assert.match(src, /update\('\/users\/:uid\/role', \.\.\.menu\('staff'\)/);
});
