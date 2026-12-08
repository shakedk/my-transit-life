// Regenerates public/samples/ from the samples research's extracts. Skipped unless
// SAMPLES_SOURCE points at the extracts folder:
//   SAMPLES_SOURCE=/path/to/ref/samples pnpm exec vitest run src/server/samples/generate.test.ts
//   pnpm exec oxfmt public/samples
// ATTRIBUTION.md is kept by hand. samples.test.ts checks the result on every run.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  convertExtract,
  parseExtract,
  sampleIndex,
  samplePlans,
  type SampleExtract,
} from './convert';

const source = process.env['SAMPLES_SOURCE'];
const target = new URL('../../../public/samples/', import.meta.url);

describe.skipIf(!source)('generate public/samples', () => {
  it('converts every extract', () => {
    const names = [
      'berlin-ubahn.json',
      'berlin-tram.json',
      'berlin-bus.json',
      'london-underground.json',
    ];
    const extracts = new Map<string, SampleExtract>(
      names.map((name) => [
        name,
        parseExtract(JSON.parse(readFileSync(join(source!, name), 'utf8'))),
      ]),
    );
    const plans = samplePlans(extracts);
    expect(plans.flatMap((plan) => plan.files).toSorted()).toEqual(names.toSorted());
    for (const plan of plans) {
      for (const file of plan.files) {
        const extract = extracts.get(file);
        if (!extract) throw new Error(`No extract named ${file}`);
        const sample = convertExtract(extract, plan.network.id);
        writeFileSync(new URL(file, target), `${JSON.stringify(sample)}\n`);
      }
    }
    writeFileSync(new URL('index.json', target), `${JSON.stringify(sampleIndex(plans))}\n`);
  });
});
