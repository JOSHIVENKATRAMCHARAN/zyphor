const errorResponse = {
  description: "The request could not be completed.",
  content: {
    "application/json": {
      schema: {
        type: "object",
        properties: { error: { type: "string" } },
        required: ["error"],
      },
    },
  },
};

const transferId = {
  name: "id",
  in: "path",
  required: true,
  description: "Transfer ID returned by the create endpoint.",
  schema: { type: "string", minLength: 3, maxLength: 64 },
};

const fileId = {
  name: "fileId",
  in: "path",
  required: true,
  description: "File ID returned by the create endpoint.",
  schema: { type: "string", format: "uuid" },
};

const transferFile = {
  type: "object",
  required: ["name", "size", "mimeType", "salt", "iv"],
  properties: {
    name: { type: "string", description: "Original filename." },
    size: { type: "integer", minimum: 17, description: "Encrypted file size in bytes, including the AES-GCM authentication tag." },
    mimeType: { type: "string", description: "MIME type of the encrypted payload." },
    salt: { type: "string", format: "byte", description: "Base64 encoded 16-byte salt." },
    iv: { type: "string", format: "byte", description: "Base64 encoded 12-byte AES-GCM IV." },
  },
};

const transferSummary = {
  type: "object",
  properties: {
    id: { type: "string" },
    created_at: { type: "string", format: "date-time" },
    expires_at: { type: "string", format: "date-time" },
    lifecycle_status: { type: "string", enum: ["PENDING", "ACTIVE"] },
    max_downloads: { type: "integer" },
    current_downloads: { type: "integer" },
    allow_save: { type: "integer", enum: [0, 1] },
    auth_required: { type: "integer", enum: [0, 1] },
    burn_after_download: { type: "boolean" },
    files: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          original_name: { type: "string" },
          size: { type: "integer" },
          storage_status: { type: "string", enum: ["PENDING", "AVAILABLE"] },
        },
      },
    },
  },
};

