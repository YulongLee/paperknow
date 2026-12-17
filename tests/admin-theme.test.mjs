import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

function screen(t, name, extraSheets = []) {
  const read = file => readFileSync(new URL('../dist/' + file, import.meta.url), 'utf8');
  const {window} = new JSDOM(read(name + '.html'));
  t.after(() => window.close());
  const doc = window.document;
  const sheets = [...doc.querySelectorAll('link[rel="stylesheet"]')].map(link => link.getAttribute('href').slice(1));
  for (const file of [...sheets, ...extraSheets]) {
    const style = doc.createElement('style');
    style.textContent = read(file);
    doc.head.append(style);
  }
  return {doc, style: selector => window.getComputedStyle(doc.querySelector(selector))};
}

test('the dashboard palette also applies to other sections, lazy-loaded forms and dialogs outside the main content', t => {
  const {doc, style} = screen(t, 'admin', ['admin-credit-codes.css', 'admin-tool-billing.css']);
  doc.querySelector('#admin-app').hidden = false;
  const main = doc.querySelector('#admin-content');
  main.dataset.section = 'overview';
  main.innerHTML = '<section class="panel"></section>';
  const panel = style('.panel').background;
  assert.equal(style('html').colorScheme, 'dark');
  assert.equal(style('html').background, 'var(--canvas)');
  assert.equal(panel, 'var(--panel)');
  for (const section of ['users','jobs','results','feedback','revenue','orders','payments','credit-codes','monitoring','usage','settings','audit']) {
    main.dataset.section = section;
    assert.equal(style('.panel').background, panel, section);
  }
  main.innerHTML = '<div class="revenue-metric"></div><div class="code-admin-metrics"><article></article></div><div class="tool-billing-row"></div>';
  assert.equal(style('.revenue-metric').background, panel);
  assert.equal(style('.code-admin-metrics article').background, panel);
  assert.equal(style('.tool-billing-row').background, 'var(--surface)');
  assert.equal(style('#admin-dialog').background, panel);
  doc.querySelector('#admin-dialog').classList.add('user-management-dialog');
  assert.equal(style('#admin-dialog').background, panel);
});

test('only admin sign-in shares console colors, including notices and action states', t => {
  const admin = screen(t, 'admin').style('html');
  const {doc, style} = screen(t, 'auth');
  const publicPage = style('html').background;
  assert.notEqual(publicPage, admin.background);
  doc.documentElement.classList.add('admin-signin');
  const login = style('html');
  assert.equal(login.colorScheme, 'dark');
  for (const token of ['canvas','panel','wash','ink','text','muted','blue','primary','green','amber','red','red-soft','green-soft','amber-soft']) {
    const key = '--' + token;
    assert.ok(admin.getPropertyValue(key), key);
    assert.equal(login.getPropertyValue(key), admin.getPropertyValue(key), key);
  }
  assert.equal(style('.auth-layout').background, 'var(--panel)');
  assert.equal(style('.submit-button').background, 'var(--primary)');
  doc.documentElement.classList.remove('admin-signin');
  assert.equal(style('html').background, publicPage);
});
