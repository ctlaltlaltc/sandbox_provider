import { ConnectionConfig, Sandbox } from '@alibaba-group/opensandbox';
import {
  type ContentReplaceEntry,
  createFullCapabilities,
  type DirectoryEntry,
  type ExecuteOptions,
  type ExecuteResult,
  type FileDeleteResult,
  type FileInfo,
  type FileReadResult,
  type FileWriteEntry,
  type FileWriteResult,
  type ImageSpec,
  type MoveEntry,
  type PermissionEntry,
  type ProviderCapabilities,
  type ReadFileOptions,
  type ResourceLimits,
  type SandboxConfig,
  type SandboxId,
  type SandboxInfo,
  type SandboxMetrics,
  type SearchResult,
  type StreamHandlers,
} from '../types';
import { readableStreamToAsyncIterable } from '../utils/streams';
import { BaseSandboxAdapter } from './BaseSandboxAdapter';

/**
 * OpenSandbox provider adapter.
 *
 * This is the "Gold Standard" implementation with full native
 * support for all features. Uses the OpenSandbox TypeScript SDK
 * for all operations.
 */
export class OpenSandboxAdapter extends BaseSandboxAdapter {
  readonly provider = 'opensandbox';
  readonly capabilities: ProviderCapabilities = createFullCapabilities();

  private sandbox?: Sandbox;
  private connection: ConnectionConfig;
  private _id: SandboxId = '';

  constructor(
    private connectionConfig: {
      baseUrl?: string;
      apiKey?: string;
    } = {}
  ) {
    super();
    this.connection = this.createConnectionConfig();
  }

  /**
   * Create ConnectionConfig from adapter's connection options.
   */
  private createConnectionConfig(): ConnectionConfig {
    const { baseUrl, apiKey } = this.connectionConfig;

    if (!baseUrl) {
      // Default to localhost:8080 as per SDK default
      return new ConnectionConfig({ apiKey });
    }

    try {
      // Parse URL to extract protocol and domain
      const url = new URL(baseUrl);
      const protocol = url.protocol.replace(':', '') as 'http' | 'https';
      const domain = url.host;

      return new ConnectionConfig({
        protocol,
        domain,
        apiKey,
      });
    } catch {
      // If baseUrl is not a valid URL, assume it's a domain string
      return new ConnectionConfig({
        domain: baseUrl,
        apiKey,
      });
    }
  }

  /**
   * Convert ImageSpec to SDK image format (string or { uri, auth }).
   */
  private convertImageSpec(
    image: ImageSpec
  ): string | { uri: string; auth?: { username: string; password: string } } {
    // Build image reference: repository[:tag][@digest]
    let ref = image.repository;
    if (image.tag) {
      ref += `:${image.tag}`;
    }
    if (image.digest) {
      ref += `@${image.digest}`;
    }
    return ref;
  }

  /**
   * Convert ResourceLimits to SDK resource format (Record<string, string>).
   */
  private convertResourceLimits(
    resourceLimits?: ResourceLimits
  ): Record<string, string> | undefined {
    if (!resourceLimits) {
      return undefined;
    }

    const result: Record<string, string> = {};
    if (resourceLimits.cpuCount !== undefined) {
      result.cpu = resourceLimits.cpuCount.toString();
    }
    if (resourceLimits.memoryMiB !== undefined) {
      result.memory = `${resourceLimits.memoryMiB}Mi`;
    }
    if (resourceLimits.diskGiB !== undefined) {
      result.disk = `${resourceLimits.diskGiB}Gi`;
    }
    return result;
  }

  /**
   * Parse SDK image string into ImageSpec.
   */
  private parseImageSpec(image: string): ImageSpec {
    // Parse string like "repository:tag" or "repository@digest"
    const atIndex = image.indexOf('@');
    const colonIndex = image.indexOf(':');

    if (atIndex > -1) {
      // Has digest
      const repository = image.slice(0, atIndex);
      const digest = image.slice(atIndex + 1);
      return { repository, digest };
    } else if (colonIndex > -1) {
      // Has tag
      const repository = image.slice(0, colonIndex);
      const tag = image.slice(colonIndex + 1);
      return { repository, tag };
    } else {
      // Only repository
      return { repository: image };
    }
  }

