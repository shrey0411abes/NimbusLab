import bcrypt from 'bcryptjs';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { resetEnvCacheForTests } from '../config/env.js';
import { seedInfrastructure } from '../db/seed.js';
import { BillingRecord } from '../models/BillingRecord.js';
import { Host } from '../models/Host.js';
import { SystemConfig } from '../models/SystemConfig.js';
import { Tenant } from '../models/Tenant.js';
import { TenantMembership } from '../models/TenantMembership.js';
import { User } from '../models/User.js';
import { VmEvent } from '../models/VMEvent.js';
import { VirtualMachine } from '../models/VirtualMachine.js';
import { verifyClusterResourceInvariants } from '../services/invariantService.js';
import { startTestMongoReplSet, stopTestMongoReplSet } from './testDb.js';

async function registerAgentWithSession(
  app: ReturnType<typeof createApp>,
  email: string,
  name: string
) {
  const agent = request.agent(app);
  const csrfRes = await agent.get('/api/auth/csrf');
  expect(csrfRes.status).toBe(200);
  const csrfToken = csrfRes.body.data.csrfToken as string;

  const regRes = await agent
    .post('/api/auth/register')
    .set('X-CSRF-Token', csrfToken)
    .send({ email, password: 'Password123!', name });

  expect(regRes.status).toBe(201);
  return {
    agent,
    csrfToken: regRes.body.data.csrfToken as string,
    userId: regRes.body.data.user.id as string,
    tenantId: regRes.body.data.tenants[0].tenantId as string,
  };
}

