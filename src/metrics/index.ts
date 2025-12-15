import {
  MeterProvider,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { Resource } from '@opentelemetry/resources';
import { SEMRESATTRS_SERVICE_NAME, SEMRESATTRS_DEPLOYMENT_ENVIRONMENT } from '@opentelemetry/semantic-conventions';
import { Meter, Counter, Histogram, metrics } from '@opentelemetry/api';
import { ObservabilityConfig, resolveConfig } from '../config';

/**
 * Metrics manager for the observability toolkit
 */
export class MetricsManager {
  private meterProvider: MeterProvider | null = null;
  private meter: Meter | null = null;
  private config: Required<ObservabilityConfig>;

  // Metrics
  private requestCounter: Counter | null = null;
  private requestLatencyHistogram: Histogram | null = null;
  private errorCounter: Counter | null = null;
  private slowQueryCounter: Counter | null = null;
  private dbQueryHistogram: Histogram | null = null;

  constructor(config: ObservabilityConfig) {
    this.config = resolveConfig(config);
  }

  /**
   * Initialize the metrics provider and create meters
   */
  initialize(): void {
    if (!this.config.enableMetrics) {
      return;
    }

    const resource = new Resource({
      [SEMRESATTRS_SERVICE_NAME]: this.config.serviceName,
      [SEMRESATTRS_DEPLOYMENT_ENVIRONMENT]: this.config.environment,
      ...this.config.customAttributes,
    });

    const metricExporter = new OTLPMetricExporter({
      url: this.config.metricsExporterEndpoint,
    });

    const metricReader = new PeriodicExportingMetricReader({
      exporter: metricExporter,
      exportIntervalMillis: this.config.metricsExportIntervalMs,
    });

    this.meterProvider = new MeterProvider({
      resource,
      readers: [metricReader],
    });

    // Set as global meter provider
    metrics.setGlobalMeterProvider(this.meterProvider);

    this.meter = this.meterProvider.getMeter('game-backend-observability');
    this.createMetrics();
  }

  /**
   * Create all metrics instruments
   */
  private createMetrics(): void {
    if (!this.meter) return;

    // Request counter
    this.requestCounter = this.meter.createCounter('api_requests_total', {
      description: 'Total number of API requests',
      unit: '1',
    });

    // Request latency histogram with percentile buckets
    this.requestLatencyHistogram = this.meter.createHistogram('api_latency_ms', {
      description: 'API request latency in milliseconds',
      unit: 'ms',
    });

    // Error counter
    this.errorCounter = this.meter.createCounter('api_errors_total', {
      description: 'Total number of API errors',
      unit: '1',
    });

    // Slow query counter
    this.slowQueryCounter = this.meter.createCounter('slow_queries_total', {
      description: 'Total number of slow database queries',
      unit: '1',
    });

    // Database query histogram
    this.dbQueryHistogram = this.meter.createHistogram('db_query_duration_ms', {
      description: 'Database query execution time in milliseconds',
      unit: 'ms',
    });
  }

  /**
   * Record an API request
   */
  recordRequest(attributes: RequestAttributes): void {
    this.requestCounter?.add(1, {
      endpoint: attributes.endpoint,
      method: attributes.method,
      status_code: attributes.statusCode.toString(),
      game_version: attributes.gameVersion ?? 'unknown',
      region: attributes.region ?? 'unknown',
    });
  }

  /**
   * Record request latency
   */
  recordLatency(durationMs: number, attributes: RequestAttributes): void {
    this.requestLatencyHistogram?.record(durationMs, {
      endpoint: attributes.endpoint,
      method: attributes.method,
      status_code: attributes.statusCode.toString(),
      game_version: attributes.gameVersion ?? 'unknown',
    });
  }

  /**
   * Record an error
   */
  recordError(attributes: ErrorAttributes): void {
    this.errorCounter?.add(1, {
      endpoint: attributes.endpoint,
      method: attributes.method,
      error_type: attributes.errorType,
      status_code: attributes.statusCode.toString(),
      game_version: attributes.gameVersion ?? 'unknown',
    });
  }

  /**
   * Record a database query
   */
  recordDbQuery(durationMs: number, attributes: DbQueryAttributes): void {
    this.dbQueryHistogram?.record(durationMs, {
      operation: attributes.operation,
      table: attributes.table ?? 'unknown',
    });

    // Track slow queries
    if (durationMs > this.config.slowQueryThresholdMs) {
      this.slowQueryCounter?.add(1, {
        operation: attributes.operation,
        table: attributes.table ?? 'unknown',
        duration_ms: Math.round(durationMs).toString(),
      });
    }
  }

  /**
   * Shutdown the metrics provider
   */
  async shutdown(): Promise<void> {
    if (this.meterProvider) {
      await this.meterProvider.shutdown();
    }
  }

  /**
   * Get the meter instance
   */
  getMeter(): Meter | null {
    return this.meter;
  }
}

/**
 * Attributes for request metrics
 */
export interface RequestAttributes {
  endpoint: string;
  method: string;
  statusCode: number;
  gameVersion?: string;
  region?: string;
}

/**
 * Attributes for error metrics
 */
export interface ErrorAttributes {
  endpoint: string;
  method: string;
  errorType: string;
  statusCode: number;
  gameVersion?: string;
}

/**
 * Attributes for database query metrics
 */
export interface DbQueryAttributes {
  operation: string;
  table?: string;
}

// Singleton instance
let metricsManagerInstance: MetricsManager | null = null;

/**
 * Get or create the metrics manager instance
 */
export function getMetricsManager(config?: ObservabilityConfig): MetricsManager {
  if (!metricsManagerInstance && config) {
    metricsManagerInstance = new MetricsManager(config);
  }
  if (!metricsManagerInstance) {
    throw new Error('MetricsManager not initialized. Call with config first.');
  }
  return metricsManagerInstance;
}

/**
 * Reset the metrics manager (for testing)
 */
export function resetMetricsManager(): void {
  metricsManagerInstance = null;
}
