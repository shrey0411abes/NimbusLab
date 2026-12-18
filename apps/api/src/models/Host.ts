import mongoose, { Document, Schema } from 'mongoose';
import { CLUSTER_CONSTANTS, HOST_STATUSES, HostStatus } from '../config/constants.js';

export interface IHost extends Document {
  hostId: string;
  name: string;
  zone: string;
  physicalCpuCores: number;
  cpuOvercommitRatio: number;
  maxVcpu: number;
  physicalRamGb: number;
  ramOvercommitRatio: number;
  maxRamGb: number;
  allocatedVcpu: number;
  allocatedRamGb: number;
  status: HostStatus;
  createdAt: Date;
  updatedAt: Date;
}

const hostSchema = new Schema<IHost>(
  {
    hostId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    zone: {
      type: String,
      required: true,
      trim: true,
    },
    physicalCpuCores: {
      type: Number,
      required: true,
      default: CLUSTER_CONSTANTS.PHYSICAL_CPU_CORES,
      immutable: true,
    },
    cpuOvercommitRatio: {
      type: Number,
      required: true,
      default: CLUSTER_CONSTANTS.CPU_OVERCOMMIT_RATIO,
      immutable: true,
    },
    maxVcpu: {
      type: Number,
      required: true,
      default: CLUSTER_CONSTANTS.MAX_VCPU_PER_HOST,
      immutable: true,
    },
    physicalRamGb: {
      type: Number,
      required: true,
      default: CLUSTER_CONSTANTS.PHYSICAL_RAM_GB,
      immutable: true,
    },
    ramOvercommitRatio: {
      type: Number,
      required: true,
      default: CLUSTER_CONSTANTS.RAM_OVERCOMMIT_RATIO,
      immutable: true,
    },
    maxRamGb: {
      type: Number,
      required: true,
      default: CLUSTER_CONSTANTS.MAX_RAM_GB_PER_HOST,
      immutable: true,
    },
    allocatedVcpu: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      max: CLUSTER_CONSTANTS.MAX_VCPU_PER_HOST,
    },
    allocatedRamGb: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      max: CLUSTER_CONSTANTS.MAX_RAM_GB_PER_HOST,
    },
    status: {
      type: String,
      enum: HOST_STATUSES,
      default: 'ONLINE',
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'hosts',
  }
);

export const Host = mongoose.model<IHost>('Host', hostSchema);
