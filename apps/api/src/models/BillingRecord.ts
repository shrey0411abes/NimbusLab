import mongoose, { Document, Schema, Types } from 'mongoose';
import { BILLING_RATES_INR } from '../config/constants.js';

export interface IBillingRecord extends Document {
  tenantId: Types.ObjectId;
  vmId: Types.ObjectId;
  vmName: string;
  vcpu: number;
  ramGb: number;
  startedAt: Date;
  endedAt: Date;
  durationMs: number;
  vcpuRateInr: number;
  ramRateInr: number;
  vcpuCostInr: number;
  ramCostInr: number;
  totalCostInr: number;
  createdAt: Date;
}

const billingRecordSchema = new Schema<IBillingRecord>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
    },
    vmId: {
      type: Schema.Types.ObjectId,
      ref: 'VirtualMachine',
      required: true,
    },
    vmName: {
      type: String,
      required: true,
      trim: true,
    },
    vcpu: {
      type: Number,
      required: true,
    },
    ramGb: {
      type: Number,
      required: true,
    },
    startedAt: {
      type: Date,
      required: true,
    },
    endedAt: {
      type: Date,
      required: true,
    },
    durationMs: {
      type: Number,
      required: true,
      min: 0,
    },
    vcpuRateInr: {
      type: Number,
      required: true,
      default: BILLING_RATES_INR.VCPU_PER_HOUR,
    },
    ramRateInr: {
      type: Number,
      required: true,
      default: BILLING_RATES_INR.RAM_GB_PER_HOUR,
    },
    vcpuCostInr: {
      type: Number,
      required: true,
      min: 0,
    },
    ramCostInr: {
      type: Number,
      required: true,
      min: 0,
    },
    totalCostInr: {
      type: Number,
      required: true,
      min: 0,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    collection: 'billing_records',
  }
);

billingRecordSchema.index({ tenantId: 1, endedAt: -1 });
billingRecordSchema.index({ vmId: 1, startedAt: 1 });

export const BillingRecord = mongoose.model<IBillingRecord>('BillingRecord', billingRecordSchema);
