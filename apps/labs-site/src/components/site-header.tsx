"use client";
import Image from "next/image";
import Link from "next/link";
import { useRef, useState } from "react";
import styles from "./landing/homepage.module.css";

export function SiteBrand() {
  return (
    <Link className={styles.brand} href="/" aria-label="KasiTek Labs home">
      <Image src="/logo.png" alt="" width={30} height={30} />
      KasiTek Labs
    </Link>
  );
}

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLButtonElement>(null);
  return (
    <header className={styles.top}>
      <nav
        className={`${styles.nav} ${styles.wrap}`}
        aria-label="Main navigation"
        onKeyDown={(e) => {
          if (e.key === "Escape" && open) {
            setOpen(false);
            menu.current?.focus();
          }
        }}
      >
        <SiteBrand />
        <div
          id="navlinks"
          className={`${styles.navlinks} ${open ? styles.visible : ""}`}
        >
          <Link href="/#products" onClick={() => setOpen(false)}>
            Products
          </Link>
          <Link href="/#services" onClick={() => setOpen(false)}>
            Services
          </Link>
          <Link href="/playground" onClick={() => setOpen(false)}>
            Playground
          </Link>
          <Link href="/pricing" onClick={() => setOpen(false)}>
            Plans
          </Link>
          <Link href="/about" onClick={() => setOpen(false)}>
            About
          </Link>
          <Link
            href="/contact"
            className={styles.mobileOnly}
            onClick={() => setOpen(false)}
          >
            Contact
          </Link>
        </div>
        <Link className={styles.btn} href="/contact">
          Get in touch <span aria-hidden="true">↗</span>
        </Link>
        <button
          className={styles.menu}
          ref={menu}
          aria-controls="navlinks"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? "Close" : "Menu"}
        </button>
      </nav>
    </header>
  );
}
