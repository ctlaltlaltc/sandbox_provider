import type { ProviderCapabilities } from '../types';
import { ISandboxLifecycle } from './ISandboxLifecycle';
import { ICommandExecution } from './ICommandExecution';
import { IFileSystem } from './IFileSystem';
import { IHealthCheck } from './IHealthCheck';

/**
 * Unified sandbox interface.
 * Composes all sandbox capabilities into a single interface.
 *
 * This is the primary interface that consumers interact with.
 * All concrete adapters must implement this interface.
 *
 * Following Interface Segregation Principle, this interface
 * is composed of smaller, focused interfaces.
 */
export interface ISandbox
  extends ISandboxLifecycle,
    ICommandExecution,
    IFileSystem,
    IHealthCheck {
  /** Provider name (e.g., 'opensandbox') */
  readonly provider: string;

  /** Provider capability flags */
  readonly capabilities: ProviderCapabilities;

  /**
   * Close the connection and release resources.
   * Should be called when done with the sandbox.
   */
  close(): Promise<void>;
}
