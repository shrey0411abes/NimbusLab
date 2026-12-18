import mongoose, { Document, Schema, Types } from 'mongoose';

export interface ITenant extends Document {
  name: string;
  slug: string;
  status: 'ACTIVE' | 'SUSPENDED';
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const tenantSchema = new Schema<ITenant>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 60,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'SUSPENDED'],
      default: 'ACTIVE',
      required: true,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'tenants',
  }
);

export const Tenant = mongoose.model<ITenant>('Tenant', tenantSchema);
