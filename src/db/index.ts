import { getMetricsManager, DbQueryAttributes } from '../metrics';
import { getTracingManager } from '../tracing';
import { ObservabilityConfig, resolveConfig } from '../config';

/**
 * Database query wrapper for observability
 */
export interface DbQueryResult<T> {
  rows: T[];
  rowCount: number;
  duration: number;
}

/**
 * PostgreSQL-compatible query function type
 */
export type QueryFunction<T = unknown> = (
  query: string,
  params?: unknown[]
) => Promise<DbQueryResult<T>>;

/**
 * Create an instrumented query wrapper
 * This wraps your database client's query method with observability
 */
export function instrumentQuery<T = unknown>(
  originalQuery: QueryFunction<T>,
  config?: ObservabilityConfig
): QueryFunction<T> {
  const metricsManager = getMetricsManager(config);
  const tracingManager = getTracingManager(config);
  const resolvedConfig = config ? resolveConfig(config) : null;

  return async (query: string, params?: unknown[]): Promise<DbQueryResult<T>> => {
    const startTime = process.hrtime();
    const operation = extractOperation(query);
    const table = extractTable(query);

    const attributes: DbQueryAttributes = {
      operation,
      table,
    };

    try {
      // Execute within a span if tracing is available
      const result = await tracingManager.withSpan(
        `db.${operation}`,
        async (span) => {
          span.setAttributes({
            'db.system': 'postgresql',
            'db.operation': operation,
            'db.sql.table': table || 'unknown',
            // Don't log the full query in production for security
            'db.statement': resolvedConfig?.debug ? query.substring(0, 100) : '[redacted]',
          });

          return originalQuery(query, params);
        },
        { 'db.operation': operation }
      );

      const duration = calculateDurationMs(startTime);

      // Record metrics
      metricsManager.recordDbQuery(duration, attributes);

      // Log slow queries
      if (resolvedConfig?.debug && duration > (resolvedConfig?.slowQueryThresholdMs || 200)) {
        console.warn(`[GBO] Slow query detected (${duration.toFixed(2)}ms): ${query.substring(0, 100)}...`);
      }

      return {
        ...result,
        duration,
      };
    } catch (error) {
      const duration = calculateDurationMs(startTime);
      
      // Still record the query duration on error
      metricsManager.recordDbQuery(duration, {
        ...attributes,
        operation: `${operation}_error`,
      });

      if (error instanceof Error) {
        tracingManager.recordException(error);
      }

      throw error;
    }
  };
}

/**
 * Helper to wrap a pg Pool or Client
 * Works with node-postgres (pg) library
 */
export function instrumentPgClient<T extends { query: QueryFunction }>(
  client: T,
  config?: ObservabilityConfig
): T {
  const originalQuery = client.query.bind(client);
  const instrumentedQuery = instrumentQuery(originalQuery, config);

  return {
    ...client,
    query: instrumentedQuery,
  };
}

/**
 * Manual query timing helper
 * Use this for custom database clients
 */
export class DbQueryTimer {
  private startTime: [number, number];
  private operation: string;
  private table?: string;

  constructor(query: string) {
    this.startTime = process.hrtime();
    this.operation = extractOperation(query);
    this.table = extractTable(query);
  }

  /**
   * End timing and record metrics
   */
  end(success: boolean = true): number {
    const duration = calculateDurationMs(this.startTime);
    const metricsManager = getMetricsManager();

    metricsManager.recordDbQuery(duration, {
      operation: success ? this.operation : `${this.operation}_error`,
      table: this.table,
    });

    return duration;
  }
}

/**
 * Extract SQL operation type from query
 */
function extractOperation(query: string): string {
  const normalized = query.trim().toUpperCase();
  
  if (normalized.startsWith('SELECT')) return 'SELECT';
  if (normalized.startsWith('INSERT')) return 'INSERT';
  if (normalized.startsWith('UPDATE')) return 'UPDATE';
  if (normalized.startsWith('DELETE')) return 'DELETE';
  if (normalized.startsWith('CREATE')) return 'CREATE';
  if (normalized.startsWith('ALTER')) return 'ALTER';
  if (normalized.startsWith('DROP')) return 'DROP';
  if (normalized.startsWith('BEGIN')) return 'BEGIN';
  if (normalized.startsWith('COMMIT')) return 'COMMIT';
  if (normalized.startsWith('ROLLBACK')) return 'ROLLBACK';
  
  return 'UNKNOWN';
}

/**
 * Extract table name from query (best effort)
 */
function extractTable(query: string): string | undefined {
  const normalized = query.trim().toUpperCase();
  
  // Match common patterns
  const patterns = [
    /FROM\s+["']?(\w+)["']?/i,           // SELECT ... FROM table
    /INTO\s+["']?(\w+)["']?/i,            // INSERT INTO table
    /UPDATE\s+["']?(\w+)["']?/i,          // UPDATE table
    /DELETE\s+FROM\s+["']?(\w+)["']?/i,   // DELETE FROM table
    /TABLE\s+["']?(\w+)["']?/i,           // CREATE/DROP TABLE table
  ];

  for (const pattern of patterns) {
    const match = normalized.match(pattern);
    if (match?.[1]) {
      return match[1].toLowerCase();
    }
  }

  return undefined;
}

/**
 * Calculate duration in milliseconds from hrtime
 */
function calculateDurationMs(startTime: [number, number]): number {
  const diff = process.hrtime(startTime);
  return diff[0] * 1000 + diff[1] / 1e6;
}
