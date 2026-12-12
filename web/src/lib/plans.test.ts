import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatPlanPrice, monthsFree, perWorkingDay } from './plans.ts';
test('annual price shows months free', () => {
  assert.equal(monthsFree({ monthlyMinor: 149900, annualMinor: 1499000 }), 2);
  assert.equal(formatPlanPrice({ monthlyMinor: 149900, annualMinor: 1499000 }), 'PKR 1,499 / month · PKR 14,990 / year (2 months free)');
});
test('free, custom and monthly-only plans format sensibly', () => {
  assert.equal(formatPlanPrice({ monthlyMinor: 0, annualMinor: 0 }), 'Free');
  assert.equal(formatPlanPrice({ monthlyMinor: null, annualMinor: null }), 'custom pricing');
  assert.equal(formatPlanPrice({ monthlyMinor: 100000, annualMinor: null }), 'PKR 1,000 / month');
  assert.equal(monthsFree({ monthlyMinor: 100000, annualMinor: 1200000 }), 0, 'no discount -> 0 months free');
});
test('per working day helper', () => {
  assert.equal(perWorkingDay(600), 23); assert.equal(perWorkingDay(4000), 154); assert.equal(perWorkingDay(null), null);
});
