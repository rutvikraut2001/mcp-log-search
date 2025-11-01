
import { Injectable } from '@nestjs/common';
import * as crypto from 'crypto';

@Injectable()
export class CacheService {
  private cache = new Map<string, { data: any; expiry: number }>();

  private generateKey(params: any): string {
    const str = JSON.stringify(params);
    return crypto.createHash('md5').update(str).digest('hex');
  }

  get<T>(params: any): T | null {
    const key = this.generateKey(params);
    const cached = this.cache.get(key);

    if (!cached) {
      return null;
    }

    if (Date.now() > cached.expiry) {
      this.cache.delete(key);
      return null;
    }

    return cached.data as T;
  }

  set(params: any, data: any, ttlSeconds: number = 300): void {
    const key = this.generateKey(params);
    const expiry = Date.now() + ttlSeconds * 1000;

    this.cache.set(key, { data, expiry });
  }

  clear(): void {
    this.cache.clear();
  }

  cleanExpired(): void {
    const now = Date.now();
    for (const [key, value] of this.cache.entries()) {
      if (now > value.expiry) {
        this.cache.delete(key);
      }
    }
  }
}
