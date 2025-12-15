/**
 * Example Game API using GBO-Toolkit
 * 
 * This demonstrates how to integrate the Game Backend Observability Toolkit
 * into an Express-based game backend service.
 */

const express = require('express');

// In a real project, you would import from the installed package:
// const { observabilityMiddleware, errorTrackingMiddleware, instrumentPgClient } = require('game-backend-observability');

// For this example, we'll import from the built dist folder
const {
  observabilityMiddleware,
  errorTrackingMiddleware,
  DbQueryTimer,
} = require('../dist');

const app = express();
const PORT = process.env.PORT || 3000;

// Parse JSON bodies
app.use(express.json());

// ========================================
// Initialize Observability Middleware
// ========================================
app.use(
  observabilityMiddleware({
    serviceName: process.env.SERVICE_NAME || 'game-api',
    environment: process.env.ENVIRONMENT || 'development',
    slowQueryThresholdMs: 200,
    sampleRate: 1.0, // 100% sampling for development
    enableTracing: true,
    enableMetrics: true,
    enableErrorTracking: true,
    traceExporterEndpoint: process.env.OTEL_EXPORTER_OTLP_ENDPOINT
      ? `${process.env.OTEL_EXPORTER_OTLP_ENDPOINT}/v1/traces`
      : 'http://localhost:4318/v1/traces',
    metricsExporterEndpoint: process.env.OTEL_EXPORTER_OTLP_ENDPOINT
      ? `${process.env.OTEL_EXPORTER_OTLP_ENDPOINT}/v1/metrics`
      : 'http://localhost:4318/v1/metrics',
    debug: process.env.NODE_ENV !== 'production',
    gameVersionHeader: 'x-game-version',
    customAttributes: {
      'game.name': 'example-game',
      'team': 'platform',
    },
  })
);

// ========================================
// Example Routes
// ========================================

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ status: 'healthy', timestamp: new Date().toISOString() });
});

// Get player profile
app.get('/api/v1/players/:playerId', async (req, res) => {
  const { playerId } = req.params;
  
  // Simulate DB query with timing
  const timer = new DbQueryTimer('SELECT * FROM players WHERE id = $1');
  
  // Simulate some work
  await new Promise((resolve) => setTimeout(resolve, Math.random() * 50));
  
  timer.end();
  
  res.json({
    id: playerId,
    username: `player_${playerId}`,
    level: Math.floor(Math.random() * 100),
    score: Math.floor(Math.random() * 10000),
    lastLogin: new Date().toISOString(),
  });
});

// Get leaderboard
app.get('/api/v1/leaderboard', async (req, res) => {
  const { limit = 10, region } = req.query;
  
  const timer = new DbQueryTimer(
    'SELECT * FROM player_scores ORDER BY score DESC LIMIT $1'
  );
  
  // Simulate DB query time
  await new Promise((resolve) => setTimeout(resolve, Math.random() * 100));
  
  timer.end();
  
  const players = Array.from({ length: Number(limit) }, (_, i) => ({
    rank: i + 1,
    playerId: `player_${1000 + i}`,
    username: `TopPlayer${i + 1}`,
    score: 10000 - i * 100,
    region: region || 'global',
  }));
  
  res.json({
    leaderboard: players,
    updatedAt: new Date().toISOString(),
  });
});

// Submit score
app.post('/api/v1/scores', async (req, res) => {
  const { playerId, score, gameVersion } = req.body;
  
  if (!playerId || score === undefined) {
    return res.status(400).json({ error: 'playerId and score are required' });
  }
  
  const timer = new DbQueryTimer(
    'INSERT INTO player_scores (player_id, score, game_version) VALUES ($1, $2, $3)'
  );
  
  // Simulate DB insert
  await new Promise((resolve) => setTimeout(resolve, Math.random() * 30));
  
  timer.end();
  
  res.status(201).json({
    success: true,
    playerId,
    score,
    gameVersion: gameVersion || 'unknown',
    recordedAt: new Date().toISOString(),
  });
});

// Get game configuration
app.get('/api/v1/config', (req, res) => {
  res.json({
    gameVersion: '1.5.0',
    maintenanceMode: false,
    features: {
      leaderboards: true,
      achievements: true,
      multiplayer: true,
    },
    limits: {
      maxPlayersPerMatch: 100,
      matchDurationSeconds: 600,
    },
  });
});

// Simulate an endpoint that sometimes fails
app.get('/api/v1/match/:matchId', async (req, res) => {
  const { matchId } = req.params;
  
  // 10% chance of failure for demonstration
  if (Math.random() < 0.1) {
    return res.status(500).json({ error: 'Match server unavailable' });
  }
  
  await new Promise((resolve) => setTimeout(resolve, Math.random() * 200));
  
  res.json({
    matchId,
    status: 'in_progress',
    players: 50,
    startedAt: new Date(Date.now() - 300000).toISOString(),
    map: 'arena_01',
  });
});

// Endpoint that throws an error
app.get('/api/v1/crash', (req, res, next) => {
  next(new Error('Intentional crash for testing error tracking'));
});

// ========================================
// Error Tracking Middleware
// ========================================
app.use(
  errorTrackingMiddleware({
    serviceName: process.env.SERVICE_NAME || 'game-api',
    environment: process.env.ENVIRONMENT || 'development',
  })
);

// Final error handler
app.use((err, req, res, next) => {
  console.error('Error:', err.message);
  res.status(500).json({
    error: 'Internal Server Error',
    message: process.env.NODE_ENV === 'development' ? err.message : undefined,
    correlationId: req.correlationId,
  });
});

// ========================================
// Start Server
// ========================================
app.listen(PORT, () => {
  console.log(`🎮 Game API running on http://localhost:${PORT}`);
  console.log(`📊 Observability enabled`);
  console.log(`🔧 Environment: ${process.env.ENVIRONMENT || 'development'}`);
  console.log('');
  console.log('Available endpoints:');
  console.log('  GET  /health');
  console.log('  GET  /api/v1/players/:playerId');
  console.log('  GET  /api/v1/leaderboard');
  console.log('  POST /api/v1/scores');
  console.log('  GET  /api/v1/config');
  console.log('  GET  /api/v1/match/:matchId');
  console.log('  GET  /api/v1/crash (test error tracking)');
});
