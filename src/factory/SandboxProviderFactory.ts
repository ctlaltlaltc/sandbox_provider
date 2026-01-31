import { ISandbox } from '../interfaces';
import {
  OpenSandboxAdapter,
  MinimalProviderAdapter,
} from '../adapters';

/**
 * Configuration for creating a sandbox provider.
 */
export interface ProviderConfig {
  /** Provider type */
  provider: 'opensandbox' | 'minimal' | string;

  /** Connection configuration (provider-specific) */
  connection?: {
    baseUrl?: string;
    apiKey?: string;
    [key: string]: unknown;
  };

  /** Provider-specific options */
  options?: Record<string, unknown>;
}

/**
 * Factory for creating sandbox provider instances.
 *
 * Following the Factory Pattern, this centralizes provider
 * creation and configuration.
 *
 * Example:
 * ```typescript
 * const sandbox = await SandboxProviderFactory.create({
 *   provider: 'opensandbox',
 *   connection: { apiKey: 'xxx' }
 * });
 *
 * await sandbox.create({ image: { repository: 'node', tag: '18' } });
 * ```
 */
export class SandboxProviderFactory {
  /**
   * Create a sandbox provider instance.
   *
   * @param config Provider configuration
   * @returns Configured sandbox instance
   * @throws Error if provider type is unknown
   */
  static create(config: ProviderConfig): ISandbox {
    switch (config.provider) {
      case 'opensandbox':
        return new OpenSandboxAdapter({
          baseUrl: config.connection?.baseUrl,
          apiKey: config.connection?.apiKey,
        });

      case 'minimal':
        return new MinimalProviderAdapter();

      default: {
        // Check custom providers
        const customFactory = this.customProviders.get(config.provider);
        if (customFactory) {
          return customFactory(config);
        }
        throw new Error(`Unknown provider: ${config.provider}`);
      }
    }
  }

  /**
   * Register a custom provider adapter.
   *
   * @param name Provider name
   * @param factory Function that creates the adapter
   */
  static registerProvider(
    name: string,
    factory: (config: ProviderConfig) => ISandbox
  ): void {
    this.customProviders.set(name, factory);
  }

  private static customProviders = new Map<
    string,
    (config: ProviderConfig) => ISandbox
  >();

  /**
   * Get list of available providers.
   */
  static getAvailableProviders(): string[] {
    return ['opensandbox', 'minimal', ...this.customProviders.keys()];
  }
}

/**
 * Convenience function for creating sandboxes.
 *
 * Shorthand for SandboxProviderFactory.create()
 */
export function createSandbox(config: ProviderConfig): ISandbox {
  return SandboxProviderFactory.create(config);
}
