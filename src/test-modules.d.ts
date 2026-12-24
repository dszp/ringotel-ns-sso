/** The little of Node and Vite that the tests use, declared here so the project needs no Node types. */
declare module 'node:sqlite' {
  export class DatabaseSync {
    constructor(path: string);
    exec(sql: string): void;
    prepare(sql: string): {
      run(...params: unknown[]): unknown;
      all(...params: unknown[]): Record<string, unknown>[];
    };
  }
}
declare module '*.sql?raw' {
  const sql: string;
  export default sql;
}
