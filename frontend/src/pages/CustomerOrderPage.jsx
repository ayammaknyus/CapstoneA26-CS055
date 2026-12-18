import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CHICKEN_PARTS,
  DEFAULT_CUSTOMIZATION,
  MENU_CATEGORY_FILTERS,
} from '../constants/domain.js';
import { authApi, menuApi, orderApi, reportApi } from '../services/api.js';
import Button from '../components/atoms/Button.jsx';
import {
  getGeneralRemainingStock,
  getMenuRemainingStock,
  getRemainingPartStock,
  isChickenMenu,
  isGeneralStockMenu,
} from '../utils/chicken.js';
import { validateTrackCode } from '../utils/validation.js';
import { EmptyState, FilterPillGroup, PageHeader, SearchInput } from '../components/molecules/index.js';
import {
  AssistantChatWidget,
  MenuCard,
  MenuCustomizationModal,
  MobileCartBar,
  OrderSuccessBanner,
  OrderSummaryPanel,
  OrderTrackerSection,
  StorefrontHeader,
} from '../components/organisms/index.js';
import { buildCartKey, useOrderDraft } from '../hooks/useOrderDraft.js';
import { useOverlayDialog } from '../hooks/useOverlayDialog.js';

export function subscribeMediaQuery(
  query,
  onChange,
  win = typeof window !== 'undefined' ? window : undefined
) {
  if (!win || typeof win.matchMedia !== 'function') {
    return { matches: false, unsubscribe: () => {} };
  }
  const mediaQuery = win.matchMedia(query);
  const handleChange = (event) => onChange(event.matches);
  mediaQuery.addEventListener('change', handleChange);
  return {
    matches: Boolean(mediaQuery.matches),
    unsubscribe: () => mediaQuery.removeEventListener('change', handleChange),
  };
}

export async function submitCustomerOrder({
  createOrder,
  customerName,
  customerPhone = '',
  notes,
  cartItems,
  setError,
  setFieldErrors,
  setSubmitting,
  setLastOrder,
  setCart,
  setCustomerName,
  setCustomerPhone,
  setNotes,
  setSheetOpen,
  onOrderCreated,
}) {
  setError('');
  setFieldErrors?.({});
  setSubmitting(true);
  try {
    const created = await createOrder({
      customerName,
      customerPhone,
      notes,
      items: cartItems,
    });
    setLastOrder(created);
    setCart({});
    setCustomerName('');
    setCustomerPhone?.('');
    setNotes('');
    setSheetOpen(false);
    await onOrderCreated?.(created);
    return created;
  } catch (err) {
    if (err.errors) {
      setFieldErrors?.(err.errors);
    }
    setError(err.message || 'Gagal mengirim pesanan.');
    return null;
  } finally {
    setSubmitting(false);
  }
}

function useMediaQuery(query) {
  const [matches, setMatches] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return Boolean(window.matchMedia(query).matches);
  });

  useEffect(() => {
    const { matches: currentMatches, unsubscribe } = subscribeMediaQuery(query, setMatches);
    setMatches(currentMatches);
    return unsubscribe;
  }, [query]);

  return matches;
}

