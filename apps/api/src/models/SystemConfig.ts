import mongoose, { Document, Schema, Types } from 'mongoose';
import {
  BILLING_RATES_INR,
  SCHEDULING_ALGORITHMS,
  SchedulingAlgorithm,
} from '../config/constants.js';

export interface ISystemConfig extends Document<string> {
  _id: string;
  schedulingAlgorithm: SchedulingAlgorithm;
  vcpuRatePerHourInr: number;
  ramRatePerHourInr: number;
  updatedBy: Types.ObjectId | null;
  updatedAt: Date;
}

const systemConfigSchema = new Schema<ISystemConfig>(
  {
    _id: {
      type: String,
      default: 'global',
    },
    schedulingAlgorithm: {
      type: String,
      enum: SCHEDULING_ALGORITHMS,
      default: 'BEST_FIT',
      required: true,
    },
    vcpuRatePerHourInr: {
      type: Number,
      default: BILLING_RATES_INR.VCPU_PER_HOUR,
      required: true,
    },
    ramRatePerHourInr: {
      type: Number,
      default: BILLING_RATES_INR.RAM_GB_PER_HOUR,
      required: true,
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    timestamps: { createdAt: false, updatedAt: true },
    collection: 'system_config',
  }
);

export const SystemConfig = mongoose.model<ISystemConfig>('SystemConfig', systemConfigSchema);
