import type { StorageCapabilities } from '@gahariel/schemas';

export interface MediaPutRequest {
  objectKey: string;
  mimeType: string;
  body: ArrayBuffer;
}

/**
 * Storage adapter boundary so future card-free object storage or authorized
 * Cloudflare R2 can be plugged in during Phase 2+ without changing domain/API contracts.
 */
export interface MediaStorageAdapter {
  readonly mode: StorageCapabilities['mode'];
  capabilities(): StorageCapabilities;
  putObject(input: MediaPutRequest): Promise<void>;
  getObject(objectKey: string): Promise<Response | null>;
  deleteObject(objectKey: string): Promise<void>;
}

export class StorageDeferredError extends Error {
  readonly code = 'MEDIA_STORAGE_DEFERRED';

  constructor(
    message = 'Cloud object storage is deferred under the Phase 1 ₹0 card-free constraint.',
  ) {
    super(message);
    this.name = 'StorageDeferredError';
  }
}

export class DeferredStorageAdapter implements MediaStorageAdapter {
  readonly mode = 'deferred' as const;

  capabilities(): StorageCapabilities {
    return {
      mode: 'deferred',
      cloud_persistence_enabled: false,
      note: 'Cloud object storage (R2) is deferred. Local drafts remain on-device only.',
    };
  }

  putObject(_input: MediaPutRequest): Promise<void> {
    return Promise.reject(new StorageDeferredError());
  }

  getObject(_objectKey: string): Promise<Response | null> {
    return Promise.reject(new StorageDeferredError());
  }

  deleteObject(_objectKey: string): Promise<void> {
    return Promise.reject(new StorageDeferredError());
  }
}

export function resolveStorageAdapter(storageMode?: string): MediaStorageAdapter {
  if (storageMode === 'deferred' || !storageMode) {
    return new DeferredStorageAdapter();
  }
  // Future phases will wire verified card-free or authorized R2 adapters here.
  return new DeferredStorageAdapter();
}
