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

  it('refuses when a license is unknown or not read yet', () => {
    expect(saleProblem([{ name: 'Metro B', saleUse: 'unknown' }])).toMatch(
      /could not confirm that the data license of Metro B/,
    );
    expect(saleProblem([{ name: 'A' }, { name: 'B' }, { name: 'C' }])).toMatch(
      /of A, B and C allows/,
    );
  });

  it('needs lines first', () => {
    expect(saleProblem([])).toMatch(/Add lines/);
  });
});
