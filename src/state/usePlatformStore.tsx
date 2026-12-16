import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  apiCreateOrder,
  apiGetMe,
  apiLogin,
  apiLogout,
  apiSimulateCapture,
  apiSubmitRsvp,
  checkApiHealth,
  type ApiAuthUser,
} from '../api/client.ts';
import { createInitialSeedState } from '../data/seedData.ts';
import type {
  GiftOrder,
  PlatformState,
  SurfaceMode,
  Wedding,
} from '../types/platform.ts';
import { isValidPersistedState } from '../utils/domainRules.ts';
import type { FeeSplitResult } from '../utils/money.ts';
import {
  adminApproveKyc,
  adminPurgeExpiredKyc,
  adminRejectKyc,
  adminResolveException,
  adminShiftWeddingDate,
  adminTriggerAutoLock,
  approveRefund,
  cancelWeddingAndRefundAll,
  coupleResubmitKyc,
  deleteGoal,
  requestGiftRefund,
  selectWedding,
  simulateEmergencyBankChange,
  simulateGiftCheckout,
  submitRsvp,
  switchActiveSurface,
  toggleGstRegisteredMode,
  updateWeddingSettings,
  upsertGoal,
  type GiftCheckoutPayload,
  type GoalInput,
  type RsvpInput,
  type WeddingSettingsPatch,
} from './platformActions.ts';

export const PLATFORM_STORAGE_KEY = 'shagun_platform_prototype_v1';
export { isValidPersistedState };

function loadInitialState(): PlatformState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createInitialSeedState();
  }
  try {
    const raw = window.localStorage.getItem(PLATFORM_STORAGE_KEY);
    if (!raw) {
      return createInitialSeedState();
    }
    const parsed: unknown = JSON.parse(raw);
    if (isValidPersistedState(parsed)) {
      return parsed;
    }
  } catch {
    // Fall back to fresh seed state on corrupted storage
  }
  return createInitialSeedState();
}

export interface PlatformStoreContextValue {
  state: PlatformState;
  activeWedding: Wedding;
  backendStatus: 'checking' | 'connected' | 'offline';
  authUser: ApiAuthUser | null;
  loginToApi: (email: string, password: string) => Promise<ApiAuthUser>;
  logoutFromApi: () => Promise<void>;
  createLiveApiOrder: (
    slug: string,
    payload: Omit<GiftCheckoutPayload, 'weddingId' | 'simulatedOutcome'>,
  ) => Promise<{ order: GiftOrder; split: FeeSplitResult }>;
  switchActiveSurface: (surface: SurfaceMode) => void;
  selectWedding: (weddingId: string) => void;
  toggleGstRegisteredMode: (enabled: boolean) => void;
  submitRsvp: (weddingId: string, input: RsvpInput) => void;
  simulateGiftCheckout: (payload: GiftCheckoutPayload) => {
    order: GiftOrder;
    split: FeeSplitResult;
  };
  requestGiftRefund: (orderId: string, reason: string) => void;
  updateWeddingSettings: (weddingId: string, patch: WeddingSettingsPatch) => void;
  simulateEmergencyBankChange: (
    weddingId: string,
    newBankMasked: string,
    newHolderName: string,
  ) => void;
  upsertGoal: (weddingId: string, goalInput: GoalInput) => void;
  deleteGoal: (weddingId: string, goalId: string) => void;
  approveRefund: (orderId: string) => void;
  cancelWeddingAndRefundAll: (weddingId: string) => void;
  adminApproveKyc: (weddingId: string) => void;
  adminRejectKyc: (weddingId: string, reason: string) => void;
  adminResolveException: (exceptionId: string, resolutionNote?: string) => void;
  adminTriggerAutoLock: (weddingId: string) => void;
  adminPurgeExpiredKyc: (weddingId: string) => void;
  adminShiftWeddingDate: (weddingId: string, newWeddingDate: string) => void;
  coupleResubmitKyc: (weddingId: string) => void;
  resetDemoData: () => void;
  resetNonce: number;
}

const PlatformStoreContext = createContext<PlatformStoreContextValue | null>(null);

