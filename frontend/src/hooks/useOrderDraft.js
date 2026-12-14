import { useMemo, useState } from 'react';
import {
  getChickenPart,
  getGeneralRemainingStock,
  getRemainingPartStock,
  isChickenMenu,
  isGeneralStockMenu,
} from '../utils/chicken.js';
import { calculateOrderTotals } from '../utils/format.js';
import { validateCustomerOrderInput } from '../utils/validation.js';

// Kunci keranjang: `menuId` untuk menu biasa, atau `menuId|{opsi JSON}` untuk menu dengan
// kustomisasi (bagian ayam, timun, jenis nasi, dst.). Bentuk `{ [kunci]: qty }` tetap sama
// sehingga menu biasa dan applyCartQuantityDelta bekerja seperti sebelumnya.
const CART_KEY_SEPARATOR = '|';
const OPTION_KEY_ORDER = ['chickenPart', 'timun', 'nasiDicetak', 'jenisNasi'];

export function buildCartKey(menuId, options = null) {
  const entries = OPTION_KEY_ORDER.filter((key) => options?.[key] !== undefined).map((key) => [
    key,
    options[key],
  ]);
  if (entries.length === 0) return String(menuId);
  return `${menuId}${CART_KEY_SEPARATOR}${JSON.stringify(Object.fromEntries(entries))}`;
}

export function parseCartKey(cartKey) {
  const key = String(cartKey);
  const index = key.indexOf(CART_KEY_SEPARATOR);
  if (index === -1) return { menuId: key, options: null };
  try {
    return { menuId: key.slice(0, index), options: JSON.parse(key.slice(index + 1)) };
  } catch {
    return { menuId: key.slice(0, index), options: null };
  }
}

export function getItemCartKey(item) {
  return item.cartKey ?? item.menuId;
}

// Total porsi di keranjang (bentuk map) untuk satu menu dan satu bagian ayam.
export function sumCartQtyForPart(cart = {}, menuId, partValue) {
  return Object.entries(cart).reduce((sum, [cartKey, qty]) => {
    const parsed = parseCartKey(cartKey);
    if (parsed.menuId === String(menuId) && parsed.options?.chickenPart === partValue) {
      return sum + qty;
    }
    return sum;
  }, 0);
}

export function deriveCartItems(cart = {}, menus = []) {
  return Object.entries(cart)
    .filter(([, qty]) => qty > 0)
    .map(([cartKey, qty]) => {
      const { menuId, options } = parseCartKey(cartKey);
      const menu = menus.find((m) => String(m.id) === menuId);
      if (!menu) return null;
      const base = { menuId: menu.id, name: menu.name, price: menu.price, qty };
      return options ? { ...base, cartKey, options } : base;
    })
    .filter(Boolean);
}

export function applyCartQuantityDelta(prevCart = {}, menuId, delta) {
  const nextQty = (prevCart[menuId] || 0) + delta;
  if (nextQty <= 0) {
    const copy = { ...prevCart };
    delete copy[menuId];
    return copy;
  }
  return { ...prevCart, [menuId]: nextQty };
}

export function useOrderDraft(menus = []) {
  const [cart, setCart] = useState({});
  const [customerName, setCustomerNameState] = useState('');
  const [customerPhone, setCustomerPhoneState] = useState('');
  const [notes, setNotesState] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');

  const cartItems = useMemo(() => deriveCartItems(cart, menus), [cart, menus]);

  const { totalItems, totalAmount } = useMemo(
    () => calculateOrderTotals(cartItems),
    [cartItems]
  );

  // Memastikan menambah `delta` porsi tidak melebihi stok ayam yang tersisa. Mengembalikan pesan
  // error, atau string kosong bila boleh. Menu makanan non-ayam memakai stok umum.
  function getAddError(menu, options, delta = 1) {
    if (!menu) return '';
    if (!menu.available) return `Menu ${menu.name} sedang tidak tersedia.`;
    if (isGeneralStockMenu(menu)) {
      const remaining = getGeneralRemainingStock(menu, cartItems);
      return remaining < delta
        ? `Stok menu ${menu.name} hanya tersisa ${remaining}.`
        : '';
    }
    if (!isChickenMenu(menu)) return '';

    const part = getChickenPart(options?.chickenPart);
    if (!part) return 'Pilih bagian ayam terlebih dahulu.';

    const remaining = getRemainingPartStock(menu, part.value, cartItems);
    if (remaining < delta) {
      return remaining <= 0
        ? `Stok ayam ${part.label.toLowerCase()} untuk ${menu.name} sudah habis.`
        : `Stok ayam ${part.label.toLowerCase()} untuk ${menu.name} hanya tersisa ${remaining}.`;
    }
    return '';
  }

  // `cartKey` berupa id menu (menu biasa) atau kunci hasil buildCartKey (menu kustomisasi).
  function updateQty(cartKey, delta) {
    setError('');
    if (fieldErrors.items) {
      setFieldErrors((prev) => ({ ...prev, items: '' }));
    }
    if (delta > 0) {
      const { menuId, options } = parseCartKey(cartKey);
      const menu = menus.find((m) => String(m.id) === menuId);
      const addError = getAddError(menu, options, delta);
      if (addError) {
        setError(addError);
        return false;
      }
    }
    setCart((prev) => applyCartQuantityDelta(prev, cartKey, delta));
    return true;
  }

  // Menambah satu porsi menu dengan opsi kustomisasi (mis. dari dialog kustomisasi ayam).
  function addCustomizedItem(menu, options) {
    return updateQty(buildCartKey(menu.id, options), 1);
  }

  // Mengurangi satu porsi dari baris terakhir yang ditambahkan untuk menu tersebut.
  function decreaseMenuQty(menuId) {
    const lastKey = Object.keys(cart)
      .reverse()
      .find((key) => parseCartKey(key).menuId === String(menuId));
    if (lastKey) updateQty(lastKey, -1);
  }

  function setCustomerName(value) {
    setCustomerNameState(value);
    if (fieldErrors.customerName) {
      setFieldErrors((prev) => ({ ...prev, customerName: '' }));
    }
  }

  function setCustomerPhone(value) {
    setCustomerPhoneState(value);
    if (fieldErrors.customerPhone) {
      setFieldErrors((prev) => ({ ...prev, customerPhone: '' }));
    }
  }

  function setNotes(value) {
    setNotesState(value);
    if (fieldErrors.notes) {
      setFieldErrors((prev) => ({ ...prev, notes: '' }));
    }
  }

  function resetDraft() {
    setCart({});
    setCustomerNameState('');
    setCustomerPhoneState('');
    setNotesState('');
    setFieldErrors({});
    setError('');
  }

  function validateDraft() {
    setError('');
    const result = validateCustomerOrderInput({
      customerName,
      customerPhone,
      notes,
      items: cartItems,
    });
    if (!result.valid) {
      setFieldErrors(result.errors);
      setError(result.message);
      return false;
    }
    setFieldErrors({});
    return true;
  }

  return {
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
    resetDraft,
    validateDraft,
  };
}
