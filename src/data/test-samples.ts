// Test helper (Node tests only): reads the bundled samples from public/samples/ on disk, the
// way the browser fetches them from /samples/.

import { readFile } from 'node:fs/promises';
import { createSampleProvider, type SampleLoader, type SampleProvider } from './sample-provider';

/** Loads public/samples/<file>. */
export const loadSampleFromDisk: SampleLoader = async (file) =>
  JSON.parse(await readFile(new URL(`../../public/samples/${file}`, import.meta.url), 'utf8'));

/** A sample provider over the files on disk. */
export function diskSampleProvider(): SampleProvider {
  return createSampleProvider(loadSampleFromDisk);
}

/** The URL a fetch mock was called with, as given (relative URLs stay relative). */
export function requestUrl(input: string | URL | Request): string {
  if (input instanceof Request) return input.url;
  return input instanceof URL ? input.href : input;
}

export const BVG_SAMPLE = 'o-u33d-berlinerverkehrsbetriebe~sample';
export const LONDON_SAMPLE = 'o-gcpv-londonundergroundtfl~sample';