export const openApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "Zyphor Transfers API",
    version: "1.0.0",
    description: "Create and manage end-to-end encrypted file transfers. Encrypt files in your application before upload; Zyphor stores the ciphertext and never receives the share password.",
  },
  servers: [{ url: "/", description: "Current Zyphor host" }],
  security: [{ bearerApiKey: [] }],
  tags: [{ name: "Transfers", description: "Encrypted transfer lifecycle and file upload operations." }],
  components: {
    securitySchemes: {
      bearerApiKey: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "Zyphor API key",
        description: "Create a key in Dashboard → API Access. Required key scopes are listed on each operation. Keys are for trusted server-side apps; Swagger UI does not persist authorization.",
      },
    },
    schemas: {
      Error: errorResponse.content["application/json"].schema,
      TransferFile: transferFile,
      TransferSummary: transferSummary,
      CreateTransferRequest: {
        type: "object",
        required: ["files"],
        properties: {
          expiresInHours: { type: "integer", minimum: 1, maximum: 168, default: 168 },
          maxDownloads: { type: "integer", minimum: 0, maximum: 1000, default: 0, description: "0 means unlimited unless burnAfterDownload is true." },
          allowSave: { type: "boolean", default: false },
          authRequired: { type: "boolean", default: false },
          burnAfterDownload: { type: "boolean", default: false },
          alias: { type: "string", minLength: 3, maxLength: 64, pattern: "^[A-Za-z0-9-]+$" },
          files: { type: "array", minItems: 1, maxItems: 10, items: { $ref: "#/components/schemas/TransferFile" } },
        },
      },
    },
  },
  paths: {
    "/api/health": {
      get: {
        tags: ["Status"],
        operationId: "getApiHealth",
        summary: "Check live API and storage status",
        description: "Public, unauthenticated health probe. A 200 response means the database and encrypted chunk table are available; a 503 response indicates a dependency issue.",
        security: [],
        responses: {
          "200": { description: "API, database, and encrypted file storage are operational." },
          "503": { description: "The API is responding, but a dependency is unavailable." },
        },
      },
    },
    "/api/v1/transfers": {
      get: {
        tags: ["Transfers"],
        operationId: "listTransfers",
        summary: "List your transfers",
        description: "Requires the transfers:read scope. Results are newest first; use nextOffset when hasMore is true.",
        parameters: [
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 50 } },
          { name: "offset", in: "query", schema: { type: "integer", minimum: 0, maximum: 10000, default: 0 } },
        ],
        responses: {
          "200": {
            description: "Transfer list page.",
            content: { "application/json": { schema: { type: "object", properties: { transfers: { type: "array", items: { $ref: "#/components/schemas/TransferSummary" } }, hasMore: { type: "boolean" }, nextOffset: { type: "integer", nullable: true } } } } },
          },
          "400": errorResponse,
          "401": errorResponse,
          "403": errorResponse,
          "503": errorResponse,
        },
      },
      post: {
        tags: ["Transfers"],
        operationId: "createTransfer",
        summary: "Create a pending transfer",
        description: "Requires the transfers:write scope. Supply already encrypted files. The service accepts up to 10 files and 50 MiB plaintext per file.",
        requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/CreateTransferRequest" } } } },
        responses: {
          "201": { description: "Pending transfer created. Upload chunks, complete each file, then finalize the transfer." },
          "400": errorResponse,
          "401": errorResponse,
          "403": errorResponse,
          "409": errorResponse,
          "507": errorResponse,
          "503": errorResponse,
        },
      },
    },
    "/api/v1/transfers/{id}": {
      get: {
        tags: ["Transfers"],
        operationId: "getTransfer",
        summary: "Get a transfer",
        description: "Requires the transfers:read scope.",
        parameters: [transferId],
        responses: { "200": { description: "Transfer details." }, "400": errorResponse, "401": errorResponse, "403": errorResponse, "404": errorResponse, "503": errorResponse },
      },
      delete: {
        tags: ["Transfers"],
        operationId: "deleteTransfer",
        summary: "Permanently delete a transfer",
        description: "Requires the transfers:delete scope. This permanently removes the transfer and its encrypted chunks.",
        parameters: [transferId],
        responses: { "200": { description: "Transfer deleted." }, "400": errorResponse, "401": errorResponse, "403": errorResponse, "404": errorResponse, "503": errorResponse },
      },
    },
    "/api/v1/transfers/{id}/files/{fileId}/chunks/{chunkIndex}": {
      put: {
        tags: ["Transfers"],
        operationId: "uploadEncryptedChunk",
        summary: "Upload one encrypted chunk",
        description: "Requires the transfers:write scope. Chunks are binary ciphertext, up to 3 MiB. Content-Length must match the expected size for this chunk.",
        parameters: [transferId, fileId, { name: "chunkIndex", in: "path", required: true, schema: { type: "integer", minimum: 0 } }],
        requestBody: { required: true, content: { "application/octet-stream": { schema: { type: "string", format: "binary" } } } },
        responses: { "200": { description: "Chunk stored." }, "400": errorResponse, "401": errorResponse, "403": errorResponse, "404": errorResponse, "409": errorResponse, "415": errorResponse, "503": errorResponse },
      },
    },
    "/api/v1/transfers/{id}/files/{fileId}/complete": {
      post: {
        tags: ["Transfers"],
        operationId: "completeTransferFile",
        summary: "Verify uploaded file chunks",
        description: "Requires the transfers:write scope. Call after uploading every chunk for this file.",
        parameters: [transferId, fileId],
        responses: { "200": { description: "File is ready." }, "400": errorResponse, "401": errorResponse, "403": errorResponse, "404": errorResponse, "409": errorResponse, "503": errorResponse },
      },
    },
    "/api/v1/transfers/{id}/complete": {
      post: {
        tags: ["Transfers"],
        operationId: "completeTransfer",
        summary: "Activate a transfer and get its share URL",
        description: "Requires the transfers:write scope. Call after all files are complete. Append the locally held password as a URL fragment; never send it to Zyphor.",
        parameters: [transferId],
        responses: { "200": { description: "Transfer activated and share URL returned." }, "400": errorResponse, "401": errorResponse, "403": errorResponse, "404": errorResponse, "409": errorResponse, "503": errorResponse },
      },
    },
  },
};
