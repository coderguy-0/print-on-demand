"use client";

import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useCart } from "@/components/cart-provider";
import { ArrowIcon } from "@/components/icons";
import { formatPrice } from "@/lib/format";
import type { Product } from "@/lib/products";

type StorefrontProps = { products: Product[] };
type Filter = "All pieces" | "Clothing" | "Accessories";

export default function Storefront({ products }: StorefrontProps) {
  const { addItem } = useCart();
  const [filter, setFilter] = useState<Filter>("All pieces");

  const visibleProducts = useMemo(
    () =>
      filter === "All pieces"
        ? products
        : products.filter((product) => product.category === filter),
    [filter, products],
  );

  function handleQuickAdd(product: Product) {
    addItem(product.id, product.defaultSize, 1);
  }

  return (
    <main>
      <section className="hero" id="top" aria-labelledby="hero-title">
        <div className="hero-copy">
          <p className="eyebrow">A STUDY IN EVERYDAY FORM · VOL. 01</p>
          <h1 id="hero-title">
            Less, but<br />
            <em>more</em> meaning.
          </h1>
          <p className="hero-description">
            Everyday pieces, thoughtfully considered. Designed to become part of
            your own expression.
          </p>
          <a className="text-link hero-link" href="#collection">
            Discover the collection <ArrowIcon />
          </a>
          <div className="hero-index">
            <span>01</span>
            <span className="index-rule" />
            <span>04</span>
          </div>
        </div>
        <div className="hero-visual">
          <Image
            src="https://images.unsplash.com/photo-1529139574466-a303027c1d8b?auto=format&fit=crop&w=1600&q=90"
            alt="Editorial fashion portrait in understated neutral styling"
            fill
            priority
            sizes="(max-width: 760px) 100vw, 55vw"
            unoptimized
            className="hero-image"
          />
          <div className="hero-image-note">
            <span>THE STILL FORM EDIT</span>
            <span>01 / 26</span>
          </div>
        </div>
        <div className="hero-bottomline">
          <span>FORM FOLLOWS FEELING</span>
          <span>EST. 2026</span>
        </div>
      </section>

      <section className="intro-strip" id="story">
        <p className="eyebrow">OUR POINT OF VIEW</p>
        <p className="intro-statement">
          Not made for the moment.
          <br />
          Made to <em>move with you.</em>
        </p>
        <p className="intro-support">
          We believe the most personal things are often the simplest. A quieter
          wardrobe, a clearer point of view, and room to make it your own.
        </p>
      </section>

      <section className="collection-section" id="collection">
        <div className="section-heading">
          <div>
            <p className="eyebrow">THE FIRST EDIT · 001</p>
            <h2>
              Considered <em>essentials.</em>
            </h2>
          </div>
          <p className="section-aside">
            A small collection of everyday forms.
            <br />
            Built around how you choose to live.
          </p>
        </div>

        <div className="collection-toolbar">
          <div className="filter-tabs" role="group" aria-label="Filter products">
            {(["All pieces", "Clothing", "Accessories"] as Filter[]).map(
              (item) => (
                <button
                  key={item}
                  className={filter === item ? "filter-tab active" : "filter-tab"}
                  onClick={() => setFilter(item)}
                  aria-pressed={filter === item}
                >
                  {item}
                </button>
              ),
            )}
          </div>
          <span className="piece-count">
            {visibleProducts.length.toString().padStart(2, "0")} PIECES
          </span>
        </div>

        <div className="product-grid">
          {visibleProducts.map((product, index) => (
            <article className="product-card" key={product.id}>
              <Link
                href={`/products/${product.id}`}
                className="product-image-wrap"
                style={{ backgroundColor: product.tone }}
                aria-label={`View ${product.name}`}
              >
                <Image
                  src={product.image}
                  alt={product.imageAlt}
                  fill
                  sizes="(max-width: 640px) 50vw, (max-width: 1000px) 33vw, 25vw"
                  unoptimized
                  className="product-image"
                />
                {product.label && (
                  <span className="product-label">{product.label}</span>
                )}
              </Link>
              <button
                className="quick-add"
                onClick={() => handleQuickAdd(product)}
                aria-label={`Add ${product.name} (size ${product.defaultSize}) to bag`}
              >
                <span>Quick add</span>
                <span>+</span>
              </button>
              <div className="product-meta">
                <div>
                  <h3>
                    <Link href={`/products/${product.id}`}>{product.name}</Link>
                  </h3>
                  <p>{product.category} · One considered essential</p>
                </div>
                <span className="product-price">
                  {formatPrice(product.price)}
                </span>
              </div>
              <p className="product-description">{product.description}</p>
              <span className="product-number">
                0{index + 1} / STILL FORM OBJECTS
              </span>
            </article>
          ))}
        </div>
        <div className="collection-footer">
          <span>THE BEGINNING OF SOMETHING PERSONAL.</span>
          <span>MORE PIECES, IN GOOD TIME.</span>
        </div>
      </section>

      <section className="manifesto" id="journal">
        <div className="manifesto-image">
          <Image
            src="https://images.unsplash.com/photo-1441986300917-64674bd600d8?auto=format&fit=crop&w=1400&q=85"
            alt="Minimal, light-filled fashion studio interior"
            fill
            sizes="(max-width: 760px) 100vw, 50vw"
            unoptimized
            className="manifesto-photo"
          />
          <span className="manifesto-image-label">A SPACE TO BE YOURSELF</span>
        </div>
        <div className="manifesto-copy">
          <p className="eyebrow">A NOTE FROM THE STUDIO</p>
          <h2>
            Make space
            <br />
            for <em>yourself.</em>
          </h2>
          <p>
            Still Form Studio is an exploration of everyday design — pared back,
            expressive, and open to interpretation. We make the canvas. You make
            it yours.
          </p>
          <a className="text-link" href="mailto:hello@stillformstudio.in">
            A little more about us <ArrowIcon />
          </a>
          <span className="manifesto-mark">S/F—001</span>
        </div>
      </section>

      <section className="closing-note">
        <p className="eyebrow">STILL FORM STUDIO · INDIA</p>
        <p>
          Wear what <em>feels like you.</em>
        </p>
        <a href="#collection" aria-label="Back to collection">
          <ArrowIcon diagonal />
        </a>
      </section>
    </main>
  );
}