  /**
   * Parse SDK resource limits (Record<string, string>) to ResourceLimits.
   */
  private parseResourceLimits(resource?: Record<string, string>): ResourceLimits | undefined {
    if (!resource) return undefined;

    const result: ResourceLimits = {};

    const cpu = resource.cpu;
    if (cpu) {
      const cpuCount = parseInt(cpu, 10);
      if (!Number.isNaN(cpuCount)) result.cpuCount = cpuCount;
    }

    const memory = resource.memory;
    if (memory) {
      // Parse memory string like "512Mi" or "2Gi"
      const match = memory.match(/^(\d+)(Mi|Gi)$/);
      if (match) {
        const value = parseInt(match[1], 10);
        if (match[2] === 'Mi') {
          result.memoryMiB = value;
        } else {
          // Convert GiB to MiB
          result.memoryMiB = value * 1024;
        }
      }
    }

    const disk = resource.disk;
    if (disk) {
      const match = disk.match(/^(\d+)(Gi)$/);
      if (match) {
        const value = parseInt(match[1], 10);
        result.diskGiB = value;
      }
    }

    return result;
  }

  get id(): SandboxId {
    return this._id;
  }

  // ==================== Lifecycle Methods ====================

  async create(config: SandboxConfig): Promise<void> {
    // Convert ImageSpec to SDK image format
    const image = this.convertImageSpec(config.image);

    // Convert resourceLimits to SDK resource format
    const resource = this.convertResourceLimits(config.resourceLimits);

    // Note: networkPolicy conversion not implemented
    // const networkPolicy = config.networkPolicy
    //   ? this.convertNetworkPolicy(config.networkPolicy)
    //   : undefined;

    this.sandbox = await Sandbox.create({
      connectionConfig: this.connection,
      image,
      entrypoint: config.entrypoint,
      timeoutSeconds: config.timeout,
      resource,
      env: config.env,
      metadata: config.metadata,
      // networkPolicy,
    });

    this._id = this.sandbox.id;
    this._status = { state: 'Running' };

    // Initialize polyfill service if needed (though unlikely for OpenSandbox)
    this.initializePolyfillService(this);
  }

  /**
   * Connect to an existing OpenSandbox instance.
   */
  async connect(sandboxId: string): Promise<void> {
    this.sandbox = await Sandbox.connect({
      sandboxId,
      connectionConfig: this.connection,
    });
    this._id = this.sandbox.id;
    this._status = { state: 'Running' };
    this.initializePolyfillService(this);
  }

  async start(): Promise<void> {
    // OpenSandbox sandboxes start automatically on creation
    // This could be used to resume from paused state
    if (this._status.state === 'Paused') {
      await this.resume();
    }
  }

  async stop(): Promise<void> {
    await this.sandbox?.kill();
    this._status = { state: 'Deleted' };
  }

  async pause(): Promise<void> {
    if (!this.sandbox) {
      throw new Error('Sandbox not initialized');
    }
    await this.sandbox.pause();
    this._status = { state: 'Paused' };
  }

  async resume(): Promise<void> {
    if (!this.sandbox) {
      throw new Error('Sandbox not initialized');
    }
    // resume() returns a fresh Sandbox instance
    this.sandbox = await this.sandbox.resume();
    this._id = this.sandbox.id;
    this._status = { state: 'Running' };
  }

  async delete(): Promise<void> {
    if (!this.sandbox) {
      throw new Error('Sandbox not initialized');
    }
    await this.sandbox.kill();
    this._status = { state: 'Deleted' };
  }

  async getInfo(): Promise<SandboxInfo> {
    if (!this.sandbox) {
      throw new Error('Sandbox not initialized');
    }
    const info = await this.sandbox.getInfo();
    return {
      id: info.id,
      image: this.parseImageSpec(info.image),
      entrypoint: info.entrypoint,
      metadata: info.metadata,
      status: info.status,
      createdAt: info.createdAt,
      expiresAt: info.expiresAt,
      resourceLimits: this.parseResourceLimits(info.resourceLimits),
    };
  }

  async close(): Promise<void> {
    await this.sandbox?.close();
  }

  async renewExpiration(additionalSeconds: number): Promise<void> {
    if (!this.sandbox) {
      throw new Error('Sandbox not initialized');
    }
    await this.sandbox.renew(additionalSeconds);
  }

  protected override async nativeRenewExpiration(additionalSeconds: number): Promise<void> {
    await this.renewExpiration(additionalSeconds);
  }

