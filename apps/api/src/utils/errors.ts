import { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

export function sendSuccess<T>(res: Response, statusCode: number, data: T): Response {
  return res.status(statusCode).json({
    success: true,
    data,
    meta: {
      simulated: true,
      timestamp: new Date().toISOString(),
    },
  });
}

export function notFoundHandler(_req: Request, res: Response): Response {
  return res.status(404).json({
    success: false,
    error: {
      code: 'ROUTE_NOT_FOUND',
      message: 'The requested API endpoint does not exist.',
    },
    meta: {
      simulated: true,
      timestamp: new Date().toISOString(),
    },
  });
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): Response {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
      meta: {
        simulated: true,
        timestamp: new Date().toISOString(),
      },
    });
  }

  if (err instanceof ZodError) {
    return res.status(422).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed.',
        details: err.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
      meta: {
        simulated: true,
        timestamp: new Date().toISOString(),
      },
    });
  }

  const isProd = process.env.NODE_ENV === 'production';
  console.error('[API Error]', {
    path: _req.originalUrl,
    method: _req.method,
    error: err instanceof Error ? { name: err.name, message: err.message, stack: err.stack } : err,
  });

  return res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: isProd
        ? 'An unexpected internal error occurred.'
        : err instanceof Error
          ? err.message
          : 'Unknown internal error',
    },
    meta: {
      simulated: true,
      timestamp: new Date().toISOString(),
    },
  });
}
