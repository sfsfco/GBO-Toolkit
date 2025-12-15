import { Request, Response, NextFunction, RequestHandler, ErrorRequestHandler } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { ObservabilityConfig, resolveConfig, validateConfig } from '../config';
import { getMetricsManager } from '../metrics';
import { getTracingManager } from '../tracing';

/**
 * Extended Express Request with observability context
 */
export interface ObservableRequest extends Request {
  /**
   * Unique correlation ID for request tracing
   */
  correlationId: string;
  /**
   * Request start time (high resolution)
   */
  startTime: [number, number];
  /**
   * Game version extracted from headers
   */
  gameVersion?: string;
  /**
   * Detected region
   */
  region?: string;
}

/**
 * Create the observability middleware
 */
export function observabilityMiddleware(config: ObservabilityConfig): RequestHandler {
  // Validate configuration
  validateConfig(config);
  const resolvedConfig = resolveConfig(config);

  // Initialize managers
  const metricsManager = getMetricsManager(config);
  const tracingManager = getTracingManager(config);

  // Initialize if not already done
  metricsManager.initialize();
  tracingManager.initialize();

  if (resolvedConfig.debug) {
    console.log('[GBO] Observability middleware initialized');
  }

  return (req: Request, res: Response, next: NextFunction): void => {
    const observableReq = req as ObservableRequest;

    // Generate or extract correlation ID
    observableReq.correlationId =
      (req.headers['x-correlation-id'] as string) ||
      (req.headers['x-request-id'] as string) ||
      uuidv4();

    // Record start time
    observableReq.startTime = process.hrtime();

    // Extract game version from headers
    observableReq.gameVersion = req.headers[resolvedConfig.gameVersionHeader.toLowerCase()] as string;

    // Extract region (from header or try to detect)
    observableReq.region =
      (req.headers['x-region'] as string) ||
      (req.headers['cf-ipcountry'] as string) || // Cloudflare
      process.env.AWS_REGION ||
      'unknown';

    // Set correlation ID in response header
    res.setHeader('x-correlation-id', observableReq.correlationId);

    // Add attributes to current span
    tracingManager.addSpanAttributes({
      'http.correlation_id': observableReq.correlationId,
      'game.version': observableReq.gameVersion || 'unknown',
      'game.region': observableReq.region,
    });

    // Capture response on finish
    res.on('finish', () => {
      const duration = calculateDurationMs(observableReq.startTime);
      const endpoint = normalizeEndpoint(req.route?.path || req.path);
      const method = req.method;
      const statusCode = res.statusCode;

      // Record request metrics
      metricsManager.recordRequest({
        endpoint,
        method,
        statusCode,
        gameVersion: observableReq.gameVersion,
        region: observableReq.region,
      });

      // Record latency
      metricsManager.recordLatency(duration, {
        endpoint,
        method,
        statusCode,
        gameVersion: observableReq.gameVersion,
      });

      // Record errors (5xx responses)
      if (statusCode >= 500) {
        metricsManager.recordError({
          endpoint,
          method,
          statusCode,
          errorType: 'http_5xx',
          gameVersion: observableReq.gameVersion,
        });
      }

      if (resolvedConfig.debug) {
        console.log(
          `[GBO] ${method} ${endpoint} ${statusCode} ${duration.toFixed(2)}ms [${observableReq.correlationId}]`
        );
      }
    });

    next();
  };
}

/**
 * Error handling middleware
 */
export function errorTrackingMiddleware(config: ObservabilityConfig): ErrorRequestHandler {
  const resolvedConfig = resolveConfig(config);
  const metricsManager = getMetricsManager();
  const tracingManager = getTracingManager();

  return (err: Error, req: Request, _res: Response, next: NextFunction): void => {
    const observableReq = req as ObservableRequest;
    const endpoint = normalizeEndpoint(req.route?.path || req.path);

    // Record exception in tracing
    tracingManager.recordException(err);

    // Record error metric
    metricsManager.recordError({
      endpoint,
      method: req.method,
      statusCode: 500,
      errorType: err.name || 'UnhandledException',
      gameVersion: observableReq.gameVersion,
    });

    if (resolvedConfig.debug) {
      console.error(`[GBO] Error: ${err.message}`, {
        correlationId: observableReq.correlationId,
        endpoint,
        stack: err.stack,
      });
    }

    // Pass to next error handler
    next(err);
  };
}

/**
 * Calculate duration in milliseconds from hrtime
 */
function calculateDurationMs(startTime: [number, number]): number {
  const diff = process.hrtime(startTime);
  return diff[0] * 1000 + diff[1] / 1e6;
}

/**
 * Normalize endpoint path to avoid high cardinality
 * e.g., /users/123 -> /users/:id
 */
function normalizeEndpoint(path: string): string {
  // Replace UUIDs
  let normalized = path.replace(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
    ':uuid'
  );
  // Replace numeric IDs
  normalized = normalized.replace(/\/\d+/g, '/:id');
  return normalized;
}
