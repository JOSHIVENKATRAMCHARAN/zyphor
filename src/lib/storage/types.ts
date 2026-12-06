export type StorageObject = {
  pathname: string;
  url: string;
  downloadUrl: string;
  contentType: string;
  size?: number;
  etag?: string;
  uploadedAt: Date;
};

export type StoredObject = {
  body: ReadableStream<Uint8Array>;
  contentType: string;
  contentLength?: number;
  etag?: string;
};

export interface StorageProvider {
  head(pathname: string): Promise<StorageObject>;
  get(pathname: string): Promise<StoredObject | null>;
  delete(pathname: string): Promise<void>;
  list(prefix: string, cursor?: string): Promise<{
    objects: StorageObject[];
    cursor?: string;
    hasMore: boolean;
  }>;
}

export class StorageError extends Error {
  constructor(message: string, public readonly status = 503, options?: ErrorOptions) {
    super(message, options);
    this.name = "StorageError";
  }
}
