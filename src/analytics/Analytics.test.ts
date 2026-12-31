import { describe, expect, it } from 'vitest';
import { pageOf } from './Analytics';

describe('page kinds', () => {
  it('never sends a path, only its kind', () => {
    expect(pageOf('/')).toBe('home');
    expect(pageOf('/editor')).toBe('editor');
    expect(pageOf('/order/AbCdEfGhIjKlMnOpQrStUv')).toBe('order');
    expect(pageOf('/privacy')).toBe('legal');
    expect(pageOf('/dev/export')).toBe('other');
  });
});
