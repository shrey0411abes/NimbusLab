import { Router } from 'express';
import { CLUSTER_CONSTANTS } from '../config/constants.js';
import { pingDatabase } from '../db/connection.js';
import { SystemConfig } from '../models/SystemConfig.js';
import { verifyClusterResourceInvariants } from '../services/invariantService.js';

export const healthRouter = Router();

/**
 * Application liveness probe (non-blocking, independent of database I/O).
 */
healthRouter.get('/health', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'nimbuslab-control-plane',
    simulated: true,
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

/**
 * Database, seed bootstrap, and resource-invariant readiness probe.
 */
healthRouter.get('/health/ready', async (_req, res) => {
  const dbAlive = await pingDatabase();
  if (!dbAlive) {
    return res.status(503).json({
      status: 'not_ready',
      simulated: true,
      database: 'disconnected',
      hostsInitialized: 0,
      invariantsVerified: false,
      timestamp: new Date().toISOString(),
    });
  }

  try {
    const [invariants, config] = await Promise.all([
      verifyClusterResourceInvariants(),
      SystemConfig.findById('global').lean(),
    ]);

    const ready =
      invariants.hostCount === CLUSTER_CONSTANTS.HOST_COUNT &&
      invariants.valid &&
      Boolean(config);

    return res.status(ready ? 200 : 503).json({
      status: ready ? 'ready' : 'not_ready',
      simulated: true,
      database: 'connected',
      hostsInitialized: invariants.hostCount,
      invariantsVerified: invariants.valid,
      schedulingAlgorithm: config?.schedulingAlgorithm ?? null,
      timestamp: new Date().toISOString(),
    });
  } catch {
    return res.status(503).json({
      status: 'not_ready',
      simulated: true,
      database: 'error',
      hostsInitialized: 0,
      invariantsVerified: false,
      timestamp: new Date().toISOString(),
    });
  }
});
