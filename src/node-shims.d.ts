// Minimal Node.js ambient declarations for worker-side modules so `tsc -p .` succeeds
// without installing @types/node or committing node_modules.

declare namespace NodeJS {
  interface ProcessEnv {
    [key: string]: string | undefined
  }
  interface Process {
    readonly platform: string
    readonly execPath: string
    readonly env: ProcessEnv
    cwd(): string
  }
}

declare const process: NodeJS.Process

declare module 'node:child_process' {
  export interface SpawnOptions {
    cwd?: string
    env?: NodeJS.ProcessEnv
    shell?: boolean | string
    windowsHide?: boolean
    stdio?: 'pipe' | 'ignore' | Array<'pipe' | 'ignore'>
  }
  export interface ChildProcess {
    readonly stdin: {
      write(chunk: string, encoding?: string): boolean
      end(chunk?: string): void
    } | null
    readonly stdout: {
      setEncoding(encoding: string): void
      on(event: 'data', listener: (chunk: string) => void): void
    } | null
    readonly stderr: {
      setEncoding(encoding: string): void
      on(event: 'data', listener: (chunk: string) => void): void
    } | null
    readonly pid?: number
    kill(signal?: string | number): boolean
    on(event: 'error', listener: (err: Error) => void): this
    on(event: 'close', listener: (code: number | null, signal: string | null) => void): this
  }
  export function spawn(
    command: string,
    args?: readonly string[],
    options?: SpawnOptions
  ): ChildProcess
}

declare module 'node:fs/promises' {
  export function access(path: string): Promise<void>
  export function readFile(path: string, encoding: 'utf8'): Promise<string>
  export function unlink(path: string): Promise<void>
}

declare module 'node:os' {
  export function tmpdir(): string
  export function homedir(): string
}

declare module 'node:path' {
  export function join(...paths: string[]): string
  export function dirname(p: string): string
  export function basename(p: string): string
}

declare module 'node:crypto' {
  export function randomUUID(): string
  export function createHash(algorithm: string): {
    update(data: string): { digest(encoding: 'hex'): string }
  }
}

declare module 'node:net' {
  export interface Socket {
    destroy(error?: Error): this
    on(event: string, listener: (...args: unknown[]) => void): this
  }
}

declare module 'node:tls' {
  import type { Socket } from 'node:net'
  export interface ConnectionOptions {
    socket?: Socket
    servername?: string
    rejectUnauthorized?: boolean
  }
  export function connect(options: ConnectionOptions): Socket
}

declare module 'node:http' {
  import type { Socket } from 'node:net'
  export interface IncomingMessage {
    readonly statusCode?: number
    readonly statusMessage?: string
    readonly headers: Record<string, string | string[] | undefined>
    setEncoding(encoding: string): void
    on(event: 'data', listener: (chunk: string) => void): this
    on(event: 'end', listener: () => void): this
    on(event: 'error', listener: (err: Error) => void): this
    resume(): this
  }
  export interface ClientRequest {
    write(chunk: string, encoding?: string): boolean
    end(chunk?: string): void
    destroy(error?: Error): this
    on(event: 'connect', listener: (res: IncomingMessage, socket: Socket) => void): this
    on(event: 'error', listener: (err: Error) => void): this
  }
  export interface RequestOptions {
    protocol?: string
    hostname?: string
    host?: string
    port?: number | string
    path?: string
    method?: string
    headers?: Record<string, string>
    createConnection?: () => Socket
  }
  export function request(
    options: RequestOptions,
    callback?: (res: IncomingMessage) => void
  ): ClientRequest
}

declare module 'node:https' {
  import type { ClientRequest, IncomingMessage, RequestOptions } from 'node:http'
  export function request(
    options: RequestOptions,
    callback?: (res: IncomingMessage) => void
  ): ClientRequest
}
