/**
 * Game Backend Observability Toolkit
 * 
 * An open-source observability toolkit for game backend platforms
 * built with Node.js, TypeScript, and AWS.
 */

// Configuration
export {
  ObservabilityConfig,
  DEFAULT_CONFIG,
  resolveConfig,
  validateConfig,
} from './config';

// Middleware
export {
  observabilityMiddleware,
  errorTrackingMiddleware,
  ObservableRequest,
} from './middleware';

// Metrics
export {
  MetricsManager,
  getMetricsManager,
  resetMetricsManager,
  RequestAttributes,
  ErrorAttributes,
  DbQueryAttributes,
} from './metrics';

// Tracing
export {
  TracingManager,
  getTracingManager,
  resetTracingManager,
} from './tracing';

// Database
export {
  instrumentQuery,
  instrumentPgClient,
  DbQueryTimer,
  DbQueryResult,
  QueryFunction,
} from './db';

// Re-export OpenTelemetry API for advanced usage
export { trace, context, propagation, SpanStatusCode } from '@opentelemetry/api';
