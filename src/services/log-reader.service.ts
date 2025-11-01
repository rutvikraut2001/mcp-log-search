import { Injectable } from "@nestjs/common";
import * as fs from "fs";
import * as zlib from "zlib";
import { ServiceType } from "../types/log.types";
import { join } from "path";

@Injectable()
export class LogReaderService {
  private readonly logDirectory = process.env.LOG_DIRECTORY || "/var/logs";

  async getLogFilesInRange(
    startDate: Date,
    endDate: Date,
    service: ServiceType
  ): Promise<string[]> {
    try {
      const files: string[] = [];
      const currentDate = new Date(startDate);

      // Validate log directory exists
      if (!fs.existsSync(this.logDirectory)) {
        throw new Error(`Log directory does not exist: ${this.logDirectory}`);
      }

      const serviceDir = join(this.logDirectory, service);
      if (!fs.existsSync(serviceDir)) {
        console.warn(`Service directory does not exist: ${serviceDir}`);
        return files;
      }

      while (currentDate <= endDate) {
        const dateStr = currentDate.toISOString().split("T")[0];
        const filePath = join(serviceDir, `${dateStr}.gz`);

        if (fs.existsSync(filePath)) {
          files.push(filePath);
        }

        currentDate.setDate(currentDate.getDate() + 1);
      }

      return files;
    } catch (error) {
      throw new Error(`Failed to get log files: ${error.message}`);
    }
  }

  async *streamGzippedLog(
    filePath: string
  ): AsyncGenerator<string, void, void> {
    try {
      if (!fs.existsSync(filePath)) {
        throw new Error(`Log file does not exist: ${filePath}`);
      }

      const stream = fs.createReadStream(filePath);
      const gunzip = zlib.createGunzip();

      // Handle stream errors
      stream.on("error", (err) => {
        throw new Error(`Error reading file ${filePath}: ${err.message}`);
      });

      gunzip.on("error", (err) => {
        throw new Error(`Error decompressing file ${filePath}: ${err.message}`);
      });

      stream.pipe(gunzip);

      let buffer = "";
      for await (const chunk of gunzip) {
        buffer += chunk.toString();
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";
        for (const line of lines) {
          if (line.trim()) {
            yield line;
          }
        }
      }
      if (buffer && buffer.trim()) {
        yield buffer;
      }
    } catch (error) {
      throw new Error(`Failed to stream log file: ${error.message}`);
    }
  }
}
