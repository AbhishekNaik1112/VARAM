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
  apiAdminApproveKyc,
  apiAdminRejectKyc,
  apiAdminResolveException,
  apiAdminRunScheduler,
  apiAdminShiftDate,
  apiApproveRefund,
  apiCancelWedding,
  apiCreateEvent,
  apiCreateOrder,
  apiDeleteEvent,
  apiDeleteGoal,
  apiEmergencyBankChange,
  apiGetAdminOverview,
  apiGetCoupleDashboard,
  apiGetMe,
  apiGetWeddingBySlug,
  apiGetWeddings,
  apiLogin,
  apiLogout,
  apiRequestRefund,
  apiSimulateCapture,
  apiSubmitKyc,
  apiSubmitRsvp,
  apiUpdateWeddingSettings,
  apiUpsertGoal,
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
import { buildAppPath, parseAppRoute } from '../utils/urlRouter.ts';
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

export type DataMode = 'demo' | 'live';

function loadInitialState(): PlatformState {
  let base: PlatformState = createInitialSeedState();
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(PLATFORM_STORAGE_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (isValidPersistedState(parsed)) {
          base = parsed;
        }
      }
    } catch {
      // Fall back to fresh seed state on corrupted storage
    }
  }

  if (typeof window !== 'undefined' && window.location?.pathname && window.location.pathname !== '/') {
    const parsedRoute = parseAppRoute(window.location.pathname, base.weddings);
    base = {
      ...base,
      activeSurface: parsedRoute.surface,
      activeWeddingId: parsedRoute.weddingId ?? base.activeWeddingId,
    };
  }
  return base;
}

export interface PlatformStoreContextValue {
  state: PlatformState;
  activeWedding: Wedding;
  backendStatus: 'checking' | 'connected' | 'offline';
  dataMode: DataMode;
  setDataMode: (mode: DataMode) => void;
  authUser: ApiAuthUser | null;
  liveSyncError: string | null;
  clearLiveSyncError: () => void;
  refreshFromApi: () => Promise<void>;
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

function syncBrowserUrl(surface: SurfaceMode, slug: string): void {
  if (
    typeof window === 'undefined' ||
    !window.location?.protocol?.startsWith('http') ||
    typeof window.history?.replaceState !== 'function'
  ) {
    return;
  }
  const targetPath = buildAppPath(surface, slug);
  if (window.location.pathname !== targetPath) {
    window.history.replaceState(null, '', targetPath);
  }
}

export function PlatformProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<PlatformState>(() => loadInitialState());
  const [resetNonce, setResetNonce] = useState(0);
  const [backendStatus, setBackendStatus] = useState<'checking' | 'connected' | 'offline'>('checking');
  const [dataMode, setDataModeState] = useState<DataMode>('demo');
  const [authUser, setAuthUser] = useState<ApiAuthUser | null>(null);
  const [liveSyncError, setLiveSyncError] = useState<string | null>(null);
  const stateRef = useRef<PlatformState>(state);
  stateRef.current = state;

  const updateState = useCallback((updater: (prev: PlatformState) => PlatformState) => {
    const next = updater(stateRef.current);
    stateRef.current = next;
    setState(next);
  }, []);

