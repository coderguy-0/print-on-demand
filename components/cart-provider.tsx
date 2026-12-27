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
  isCartOpen: boolean;
  openCart: () => void;
  closeCart: () => void;
  addItem: (productId: string, size: string, quantity?: number) => void;
  updateQuantity: (productId: string, size: string, change: number) => void;
  removeLine: (productId: string, size: string) => void;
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
          setCart(parsed.filter(isValidCartLine));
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
                ? { ...line, quantity: line.quantity + quantity }
                : line,
            )
          : [...current, { productId, size, quantity }];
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
              ? { ...line, quantity: line.quantity + change }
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

  const lines = useMemo<CartLineWithProduct[]>(() => {
    const resolved: CartLineWithProduct[] = [];
    for (const line of cart) {
      const product = getProductById(line.productId);
      if (product) resolved.push({ ...line, product });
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
      isCartOpen,
      openCart,
      closeCart,
      addItem,
      updateQuantity,
      removeLine,
    }),
    [
      lines,
      itemCount,
      subtotal,
      isCartOpen,
      openCart,
      closeCart,
      addItem,
      updateQuantity,
      removeLine,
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
