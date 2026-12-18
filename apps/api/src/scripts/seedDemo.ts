import bcrypt from 'bcryptjs';
import { getEnv } from '../config/env.js';
import { connectDatabase, disconnectDatabase } from '../db/connection.js';
import { seedInfrastructure } from '../db/seed.js';
import { Tenant } from '../models/Tenant.js';
import { TenantMembership } from '../models/TenantMembership.js';
import { User } from '../models/User.js';

/**
 * Env-driven CLI provisioning for evaluator/admin accounts.
 * Credentials are read strictly from environment variables and never hardcoded.
 */
async function provisionAccount(params: {
  email: string;
  password: string;
  name: string;
  globalRole: 'GLOBAL_ADMIN' | 'USER';
  tenantName: string;
  tenantSlug: string;
}): Promise<void> {
  const normalizedEmail = params.email.toLowerCase().trim();
  const existingUser = await User.findOne({ email: normalizedEmail });

  let userId = existingUser?._id;
  if (!userId) {
    const passwordHash = await bcrypt.hash(params.password, 12);
    const created = await User.create({
      email: normalizedEmail,
      name: params.name,
      passwordHash,
      globalRole: params.globalRole,
      tokenVersion: 0,
    });
    userId = created._id;
    console.log(`[seed:demo] Created ${params.globalRole} user: ${normalizedEmail}`);
  } else {
    console.log(`[seed:demo] User already exists, skipping: ${normalizedEmail}`);
  }

  let tenant = await Tenant.findOne({ slug: params.tenantSlug });
  if (!tenant) {
    tenant = await Tenant.create({
      name: params.tenantName,
      slug: params.tenantSlug,
      status: 'ACTIVE',
      createdBy: userId,
    });
    console.log(`[seed:demo] Created tenant: ${params.tenantSlug}`);
  }

  await TenantMembership.updateOne(
    { tenantId: tenant._id, userId },
    { $setOnInsert: { tenantId: tenant._id, userId, role: 'TENANT_ADMIN' } },
    { upsert: true }
  );
}

async function run(): Promise<void> {
  const env = getEnv();
  const adminEmail = process.env.SEED_ADMIN_EMAIL;
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  const demoEmail = process.env.SEED_DEMO_EMAIL;
  const demoPassword = process.env.SEED_DEMO_PASSWORD;

  if (!adminEmail && !demoEmail) {
    console.log(
      '[seed:demo] No SEED_ADMIN_EMAIL or SEED_DEMO_EMAIL set in environment. Skipping user provisioning.'
    );
    return;
  }

  await connectDatabase(env.MONGODB_URI);
  await seedInfrastructure();

  if (adminEmail) {
    if (!adminPassword || adminPassword.length < 8) {
      throw new Error('SEED_ADMIN_PASSWORD must be provided (min 8 chars) when SEED_ADMIN_EMAIL is set.');
    }
    await provisionAccount({
      email: adminEmail,
      password: adminPassword,
      name: 'Cluster Administrator',
      globalRole: 'GLOBAL_ADMIN',
      tenantName: 'Platform Operations',
      tenantSlug: 'platform-ops',
    });
  }

  if (demoEmail) {
    if (!demoPassword || demoPassword.length < 8) {
      throw new Error('SEED_DEMO_PASSWORD must be provided (min 8 chars) when SEED_DEMO_EMAIL is set.');
    }
    await provisionAccount({
      email: demoEmail,
      password: demoPassword,
      name: 'Nimbus Demo Tenant',
      globalRole: 'USER',
      tenantName: 'Nimbus Demo Workspace',
      tenantSlug: 'nimbus-demo',
    });
  }

  await disconnectDatabase();
}

run().catch((err) => {
  console.error('[seed:demo] Failed:', err);
  process.exit(1);
});
