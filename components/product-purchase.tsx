"use client";

import { useState } from "react";
import { useCart } from "@/components/cart-provider";
import { ArrowIcon } from "@/components/icons";
import { MAX_QUANTITY_PER_LINE } from "@/lib/pricing";
import type { Product } from "@/lib/products";

export default function ProductPurchase({ product }: { product: Product }) {
  const { addItem } = useCart();
  const [selectedSize, setSelectedSize] = useState(product.defaultSize);
  const [quantity, setQuantity] = useState(1);

  function handleAddToBag() {
    addItem(product.id, selectedSize, quantity);
  }

  return (
    <div className="purchase-panel">
      <div className="size-field">
        <div className="size-field-heading">
          <span className="size-label">Size — {selectedSize}</span>
          <span className="size-guide">True to size</span>
        </div>
        <div className="size-options" role="radiogroup" aria-label="Select a size">
          {product.sizes.map((size) => (
            <button
              key={size}
              type="button"
              role="radio"
              aria-checked={selectedSize === size}
              className={
                selectedSize === size ? "size-option active" : "size-option"
              }
              onClick={() => setSelectedSize(size)}
            >
              {size}
            </button>
          ))}
        </div>
      </div>

      <div className="purchase-actions">
        <div className="quantity-control quantity-control-large">
          <button
            type="button"
            onClick={() => setQuantity((value) => Math.max(1, value - 1))}
            aria-label="Decrease quantity"
            disabled={quantity <= 1}
          >
            −
          </button>
          <span aria-live="polite">{quantity}</span>
          <button
            type="button"
            onClick={() =>
              setQuantity((value) => Math.min(MAX_QUANTITY_PER_LINE, value + 1))
            }
            aria-label="Increase quantity"
            disabled={quantity >= MAX_QUANTITY_PER_LINE}
          >
            +
          </button>
        </div>
        <button
          type="button"
          className="dark-button add-to-bag-button"
          onClick={handleAddToBag}
        >
          Add to bag <ArrowIcon />
        </button>
      </div>

      <p className="purchase-note">
        Made to order. Each piece is printed when you order it, so please allow
        a little extra time before it ships.
      </p>
    </div>
  );
}
