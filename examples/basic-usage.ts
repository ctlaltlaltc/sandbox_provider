/**
 * Basic usage example for sandbox_provider library.
 *
 * Demonstrates creating sandboxes, executing commands,
 * and managing files with both OpenSandbox and minimal providers.
 */

import { createSandbox, MinimalProviderAdapter } from '../src';

async function exampleWithOpenSandbox() {
  console.log('=== OpenSandbox Example ===\n');

  // Create a sandbox with OpenSandbox provider
  const sandbox = createSandbox({
    provider: 'opensandbox',
    connection: {
      apiKey: process.env.OPEN_SANDBOX_API_KEY,
      baseUrl: 'http://127.0.0.1:8080',
      runtime: 'kubernetes',
    },
  });

  console.log(`Provider: ${sandbox.provider}`);
  console.log(`Native filesystem: ${sandbox.capabilities.nativeFileSystem}`);
  console.log(`Streaming support: ${sandbox.capabilities.supportsStreamingOutput}\n`);

  try {
    // ============ LIFECYCLE EXAMPLES ============
    console.log('--- Lifecycle Operations ---\n');

    // Create sandbox with nginx image
    await sandbox.create({
      image: { repository: 'nginx', tag: 'latest' },
      timeout: 3600,
    });
    console.log(`Sandbox created: ${sandbox.id}`);

    // Wait for sandbox to be ready
    await sandbox.waitUntilReady(60000);
    console.log('Sandbox is ready\n');

    // Get sandbox info
    const info = await sandbox.getInfo();
    console.log(`Sandbox Info:`);
    console.log(`  ID: ${info.id}`);
    console.log(`  Image: ${info.image.repository}:${info.image.tag}`);
    console.log(`  Status: ${info.status.state}`);
    console.log(`  Created: ${info.createdAt.toISOString()}`);
    console.log(`  Expires: ${info.expiresAt?.toISOString() || 'N/A'}\n`);

    // Renew expiration (extend by 1 hour)
    await sandbox.renewExpiration(3600);
    console.log('Sandbox expiration renewed by 1 hour\n');

    // ============ EXECUTION EXAMPLES ============
    console.log('--- Command Execution ---\n');

    // Basic command execution
    const version = await sandbox.execute('nginx -v');
    console.log(`Nginx version: ${version.stdout || version.stderr}`);

    const files = await sandbox.execute('ls -la /');
    console.log(`Root directory:\n${files.stdout}\n`);

    // Streaming execution with real-time output
    console.log('Streaming execution example:');
    await sandbox.executeStream('for i in 1 2 3; do echo "Line $i"; sleep 0.5; done', {
      onStdout: (msg) => console.log(`  [stdout] ${msg.text}`),
      onStderr: (msg) => console.log(`  [stderr] ${msg.text}`),
      onComplete: (result) => console.log(`  [done] Exit code: ${result.exitCode}\n`),
    });

    // Background execution
    console.log('Background execution example:');
    const bgExecution = await sandbox.executeBackground('sleep 10 && echo "Background task done"');
    console.log(`  Started background session: ${bgExecution.sessionId}`);

    // Check if sandbox is still healthy
    const isHealthy = await sandbox.ping();
    console.log(`  Sandbox healthy: ${isHealthy}`);

    // Kill the background execution
    await bgExecution.kill();
    console.log('  Background execution killed\n');

    // ============ FILESYSTEM EXAMPLES ============
    console.log('--- Filesystem Operations ---\n');

    // Create directories
    await sandbox.createDirectories(['/app/src', '/app/logs', '/app/data']);
    console.log('Created directories: /app/src, /app/logs, /app/data');

    // Write multiple files
    await sandbox.writeFiles([
      {
        path: '/app/src/index.js',
        data: `console.log('Hello from sandbox!');
console.log('Current time:', new Date().toISOString());`,
      },
      {
        path: '/app/package.json',
        data: JSON.stringify(
          {
            name: 'sandbox-app',
            version: '1.0.0',
            main: 'src/index.js',
          },
          null,
          2
        ),
      },
      {
        path: '/app/README.md',
        data: '# Sandbox App\n\nThis is a test application running in a sandbox.',
      },
    ]);
    console.log('Files written: /app/src/index.js, /app/package.json, /app/README.md\n');

    // List directory contents
    const appEntries = await sandbox.listDirectory('/app');
    console.log('Directory listing for /app:');
    for (const entry of appEntries) {
      console.log(`  ${entry.type === 'directory' ? 'D' : 'F'} ${entry.name}`);
    }
    console.log();

    // Read files back
    const readResults = await sandbox.readFiles(['/app/src/index.js', '/app/package.json']);
    console.log('Read files:');
    for (const result of readResults) {
      if (result.error) {
        console.log(`  ${result.path}: Error - ${result.error.message}`);
      } else {
        const content = new TextDecoder().decode(result.content);
        console.log(`  ${result.path} (${content.length} bytes)`);
      }
    }
    console.log();

    // Move/rename files
    await sandbox.moveFiles([{ source: '/app/README.md', destination: '/app/docs/README.md' }]);
    console.log('Moved /app/README.md to /app/docs/README.md');

    // Create the docs directory first, then move
    await sandbox.createDirectories(['/app/docs']);
    await sandbox.moveFiles([
      { source: '/app/package.json', destination: '/app/docs/package.json' },
    ]);
    console.log('Moved /app/package.json to /app/docs/package.json\n');

    // Delete files
    await sandbox.deleteFiles(['/app/docs/package.json']);
    console.log('Deleted /app/docs/package.json\n');

    // ============ HEALTH & METRICS EXAMPLES ============
    console.log('--- Health & Metrics ---\n');

    // Health check
    const healthy = await sandbox.ping();
    console.log(`Health check (ping): ${healthy ? 'HEALTHY' : 'UNHEALTHY'}`);

    // Get resource metrics
    const metrics = await sandbox.getMetrics();
    console.log(`Resource Metrics:`);
    console.log(`  CPU Count: ${metrics.cpuCount}`);
    console.log(`  CPU Usage: ${metrics.cpuUsedPercentage.toFixed(2)}%`);
    console.log(`  Memory: ${metrics.memoryUsedMiB}/${metrics.memoryTotalMiB} MiB`);
    console.log(`  Timestamp: ${new Date(metrics.timestamp).toISOString()}\n`);

    // ============ LIFECYCLE STATE EXAMPLES ============
    console.log('--- Lifecycle State Changes ---\n');

    // Check if pause/resume is supported (not supported on Kubernetes runtime)
    if (sandbox.capabilities.supportsPauseResume) {
      // Pause the sandbox
      console.log('Pausing sandbox...');
      await sandbox.pause();
      console.log('Sandbox paused');

      // Resume the sandbox
      console.log('Resuming sandbox...');
      await sandbox.resume();
      console.log('Sandbox resumed\n');
    } else {
      console.log('Pause/Resume not supported by this provider/runtime\n');
    }

    // Stop (graceful shutdown)
    console.log('Stopping sandbox (graceful)...');
    await sandbox.stop();
    console.log('Sandbox stopped\n');

    if (sandbox.runtime !== 'kubernetes') {
      // Cleanup - delete sandbox
      console.log('Deleting sandbox...');
      await sandbox.delete();
      console.log('Sandbox deleted');
    }
  } finally {
    await sandbox.close();
    console.log('Connection closed');
  }
}

