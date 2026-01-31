import { SandboxException } from './SandboxException';

/**
 * Thrown when command execution fails.
 */
export class CommandExecutionError extends SandboxException {
  constructor(
    message: string,
    public readonly command: string,
    public readonly exitCode: number,
    public readonly stdout: string,
    public readonly stderr: string
  ) {
    super(
      `Command failed with exit code ${exitCode}: ${message}`,
      'COMMAND_FAILED'
    );
    this.name = 'CommandExecutionError';
    Object.setPrototypeOf(this, CommandExecutionError.prototype);
  }

  /**
   * Returns the combined output (stdout + stderr).
   */
  getCombinedOutput(): string {
    let output = this.stdout || '';
    if (this.stderr) {
      output += output ? '\n' + this.stderr : this.stderr;
    }
    return output;
  }
}
