import { Injectable } from '@nestjs/common';
import * as fs from 'fs';
import * as zlib from 'zlib';
import { EventEmitter } from 'events';

@Injectable()
export class LogTailService extends EventEmitter {
  private watchers: Map<string, fs.FSWatcher> = new Map();

  watchLogFile(
    filePath: string,
    callback: (entry: any) => void,
  ): void {
    if (this.watchers.has(filePath)) {
      return;
    }

    let lastPosition = 0;

    const watcher = fs.watch(filePath, async (eventType) => {
      if (eventType === 'change') {
        try {
          const stats = await fs.promises.stat(filePath);
          const currentSize = stats.size;

          if (currentSize > lastPosition) {
            const stream = fs.createReadStream(filePath, {
              start: lastPosition,
              end: currentSize,
            });

            const gunzip = zlib.createGunzip();
            stream.pipe(gunzip);

            let buffer = '';
            gunzip.on('data', (chunk) => {
              buffer += chunk.toString();
              const lines = buffer.split('\n');
              buffer = lines.pop() || '';

              lines.forEach((line) => {
                if (line.trim()) {
                  try {
                    const entry = JSON.parse(line);
                    callback(entry);
                  } catch (e) {
                    // Skip invalid JSON
                  }
                }
              });
            });

            lastPosition = currentSize;
          }
        } catch (error) {
          console.error('Error reading log file:', error);
        }
      }
    });

    this.watchers.set(filePath, watcher);
  }

  unwatchLogFile(filePath: string): void {
    const watcher = this.watchers.get(filePath);
    if (watcher) {
      watcher.close();
      this.watchers.delete(filePath);
    }
  }

  unwatchAll(): void {
    this.watchers.forEach((watcher) => watcher.close());
    this.watchers.clear();
  }
}
