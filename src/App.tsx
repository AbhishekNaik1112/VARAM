import { useEffect, useState } from 'react';
import { AdminSurfaceShell } from './components/admin/AdminSurfaceShell.tsx';
import { CoupleSurfaceShell } from './components/couple/CoupleSurfaceShell.tsx';
import { GuestSurfaceShell } from './components/guest/GuestSurfaceShell.tsx';
import { PrototypeHeader } from './components/shared/PrototypeHeader.tsx';
import { PlatformProvider, usePlatformStore } from './state/usePlatformStore.tsx';
import type { FeeBearer, ThemeId } from './types/platform.ts';

export interface GuestCheckoutDraft {
  guestName: string;
  guestPhone: string;
  guestEmail: string;
  relationship: string;
  blessingMessage: string;
  guestPan: string;
  feeBearer: FeeBearer;
  consentChecked: boolean;
}

export const EMPTY_GUEST_CHECKOUT_DRAFT: GuestCheckoutDraft = {
  guestName: '',
  guestPhone: '',
  guestEmail: '',
  relationship: 'Friend',
  blessingMessage: '',
  guestPan: '',
  feeBearer: 'GUEST',
  consentChecked: false,
};

function PrototypeViewport() {
  const { state, activeWedding, updateWeddingSettings, resetNonce } = usePlatformStore();
  const [previewThemeOverride, setPreviewThemeOverride] = useState<{
    weddingId: string;
    themeId: ThemeId;
  } | null>(null);
  const [unlockedKeys, setUnlockedKeys] = useState<Record<string, boolean>>({});
  const [cartByWedding, setCartByWedding] = useState<Record<string, Record<string, number>>>({});
  const [receiptOrderByWedding, setReceiptOrderByWedding] = useState<Record<string, string>>({});
  const [checkoutDraftByWedding, setCheckoutDraftByWedding] = useState<
    Record<string, GuestCheckoutDraft>
  >({});

  useEffect(() => {
    if (resetNonce > 0) {
      setPreviewThemeOverride(null);
      setUnlockedKeys({});
      setCartByWedding({});
      setReceiptOrderByWedding({});
      setCheckoutDraftByWedding({});
    }
  }, [resetNonce]);

  useEffect(() => {
    if (previewThemeOverride && previewThemeOverride.weddingId !== activeWedding.id) {
      setPreviewThemeOverride(null);
    }
  }, [activeWedding.id, previewThemeOverride]);

  const effectiveTheme: ThemeId =
    previewThemeOverride && previewThemeOverride.weddingId === activeWedding.id
      ? previewThemeOverride.themeId
      : activeWedding.themeId;

  const handleSelectTheme = (themeId: ThemeId) => {
    if (activeWedding.status === 'LOCKED' || activeWedding.status === 'CANCELLED') {
      setPreviewThemeOverride({ weddingId: activeWedding.id, themeId });
    } else {
      setPreviewThemeOverride(null);
      updateWeddingSettings(activeWedding.id, { themeId });
    }
  };

  return (
    <div
      data-theme={effectiveTheme}
      className="min-h-screen flex flex-col overflow-x-clip transition-colors duration-200"
      style={{
        backgroundColor: 'var(--bg-ivory)',
        color: 'var(--text-charcoal)',
      }}
    >
      <PrototypeHeader
        effectiveTheme={effectiveTheme}
        onSelectTheme={handleSelectTheme}
      />

      <main className="flex-1 min-w-0">
        {state.activeSurface === 'guest' && (
          <GuestSurfaceShell
            effectiveTheme={effectiveTheme}
            onSelectTheme={handleSelectTheme}
            unlockedKeys={unlockedKeys}
            setUnlockedKeys={setUnlockedKeys}
            cartByWedding={cartByWedding}
            setCartByWedding={setCartByWedding}
            receiptOrderByWedding={receiptOrderByWedding}
            setReceiptOrderByWedding={setReceiptOrderByWedding}
            checkoutDraftByWedding={checkoutDraftByWedding}
            setCheckoutDraftByWedding={setCheckoutDraftByWedding}
          />
        )}
        {state.activeSurface === 'couple' && <CoupleSurfaceShell />}
        {state.activeSurface === 'admin' && <AdminSurfaceShell />}
      </main>
    </div>
  );
}

export function App() {
  return (
    <PlatformProvider>
      <PrototypeViewport />
    </PlatformProvider>
  );
}

export default App;
