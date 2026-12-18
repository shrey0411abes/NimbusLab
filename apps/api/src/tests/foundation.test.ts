import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { CLUSTER_CONSTANTS } from '../config/constants.js';
import { resetEnvCacheForTests } from '../config/env.js';
import { disconnectDatabase } from '../db/connection.js';
import { seedInfrastructure } from '../db/seed.js';
import { withRetryableTransaction } from '../db/transactions.js';
import { Host } from '../models/Host.js';
import { SystemConfig } from '../models/SystemConfig.js';
import { Tenant } from '../models/Tenant.js';
import { User } from '../models/User.js';
import { VirtualMachine } from '../models/VirtualMachine.js';
import { verifyClusterResourceInvariants } from '../services/invariantService.js';
import { startTestMongoReplSet, stopTestMongoReplSet } from './testDb.js';

describe('Milestone 1 — Backend Foundation, Seed Idempotency & Probes', () => {
  beforeAll(async () => {
    resetEnvCacheForTests();
    await startTestMongoReplSet();
  });

  afterAll(async () => {
    await stopTestMongoReplSet();
  });

  beforeEach(async () => {
    await Promise.all([
      Host.deleteMany({}),
      SystemConfig.deleteMany({}),
      VirtualMachine.deleteMany({}),
      Tenant.deleteMany({}),
      User.deleteMany({}),
    ]);
  });

  it('separates liveness (/health) from readiness (/health/ready) before seeding', async () => {
    const app = createApp();

    const liveRes = await request(app).get('/health');
    expect(liveRes.status).toBe(200);
    expect(liveRes.body.status).toBe('ok');
    expect(liveRes.body.simulated).toBe(true);

    // DB connected, but 4 hosts & system_config not seeded yet -> 503 not_ready
    const readyBeforeSeed = await request(app).get('/health/ready');
    expect(readyBeforeSeed.status).toBe(503);
    expect(readyBeforeSeed.body.status).toBe('not_ready');
    expect(readyBeforeSeed.body.hostsInitialized).toBe(0);
  });

  it('initializes exactly 4 hosts idempotently and preserves live allocations', async () => {
    await Promise.all([seedInfrastructure(), seedInfrastructure(), seedInfrastructure()]);

    const hosts = await Host.find({}).sort({ hostId: 1 }).lean();
    expect(hosts).toHaveLength(CLUSTER_CONSTANTS.HOST_COUNT);
    expect(hosts.map((h) => h.hostId)).toEqual(['host-01', 'host-02', 'host-03', 'host-04']);

    for (const host of hosts) {
      expect(host.physicalCpuCores).toBe(16);
      expect(host.cpuOvercommitRatio).toBe(1.5);
      expect(host.maxVcpu).toBe(24);
      expect(host.physicalRamGb).toBe(32);
      expect(host.ramOvercommitRatio).toBe(1.0);
      expect(host.maxRamGb).toBe(32);
      expect(host.status).toBe('ONLINE');
    }

    // Simulate existing allocation and verify re-seeding never overwrites it
    await Host.updateOne({ hostId: 'host-01' }, { $set: { allocatedVcpu: 6, allocatedRamGb: 8 } });
    await seedInfrastructure();

    const host01 = await Host.findOne({ hostId: 'host-01' }).lean();
    expect(host01?.allocatedVcpu).toBe(6);
    expect(host01?.allocatedRamGb).toBe(8);

    const config = await SystemConfig.findById('global').lean();
    expect(config?.schedulingAlgorithm).toBe('BEST_FIT');
    expect(config?.vcpuRatePerHourInr).toBe(3);
    expect(config?.ramRatePerHourInr).toBe(0.5);
  });

  it('reports 200 ready on /health/ready after seeding and 503 if DB disconnects', async () => {
    await seedInfrastructure();
    const app = createApp();

    const readyRes = await request(app).get('/health/ready');
    expect(readyRes.status).toBe(200);
    expect(readyRes.body.status).toBe('ready');
    expect(readyRes.body.database).toBe('connected');
    expect(readyRes.body.hostsInitialized).toBe(4);
    expect(readyRes.body.invariantsVerified).toBe(true);
    expect(readyRes.body.schedulingAlgorithm).toBe('BEST_FIT');

    // Temporarily disconnect DB: /health must stay 200 while /health/ready returns 503
    const uri = process.env.MONGODB_URI!;
    await disconnectDatabase();

    const liveWhileDbDown = await request(app).get('/health');
    expect(liveWhileDbDown.status).toBe(200);

    const readyWhileDbDown = await request(app).get('/health/ready');
    expect(readyWhileDbDown.status).toBe(503);
    expect(readyWhileDbDown.body.database).toBe('disconnected');

    await mongoose.connect(uri);
  });

  it('verifies host allocations strictly against RUNNING VM records', async () => {
    await seedInfrastructure();
    const user = await User.create({
      email: 'inv@nimbus.test',
      name: 'Invariant Tester',
      passwordHash: 'hashed',
    });
    const tenant = await Tenant.create({
      name: 'Inv Tenant',
      slug: 'inv-tenant',
      createdBy: user._id,
    });

    await Host.updateOne({ hostId: 'host-01' }, { $set: { allocatedVcpu: 4, allocatedRamGb: 8 } });
    await VirtualMachine.create([
      {
        name: 'vm-running',
        tenantId: tenant._id,
        hostId: 'host-01',
        vcpu: 4,
        ramGb: 8,
        osImage: 'ubuntu-24.04-lts',
        status: 'RUNNING',
        placementStrategyUsed: 'BEST_FIT',
        activeRunStartedAt: new Date(),
        createdBy: user._id,
      },
      {
        name: 'vm-stopped',
        tenantId: tenant._id,
        hostId: 'host-01',
        vcpu: 8,
        ramGb: 16,
        osImage: 'alpine-3.20',
        status: 'STOPPED',
        placementStrategyUsed: 'BEST_FIT',
        activeRunStartedAt: null,
        createdBy: user._id,
      },
    ]);

    const cleanReport = await verifyClusterResourceInvariants();
    expect(cleanReport.valid).toBe(true);

    // Introduce artificial drift on host-01 -> must fail invariant check
    await Host.updateOne({ hostId: 'host-01' }, { $set: { allocatedVcpu: 6 } });
    const driftReport = await verifyClusterResourceInvariants();
    expect(driftReport.valid).toBe(false);
    expect(driftReport.hosts.find((h) => h.hostId === 'host-01')?.valid).toBe(false);
  });

  it('enforces integer vCPU (1-24) and 0.5 GB RAM step (0.5-32) schema rules', async () => {
    const userId = new mongoose.Types.ObjectId();
    const tenantId = new mongoose.Types.ObjectId();

    await expect(
      VirtualMachine.create({
        name: 'bad-cpu-float',
        tenantId,
        hostId: 'host-01',
        vcpu: 1.5,
        ramGb: 2,
        osImage: 'ubuntu-24.04-lts',
        status: 'RUNNING',
        placementStrategyUsed: 'BEST_FIT',
        createdBy: userId,
      })
    ).rejects.toThrow(/integer/i);

    await expect(
      VirtualMachine.create({
        name: 'bad-cpu-max',
        tenantId,
        hostId: 'host-01',
        vcpu: 25,
        ramGb: 2,
        osImage: 'ubuntu-24.04-lts',
        status: 'RUNNING',
        placementStrategyUsed: 'BEST_FIT',
        createdBy: userId,
      })
    ).rejects.toThrow();

    await expect(
      VirtualMachine.create({
        name: 'bad-ram-step',
        tenantId,
        hostId: 'host-01',
        vcpu: 2,
        ramGb: 1.25,
        osImage: 'ubuntu-24.04-lts',
        status: 'RUNNING',
        placementStrategyUsed: 'BEST_FIT',
        createdBy: userId,
      })
    ).rejects.toThrow(/0\.5 GB/i);
  });

  it('retries transient transaction errors and commits on subsequent attempt', async () => {
    await seedInfrastructure();
    let attempts = 0;

    const result = await withRetryableTransaction(async (session) => {
      attempts += 1;
      if (attempts === 1) {
        const transientErr = Object.assign(new Error('Simulated WriteConflict'), {
          code: 112,
          errorLabels: ['TransientTransactionError'],
        });
        throw transientErr;
      }
      const doc = await Host.findOneAndUpdate(
        { hostId: 'host-02' },
        { $set: { name: 'Compute Node Beta (Verified)' } },
        { new: true, session }
      );
      return doc?.name;
    });

    expect(attempts).toBe(2);
    expect(result).toBe('Compute Node Beta (Verified)');
  });
});