async function exampleWithMinimalProvider() {
  console.log('\n=== Minimal Provider Example ===\n');

  // Create a minimal provider adapter
  // This could be any command-based sandbox (SSH, custom API, etc.)
  const adapter = new MinimalProviderAdapter();

  console.log(`Provider: ${adapter.provider}`);
  console.log(`Native filesystem: ${adapter.capabilities.nativeFileSystem}`);
  console.log(`(Filesystem operations will use command polyfills)\n`);

  // Connect with a custom connection
  // In real usage, this would be an SSH connection or similar
  await adapter.connect({
    id: 'my-minimal-sandbox',

    async execute(command: string) {
      // Simulate command execution
      console.log(`[EXEC] ${command}`);

      // Handle specific commands for polyfill compatibility
      if (command.startsWith('mkdir -p')) {
        return { stdout: '', stderr: '', exitCode: 0 };
      }

      if (command.includes('cat >') && command.includes('POLYFILL_EOF')) {
        return { stdout: '', stderr: '', exitCode: 0 };
      }

      if (command.includes('ls -la')) {
        // Simulate a directory listing with one file: test.txt
        const timestamp = new Date().toISOString().replace(/\.\d+Z$/, '');
        const output = `total 4\n-rw-r--r-- 1 root root 21 ${timestamp} test.txt`;
        return { stdout: output, stderr: '', exitCode: 0 };
      }

      if (command.startsWith('echo "Hello World"')) {
        return { stdout: 'Hello World', stderr: '', exitCode: 0 };
      }

      // Default simulation
      return {
        stdout: `Simulated: ${command}`,
        stderr: '',
        exitCode: 0,
      };
    },

    async getStatus() {
      return { state: 'Running' as const };
    },

    async close() {
      console.log('Connection closed');
    },
  });

  try {
    // All ISandbox methods work the same way!
    // (Even though internally they use command polyfills)

    const result = await adapter.execute('echo "Hello World"');
    console.log(`Output: ${result.stdout}\n`);

    // File operations work via polyfill
    await adapter.writeFiles([{ path: '/tmp/test.txt', data: 'Test content via polyfill' }]);
    console.log('File written via command polyfill\n');

    // Directory listing works via polyfill
    const entries = await adapter.listDirectory('/tmp');
    console.log(`Directory entries: ${entries.length}\n`);
  } finally {
    await adapter.close();
  }
}

async function demonstrateProviderAgnosticCode() {
  console.log('\n=== Provider-Agnostic Code Example ===\n');

  // Function works with ANY sandbox provider
  async function _deployApplication(sandbox: {
    execute: (cmd: string) => Promise<{ stdout: string; stderr: string }>;
    writeFiles: (entries: { path: string; data: string }[]) => Promise<unknown>;
  }) {
    console.log('Deploying application...');

    // Write package.json
    await sandbox.writeFiles([
      {
        path: '/app/package.json',
        data: JSON.stringify({
          name: 'my-app',
          version: '1.0.0',
          scripts: { start: 'node index.js' },
        }),
      },
    ]);

    // Install dependencies and start
    await sandbox.execute('cd /app && npm install');
    const result = await sandbox.execute('cd /app && npm start');

    return result;
  }

  // Works with OpenSandbox
  const openSandbox = createSandbox({ provider: 'opensandbox' });
  console.log(`Can deploy to OpenSandbox: yes (provider: ${openSandbox.provider})`);

  // Works with MinimalProvider
  const minimalAdapter = new MinimalProviderAdapter();
  console.log(`Can deploy to MinimalProvider: yes (provider: ${minimalAdapter.provider})`);

  // Both implement the same interface
  console.log('\nBoth providers implement ISandbox interface!');
}

// Run examples
if (import.meta.main) {
  try {
    // Note: OpenSandbox example requires a running server
    // Uncomment when server is available:
    await exampleWithOpenSandbox();

    await exampleWithMinimalProvider();
    await demonstrateProviderAgnosticCode();
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

export { exampleWithOpenSandbox, exampleWithMinimalProvider, demonstrateProviderAgnosticCode };
