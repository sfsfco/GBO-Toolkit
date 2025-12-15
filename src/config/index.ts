/**
 * Configuration options for the Game Backend Observability Toolkit
 */
export interface ObservabilityConfig {
  /**
   * Logical name of the service being monitored
   * @example "game-api"
   */
  serviceName: string;

  /**
   * Environment name (e.g., "production", "staging", "development")
   * @default "development"
   */
  environment?: string;

  /**
   * Threshold in milliseconds for slow query detection
   * Queries exceeding this will be flagged
   * @default 200
   */
  slowQueryThresholdMs?: number;

  /**
   * Trace sampling rate (0.0 to 1.0)
   * 1.0 = 100% of traces, 0.1 = 10% of traces
   * @default 1.0
   */
  sampleRate?: number;

  /**
   * Enable distributed tracing
   * @default true
   */
  enableTracing?: boolean;

  /**
   * Enable metrics collection
   * @default true
   */
  enableMetrics?: boolean;

  /**
   * Enable error tracking
   * @default true
   */
  enableErrorTracking?: boolean;

  /**
   * OTLP exporter endpoint for traces
   * @default "http://localhost:4318/v1/traces"
   */
  traceExporterEndpoint?: string;

  /**
   * OTLP exporter endpoint for metrics
   * @default "http://localhost:4318/v1/metrics"
   */
  metricsExporterEndpoint?: string;

  /**
   * Metrics export interval in milliseconds
   * @default 60000 (1 minute)
   */
  metricsExportIntervalMs?: number;

  /**
   * Headers to exclude from logging (case-insensitive)
   * @default ["authorization", "cookie", "x-api-key"]
   */
  excludedHeaders?: string[];

  /**
   * Custom attributes to add to all metrics and traces
   */
  customAttributes?: Record<string, string>;

  /**
   * Game version header name to extract from requests
   * @default "x-game-version"
   */
  gameVersionHeader?: string;

  /**
   * Enable debug logging
   * @default false
   */
  debug?: boolean;
}

/**
 * Default configuration values
 */
export const DEFAULT_CONFIG: Required<ObservabilityConfig> = {
  serviceName: 'game-api',
  environment: 'development',
  slowQueryThresholdMs: 200,
  sampleRate: 1.0,
  enableTracing: true,
  enableMetrics: true,
  enableErrorTracking: true,
  traceExporterEndpoint: 'http://localhost:4318/v1/traces',
  metricsExporterEndpoint: 'http://localhost:4318/v1/metrics',
  metricsExportIntervalMs: 60000,
  excludedHeaders: ['authorization', 'cookie', 'x-api-key'],
  customAttributes: {},
  gameVersionHeader: 'x-game-version',
  debug: false,
};

/**
 * Merge user config with defaults
 */
export function resolveConfig(userConfig: ObservabilityConfig): Required<ObservabilityConfig> {
  return {
    ...DEFAULT_CONFIG,
    ...userConfig,
    excludedHeaders: userConfig.excludedHeaders ?? DEFAULT_CONFIG.excludedHeaders,
    customAttributes: {
      ...DEFAULT_CONFIG.customAttributes,
      ...userConfig.customAttributes,
    },
  };
}

/**
 * Validate configuration
 */
export function validateConfig(config: ObservabilityConfig): void {
  if (!config.serviceName || config.serviceName.trim() === '') {
    throw new Error('serviceName is required and cannot be empty');
  }

  if (config.sampleRate !== undefined && (config.sampleRate < 0 || config.sampleRate > 1)) {
    throw new Error('sampleRate must be between 0 and 1');
  }

  if (config.slowQueryThresholdMs !== undefined && config.slowQueryThresholdMs < 0) {
    throw new Error('slowQueryThresholdMs must be a positive number');
  }

  if (config.metricsExportIntervalMs !== undefined && config.metricsExportIntervalMs < 1000) {
    throw new Error('metricsExportIntervalMs must be at least 1000ms');
  }
}
