"use client";

import Image from "next/image";
import Link from "next/link";
import { useCart } from "@/components/cart-provider";
import { ArrowIcon, BagIcon, CloseIcon } from "@/components/icons";
import { formatPrice } from "@/lib/format";
import { MAX_QUANTITY_PER_LINE } from "@/lib/pricing";

export default function CartDrawer() {
  const {
    lines,
    itemCount,
    subtotal,
    isCartOpen,
    closeCart,
    updateQuantity,
    removeLine,
  } = useCart();

  if (!isCartOpen) return null;

  return (
    <div
      className="drawer-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeCart();
      }}
    >
      <aside
        className="cart-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cart-title"
      >
        <div className="drawer-heading">
          <div>
            <p className="eyebrow">Your selection</p>
            <h2 id="cart-title">
              The bag <em>({itemCount})</em>
            </h2>
          </div>
          <button
            className="icon-button close-drawer"
            onClick={closeCart}
            aria-label="Close bag"
          >
            <CloseIcon />
          </button>
        </div>

        {lines.length === 0 ? (
          <div className="empty-cart">
            <span className="empty-bag-icon">
              <BagIcon />
            </span>
            <h3>Your bag is taking a moment.</h3>
            <p>
              There is nothing here just yet. Find a piece that feels like you.
            </p>
            <button className="dark-button" onClick={closeCart}>
              Explore the collection <ArrowIcon />
            </button>
          </div>
        ) : (
          <>
            <div className="cart-lines">
              {lines.map(({ product, size, quantity }) => (
                <div className="cart-line" key={`${product.id}::${size}`}>
                  <div className="cart-thumb">
                    <Image
                      src={product.image}
                      alt={product.imageAlt}
                      fill
                      sizes="96px"
                      unoptimized
                    />
                  </div>
                  <div className="cart-line-info">
                    <h3>{product.name}</h3>
                    <span className="cart-line-variant">
                      {formatPrice(product.price)} · Size {size}
                    </span>
                    <div className="quantity-control">
                      <button
                        onClick={() => updateQuantity(product.id, size, -1)}
                        aria-label={`Remove one ${product.name} (size ${size})`}
                      >
                        −
                      </button>
                      <span>{quantity}</span>
                      <button
                        onClick={() => updateQuantity(product.id, size, 1)}
                        aria-label={`Add one ${product.name} (size ${size})`}
                        disabled={quantity >= MAX_QUANTITY_PER_LINE}
                      >
                        +
                      </button>
                    </div>
                    {quantity >= MAX_QUANTITY_PER_LINE && (
                      <span className="cart-line-limit">
                        Maximum {MAX_QUANTITY_PER_LINE} per order
                      </span>
                    )}
                    <button
                      className="cart-line-remove"
                      onClick={() => removeLine(product.id, size)}
                    >
                      Remove
                    </button>
                  </div>
                  <strong>{formatPrice(product.price * quantity)}</strong>
                </div>
              ))}
            </div>
            <div className="cart-summary">
              <div>
                <span>Subtotal</span>
                <strong>{formatPrice(subtotal)}</strong>
              </div>
              <p>Delivery is calculated at checkout.</p>
              <Link
                className="dark-button checkout-button"
                href="/checkout"
                onClick={closeCart}
              >
                Checkout <ArrowIcon />
              </Link>
            </div>
          </>
        )}
      </aside>
    </div>
  );
}
