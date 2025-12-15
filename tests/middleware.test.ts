import express, { Express, Request, Response, NextFunction } from 'express';
import request from 'supertest';
import { observabilityMiddleware, errorTrackingMiddleware, ObservableRequest } from '../src/middleware';

// Mock the metrics and tracing modules
jest.mock('../src/metrics', () => ({
  getMetricsManager: jest.fn(() => ({
    initialize: jest.fn(),
    recordRequest: jest.fn(),
    recordLatency: jest.fn(),
    recordError: jest.fn(),
  })),
  resetMetricsManager: jest.fn(),
}));

jest.mock('../src/tracing', () => ({
  getTracingManager: jest.fn(() => ({
    initialize: jest.fn(),
    addSpanAttributes: jest.fn(),
    recordException: jest.fn(),
  })),
  resetTracingManager: jest.fn(),
}));

describe('Middleware Module', () => {
  let app: Express;

  beforeEach(() => {
    app = express();
    jest.clearAllMocks();
  });

  describe('observabilityMiddleware', () => {
    beforeEach(() => {
      app.use(
        observabilityMiddleware({
          serviceName: 'test-api',
          environment: 'test',
        })
      );
      app.get('/test', (_req: Request, res: Response) => {
        res.json({ message: 'ok' });
      });
      app.get('/users/:id', (req: Request, res: Response) => {
        res.json({ id: req.params.id });
      });
      app.get('/error', (_req: Request, res: Response) => {
        res.status(500).json({ error: 'Internal Server Error' });
      });
    });

    it('should add correlation ID to response headers', async () => {
      const response = await request(app).get('/test');

      expect(response.headers['x-correlation-id']).toBeDefined();
      expect(response.headers['x-correlation-id']).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      );
    });

    it('should use provided correlation ID from request headers', async () => {
      const correlationId = 'custom-correlation-id-123';
      const response = await request(app)
        .get('/test')
        .set('x-correlation-id', correlationId);

      expect(response.headers['x-correlation-id']).toBe(correlationId);
    });

    it('should use x-request-id as fallback for correlation ID', async () => {
      const requestId = 'request-id-456';
      const response = await request(app)
        .get('/test')
        .set('x-request-id', requestId);

      expect(response.headers['x-correlation-id']).toBe(requestId);
    });

    it('should extract game version from headers', async () => {
      const response = await request(app)
        .get('/test')
        .set('x-game-version', '1.2.3');

      expect(response.status).toBe(200);
    });

    it('should handle successful requests', async () => {
      const response = await request(app).get('/test');

      expect(response.status).toBe(200);
      expect(response.body.message).toBe('ok');
    });

    it('should handle parameterized routes', async () => {
      const response = await request(app).get('/users/123');

      expect(response.status).toBe(200);
      expect(response.body.id).toBe('123');
    });

    it('should handle 500 errors', async () => {
      const response = await request(app).get('/error');

      expect(response.status).toBe(500);
    });
  });

  describe('errorTrackingMiddleware', () => {
    beforeEach(() => {
      app.use(
        observabilityMiddleware({
          serviceName: 'test-api',
          environment: 'test',
        })
      );
      app.get('/throw', (_req: Request, _res: Response, next: NextFunction) => {
        next(new Error('Test error'));
      });
      app.use(
        errorTrackingMiddleware({
          serviceName: 'test-api',
          environment: 'test',
        })
      );
      // Final error handler
      app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
        res.status(500).json({ error: err.message });
      });
    });

    it('should handle thrown errors', async () => {
      const response = await request(app).get('/throw');

      expect(response.status).toBe(500);
      expect(response.body.error).toBe('Test error');
    });
  });

  describe('ObservableRequest', () => {
    it('should have correlation ID attached', async () => {
      let capturedReq: ObservableRequest | null = null;

      app.use(
        observabilityMiddleware({
          serviceName: 'test-api',
          environment: 'test',
        })
      );
      app.get('/capture', (req: Request, res: Response) => {
        capturedReq = req as ObservableRequest;
        res.json({ ok: true });
      });

      await request(app).get('/capture');

      expect(capturedReq).not.toBeNull();
      expect(capturedReq!.correlationId).toBeDefined();
      expect(capturedReq!.startTime).toBeDefined();
    });
  });
});
