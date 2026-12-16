export interface DigiLockerResult {
  extractedRefId: string;
  docType: 'DIGILOCKER_TOKEN';
  verified: boolean;
}

export interface PennyDropResult {
  status: 'MATCHED' | 'MISMATCH';
  refId: string;
}

export interface KycProviderAdapter {
  verifyDigiLockerToken(code: string): Promise<DigiLockerResult>;
  verifyBankPennyDrop(holderName: string, accountMasked: string): Promise<PennyDropResult>;
}

export class SandboxDigiLockerAdapter implements KycProviderAdapter {
  async verifyDigiLockerToken(code: string): Promise<DigiLockerResult> {
    const clean = code.trim();
    return {
      extractedRefId: `DL_TOK_${clean.slice(0, 16)}`,
      docType: 'DIGILOCKER_TOKEN',
      verified: clean.length >= 4,
    };
  }

  async verifyBankPennyDrop(holderName: string, accountMasked: string): Promise<PennyDropResult> {
    const valid = holderName.trim().length >= 2 && accountMasked.trim().length >= 4;
    return {
      status: valid ? 'MATCHED' : 'MISMATCH',
      refId: `PD_SIM_${Date.now()}`,
    };
  }
}

export function createKycAdapter(): KycProviderAdapter {
  return new SandboxDigiLockerAdapter();
}
