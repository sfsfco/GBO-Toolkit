import { NodeSDK } from '@opentelemetry/sdk-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { Resource } from '@opentelemetry/resources';
import { SEMRESATTRS_SERVICE_NAME, SEMRESATTRS_DEPLOYMENT_ENVIRONMENT } from '@opentelemetry/semantic-conventions';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import {
  trace,
  Span,
  SpanStatusCode,
  context,
  propagation,
  Tracer,
} from '@opentelemetry/api';
import { ObservabilityConfig, resolveConfig } from '../config';
import { ParentBasedSampler, TraceIdRatioBasedSampler } from '@opentelemetry/sdk-trace-node';

/**
 * Tracing manager for the observability toolkit
 */
export class TracingManager {
  private sdk: NodeSDK | null = null;
  private tracer: Tracer | null = null;
  private config: Required<ObservabilityConfig>;

  constructor(config: ObservabilityConfig) {
    this.config = resolveConfig(config);
  }

  /**
   * Initialize the tracing provider
   */
  initialize(): void {
    if (!this.config.enableTracing) {
      return;
    }

    const resource = new Resource({
      [SEMRESATTRS_SERVICE_NAME]: this.config.serviceName,
      [SEMRESATTRS_DEPLOYMENT_ENVIRONMENT]: this.config.environment,
      ...this.config.customAttributes,
    });

    const traceExporter = new OTLPTraceExporter({
      url: this.config.traceExporterEndpoint,
    });

    const sampler = new ParentBasedSampler({
      root: new TraceIdRatioBasedSampler(this.config.sampleRate),
    });

    this.sdk = new NodeSDK({
      resource,
      traceExporter,
      sampler,
      instrumentations: [
        getNodeAutoInstrumentations({
          '@opentelemetry/instrumentation-express': { enabled: true },
          '@opentelemetry/instrumentation-http': { enabled: true },
          '@opentelemetry/instrumentation-pg': { enabled: true },
          // Disable noisy instrumentations
          '@opentelemetry/instrumentation-fs': { enabled: false },
          '@opentelemetry/instrumentation-dns': { enabled: false },
          '@opentelemetry/instrumentation-net': { enabled: false },
        }),
      ],
    });

    this.sdk.start();
    this.tracer = trace.getTracer('game-backend-observability');

    if (this.config.debug) {
      console.log('[GBO] Tracing initialized');
    }
  }

  /**
   * Get the tracer instance
   */
  getTracer(): Tracer | null {
    return this.tracer;
  }

  /**
   * Start a new span
   */
  startSpan(name: string, attributes?: Record<string, string>): Span | null {
    if (!this.tracer) return null;
    
    return this.tracer.startSpan(name, {
      attributes,
    });
  }

  /**
   * Get the current active span
   */
  getCurrentSpan(): Span | undefined {
    return trace.getActiveSpan();
  }

  /**
   * Add attributes to the current span
   */
  addSpanAttributes(attributes: Record<string, string | number | boolean>): void {
    const span = this.getCurrentSpan();
    if (span) {
      span.setAttributes(attributes);
    }
  }

  /**
   * Record an exception on the current span
   */
  recordException(error: Error): void {
    const span = this.getCurrentSpan();
    if (span) {
      span.recordException(error);
      span.setStatus({
        code: SpanStatusCode.ERROR,
        message: error.message,
      });
    }
  }

  /**
   * End a span
   */
  endSpan(span: Span): void {
    span.end();
  }

  /**
   * Run a function within a span context
   */
  async withSpan<T>(
    name: string,
    fn: (span: Span) => Promise<T>,
    attributes?: Record<string, string>
  ): Promise<T> {
    if (!this.tracer) {
      return fn({} as Span);
    }

    const span = this.tracer.startSpan(name, { attributes });
    const ctx = trace.setSpan(context.active(), span);

    try {
      return await context.with(ctx, () => fn(span));
    } catch (error) {
      if (error instanceof Error) {
        span.recordException(error);
        span.setStatus({
          code: SpanStatusCode.ERROR,
          message: error.message,
        });
      }
      throw error;
    } finally {
      span.end();
    }
  }

  /**
   * Extract trace context from headers (for distributed tracing)
   */
  extractContext(headers: Record<string, string>): ReturnType<typeof context.active> {
    return propagation.extract(context.active(), headers);
  }

  /**
   * Inject trace context into headers (for outgoing requests)
   */
  injectContext(headers: Record<string, string>): void {
    propagation.inject(context.active(), headers);
  }

  /**
   * Shutdown the tracing provider
   */
  async shutdown(): Promise<void> {
    if (this.sdk) {
      await this.sdk.shutdown();
    }
  }
}

// Singleton instance
let tracingManagerInstance: TracingManager | null = null;

/**
 * Get or create the tracing manager instance
 */
export function getTracingManager(config?: ObservabilityConfig): TracingManager {
  if (!tracingManagerInstance && config) {
    tracingManagerInstance = new TracingManager(config);
  }
  if (!tracingManagerInstance) {
    throw new Error('TracingManager not initialized. Call with config first.');
  }
  return tracingManagerInstance;
}

/**
 * Reset the tracing manager (for testing)
 */
export function resetTracingManager(): void {
  tracingManagerInstance = null;
}
