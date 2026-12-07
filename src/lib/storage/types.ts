export class StorageError extends Error {
  constructor(message: string, public readonly status = 503, options?: ErrorOptions) {
    super(message, options);
    this.name = "StorageError";
  }
}
