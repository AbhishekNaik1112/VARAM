import type { R2Bucket } from '@cloudflare/workers-types';

const ALLOWED_PROOF_DOC_TYPES = new Set([
  'VENUE_INVOICE',
  'MARRIAGE_NOTICE',
  'VENDOR_INVOICE',
]);

const FORBIDDEN_DOC_PATTERN = /AADHAAR/i;

export class ProofStorageAdapter {
  private readonly bucket?: R2Bucket;

  constructor(bucket?: R2Bucket) {
    this.bucket = bucket;
  }

  async putRedactedVenueProof(params: {
    weddingId: string;
    docType: string;
    fileName: string;
    content: ArrayBuffer | Uint8Array | string;
    contentType?: string;
  }): Promise<{ key: string }> {
    if (FORBIDDEN_DOC_PATTERN.test(params.docType) || !ALLOWED_PROOF_DOC_TYPES.has(params.docType)) {
      throw new Error(
        `Aadhaar Act §29 guard: raw Aadhaar or disallowed docType "${params.docType}" cannot be stored in R2.`,
      );
    }
    const safeFileName = params.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const key = `kyc/${params.weddingId}/${Date.now()}_${safeFileName}`;
    if (this.bucket) {
      await this.bucket.put(key, params.content, {
        httpMetadata: {
          contentType: params.contentType ?? 'application/pdf',
        },
        customMetadata: {
          docType: params.docType,
          redacted: 'true',
        },
      });
    }
    return { key };
  }

  async deleteProof(key: string): Promise<void> {
    if (this.bucket) {
      await this.bucket.delete(key);
    }
  }
}