  // ==================== Command Execution ====================

  protected override async nativeExecute(
    command: string,
    options?: ExecuteOptions
  ): Promise<ExecuteResult> {
    if (!this.sandbox) {
      throw new Error('Sandbox not initialized');
    }

    const execution = await this.sandbox.commands.run(command, {
      workingDirectory: options?.workingDirectory,
      background: options?.background,
    });

    // Combine stdout/stderr from logs arrays
    const stdout = execution.logs.stdout.map((msg) => msg.text).join('');
    const stderr = execution.logs.stderr.map((msg) => msg.text).join('');

    // Get exit code from first result, default to 0
    const exitCode = execution.result[0]?.exitCode ?? 0;
    const truncated = false; // TODO: determine if truncated from SDK

    return {
      stdout,
      stderr,
      exitCode,
      truncated,
    };
  }

  protected override async nativeExecuteStream(
    command: string,
    handlers: StreamHandlers,
    options?: ExecuteOptions
  ): Promise<void> {
    if (!this.sandbox) {
      throw new Error('Sandbox not initialized');
    }

    await this.sandbox.commands.run(
      command,
      {
        workingDirectory: options?.workingDirectory,
        background: options?.background,
      },
      {
        onStdout: handlers.onStdout,
        onStderr: handlers.onStderr,
        onExecutionComplete: handlers.onComplete,
        onError: handlers.onError,
      }
    );
  }

  protected override async nativeExecuteBackground(
    command: string,
    options?: ExecuteOptions
  ): Promise<{ sessionId: string; kill(): Promise<void> }> {
    if (!this.sandbox) {
      throw new Error('Sandbox not initialized');
    }

    const execution = await this.sandbox.commands.run(command, {
      workingDirectory: options?.workingDirectory,
      background: true,
    });

    if (!execution.id) {
      throw new Error('Execution ID not returned by SDK');
    }

    const sandbox = this.sandbox;
    if (!sandbox) {
      throw new Error('Sandbox not initialized');
    }

    return {
      sessionId: execution.id,
      kill: async () => {
        await sandbox.commands.interrupt(execution.id);
      },
    };
  }

  protected override async nativeInterrupt(sessionId: string): Promise<void> {
    if (!this.sandbox) {
      throw new Error('Sandbox not initialized');
    }

    await this.sandbox.commands.interrupt(sessionId);
  }

  // ==================== File System Operations ====================

  protected override async nativeReadFiles(
    paths: string[],
    options?: ReadFileOptions
  ): Promise<FileReadResult[]> {
    if (!this.sandbox) {
      throw new Error('Sandbox not initialized');
    }

    const results: FileReadResult[] = [];

    for (const path of paths) {
      try {
        let content: Uint8Array;

        if (options?.range) {
          // Read specific range
          const data = await this.sandbox.files.readBytes(path, {
            range: options.range,
          });
          content = data;
        } else {
          // Read entire file
          content = await this.sandbox.files.readBytes(path);
        }

        results.push({ path, content, error: null });
      } catch (error) {
        results.push({
          path,
          content: new Uint8Array(),
          error: error instanceof Error ? error : new Error(String(error)),
        });
      }
    }

    return results;
  }

  protected override async nativeWriteFiles(entries: FileWriteEntry[]): Promise<FileWriteResult[]> {
    if (!this.sandbox) {
      throw new Error('Sandbox not initialized');
    }

    const results: FileWriteResult[] = [];

    for (const entry of entries) {
      try {
        let data: Uint8Array | Blob | ReadableStream<Uint8Array>;
        let size: number;

        if (typeof entry.data === 'string') {
          data = new TextEncoder().encode(entry.data);
          size = data.length;
        } else if (entry.data instanceof Uint8Array) {
          data = entry.data;
          size = data.length;
        } else if (entry.data instanceof ArrayBuffer) {
          data = new Uint8Array(entry.data);
          size = data.length;
        } else if (entry.data instanceof Blob) {
          data = entry.data;
          size = data.size;
        } else {
          data = entry.data;
          size = 0; // Unknown for streams
        }

        await this.sandbox.files.writeFiles([
          {
            path: entry.path,
            data,
            mode: entry.mode,
            owner: entry.owner,
            group: entry.group,
          },
        ]);

        results.push({
          path: entry.path,
          bytesWritten: size,
          error: null,
        });
      } catch (error) {
        results.push({
          path: entry.path,
          bytesWritten: 0,
          error: error instanceof Error ? error : new Error(String(error)),
        });
      }
    }

    return results;
  }

