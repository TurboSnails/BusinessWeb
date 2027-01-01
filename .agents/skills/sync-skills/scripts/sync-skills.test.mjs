import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sync, parseArgs } from './sync-skills.mjs';

const mk = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sync-skills-'));

const skill = (root, name, body = 'a') => {
  fs.mkdirSync(path.join(root, name, 'references'), { recursive: true });
  fs.writeFileSync(path.join(root, name, 'SKILL.md'), `---\nname: ${name}\n---\n${body}`);
  fs.writeFileSync(path.join(root, name, 'references', 'x.md'), body);
};

test('--all-installed includes existing global roots once and skips unrelated directories', t => {
  const home = mk(), from = path.join(home, 'src');
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  skill(from, 'one'); skill(from, 'two');
  const roots = ['.claude', '.copilot', '.gemini/config', '.codeium/windsurf', 'custom codex'];
  for (const prefix of [...roots, '.gemini/antigravity-backup', '.other']) {
    fs.mkdirSync(path.join(home, prefix, 'skills'), { recursive: true });
  }
  fs.symlinkSync('config', path.join(home, '.gemini/antigravity'));
  const run = (...args) => execFileSync(process.execPath, [
    fileURLToPath(new URL('sync-skills.mjs', import.meta.url)), '--from', from,
    '--only', 'one', '--all-installed', ...args,
  ], { env: { HOME: home, CODEX_HOME: path.join(home, 'custom codex') }, encoding: 'utf8' });
  assert.match(run(), /新建链接 5/);
  assert.equal(fs.existsSync(path.join(home, '.agents')), false);
  run('--apply');
  for (const prefix of roots) {
    assert.equal(fs.realpathSync(path.join(home, prefix, 'skills/one')), fs.realpathSync(path.join(home, '.agents/skills/one')));
  }
  assert.match(run(), /新建链接 0，已正确 5，冲突 0/);
  for (const p of ['.agents/skills/two', '.gemini/antigravity-backup/skills/one', '.other/skills/one', '.cursor']) {
    assert.equal(fs.existsSync(path.join(home, p)), false);
  }
  assert.throws(() => parseArgs(['--all-installed', '--agents', 'foo']), /--agents/);
});

test('dry-run changes nothing; apply copies and links', () => {
  const t = mk(), from = path.join(t, 'src'), hub = path.join(t, 'hub'), ag = path.join(t, 'agent');
  skill(from, 'one'); fs.mkdirSync(path.join(from, 'not-a-skill'), { recursive: true });
  const dry = sync({ from, hub, agents: [ag] });
  assert.deepEqual(dry.added, ['one']);
  assert.equal(fs.existsSync(hub), false);
  assert.deepEqual(dry.skipped, ['not-a-skill']);
  const r = sync({ from, hub, agents: [ag], apply: true });
  assert.equal(fs.readFileSync(path.join(hub, 'one', 'references', 'x.md'), 'utf8'), 'a');
  assert.equal(fs.realpathSync(path.join(ag, 'one')), fs.realpathSync(path.join(hub, 'one')));
  assert.ok(!path.isAbsolute(fs.readlinkSync(path.join(ag, 'one'))));
  assert.equal(r.linked.length, 1);
});

test('second run is idempotent; changed skill is updated with backup', () => {
  const t = mk(), from = path.join(t, 'src'), hub = path.join(t, 'hub'), ag = path.join(t, 'agent');
  skill(from, 'one');
  sync({ from, hub, agents: [ag], apply: true });
  const again = sync({ from, hub, agents: [ag], apply: true });
  assert.deepEqual([again.added, again.updated, again.linked], [[], [], []]);
  assert.deepEqual(again.unchanged, ['one']);
  skill(from, 'one', 'b');
  const upd = sync({ from, hub, agents: [ag], apply: true });
  assert.deepEqual(upd.updated, ['one']);
  assert.equal(fs.readFileSync(path.join(hub, 'one', 'references', 'x.md'), 'utf8'), 'b');
  assert.equal(fs.readFileSync(path.join(upd.backup, 'one', 'references', 'x.md'), 'utf8'), 'a');
});

for (const operation of ['copyFileSync', 'renameSync']) {
  test(`failed ${operation} keeps the previous skill and its links usable`, t => {
    const base = mk(), from = path.join(base, 'src'), hub = path.join(base, 'hub'), ag = path.join(base, 'agent');
    t.after(() => fs.rmSync(base, { recursive: true, force: true }));
    const apply = () => sync({ from, hub, agents: [ag], apply: true });
    skill(from, 'one', 'old');
    apply();
    skill(from, 'one', 'new');
    const original = fs[operation];
    let failed = false;
    t.mock.method(fs, operation, (source, destination, ...args) => {
      if (!failed && (operation === 'copyFileSync' || destination === path.join(hub, 'one'))) {
        failed = true;
        throw new Error('simulated I/O failure');
      }
      return original(source, destination, ...args);
    });
    assert.throws(apply, /simulated I\/O failure/);
    assert.deepEqual(fs.readdirSync(hub), ['one']);
    assert.equal(fs.readFileSync(path.join(ag, 'one', 'references', 'x.md'), 'utf8'), 'old');
    apply();
    assert.equal(fs.readFileSync(path.join(ag, 'one', 'references', 'x.md'), 'utf8'), 'new');
  });
}

test('existing real dir or foreign link is a conflict unless --force', () => {
  const t = mk(), from = path.join(t, 'src'), hub = path.join(t, 'hub'), ag = path.join(t, 'agent');
  skill(from, 'one'); skill(ag, 'one', 'mine');
  const r = sync({ from, hub, agents: [ag], apply: true });
  assert.equal(r.conflicts.length, 1);
  assert.equal(fs.lstatSync(path.join(ag, 'one')).isSymbolicLink(), false);
  const f = sync({ from, hub, agents: [ag], apply: true, force: true });
  assert.equal(f.conflicts.length, 0);
  assert.equal(fs.lstatSync(path.join(ag, 'one')).isSymbolicLink(), true);
  const saved = path.join(f.backup, 'agents', `${path.basename(t)}-agent`, 'one', 'references', 'x.md');
  assert.equal(fs.readFileSync(saved, 'utf8'), 'mine');
});

test('only / exclude / no-link and same-dir guard', () => {
  const t = mk(), from = path.join(t, 'src'), hub = path.join(t, 'hub'), ag = path.join(t, 'agent');
  skill(from, 'a'); skill(from, 'b'); skill(from, 'c');
  const r = sync({ from, hub, agents: [ag], apply: true, only: ['a', 'b'], exclude: ['b'], noLink: true });
  assert.deepEqual(r.added, ['a']);
  assert.equal(fs.existsSync(ag), false);
  assert.throws(() => sync({ from: hub, hub }), /相同/);
  assert.throws(() => parseArgs(['--bogus']), /未知参数/);
});
