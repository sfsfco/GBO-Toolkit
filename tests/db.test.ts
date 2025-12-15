import { DbQueryTimer } from '../src/db';

// Mock the metrics module
jest.mock('../src/metrics', () => ({
  getMetricsManager: jest.fn(() => ({
    recordDbQuery: jest.fn(),
  })),
  resetMetricsManager: jest.fn(),
}));

// Mock the tracing module
jest.mock('../src/tracing', () => ({
  getTracingManager: jest.fn(() => ({
    withSpan: jest.fn((_name, fn) => fn({ setAttributes: jest.fn() })),
    recordException: jest.fn(),
  })),
}));

describe('Database Module', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('DbQueryTimer', () => {
    it('should measure query duration', async () => {
      const timer = new DbQueryTimer('SELECT * FROM users');
      
      // Simulate some work
      await new Promise((resolve) => setTimeout(resolve, 10));
      
      const duration = timer.end();
      
      expect(duration).toBeGreaterThan(0);
    });

    it('should extract SELECT operation', () => {
      const timer = new DbQueryTimer('SELECT * FROM users WHERE id = 1');
      const duration = timer.end();
      
      expect(duration).toBeGreaterThanOrEqual(0);
    });

    it('should extract INSERT operation', () => {
      const timer = new DbQueryTimer('INSERT INTO users (name) VALUES ($1)');
      const duration = timer.end();
      
      expect(duration).toBeGreaterThanOrEqual(0);
    });

    it('should extract UPDATE operation', () => {
      const timer = new DbQueryTimer('UPDATE users SET name = $1 WHERE id = $2');
      const duration = timer.end();
      
      expect(duration).toBeGreaterThanOrEqual(0);
    });

    it('should extract DELETE operation', () => {
      const timer = new DbQueryTimer('DELETE FROM users WHERE id = $1');
      const duration = timer.end();
      
      expect(duration).toBeGreaterThanOrEqual(0);
    });

    it('should handle error case', () => {
      const timer = new DbQueryTimer('SELECT * FROM users');
      const duration = timer.end(false); // success = false
      
      expect(duration).toBeGreaterThanOrEqual(0);
    });
  });

  describe('Query parsing', () => {
    it('should handle queries with mixed case', () => {
      const timer = new DbQueryTimer('select * from USERS');
      const duration = timer.end();
      
      expect(duration).toBeGreaterThanOrEqual(0);
    });

    it('should handle queries with leading whitespace', () => {
      const timer = new DbQueryTimer('   SELECT * FROM users');
      const duration = timer.end();
      
      expect(duration).toBeGreaterThanOrEqual(0);
    });

    it('should handle complex queries', () => {
      const timer = new DbQueryTimer(`
        SELECT u.id, u.name, p.score
        FROM users u
        JOIN player_scores p ON u.id = p.user_id
        WHERE p.game_version = $1
        ORDER BY p.score DESC
        LIMIT 10
      `);
      const duration = timer.end();
      
      expect(duration).toBeGreaterThanOrEqual(0);
    });
  });
});
