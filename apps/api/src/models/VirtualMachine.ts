import mongoose, { Document, Schema, Types } from 'mongoose';
import {
  CLUSTER_CONSTANTS,
  SCHEDULING_ALGORITHMS,
  SchedulingAlgorithm,
  SUPPORTED_OS_IMAGE_IDS,
  VM_STATUSES,
  VmStatus,
} from '../config/constants.js';

export interface IVirtualMachine extends Document {
  name: string;
  tenantId: Types.ObjectId;
  hostId: string;
  vcpu: number;
  ramGb: number;
  osImage: string;
  status: VmStatus;
  placementStrategyUsed: SchedulingAlgorithm;
  activeRunStartedAt: Date | null;
  terminatedAt: Date | null;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const virtualMachineSchema = new Schema<IVirtualMachine>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 64,
    },
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
    },
    hostId: {
      type: String,
      required: true,
      trim: true,
    },
    vcpu: {
      type: Number,
      required: true,
      min: CLUSTER_CONSTANTS.MIN_VCPU,
      max: CLUSTER_CONSTANTS.MAX_VCPU,
      validate: {
        validator: (v: number) => Number.isInteger(v),
        message: 'vCPU must be an integer between 1 and 24',
      },
    },
    ramGb: {
      type: Number,
      required: true,
      min: CLUSTER_CONSTANTS.MIN_RAM_GB,
      max: CLUSTER_CONSTANTS.MAX_RAM_GB,
      validate: {
        validator: (v: number) => Number.isFinite(v) && Math.abs(v * 2 - Math.round(v * 2)) < 1e-9,
        message: 'RAM must be in 0.5 GB increments between 0.5 and 32 GB',
      },
    },
    osImage: {
      type: String,
      required: true,
      enum: SUPPORTED_OS_IMAGE_IDS,
    },
    status: {
      type: String,
      enum: VM_STATUSES,
      default: 'RUNNING',
      required: true,
    },
    placementStrategyUsed: {
      type: String,
      enum: SCHEDULING_ALGORITHMS,
      required: true,
    },
    activeRunStartedAt: {
      type: Date,
      default: null,
    },
    terminatedAt: {
      type: Date,
      default: null,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'virtual_machines',
  }
);

virtualMachineSchema.index({ tenantId: 1, status: 1, createdAt: -1 });
virtualMachineSchema.index({ hostId: 1, status: 1 });

export const VirtualMachine = mongoose.model<IVirtualMachine>(
  'VirtualMachine',
  virtualMachineSchema
);
