"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { MAX_QUANTITY_PER_LINE } from "@/lib/pricing";
import { getProductById, type Product } from "@/lib/products";

export type CartLine = {
  productId: string;
  size: string;
  quantity: number;
};

export type CartLineWithProduct = CartLine & { product: Product };

type CartContextValue = {
  lines: CartLineWithProduct[];
  itemCount: number;
  subtotal: number;
  /** False until the saved cart has been read from this device. */
  isReady: boolean;
  isCartOpen: boolean;
  openCart: () => void;
  closeCart: () => void;
  addItem: (productId: string, size: string, quantity?: number) => void;
  updateQuantity: (productId: string, size: string, change: number) => void;
  removeLine: (productId: string, size: string) => void;
  clearCart: () => void;
};

const CartContext = createContext<CartContextValue | null>(null);

const STORAGE_KEY = "still-form-cart";

function lineKey(productId: string, size: string) {
  return `${productId}::${size}`;
}

function isValidCartLine(value: unknown): value is CartLine {
  if (typeof value !== "object" || value === null) return false;
  const line = value as Record<string, unknown>;
  return (
    typeof line.productId === "string" &&
    typeof line.size === "string" &&
    typeof line.quantity === "number" &&
    Number.isFinite(line.quantity) &&
    line.quantity > 0
  );
}

/** Keep a line quantity a whole number within what one order may contain. */
function clampQuantity(quantity: number): number {
  return Math.min(MAX_QUANTITY_PER_LINE, Math.max(1, Math.floor(quantity)));
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<CartLine[]>([]);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [hasLoadedCart, setHasLoadedCart] = useState(false);

  useEffect(() => {
    try {
      const savedCart = window.localStorage.getItem(STORAGE_KEY);
      if (savedCart) {
        const parsed: unknown = JSON.parse(savedCart);
        if (Array.isArray(parsed)) {
          setCart(
            parsed.filter(isValidCartLine).map((line) => ({
              productId: line.productId,
              size: line.size,
              quantity: clampQuantity(line.quantity),
            })),
          );
        }
      }
    } catch {
      window.localStorage.removeItem(STORAGE_KEY);
    } finally {
      setHasLoadedCart(true);
    }
  }, []);

  useEffect(() => {
    if (hasLoadedCart) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cart));
    }
  }, [cart, hasLoadedCart]);

  const openCart = useCallback(() => setIsCartOpen(true), []);
  const closeCart = useCallback(() => setIsCartOpen(false), []);

  const addItem = useCallback(
    (productId: string, size: string, quantity = 1) => {
      setCart((current) => {
        const existing = current.find(
          (line) => line.productId === productId && line.size === size,
        );
        return existing
          ? current.map((line) =>
              line.productId === productId && line.size === size
                ? { ...line, quantity: clampQuantity(line.quantity + quantity) }
                : line,
            )
          : [...current, { productId, size, quantity: clampQuantity(quantity) }];
      });
      setIsCartOpen(true);
    },
    [],
  );

  const updateQuantity = useCallback(
    (productId: string, size: string, change: number) => {
      setCart((current) =>
        current
          .map((line) =>
            line.productId === productId && line.size === size
              ? {
                  ...line,
                  quantity: Math.min(
                    MAX_QUANTITY_PER_LINE,
                    line.quantity + change,
                  ),
                }
              : line,
          )
          .filter((line) => line.quantity > 0),
      );
    },
    [],
  );

  const removeLine = useCallback((productId: string, size: string) => {
    setCart((current) =>
      current.filter(
        (line) => !(line.productId === productId && line.size === size),
      ),
    );
  }, []);

  const clearCart = useCallback(() => setCart([]), []);

  // Saved lines can outlive the catalogue: skip any whose product or size is
  // no longer sold, so the bag only ever shows what can actually be ordered.
  const lines = useMemo<CartLineWithProduct[]>(() => {
    const resolved: CartLineWithProduct[] = [];
    for (const line of cart) {
      const product = getProductById(line.productId);
      if (product && product.sizes.includes(line.size)) {
        resolved.push({ ...line, product });
      }
    }
    return resolved;
  }, [cart]);

  const itemCount = useMemo(
    () => lines.reduce((sum, line) => sum + line.quantity, 0),
    [lines],
  );

  const subtotal = useMemo(
    () => lines.reduce((sum, line) => sum + line.product.price * line.quantity, 0),
    [lines],
  );

  const value = useMemo<CartContextValue>(
    () => ({
      lines,
      itemCount,
      subtotal,
      isReady: hasLoadedCart,
      isCartOpen,
      openCart,
      closeCart,
      addItem,
      updateQuantity,
      removeLine,
      clearCart,
    }),
    [
      lines,
      itemCount,
      subtotal,
      hasLoadedCart,
      isCartOpen,
      openCart,
      closeCart,
      addItem,
      updateQuantity,
      removeLine,
      clearCart,
    ],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error("useCart must be used within a CartProvider");
  }
  return context;
}

export { lineKey };
