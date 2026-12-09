import { describe, expect, it } from 'vitest';
import { pageTitleKey, PAGE_TITLES } from '@/lib/pageTitles';
import bn from '@/i18n/bn.json';
import en from '@/i18n/en.json';

describe('pageTitleKey', () => {
  it('picks the specific route before the general one', () => {
    expect(pageTitleKey('/orders/new')).toBe('newOrder');
    expect(pageTitleKey('/orders/42')).toBe('order');
    expect(pageTitleKey('/orders/42/checkout')).toBe('checkout');
    expect(pageTitleKey('/admin/reports-export')).toBe('adminReportsExport');
    expect(pageTitleKey('/admin/reports/7')).toBe('adminReports');
  });
  it('falls back to notFound', () => {
    expect(pageTitleKey('/no/such/page')).toBe('notFound');
  });
  it('has a title in both languages for every key', () => {
    for (const [, key] of [...PAGE_TITLES, [null, 'notFound']]) {
      expect(bn.pageTitle[key], `bn ${key}`).toBeTruthy();
      expect(en.pageTitle[key], `en ${key}`).toBeTruthy();
    }
  });
});