export default function CustomerOrderPage({ onOpenLogin }) {
  const [menus, setMenus] = useState([]);
  const [topMenuNames, setTopMenuNames] = useState([]);
  const [category, setCategory] = useState('Semua');
  const [menuQuery, setMenuQuery] = useState('');
  const [loadingMenus, setLoadingMenus] = useState(true);
  const [menuLoadError, setMenuLoadError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [lastOrder, setLastOrder] = useState(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [aiText, setAiText] = useState('');
  const [aiLoading, setAiLoading] = useState(false);

  const [selectedMenu, setSelectedMenu] = useState(null);
  const [customization, setCustomization] = useState(DEFAULT_CUSTOMIZATION);

  const [trackCode, setTrackCode] = useState('');
  const [trackedOrder, setTrackedOrder] = useState(null);
  const [trackError, setTrackError] = useState('');
  const [tracking, setTracking] = useState(false);
  const [showTracker, setShowTracker] = useState(false);

  const {
    cart,
    setCart,
    cartItems,
    totalItems,
    totalAmount,
    customerName,
    setCustomerName,
    customerPhone,
    setCustomerPhone,
    notes,
    setNotes,
    fieldErrors,
    setFieldErrors,
    error,
    setError,
    updateQty,
    addCustomizedItem,
    decreaseMenuQty,
    validateDraft,
  } = useOrderDraft(menus);

  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const summaryTriggerRef = useRef(null);
  const dialogRef = useRef(null);
  const trackerSectionRef = useRef(null);
  const backdropMouseDownRef = useRef(false);
  const lastOrderBannerRef = useRef(null);
  const customizationTriggerRef = useRef(null);
  const closeSheet = useCallback(() => setSheetOpen(false), []);

  useOverlayDialog(sheetOpen && !isDesktop, closeSheet, summaryTriggerRef, dialogRef);

  useEffect(() => {
    if (!lastOrder) return;
    lastOrderBannerRef.current?.scrollIntoView?.({ block: 'nearest' });
    lastOrderBannerRef.current?.focus?.({ preventScroll: true });
  }, [lastOrder]);

  useEffect(() => {
    if (!showTracker) return;
    const frame = window.requestAnimationFrame(() => {
      trackerSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [showTracker]);

  useEffect(() => {
    if (isDesktop && sheetOpen) {
      setSheetOpen(false);
    }
  }, [isDesktop, sheetOpen]);

  useEffect(() => {
    let active = true;
    setLoadingMenus(true);
    setMenuLoadError('');
    menuApi.list()
      .then((menuList) => {
        if (!active) return;
        setMenus(menuList);
      })
      .catch((err) => {
        if (active) setMenuLoadError(err.message || 'Daftar menu gagal dimuat.');
      })
      .finally(() => {
        if (active) setLoadingMenus(false);
      });
    if (authApi.getSession()) {
      reportApi.getDashboardSummary()
        .then((summary) => {
          if (active) setTopMenuNames((summary.topMenus || []).slice(0, 2).map((menu) => menu.name));
        })
        .catch(() => {
          if (active) setTopMenuNames([]);
        });
    }
    return () => {
      active = false;
    };
  }, []);

  // Total porsi per menu (semua baris kustomisasi digabung) untuk ditampilkan di kartu menu.
  const menuQtyById = useMemo(() => {
    const totals = {};
    for (const item of cartItems) {
      totals[item.menuId] = (totals[item.menuId] || 0) + item.qty;
    }
    return totals;
  }, [cartItems]);

  const currentSelectedMenu = selectedMenu
    ? menus.find((m) => m.id === selectedMenu.id) || selectedMenu
    : null;

  const remainingByPart = useMemo(() => {
    if (!currentSelectedMenu) return {};
    return Object.fromEntries(
      CHICKEN_PARTS.map((part) => [
        part.value,
        getRemainingPartStock(currentSelectedMenu, part.value, cartItems),
      ])
    );
  }, [currentSelectedMenu, cartItems]);

  function openCustomization(menu, event) {
    setError('');
    if (!menu.available) return;

    const firstAvailablePart = CHICKEN_PARTS.find(
      (part) => getRemainingPartStock(menu, part.value, cartItems) > 0
    );
    if (!firstAvailablePart) {
      setError(`Stok ayam untuk ${menu.name} sudah habis.`);
      return;
    }

    customizationTriggerRef.current = event?.currentTarget || null;
    setCustomization({ ...DEFAULT_CUSTOMIZATION, chickenPart: firstAvailablePart.value });
    setSelectedMenu(menu);
  }

  const closeCustomization = useCallback(() => {
    setSelectedMenu(null);
    setError('');
  }, [setError]);

  function confirmCustomization() {
    if (!currentSelectedMenu) return;
    if (addCustomizedItem(currentSelectedMenu, customization)) {
      setSelectedMenu(null);
    }
  }

  async function refreshMenus(showLoading = false) {
    if (showLoading) setLoadingMenus(true);
    setMenuLoadError('');
    try {
      setMenus(await menuApi.list());
    } catch (err) {
      setMenuLoadError(err.message || 'Daftar menu gagal dimuat.');
    } finally {
      if (showLoading) setLoadingMenus(false);
    }
  }

  const visibleMenus = useMemo(() => {
    const query = menuQuery.trim().toLocaleLowerCase('id-ID');
    return menus.filter((menu) => {
      const matchesCategory = category === 'Semua' || menu.category === category;
      const matchesQuery = !query || `${menu.name} ${menu.description || ''}`
        .toLocaleLowerCase('id-ID')
        .includes(query);
      return matchesCategory && matchesQuery;
    });
  }, [menus, category, menuQuery]);

  async function handleSubmitOrder(e) {
    e.preventDefault();
    if (!validateDraft()) return;
    await submitCustomerOrder({
      createOrder: orderApi.create,
      customerName,
      customerPhone,
      notes,
      cartItems,
      setError,
      setFieldErrors,
      setSubmitting,
      setLastOrder,
      setCart,
      setCustomerName,
      setCustomerPhone,
      setNotes,
      setSheetOpen,
      onOrderCreated: refreshMenus,
    });
  }

  async function handleAiDraft() {
    setAiLoading(true);
    setError('');
    try {
      const created = await orderApi.aiCreate(aiText, {
        customerName,
        customerPhone,
        notes,
      });
      setLastOrder(created);
      setAiText('');
      setSheetOpen(false);
      await refreshMenus();
    } catch (err) {
      if (err.errors) setFieldErrors(err.errors);
      setError(err.message || 'Pesanan dari teks gagal disimpan.');
    } finally {
      setAiLoading(false);
    }
  }

  async function handleTrack(e) {
    e.preventDefault();
    setTrackError('');
    setTrackedOrder(null);
    const validation = validateTrackCode(trackCode);
    if (!validation.valid) {
      setTrackError(validation.message);
      return;
    }
    setTracking(true);
    try {
      const order = await orderApi.getByCode(validation.normalizedCode);
      setTrackedOrder(order);
    } catch (err) {
      setTrackError(err.message);
    } finally {
      setTracking(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#FAF7F2]">
      <StorefrontHeader
        showTracker={showTracker}
        onToggleTracker={() => setShowTracker((visible) => !visible)}
        onOpenLogin={onOpenLogin}
      />

      <main className="max-w-6xl mx-auto px-3.5 sm:px-6 pt-6 sm:pt-8 pb-28 lg:pb-8">
        {showTracker && (
          <div ref={trackerSectionRef} className="scroll-mt-20">
            <OrderTrackerSection
              trackCode={trackCode}
              trackError={trackError}
              trackedOrder={trackedOrder}
              loading={tracking}
              onTrackCodeChange={(val) => {
                setTrackCode(val);
                if (trackError) setTrackError('');
              }}
              onSubmit={handleTrack}
            />
          </div>
        )}

        <OrderSuccessBanner
          order={lastOrder}
          bannerRef={lastOrderBannerRef}
          onTrackOrder={() => {
            setTrackCode(lastOrder.code);
            setTrackedOrder(lastOrder);
            setTrackError('');
            setShowTracker(true);
            setLastOrder(null);
          }}
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 min-w-0">
            <PageHeader
              title="Daftar Menu Hari Ini"
              subtitle="Pilih menu, kirim pesanan, lalu lacak statusnya dengan kode pesanan."
              titleClassName="text-2xl sm:text-3xl"
              subtitleClassName="mt-1"
              className="mb-5"
            />

            <SearchInput
              id="customer-menu-search"
              label="Cari menu berdasarkan nama atau deskripsi"
              value={menuQuery}
              onChange={(event) => setMenuQuery(event.target.value)}
              placeholder="Cari menu, misalnya ayam bakar..."
              containerClassName="relative mb-4 max-w-xl"
            />

            <FilterPillGroup
              options={MENU_CATEGORY_FILTERS}
              activeOption={category}
              onSelect={setCategory}
              className="mb-5"
            />

            {loadingMenus ? (
              <p role="status" className="rounded-xl border border-[#E7DFD3] bg-white px-4 py-6 text-sm text-[#6B5E54]">
                Memuat daftar menu...
              </p>
            ) : menuLoadError ? (
              <div role="alert" className="rounded-xl border border-[#E7DFD3] bg-white p-4">
                <p className="text-sm text-[#1F1915]">{menuLoadError}</p>
                <Button variant="secondary" size="sm" className="mt-3" onClick={() => refreshMenus(true)}>
                  Coba muat lagi
                </Button>
              </div>
            ) : visibleMenus.length === 0 ? (
              <EmptyState
                title={menuQuery.trim() ? 'Menu tidak ditemukan' : 'Belum ada menu pada kategori ini'}
                description={menuQuery.trim()
                  ? 'Coba kata kunci lain atau hapus pencarian untuk melihat semua menu.'
                  : 'Pilih kategori lain untuk melihat menu yang tersedia.'}
                dashed={true}
                className="p-8"
              />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
                {visibleMenus.map((menu) => (
                  <MenuCard
                    key={menu.id}
                    menu={menu}
                    qty={menuQtyById[menu.id] || 0}
                    isRecommended={topMenuNames.includes(menu.name)}
                    remainingStock={
                      isChickenMenu(menu) ? getMenuRemainingStock(menu, cartItems) : null
                    }
                    remainingGeneralStock={
                      isGeneralStockMenu(menu) ? getGeneralRemainingStock(menu, cartItems) : null
                    }
                    onUpdateQty={updateQty}
                    onCustomize={openCustomization}
                    onDecrement={(m) => decreaseMenuQty(m.id)}
                  />
                ))}
              </div>
            )}
          </div>

          {isDesktop && (
            <aside className="lg:col-span-4 lg:sticky lg:top-22">
              <OrderSummaryPanel
                cartItems={cartItems}
                totalItems={totalItems}
                totalAmount={totalAmount}
                customerName={customerName}
                customerPhone={customerPhone}
                notes={notes}
                error={error}
                fieldErrors={fieldErrors}
                submitting={submitting}
                variant="sidebar"
                onCustomerNameChange={setCustomerName}
                onCustomerPhoneChange={setCustomerPhone}
                onNotesChange={setNotes}
                aiText={aiText}
                aiLoading={aiLoading}
                aiAutoCreate
                onAiTextChange={setAiText}
                onAiDraft={handleAiDraft}
                onUpdateQty={updateQty}
                onSubmit={handleSubmitOrder}
              />
            </aside>
          )}
        </div>
      </main>

      <MenuCustomizationModal
        open={Boolean(currentSelectedMenu)}
        menu={currentSelectedMenu}
        customization={customization}
        remainingByPart={remainingByPart}
        error={error}
        triggerRef={customizationTriggerRef}
        onChange={setCustomization}
        onConfirm={confirmCustomization}
        onClose={closeCustomization}
      />

      {!isDesktop && (
        <MobileCartBar
          totalItems={totalItems}
          totalAmount={totalAmount}
          sheetOpen={sheetOpen}
          triggerRef={summaryTriggerRef}
          onOpenSheet={() => setSheetOpen(true)}
        />
      )}

      {!isDesktop && sheetOpen && (
        <>
          <div
            aria-hidden="true"
            onMouseDown={(e) => {
              backdropMouseDownRef.current = e.target === e.currentTarget;
            }}
            onClick={(e) => {
              const startedOnBackdrop = backdropMouseDownRef.current;
              backdropMouseDownRef.current = false;
              if (e.target === e.currentTarget && startedOnBackdrop) {
                closeSheet();
              }
            }}
            className="fixed inset-0 z-40 bg-black/40 cursor-pointer"
          />
          <div
            ref={dialogRef}
            tabIndex={-1}
            id="customer-order-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Pesanan Anda"
            className="fixed inset-x-0 bottom-0 z-50 w-full max-w-4xl mx-auto bg-white rounded-t-2xl border border-b-0 border-[#E7DFD3] max-h-[85dvh] flex flex-col overflow-hidden shadow-2xl pb-[env(safe-area-inset-bottom)]"
          >
            <OrderSummaryPanel
              cartItems={cartItems}
              totalItems={totalItems}
              totalAmount={totalAmount}
              customerName={customerName}
              customerPhone={customerPhone}
              notes={notes}
              error={error}
              fieldErrors={fieldErrors}
              submitting={submitting}
              variant="sheet"
              onCustomerNameChange={setCustomerName}
              onCustomerPhoneChange={setCustomerPhone}
              onNotesChange={setNotes}
              aiText={aiText}
              aiLoading={aiLoading}
              aiAutoCreate
              onAiTextChange={setAiText}
              onAiDraft={handleAiDraft}
              onUpdateQty={updateQty}
              onSubmit={handleSubmitOrder}
              onClose={closeSheet}
            />
          </div>
        </>
      )}

      <AssistantChatWidget
        title="Asisten Pelanggan"
        subtitle="Tanya menu tersedia, harga, deskripsi, kepedasan, atau cara pesan."
        placeholder="Tanyakan menu atau pesanan..."
        buttonLabel="Tanya Asisten"
        panelId="customer-live-chat-panel"
        bottomOffsetClass={isDesktop ? 'bottom-6 right-6' : 'bottom-24 right-4'}
        suggestions={[
          'Menu apa yang tersedia hari ini?',
          'Berapa harga Nasi Ayam Goreng Kremes?',
          'Apakah Nasi Ayam Bumbu Madura pedas?',
          'Bagaimana cara pesan dan lacak pesanan?',
        ]}
        onAsk={(q) => reportApi.customerChat(q)}
      />
    </div>
  );
}
