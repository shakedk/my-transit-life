import { describe, expect, it } from 'vitest';
import { saleProblem } from './license';

describe('saleProblem', () => {
  it('allows a sale only when every system allows it', () => {
    expect(saleProblem([{ name: 'BVG', saleUse: 'allowed' }])).toBeNull();
    expect(
      saleProblem([
        { name: 'BVG', saleUse: 'allowed' },
        { name: 'S-Bahn Berlin', saleUse: 'allowed' },
      ]),
    ).toBeNull();
  });

  it('names the systems whose license forbids it, first', () => {
    const problem = saleProblem([
      { name: 'BVG', saleUse: 'allowed' },
      { name: 'Metro A', saleUse: 'forbidden' },
      { name: 'Metro B', saleUse: 'unknown' },
    ]);
    expect(problem).toMatch(/can't be sold: the data license of Metro A does not allow it/);
  });

  it('allows a sale when a license is unknown or not read yet (the owner decided)', () => {
    expect(saleProblem([{ name: 'Metro B', saleUse: 'unknown' }])).toBeNull();
    expect(saleProblem([{ name: 'A' }, { name: 'B', saleUse: 'allowed' }])).toBeNull();
  });

  it('needs lines first', () => {
    expect(saleProblem([])).toMatch(/Add lines/);
  });
});
