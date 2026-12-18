import mongoose, { Document, Schema } from 'mongoose';
import { GLOBAL_ROLES, GlobalRole } from '../config/constants.js';

export interface IUser extends Document {
  email: string;
  name: string;
  passwordHash: string;
  globalRole: GlobalRole;
  tokenVersion: number;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 80,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    globalRole: {
      type: String,
      enum: GLOBAL_ROLES,
      default: 'USER',
      required: true,
    },
    tokenVersion: {
      type: Number,
      default: 0,
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'users',
  }
);

export const User = mongoose.model<IUser>('User', userSchema);
