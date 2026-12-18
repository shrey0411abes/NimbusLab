import mongoose, { Document, Schema, Types } from 'mongoose';
import { TENANT_ROLES, TenantRole } from '../config/constants.js';

export interface ITenantMembership extends Document {
  userId: Types.ObjectId;
  tenantId: Types.ObjectId;
  role: TenantRole;
  createdAt: Date;
  updatedAt: Date;
}

const tenantMembershipSchema = new Schema<ITenantMembership>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
    },
    role: {
      type: String,
      enum: TENANT_ROLES,
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'tenant_memberships',
  }
);

tenantMembershipSchema.index({ tenantId: 1, userId: 1 }, { unique: true });
tenantMembershipSchema.index({ userId: 1 });

export const TenantMembership = mongoose.model<ITenantMembership>(
  'TenantMembership',
  tenantMembershipSchema
);