  protected async nativeDeleteFiles(paths: string[]): Promise<FileDeleteResult[]> {
    if (!this.sandbox) {
      throw new Error('Sandbox not initialized');
    }

    const results: FileDeleteResult[] = [];

    for (const path of paths) {
      try {
        await this.sandbox.files.deleteFile(path);
        results.push({ path, success: true, error: null });
      } catch (error) {
        results.push({
          path,
          success: false,
          error: error instanceof Error ? error : new Error(String(error)),
        });
      }
    }

    return results;
  }

  protected async nativeListDirectory(path: string): Promise<DirectoryEntry[]> {
    if (!this.sandbox) {
      throw new Error('Sandbox not initialized');
    }

    return this.sandbox.files.listDirectory(path);
  }

  protected async nativeGetFileInfo(paths: string[]): Promise<Map<string, FileInfo>> {
    if (!this.sandbox) {
      throw new Error('Sandbox not initialized');
    }

    const infoMap = new Map<string, FileInfo>();
    const infos = await this.sandbox.files.getFileInfo(paths);

    for (const [path, info] of Object.entries(infos)) {
      infoMap.set(path, info);
    }

    return infoMap;
  }

  protected async nativeMoveFiles(entries: MoveEntry[]): Promise<void> {
    if (!this.sandbox) {
      throw new Error('Sandbox not initialized');
    }

    for (const entry of entries) {
      await this.sandbox.files.moveFile(entry.source, entry.destination);
    }
  }

  protected async nativeReplaceContent(entries: ContentReplaceEntry[]): Promise<void> {
    if (!this.sandbox) {
      throw new Error('Sandbox not initialized');
    }

    for (const entry of entries) {
      await this.sandbox.files.replaceContent(entry.path, entry.oldContent, entry.newContent);
    }
  }

  protected async nativeCreateDirectories(
    paths: string[],
    options?: { mode?: number; owner?: string; group?: string }
  ): Promise<void> {
    if (!this.sandbox) {
      throw new Error('Sandbox not initialized');
    }

    for (const path of paths) {
      await this.sandbox.files.createDirectory(path, {
        mode: options?.mode,
        owner: options?.owner,
        group: options?.group,
      });
    }
  }

  protected async nativeDeleteDirectories(
    paths: string[],
    options?: { recursive?: boolean; force?: boolean }
  ): Promise<void> {
    if (!this.sandbox) {
      throw new Error('Sandbox not initialized');
    }

    for (const path of paths) {
      await this.sandbox.files.deleteDirectory(path, {
        recursive: options?.recursive,
        force: options?.force,
      });
    }
  }

  protected nativeReadFileStream(path: string): AsyncIterable<Uint8Array> {
    if (!this.sandbox) {
      throw new Error('Sandbox not initialized');
    }

    const stream = this.sandbox.files.readStream(path);
    return readableStreamToAsyncIterable(stream);
  }

  protected async nativeWriteFileStream(
    path: string,
    stream: ReadableStream<Uint8Array>
  ): Promise<void> {
    if (!this.sandbox) {
      throw new Error('Sandbox not initialized');
    }

    await this.sandbox.files.writeFile(path, stream);
  }

  protected async nativeSetPermissions(entries: PermissionEntry[]): Promise<void> {
    if (!this.sandbox) {
      throw new Error('Sandbox not initialized');
    }

    for (const entry of entries) {
      await this.sandbox.files.setPermissions(entry.path, {
        mode: entry.mode,
        owner: entry.owner,
        group: entry.group,
      });
    }
  }

  protected async nativeSearch(pattern: string, path?: string): Promise<SearchResult[]> {
    if (!this.sandbox) {
      throw new Error('Sandbox not initialized');
    }

    return this.sandbox.files.search(pattern, path);
  }

  // ==================== Health Check ====================

  protected async nativePing(): Promise<boolean> {
    if (!this.sandbox) {
      return false;
    }

    try {
      return await this.sandbox.health.ping();
    } catch {
      return false;
    }
  }

  protected async nativeGetMetrics(): Promise<SandboxMetrics> {
    if (!this.sandbox) {
      throw new Error('Sandbox not initialized');
    }

    return this.sandbox.metrics.getMetrics();
  }
}
