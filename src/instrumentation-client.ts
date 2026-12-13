// Runs in the browser before the app's own code (Next.js instrumentation-client).
//
// zod 4 probes whether it may compile parsers with `new Function`. Our Content Security Policy
// allows no eval in production (src/security/headers.ts), so the probe always fails, and even
// caught, it is reported as a CSP violation. `jitless` skips the probe; zod parses the same way
// it already had to (without compiled parsers).
import { z } from 'zod';

z.config({ jitless: true });
