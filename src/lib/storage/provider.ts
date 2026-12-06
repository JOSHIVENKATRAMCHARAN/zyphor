import { vercelBlobStorage } from "./vercel-blob";
import type { StorageProvider } from "./types";

export function createStorageProvider(): StorageProvider {
  // Keep provider selection in one place so business logic does not depend on
  // a specific object-storage SDK.
  return vercelBlobStorage;
}
