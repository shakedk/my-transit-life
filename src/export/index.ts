// Print export (PNG and PDF, A4 to A0), made in the browser. Load it on demand
// (`await import('@/export')`): it pulls in pdf-lib and starts a worker only when used.

export {
  exportFileName,
  exportPoster,
  exportSize,
  ExportError,
  type ExportOptions,
  type ExportProgress,
} from './export-poster';
export { isAbortError } from './abort';
export { knownLimits, probeLimits } from './limits';
export {
  defaultDpi,
  DPI_CHOICES,
  formatBytes,
  maxDpi,
  resolveDpi,
  type DeviceLimits,
  type ExportFormat,
  type ResolvedDpi,
} from './plan';