export function PlatformProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<PlatformState>(() => loadInitialState());
  const [resetNonce, setResetNonce] = useState(0);
  const [backendStatus, setBackendStatus] = useState<'checking' | 'connected' | 'offline'>('checking');
  const [authUser, setAuthUser] = useState<ApiAuthUser | null>(null);
  const stateRef = useRef<PlatformState>(state);
  stateRef.current = state;

  useEffect(() => {
    let cancelled = false;
    checkApiHealth().then(async (health) => {
      if (cancelled) return;
      if (health) {
        setBackendStatus('connected');
        const me = await apiGetMe();
        if (!cancelled) setAuthUser(me);
      } else {
        setBackendStatus('offline');
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const updateState = useCallback((updater: (prev: PlatformState) => PlatformState) => {
    const next = updater(stateRef.current);
    stateRef.current = next;
    setState(next);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    try {
      window.localStorage.setItem(PLATFORM_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors in restricted browser contexts
    }
  }, [state]);

  const activeWedding = useMemo(() => {
    return (
      state.weddings.find((w) => w.id === state.activeWeddingId) ??
      state.weddings[0]
    );
  }, [state.weddings, state.activeWeddingId]);

  const handleSwitchSurface = useCallback((surface: SurfaceMode) => {
    updateState((prev) => switchActiveSurface(prev, surface));
  }, [updateState]);

  const handleSelectWedding = useCallback((weddingId: string) => {
    updateState((prev) => selectWedding(prev, weddingId));
  }, [updateState]);

  const handleToggleGst = useCallback((enabled: boolean) => {
    updateState((prev) => toggleGstRegisteredMode(prev, enabled));
  }, [updateState]);

  const handleSubmitRsvp = useCallback((weddingId: string, input: RsvpInput) => {
    updateState((prev) => submitRsvp(prev, weddingId, input));
    if (backendStatus === 'connected') {
      const targetWedding = stateRef.current.weddings.find((w) => w.id === weddingId);
      if (targetWedding) {
        void apiSubmitRsvp(targetWedding.slug, {
          guestName: input.guestName,
          guestPhone: input.guestPhone,
          headcount: input.headcount,
          attendingEventIds: input.attendingEventIds,
          notes: input.notes ?? undefined,
        }).catch(() => {});
      }
    }
  }, [updateState, backendStatus]);

  const handleLoginToApi = useCallback(async (email: string, password: string) => {
    const user = await apiLogin(email, password);
    setAuthUser(user);
    return user;
  }, []);

  const handleLogoutFromApi = useCallback(async () => {
    await apiLogout();
    setAuthUser(null);
  }, []);

  const handleCreateLiveApiOrder = useCallback(
    async (
      slug: string,
      payload: Omit<GiftCheckoutPayload, 'weddingId' | 'simulatedOutcome'>,
    ) => {
      const created = await apiCreateOrder(slug, {
        guestName: payload.guestName,
        guestPhone: payload.guestPhone,
        guestEmail: payload.guestEmail ?? undefined,
        guestPan: payload.guestPan ?? undefined,
        relationship: payload.relationship,
        blessingMessage: payload.blessingMessage ?? '',
        feeBearer: payload.feeBearer,
        allocations: payload.allocations,
        consentAccepted: true,
      });
      const captured = await apiSimulateCapture(created.order.id, 'CAPTURED');
      return { order: captured.order, split: created.split };
    },
    [],
  );

  const handleSimulateGiftCheckout = useCallback(
    (payload: GiftCheckoutPayload): { order: GiftOrder; split: FeeSplitResult } => {
      const result = simulateGiftCheckout(stateRef.current, payload);
      stateRef.current = result.nextState;
      setState(result.nextState);
      return { order: result.order, split: result.split };
    },
    [],
  );

  const handleRequestGiftRefund = useCallback((orderId: string, reason: string) => {
    updateState((prev) => requestGiftRefund(prev, orderId, reason));
  }, [updateState]);

  const handleUpdateWeddingSettings = useCallback(
    (weddingId: string, patch: WeddingSettingsPatch) => {
      updateState((prev) => updateWeddingSettings(prev, weddingId, patch));
    },
    [updateState],
  );

  const handleSimulateEmergencyBankChange = useCallback(
    (weddingId: string, newBankMasked: string, newHolderName: string) => {
      updateState((prev) =>
        simulateEmergencyBankChange(prev, weddingId, newBankMasked, newHolderName),
      );
    },
    [updateState],
  );

  const handleUpsertGoal = useCallback((weddingId: string, goalInput: GoalInput) => {
    updateState((prev) => upsertGoal(prev, weddingId, goalInput));
  }, [updateState]);

  const handleDeleteGoal = useCallback((weddingId: string, goalId: string) => {
    updateState((prev) => deleteGoal(prev, weddingId, goalId));
  }, [updateState]);

  const handleApproveRefund = useCallback((orderId: string) => {
    updateState((prev) => approveRefund(prev, orderId));
  }, [updateState]);

  const handleCancelWeddingAndRefundAll = useCallback((weddingId: string) => {
    updateState((prev) => cancelWeddingAndRefundAll(prev, weddingId));
  }, [updateState]);

  const handleAdminApproveKyc = useCallback((weddingId: string) => {
    updateState((prev) => adminApproveKyc(prev, weddingId));
  }, [updateState]);

  const handleAdminRejectKyc = useCallback((weddingId: string, reason: string) => {
    updateState((prev) => adminRejectKyc(prev, weddingId, reason));
  }, [updateState]);

  const handleAdminResolveException = useCallback(
    (exceptionId: string, resolutionNote?: string) => {
      updateState((prev) => adminResolveException(prev, exceptionId, resolutionNote));
    },
    [updateState],
  );

  const handleAdminTriggerAutoLock = useCallback((weddingId: string) => {
    updateState((prev) => adminTriggerAutoLock(prev, weddingId));
  }, [updateState]);

  const handleAdminPurgeExpiredKyc = useCallback((weddingId: string) => {
    updateState((prev) => adminPurgeExpiredKyc(prev, weddingId));
  }, [updateState]);

  const handleAdminShiftWeddingDate = useCallback(
    (weddingId: string, newWeddingDate: string) => {
      updateState((prev) => adminShiftWeddingDate(prev, weddingId, newWeddingDate));
    },
    [updateState],
  );

  const handleCoupleResubmitKyc = useCallback((weddingId: string) => {
    updateState((prev) => coupleResubmitKyc(prev, weddingId));
  }, [updateState]);

  const handleResetDemoData = useCallback(() => {
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.removeItem(PLATFORM_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
    }
    const fresh = createInitialSeedState();
    stateRef.current = fresh;
    setState(fresh);
    setResetNonce((n) => n + 1);
  }, []);

  const value: PlatformStoreContextValue = useMemo(
    () => ({
      state,
      activeWedding,
      backendStatus,
      authUser,
      loginToApi: handleLoginToApi,
      logoutFromApi: handleLogoutFromApi,
      createLiveApiOrder: handleCreateLiveApiOrder,
      switchActiveSurface: handleSwitchSurface,
      selectWedding: handleSelectWedding,
      toggleGstRegisteredMode: handleToggleGst,
      submitRsvp: handleSubmitRsvp,
      simulateGiftCheckout: handleSimulateGiftCheckout,
      requestGiftRefund: handleRequestGiftRefund,
      updateWeddingSettings: handleUpdateWeddingSettings,
      simulateEmergencyBankChange: handleSimulateEmergencyBankChange,
      upsertGoal: handleUpsertGoal,
      deleteGoal: handleDeleteGoal,
      approveRefund: handleApproveRefund,
      cancelWeddingAndRefundAll: handleCancelWeddingAndRefundAll,
      adminApproveKyc: handleAdminApproveKyc,
      adminRejectKyc: handleAdminRejectKyc,
      adminResolveException: handleAdminResolveException,
      adminTriggerAutoLock: handleAdminTriggerAutoLock,
      adminPurgeExpiredKyc: handleAdminPurgeExpiredKyc,
      adminShiftWeddingDate: handleAdminShiftWeddingDate,
      coupleResubmitKyc: handleCoupleResubmitKyc,
      resetDemoData: handleResetDemoData,
      resetNonce,
    }),
    [
      state,
      activeWedding,
      backendStatus,
      authUser,
      handleLoginToApi,
      handleLogoutFromApi,
      handleCreateLiveApiOrder,
      handleSwitchSurface,
      handleSelectWedding,
      handleToggleGst,
      handleSubmitRsvp,
      handleSimulateGiftCheckout,
      handleRequestGiftRefund,
      handleUpdateWeddingSettings,
      handleSimulateEmergencyBankChange,
      handleUpsertGoal,
      handleDeleteGoal,
      handleApproveRefund,
      handleCancelWeddingAndRefundAll,
      handleAdminApproveKyc,
      handleAdminRejectKyc,
      handleAdminResolveException,
      handleAdminTriggerAutoLock,
      handleAdminPurgeExpiredKyc,
      handleAdminShiftWeddingDate,
      handleCoupleResubmitKyc,
      handleResetDemoData,
      resetNonce,
    ],
  );

  return (
    <PlatformStoreContext.Provider value={value}>
      {children}
    </PlatformStoreContext.Provider>
  );
}

export function usePlatformStore(): PlatformStoreContextValue {
  const ctx = useContext(PlatformStoreContext);
  if (!ctx) {
    throw new Error('usePlatformStore must be used within a PlatformProvider');
  }
  return ctx;
}