  const refreshFromApi = useCallback(async () => {
    try {
      const current = stateRef.current;
      const publicSummaries = await apiGetWeddings();
      const summaryById = new Map(publicSummaries.map((s) => [s.id, s]));

      const targetWedding =
        current.weddings.find((w) => w.id === current.activeWeddingId) ?? current.weddings[0];
      const slugPayload = targetWedding
        ? await apiGetWeddingBySlug(targetWedding.slug).catch(() => null)
        : null;

      let coupleBundle = null;
      if (authUser && targetWedding && (authUser.role === 'ADMIN' || targetWedding.ownerUserId === authUser.id)) {
        coupleBundle = await apiGetCoupleDashboard(targetWedding.id).catch(() => null);
      }

      let adminBundle = null;
      if (authUser?.role === 'ADMIN') {
        adminBundle = await apiGetAdminOverview().catch(() => null);
      }

      updateState((prev) => {
        let weddings = prev.weddings.map((w) => {
          const s = summaryById.get(w.id);
          return s
            ? {
                ...w,
                brideName: s.brideName,
                groomName: s.groomName,
                weddingDate: s.weddingDate,
                city: s.city,
                storySubtitle: s.storySubtitle,
                themeId: s.themeId,
                showGoalProgress: s.showGoalProgress,
                status: s.status,
                payoutHolderName: s.payoutHolderName,
                bankAccountMasked: s.bankAccountMasked,
                pennyDropStatus: s.pennyDropStatus,
                coupleFeesChargedPaise: s.coupleFeesChargedPaise,
                giftingOpensAt: s.giftingOpensAt,
                giftingClosesAt: s.giftingClosesAt,
              }
            : w;
        });

        let events = prev.events;
        let goals = prev.goals;
        let rsvps = prev.rsvps;
        let giftOrders = prev.giftOrders;
        let allocations = prev.goalAllocations;
        let kycDocuments = prev.kycDocuments;
        let auditLogs = prev.auditLogs;
        let exceptions = prev.exceptions;

        if (slugPayload && !slugPayload.pinRequired && targetWedding) {
          events = [
            ...events.filter((e) => e.weddingId !== targetWedding.id),
            ...slugPayload.events,
          ];
          goals = [
            ...goals.filter((g) => g.weddingId !== targetWedding.id),
            ...slugPayload.goals,
          ];
        }

        if (coupleBundle) {
          weddings = weddings.map((w) => (w.id === coupleBundle.wedding.id ? coupleBundle.wedding : w));
          events = [...events.filter((e) => e.weddingId !== coupleBundle.wedding.id), ...coupleBundle.events];
          goals = [...goals.filter((g) => g.weddingId !== coupleBundle.wedding.id), ...coupleBundle.goals];
          rsvps = [...rsvps.filter((r) => r.weddingId !== coupleBundle.wedding.id), ...coupleBundle.rsvps];
          const coupleOrderIds = new Set(coupleBundle.giftOrders.map((o) => o.id));
          giftOrders = [
            ...giftOrders.filter((o) => o.weddingId !== coupleBundle.wedding.id),
            ...coupleBundle.giftOrders,
          ];
          allocations = [
            ...allocations.filter((a) => !coupleOrderIds.has(a.giftOrderId)),
            ...coupleBundle.allocations,
          ];
          kycDocuments = [
            ...kycDocuments.filter((k) => k.weddingId !== coupleBundle.wedding.id),
            ...coupleBundle.kycDocuments,
          ];
          auditLogs = [
            ...auditLogs.filter((l) => l.weddingId !== coupleBundle.wedding.id),
            ...coupleBundle.auditLogs,
          ];
        }

        if (adminBundle) {
          weddings = adminBundle.weddings;
          kycDocuments = adminBundle.kycDocuments;
          exceptions = adminBundle.exceptions;
          giftOrders = adminBundle.giftOrders;
          auditLogs = adminBundle.auditLogs;
        }

        return {
          ...prev,
          weddings,
          events,
          goals,
          rsvps,
          giftOrders,
          goalAllocations: allocations,
          kycDocuments,
          auditLogs,
          exceptions,
          lastUpdatedAt: new Date().toISOString(),
        };
      });
    } catch (err) {
      setLiveSyncError(err instanceof Error ? err.message : 'Unable to sync with Live D1');
    }
  }, [authUser, updateState]);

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

  useEffect(() => {
    if (dataMode === 'live' && backendStatus === 'connected') {
      void refreshFromApi();
    }
  }, [dataMode, backendStatus, authUser, state.activeWeddingId, refreshFromApi]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      const parsed = parseAppRoute(window.location.pathname, stateRef.current.weddings);
      updateState((prev) => ({
        ...prev,
        activeSurface: parsed.surface,
        activeWeddingId: parsed.weddingId ?? prev.activeWeddingId,
      }));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [updateState]);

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

  const setDataMode = useCallback(
    (mode: DataMode) => {
      if (mode === 'live' && backendStatus !== 'connected') {
        setLiveSyncError('Live D1 API is offline on this preview; staying in Demo Mode.');
        return;
      }
      setLiveSyncError(null);
      setDataModeState(mode);
    },
    [backendStatus],
  );

