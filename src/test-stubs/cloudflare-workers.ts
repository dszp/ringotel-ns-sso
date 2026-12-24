/** Stand-in for `cloudflare:workers`, which exists only inside workerd. Tests run under Node. */
export class WorkerEntrypoint<E = unknown> {
  constructor(protected ctx: unknown, protected env: E) {}
}
