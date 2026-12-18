import mongoose, { Document, Schema, Types } from 'mongoose';
import { SCHEDULING_ALGORITHMS, SchedulingAlgorithm } from '../config/constants.js';

export const VM_EVENT_TYPES = [
  'VM_CREATED',
  'VM_STARTED',
  'VM_STOPPED',
  'VM_RELOCATED_ON_START',
  'VM_TERMINATED',
  'PLACEMENT_REJECTED',
  'SCHEDULER_UPDATED',
] as const;

export type VmEventType = (typeof VM_EVENT_TYPES)[number];

export interface IVmEvent extends Document {
  vmId: Types.ObjectId | null;
  tenantId: Types.ObjectId | null;
  actorUserId: Types.ObjectId;
  eventType: VmEventType;
  fromHostId: string | null;
  toHostId: string | null;
  algorithm: SchedulingAlgorithm | null;
  reason: string;
  metadata?: Record<string, unknown>;
  createdAt: Date;
}

const vmEventSchema = new Schema<IVmEvent>(
  {
    vmId: {
      type: Schema.Types.ObjectId,
      ref: 'VirtualMachine',
      default: null,
    },
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: 'Tenant',
      default: null,
    },
    actorUserId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    eventType: {
      type: String,
      enum: VM_EVENT_TYPES,
      required: true,
    },
    fromHostId: {
      type: String,
      default: null,
    },
    toHostId: {
      type: String,
      default: null,
    },
    algorithm: {
      type: String,
      enum: [...SCHEDULING_ALGORITHMS, null],
      default: null,
    },
    reason: {
      type: String,
      required: true,
      trim: true,
    },
    metadata: {
      type: Schema.Types.Mixed,
      default: undefined,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    collection: 'vm_events',
  }
);

vmEventSchema.index({ tenantId: 1, createdAt: -1 });
vmEventSchema.index({ vmId: 1, createdAt: -1 });
vmEventSchema.index({ createdAt: -1 });

export const VmEvent = mongoose.model<IVmEvent>('VmEvent', vmEventSchema);