describe('Milestone 2 — Auth/CSRF, Tenant Isolation, Concurrency & Lifecycle Integration', () => {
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
      VmEvent.deleteMany({}),
      BillingRecord.deleteMany({}),
      TenantMembership.deleteMany({}),
      Tenant.deleteMany({}),
      User.deleteMany({}),
    ]);
    await seedInfrastructure();
  });

  it('enforces HttpOnly cookies, CSRF tokens, and tokenVersion revocation on logout', async () => {
    const app = createApp();
    const agent = request.agent(app);

    // Register without CSRF token -> 403
    const noCsrf = await agent.post('/api/auth/register').send({
      email: 'alice@nimbus.test',
      password: 'Password123!',
      name: 'Alice',
    });
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.error.code).toBe('CSRF_TOKEN_MISSING');

    const {
      agent: aliceAgent,
      csrfToken,
      tenantId,
    } = await registerAgentWithSession(app, 'alice@nimbus.test', 'Alice');

    // Authenticated GET works via HttpOnly cookie
    const meRes = await aliceAgent.get('/api/auth/me');
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.email).toBe('alice@nimbus.test');

    // Mutating POST without CSRF header fails even when authenticated
    const mutNoCsrf = await aliceAgent.post('/api/vms').send({
      name: 'no-csrf-vm',
      tenantId,
      vcpu: 2,
      ramGb: 4,
      osImage: 'ubuntu-24.04-lts',
    });
    expect(mutNoCsrf.status).toBe(403);

    // Logout increments tokenVersion and clears cookies
    const logoutRes = await aliceAgent.post('/api/auth/logout').set('X-CSRF-Token', csrfToken);
    expect(logoutRes.status).toBe(200);

    const meAfterLogout = await aliceAgent.get('/api/auth/me');
    expect(meAfterLogout.status).toBe(401);
  });

  it('enforces strict tenant isolation (IDOR block) and GLOBAL_ADMIN separation', async () => {
    const app = createApp();
    const alice = await registerAgentWithSession(app, 'alice@nimbus.test', 'Alice');
    const bob = await registerAgentWithSession(app, 'bob@nimbus.test', 'Bob');

    // Alice provisions a VM in her tenant
    const createRes = await alice.agent
      .post('/api/vms')
      .set('X-CSRF-Token', alice.csrfToken)
      .send({
        name: 'alice-secret-api',
        tenantId: alice.tenantId,
        vcpu: 4,
        ramGb: 8,
        osImage: 'ubuntu-24.04-lts',
      });
    expect(createRes.status).toBe(201);
    const aliceVmId = createRes.body.data.vm.id as string;

    // Bob cannot create a VM inside Alice's tenant
    const bobCreateInAlice = await bob.agent
      .post('/api/vms')
      .set('X-CSRF-Token', bob.csrfToken)
      .send({
        name: 'intruder-vm',
        tenantId: alice.tenantId,
        vcpu: 2,
        ramGb: 2,
        osImage: 'alpine-3.20',
      });
    expect(bobCreateInAlice.status).toBe(403);

    // Bob cannot read or mutate Alice's VM or read Alice's bill
    expect((await bob.agent.get(`/api/vms/${aliceVmId}`)).status).toBe(403);
    expect(
      (
        await bob.agent
          .patch(`/api/vms/${aliceVmId}`)
          .set('X-CSRF-Token', bob.csrfToken)
          .send({ action: 'stop' })
      ).status
    ).toBe(403);
    expect((await bob.agent.get(`/api/tenants/${alice.tenantId}/bill`)).status).toBe(403);

    // Bob sees redacted workload slot on GET /api/hosts
    const bobHosts = await bob.agent.get('/api/hosts');
    expect(bobHosts.status).toBe(200);
    const placedHost = bobHosts.body.data.hosts.find((h: { allocatedVcpu: number }) => h.allocatedVcpu === 4);
    expect(placedHost.vms[0].redacted).toBe(true);
    expect(placedHost.vms[0].name).toBe('External Tenant Workload');

    // Standard user cannot switch scheduler algorithm
    const switchFail = await alice.agent
      .patch('/api/config/scheduler')
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ schedulingAlgorithm: 'FIRST_FIT' });
    expect(switchFail.status).toBe(403);

    // Provision a separate GLOBAL_ADMIN and verify scheduler switch succeeds
    const passwordHash = await bcrypt.hash('AdminPass123!', 10);
    await User.create({
      email: 'admin@nimbus.test',
      name: 'Global Admin',
      passwordHash,
      globalRole: 'GLOBAL_ADMIN',
      tokenVersion: 0,
    });
    const adminAgent = request.agent(app);
    const adminCsrfRes = await adminAgent.get('/api/auth/csrf');
    const adminLogin = await adminAgent
      .post('/api/auth/login')
      .set('X-CSRF-Token', adminCsrfRes.body.data.csrfToken)
      .send({ email: 'admin@nimbus.test', password: 'AdminPass123!' });
    expect(adminLogin.status).toBe(200);

    const switchOk = await adminAgent
      .patch('/api/config/scheduler')
      .set('X-CSRF-Token', adminLogin.body.data.csrfToken)
      .send({ schedulingAlgorithm: 'FIRST_FIT' });
    expect(switchOk.status).toBe(200);
    expect(switchOk.body.data.schedulingAlgorithm).toBe('FIRST_FIT');

    const invariantReport = await verifyClusterResourceInvariants();
    expect(invariantReport.valid).toBe(true);
  });

  it('prevents over-allocation under concurrent VM provisioning bursts', async () => {
    const app = createApp();
    const alice = await registerAgentWithSession(app, 'burst@nimbus.test', 'Burst Tester');

    // Each host has 32 GB RAM max -> cluster total is 128 GB (max 4 VMs of 32 GB each).
    // Fire 6 concurrent requests for 32 GB RAM + 16 vCPU each!
    const requests = Array.from({ length: 6 }, (_, idx) =>
      alice.agent
        .post('/api/vms')
        .set('X-CSRF-Token', alice.csrfToken)
        .send({
          name: `burst-vm-${idx + 1}`,
          tenantId: alice.tenantId,
          vcpu: 16,
          ramGb: 32,
          osImage: 'rocky-9.4',
        })
    );

    const responses = await Promise.all(requests);
    const createdCount = responses.filter((r) => r.status === 201).length;
    const rejectedCount = responses.filter((r) => r.status === 409).length;

    expect(createdCount).toBe(4);
    expect(rejectedCount).toBe(2);

    const hosts = await Host.find({}).lean();
    for (const host of hosts) {
      expect(host.allocatedVcpu).toBeLessThanOrEqual(24);
      expect(host.allocatedRamGb).toBeLessThanOrEqual(32);
    }

    const invariants = await verifyClusterResourceInvariants();
    expect(invariants.valid).toBe(true);
  });

  it('handles stop (₹0 billing), restart relocation fallback, full-cluster rejection, and terminate', async () => {
    const app = createApp();
    const alice = await registerAgentWithSession(app, 'lifecycle@nimbus.test', 'Lifecycle');
    const bob = await registerAgentWithSession(app, 'filler@nimbus.test', 'Filler');

    // 1. Provision Alice's VM (16 vCPU, 24 GB RAM) -> lands on host-01 (tie-break in BEST_FIT)
    const createRes = await alice.agent
      .post('/api/vms')
      .set('X-CSRF-Token', alice.csrfToken)
      .send({
        name: 'primary-db',
        tenantId: alice.tenantId,
        vcpu: 16,
        ramGb: 24,
        osImage: 'debian-12-bookworm',
      });
    expect(createRes.status).toBe(201);
    const vmId = createRes.body.data.vm.id as string;
    const originalHostId = createRes.body.data.vm.hostId as string;
    expect(originalHostId).toBe('host-01');

    // 2. Stop Alice's VM -> releases capacity on host-01, writes closed BillingRecord
    const stopRes = await alice.agent
      .patch(`/api/vms/${vmId}`)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ action: 'stop' });
    expect(stopRes.status).toBe(200);
    expect(stopRes.body.data.vm.status).toBe('STOPPED');
    expect(stopRes.body.data.vm.hostId).toBe('host-01');

    const host01AfterStop = await Host.findOne({ hostId: 'host-01' }).lean();
    expect(host01AfterStop?.allocatedVcpu).toBe(0);
    expect(host01AfterStop?.allocatedRamGb).toBe(0);

    // Confirm STOPPED VM shows ₹0 hourly burn rate on bill
    const billWhileStopped = await alice.agent.get(`/api/tenants/${alice.tenantId}/bill`);
    expect(billWhileStopped.status).toBe(200);
    expect(billWhileStopped.body.data.summary.hourlyBurnRateInr).toBe(0);
    expect(billWhileStopped.body.data.recentLedgerEntries.length).toBe(1);

    // 3. Bob fills host-01 with a 16 vCPU, 24 GB VM -> host-01 can no longer fit Alice's VM
    const bobFillHost01 = await bob.agent
      .post('/api/vms')
      .set('X-CSRF-Token', bob.csrfToken)
      .send({
        name: 'bob-occupier-1',
        tenantId: bob.tenantId,
        vcpu: 16,
        ramGb: 24,
        osImage: 'ubuntu-24.04-lts',
      });
    expect(bobFillHost01.status).toBe(201);
    expect(bobFillHost01.body.data.vm.hostId).toBe('host-01');

    // 4. Restart Alice's VM -> automatically relocates off host-01 onto host-02!
    const restartRelocate = await alice.agent
      .patch(`/api/vms/${vmId}`)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ action: 'start' });
    expect(restartRelocate.status).toBe(200);
    expect(restartRelocate.body.data.vm.status).toBe('RUNNING');
    expect(restartRelocate.body.data.vm.hostId).toBe('host-02');
    expect(restartRelocate.body.data.relocatedFromHostId).toBe('host-01');

    // 5. Stop Alice's VM again (now on host-02), fill host-02/03/04, and verify restart rejects cleanly with 409
    await alice.agent
      .patch(`/api/vms/${vmId}`)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ action: 'stop' });

    for (const n of [2, 3, 4]) {
      const r = await bob.agent
        .post('/api/vms')
        .set('X-CSRF-Token', bob.csrfToken)
        .send({
          name: `bob-occupier-${n}`,
          tenantId: bob.tenantId,
          vcpu: 16,
          ramGb: 24,
          osImage: 'ubuntu-24.04-lts',
        });
      expect(r.status).toBe(201);
    }

    const restartRejected = await alice.agent
      .patch(`/api/vms/${vmId}`)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ action: 'start' });
    expect(restartRejected.status).toBe(409);
    expect(restartRejected.body.error.code).toBe('INSUFFICIENT_CLUSTER_CAPACITY');

    // 6. Terminate Alice's VM -> permanently blocks subsequent start
    const termRes = await alice.agent
      .patch(`/api/vms/${vmId}`)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ action: 'terminate' });
    expect(termRes.status).toBe(200);
    expect(termRes.body.data.vm.status).toBe('TERMINATED');

    const startAfterTerm = await alice.agent
      .patch(`/api/vms/${vmId}`)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ action: 'start' });
    expect(startAfterTerm.status).toBe(409);
    expect(startAfterTerm.body.error.code).toBe('VM_ALREADY_TERMINATED');

    const invariants = await verifyClusterResourceInvariants();
    expect(invariants.valid).toBe(true);
  });
});