  const runLiveAction = useCallback(
    (demoUpdater: (prev: PlatformState) => PlatformState, apiAction: () => Promise<unknown>) => {
      updateState(demoUpdater);
      if (dataMode !== 'live' || backendStatus !== 'connected') {
        return;
      }
      setLiveSyncError(null);
      void apiAction()
        .then(() => refreshFromApi())
        .catch((err) => {
          setLiveSyncError(err instanceof Error ? err.message : 'Live D1 update failed');
        });
    },
    [updateState, dataMode, backendStatus, refreshFromApi],
  );

  const handleSwitchSurface = useCallback(
    (surface: SurfaceMode) => {
      updateState((prev) => switchActiveSurface(prev, surface));
      const w = stateRef.current.weddings.find((x) => x.id === stateRef.current.activeWeddingId) ?? stateRef.current.weddings[0];
      if (w) syncBrowserUrl(surface, w.slug);
    },
    [updateState],
  );

  const handleSelectWedding = useCallback(
    (weddingId: string) => {
      updateState((prev) => selectWedding(prev, weddingId));
      const w = stateRef.current.weddings.find((x) => x.id === weddingId);
      if (w && stateRef.current.activeSurface !== 'admin') {
        syncBrowserUrl(stateRef.current.activeSurface, w.slug);
      }
    },
    [updateState],
  );

  const handleToggleGst = useCallback((enabled: boolean) => {
    updateState((prev) => toggleGstRegisteredMode(prev, enabled));
  }, [updateState]);

