import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/bffProxy';

export async function GET(req: NextRequest) {
  return proxyToBackend(req, '/health/ready');
}
