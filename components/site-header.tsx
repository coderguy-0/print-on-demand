"use client";

import { useState } from "react";
import Link from "next/link";
import { useCart } from "@/components/cart-provider";
import { ArrowIcon, BagIcon } from "@/components/icons";
import { SUPPORT_EMAIL } from "@/lib/site";

export default function SiteHeader() {
  const { itemCount, openCart } = useCart();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  function closeMobileMenu() {
    setMobileMenuOpen(false);
  }

  return (
    <>
      <div className="announcement-bar">
        <span>Thoughtful pieces. Everyday presence.</span>
        <span className="announcement-right">Made to feel like you.</span>
      </div>

      <header className="site-header">
        <button
          className="mobile-menu-button icon-button"
          aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
          aria-expanded={mobileMenuOpen}
          onClick={() => setMobileMenuOpen((open) => !open)}
        >
          <span
            className={
              mobileMenuOpen ? "menu-lines menu-lines-open" : "menu-lines"
            }
          >
            <i />
            <i />
          </span>
        </button>

        <nav className="desktop-nav" aria-label="Main navigation">
          <Link href="/#collection">Shop</Link>
          <Link href="/#story">Our approach</Link>
          <Link href="/#journal">Journal</Link>
        </nav>

        <Link className="wordmark" href="/" aria-label="Still Form Studio home">
          <span>STILL FORM</span>
          <small>STUDIO · INDIA</small>
        </Link>

        <div className="header-actions">
          <a className="account-link" href={`mailto:${SUPPORT_EMAIL}`}>
            Contact
          </a>
          <button
            className="bag-button icon-button"
            aria-label={`Open shopping bag, ${itemCount} items`}
            onClick={openCart}
          >
            <BagIcon />
            <span>Bag ({itemCount})</span>
          </button>
        </div>
      </header>

      {mobileMenuOpen && (
        <nav className="mobile-menu" aria-label="Mobile navigation">
          <Link href="/#collection" onClick={closeMobileMenu}>
            Shop collection <ArrowIcon />
          </Link>
          <Link href="/#story" onClick={closeMobileMenu}>
            Our approach <ArrowIcon />
          </Link>
          <Link href="/#journal" onClick={closeMobileMenu}>
            Journal <ArrowIcon />
          </Link>
          <a href={`mailto:${SUPPORT_EMAIL}`} onClick={closeMobileMenu}>
            Contact <ArrowIcon />
          </a>
        </nav>
      )}
    </>
  );
}