  const handleSubmitRsvp = useCallback(
    (weddingId: string, input: RsvpInput) => {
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
          })
            .then(() => (dataMode === 'live' ? refreshFromApi() : Promise.resolve()))
            .catch(() => {});
        }
      }
    },
    [updateState, backendStatus, dataMode, refreshFromApi],
  );

  const handleLoginToApi = useCallback(async (email: string, password: string) => {
    const user = await apiLogin(email, password);
    setAuthUser(user);
    setLiveSyncError(null);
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
      updateState((prev) => ({
        ...prev,
        giftOrders: [captured.order, ...prev.giftOrders.filter((o) => o.id !== captured.order.id)],
      }));
      await refreshFromApi();
      return { order: captured.order, split: created.split };
    },
    [updateState, refreshFromApi],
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

  const handleRequestGiftRefund = useCallback(
    (orderId: string, reason: string) => {
      runLiveAction(
        (prev) => requestGiftRefund(prev, orderId, reason),
        () => apiRequestRefund(orderId, reason),
      );
    },
    [runLiveAction],
  );

  const handleUpdateWeddingSettings = useCallback(
    (weddingId: string, patch: WeddingSettingsPatch) => {
      const prevEvents = stateRef.current.events.filter((e) => e.weddingId === weddingId);
      runLiveAction(
        (prev) => updateWeddingSettings(prev, weddingId, patch),
        async () => {
          if (patch.events) {
            const prevIds = new Set(prevEvents.map((e) => e.id));
            const nextIds = new Set(patch.events.map((e) => e.id));
            for (const ev of patch.events) {
              if (!prevIds.has(ev.id)) {
                await apiCreateEvent(weddingId, {
                  title: ev.title,
                  startTime: ev.startTime,
                  venueName: ev.venueName,
                  mapsUrl: ev.mapsUrl,
                  dressCode: ev.dressCode,
                });
              }
            }
            for (const ev of prevEvents) {
              if (!nextIds.has(ev.id)) {
                await apiDeleteEvent(weddingId, ev.id);
              }
            }
            return;
          }
          await apiUpdateWeddingSettings(weddingId, {
            brideName: patch.brideName,
            groomName: patch.groomName,
            weddingDate: patch.weddingDate,
            city: patch.city,
            storySubtitle: patch.storySubtitle,
            themeId: patch.themeId,
            showGoalProgress: patch.showGoalProgress,
            pin: patch.pin,
          });
        },
      );
    },
    [runLiveAction],
  );

  const handleSimulateEmergencyBankChange = useCallback(
    (weddingId: string, newBankMasked: string, newHolderName: string) => {
      runLiveAction(
        (prev) => simulateEmergencyBankChange(prev, weddingId, newBankMasked, newHolderName),
        () => apiEmergencyBankChange(weddingId, newBankMasked, newHolderName),
      );
    },
    [runLiveAction],
  );

  const handleUpsertGoal = useCallback(
    (weddingId: string, goalInput: GoalInput) => {
      runLiveAction(
        (prev) => upsertGoal(prev, weddingId, goalInput),
        () =>
          apiUpsertGoal(weddingId, {
            id: goalInput.id,
            title: goalInput.title,
            description: goalInput.description,
            iconKey: goalInput.iconKey,
            targetPaise: goalInput.targetPaise,
          }),
      );
    },
    [runLiveAction],
  );

  const handleDeleteGoal = useCallback(
    (weddingId: string, goalId: string) => {
      runLiveAction(
        (prev) => deleteGoal(prev, weddingId, goalId),
        () => apiDeleteGoal(weddingId, goalId),
      );
    },
    [runLiveAction],
  );

  const handleApproveRefund = useCallback(
    (orderId: string) => {
      runLiveAction(
        (prev) => approveRefund(prev, orderId),
        () => apiApproveRefund(orderId),
      );
    },
    [runLiveAction],
  );

  const handleCancelWeddingAndRefundAll = useCallback(
    (weddingId: string) => {
      runLiveAction(
        (prev) => cancelWeddingAndRefundAll(prev, weddingId),
        () => apiCancelWedding(weddingId),
      );
    },
    [runLiveAction],
  );

  const handleAdminApproveKyc = useCallback(
    (weddingId: string) => {
      runLiveAction(
        (prev) => adminApproveKyc(prev, weddingId),
        () => apiAdminApproveKyc(weddingId),
      );
    },
    [runLiveAction],
  );

  const handleAdminRejectKyc = useCallback(
    (weddingId: string, reason: string) => {
      runLiveAction(
        (prev) => adminRejectKyc(prev, weddingId, reason),
        () => apiAdminRejectKyc(weddingId, reason),
      );
    },
    [runLiveAction],
  );

  const handleAdminResolveException = useCallback(
    (exceptionId: string, resolutionNote?: string) => {
      runLiveAction(
        (prev) => adminResolveException(prev, exceptionId, resolutionNote),
        () => apiAdminResolveException(exceptionId, resolutionNote),
      );
    },
    [runLiveAction],
  );

  const handleAdminTriggerAutoLock = useCallback(
    (weddingId: string) => {
      runLiveAction(
        (prev) => adminTriggerAutoLock(prev, weddingId),
        () => apiAdminRunScheduler(),
      );
    },
    [runLiveAction],
  );

  const handleAdminPurgeExpiredKyc = useCallback(
    (weddingId: string) => {
      runLiveAction(
        (prev) => adminPurgeExpiredKyc(prev, weddingId),
        () => apiAdminRunScheduler(),
      );
    },
    [runLiveAction],
  );

  const handleAdminShiftWeddingDate = useCallback(
    (weddingId: string, newWeddingDate: string) => {
      runLiveAction(
        (prev) => adminShiftWeddingDate(prev, weddingId, newWeddingDate),
        () => apiAdminShiftDate(weddingId, newWeddingDate),
      );
    },
    [runLiveAction],
  );

  const handleCoupleResubmitKyc = useCallback(
    (weddingId: string) => {
      runLiveAction(
        (prev) => coupleResubmitKyc(prev, weddingId),
        () => apiSubmitKyc(weddingId),
      );
    },
    [runLiveAction],
  );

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
    setLiveSyncError(null);
    setResetNonce((n) => n + 1);
  }, []);

  const clearLiveSyncError = useCallback(() => setLiveSyncError(null), []);

  const value: PlatformStoreContextValue = useMemo(
    () => ({
      state,
      activeWedding,
      backendStatus,
      dataMode,
      setDataMode,
      authUser,
      liveSyncError,
      clearLiveSyncError,
      refreshFromApi,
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
      dataMode,
      setDataMode,
      authUser,
      liveSyncError,
      clearLiveSyncError,
      refreshFromApi,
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
