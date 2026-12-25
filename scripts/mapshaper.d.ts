declare module 'mapshaper' {
  /** Runs mapshaper commands on in-memory files. Resolves to the output files by name. */
  export function applyCommands(commands: string, input: Record<string, string | object>): Promise<Record<string, Buffer>>;
}
