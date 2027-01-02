"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import styles from "./landing-v2.module.css";
import { ArrowIcon } from "./landing-v2-arrow";

const navLinks = (
  <>
    <a href="#products">Products</a>
    <a href="#services">Services</a>
    <Link href="/about">About</Link>
  </>
);

export function LandingV2Header() {
  const detailsRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const menu = detailsRef.current;
    if (!menu) return;

    const onClick = (event: MouseEvent) => {
      const target = event.target;
      if (
        !(target instanceof Node) ||
        !menu.contains(target) ||
        (target instanceof Element && target.closest("a"))
      ) {
        menu.open = false;
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && menu.open) {
        menu.open = false;
        menu.querySelector("summary")?.focus();
      }
    };

    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  return (
    <header className={`${styles.wrap} ${styles.header}`}>
      <Link className={styles.brand} href="/" aria-label="KasiTek Labs home">
        <Image src="/logo.png" alt="" width={32} height={32} />
        KasiTek Labs
      </Link>
      <nav className={styles.nav} aria-label="Main navigation">
        {navLinks}
        <Link className={`${styles.btn} ${styles.headerBtn}`} href="/contact">
          Get in touch <ArrowIcon />
        </Link>
      </nav>
      <details className={styles.details} ref={detailsRef}>
        <summary>Menu</summary>
        <nav className={styles.nav} aria-label="Mobile navigation">
          {navLinks}
          <Link className={`${styles.btn} ${styles.headerBtn}`} href="/contact">
            Get in touch <ArrowIcon />
          </Link>
        </nav>
      </details>
    </header>
  );
}
