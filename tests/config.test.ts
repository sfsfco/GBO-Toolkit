import { validateConfig, resolveConfig, DEFAULT_CONFIG, ObservabilityConfig } from '../src/config';

describe('Config Module', () => {
  describe('validateConfig', () => {
    it('should throw error when serviceName is empty', () => {
      expect(() => validateConfig({ serviceName: '' })).toThrow('serviceName is required');
    });

    it('should throw error when serviceName is whitespace only', () => {
      expect(() => validateConfig({ serviceName: '   ' })).toThrow('serviceName is required');
    });

    it('should throw error when sampleRate is less than 0', () => {
      expect(() => validateConfig({ serviceName: 'test', sampleRate: -0.1 })).toThrow(
        'sampleRate must be between 0 and 1'
      );
    });

    it('should throw error when sampleRate is greater than 1', () => {
      expect(() => validateConfig({ serviceName: 'test', sampleRate: 1.5 })).toThrow(
        'sampleRate must be between 0 and 1'
      );
    });

    it('should throw error when slowQueryThresholdMs is negative', () => {
      expect(() =>
        validateConfig({ serviceName: 'test', slowQueryThresholdMs: -100 })
      ).toThrow('slowQueryThresholdMs must be a positive number');
    });

    it('should throw error when metricsExportIntervalMs is less than 1000', () => {
      expect(() =>
        validateConfig({ serviceName: 'test', metricsExportIntervalMs: 500 })
      ).toThrow('metricsExportIntervalMs must be at least 1000ms');
    });

    it('should not throw for valid config', () => {
      expect(() =>
        validateConfig({
          serviceName: 'game-api',
          sampleRate: 0.5,
          slowQueryThresholdMs: 200,
          metricsExportIntervalMs: 60000,
        })
      ).not.toThrow();
    });
  });

  describe('resolveConfig', () => {
    it('should merge user config with defaults', () => {
      const userConfig: ObservabilityConfig = {
        serviceName: 'my-game-api',
        environment: 'production',
      };

      const resolved = resolveConfig(userConfig);

      expect(resolved.serviceName).toBe('my-game-api');
      expect(resolved.environment).toBe('production');
      expect(resolved.slowQueryThresholdMs).toBe(DEFAULT_CONFIG.slowQueryThresholdMs);
      expect(resolved.sampleRate).toBe(DEFAULT_CONFIG.sampleRate);
    });

    it('should preserve user custom attributes', () => {
      const userConfig: ObservabilityConfig = {
        serviceName: 'test',
        customAttributes: { version: '1.0.0', team: 'platform' },
      };

      const resolved = resolveConfig(userConfig);

      expect(resolved.customAttributes).toEqual({ version: '1.0.0', team: 'platform' });
    });

    it('should use user excludedHeaders if provided', () => {
      const userConfig: ObservabilityConfig = {
        serviceName: 'test',
        excludedHeaders: ['x-custom-secret'],
      };

      const resolved = resolveConfig(userConfig);

      expect(resolved.excludedHeaders).toEqual(['x-custom-secret']);
    });

    it('should use default excludedHeaders if not provided', () => {
      const userConfig: ObservabilityConfig = {
        serviceName: 'test',
      };

      const resolved = resolveConfig(userConfig);

      expect(resolved.excludedHeaders).toEqual(DEFAULT_CONFIG.excludedHeaders);
    });
  });

  describe('DEFAULT_CONFIG', () => {
    it('should have expected default values', () => {
      expect(DEFAULT_CONFIG.serviceName).toBe('game-api');
      expect(DEFAULT_CONFIG.environment).toBe('development');
      expect(DEFAULT_CONFIG.slowQueryThresholdMs).toBe(200);
      expect(DEFAULT_CONFIG.sampleRate).toBe(1.0);
      expect(DEFAULT_CONFIG.enableTracing).toBe(true);
      expect(DEFAULT_CONFIG.enableMetrics).toBe(true);
      expect(DEFAULT_CONFIG.enableErrorTracking).toBe(true);
      expect(DEFAULT_CONFIG.debug).toBe(false);
    });

    it('should have secure defaults for excluded headers', () => {
      expect(DEFAULT_CONFIG.excludedHeaders).toContain('authorization');
      expect(DEFAULT_CONFIG.excludedHeaders).toContain('cookie');
      expect(DEFAULT_CONFIG.excludedHeaders).toContain('x-api-key');
    });
  });
});
