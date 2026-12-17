import test from 'node:test';
import assert from 'node:assert/strict';
import { cashIssue, cashOptions } from '../src/lib/tender.ts';

test('Tunai membutuhkan nominal yang sah dan mencukupi', () => {
  for (const amount of [0, -1, NaN, Infinity, 504999]) assert.ok(cashIssue('Tunai', 505000, amount));
  for (const amount of [505000, 600000]) assert.equal(cashIssue('Tunai', 505000, amount), '');
});

test('Nominal DP, bayar nanti dan nontunai mengikuti tagihan saat ini', () => {
  assert.ok(cashIssue('Tunai', 252500, 240000));
  assert.equal(cashIssue('Tunai', 252500, 252500), '');
  assert.equal(cashIssue('Tunai', 0, 0), '');
  for (const method of ['QRIS', 'Transfer', 'OVO']) assert.equal(cashIssue(method, 505000, 0), '');
});

test('Pilihan uang dimulai dari uang pas, naik, dan tidak berulang', () => {
  assert.deepEqual(cashOptions(505000), [505000, 550000, 555000]);
  assert.deepEqual(cashOptions(100000), [100000, 150000]);
  assert.deepEqual(cashOptions(0), []);
});
