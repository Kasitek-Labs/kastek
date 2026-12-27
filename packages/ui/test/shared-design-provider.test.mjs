import assert from "node:assert/strict";
import test from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import {
  DEFAULT_SHARED_APPEARANCE,
  SHARED_DESIGN_ACCENTS,
  SharedDesignProvider,
  clearSharedDesignStorage,
  getSystemPrefersReducedMotion,
  normalizeSharedAppearance,
  readSharedDesignStorage,
  resolveSharedDesignMotion,
  resolveSharedDesignStoragePrefix,
  resolveSharedTheme,
  sharedDesignStorageKeys,
  sharedSizeToRem,
  useDesignKit,
  useOptionalDesignKit,
  useSharedDesignContext,
  writeSharedDesignStorage,
} from "@kasitek-labs/ui/design-provider";
import { useDesignPilotKit } from "@kasitek-labs/ui/pilot-kit";
import {
  SHARED_DESIGN_PORTAL_ROOT_ATTR,
  acquireSharedDesignPortal,
  releaseSharedDesignPortal,
  sharedDesignPortalState,
} from "../dist/design-portal.js";

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

test("shared appearance defaults preserve existing provider defaults and validate input", () => {
  assert.deepEqual(SHARED_DESIGN_ACCENTS, [
    "teal",
    "nexus",
    "spectra",
    "ripple",
    "vessel",
  ]);
  assert.deepEqual({ ...DEFAULT_SHARED_APPEARANCE }, {
    theme: "system",
    accent: "teal",
    density: "comfortable",
    uiSize: 14,
    contentSize: 15,
    codeSize: 13,
    contrast: "system",
    motion: "system",
  });

  const normalized = normalizeSharedAppearance({
    mode: "dark",
    accent: "spectra",
    density: "compact",
    uiSize: "99",
    contentSize: 2,
    codeSize: Number.NaN,
    contrast: "high",
    reduceMotion: true,
  });
  assert.deepEqual(normalized, {
    theme: "dark",
    accent: "spectra",
    density: "compact",
    uiSize: 24,
    contentSize: 11,
    codeSize: 13,
    contrast: "high",
    motion: "reduce",
  });

  const base = {
    ...DEFAULT_SHARED_APPEARANCE,
    theme: "light",
    accent: "vessel",
    density: "compact",
    contrast: "normal",
    motion: "reduce",
  };
  assert.deepEqual(
    normalizeSharedAppearance(
      {
        theme: "neon",
        accent: "blue",
        density: "dense",
        uiSize: "not-a-number",
        contrast: "extreme",
        motion: "slow",
      },
      base,
    ),
    {
      theme: "light",
      accent: "vessel",
      density: "compact",
      uiSize: 14,
      contentSize: 15,
      codeSize: 13,
      contrast: "normal",
      motion: "reduce",
    },
  );
  assert.deepEqual(normalizeSharedAppearance(null), {
    ...DEFAULT_SHARED_APPEARANCE,
  });

  assert.equal(resolveSharedTheme("system", true), "dark");
  assert.equal(resolveSharedTheme("system", false), "light");
  assert.equal(resolveSharedTheme("light", true), "light");
  assert.equal(resolveSharedTheme("dark", false), "dark");
  assert.equal(resolveSharedDesignMotion("system", false), "system");
  assert.equal(resolveSharedDesignMotion("system", true), "reduce");
  assert.equal(resolveSharedDesignMotion("reduce", false), "reduce");
  assert.equal(getSystemPrefersReducedMotion(), false);
  assert.equal(sharedSizeToRem(14), "0.875rem");
});

test("shared appearance storage is namespaced, validated, legacy-aware and failure tolerant", () => {
  assert.equal(resolveSharedDesignStoragePrefix({}), "kasitek-");
  assert.equal(
    resolveSharedDesignStoragePrefix({ storageNamespace: "spectra" }),
    "kasitek-spectra-",
  );
  assert.equal(
    resolveSharedDesignStoragePrefix({ storagePrefix: "custom" }),
    "custom-",
  );
  assert.equal(
    resolveSharedDesignStoragePrefix({
      storageNamespace: "spectra",
      storagePrefix: "custom-",
    }),
    "custom-",
  );
  const keys = sharedDesignStorageKeys("kasitek-spectra-");
  assert.deepEqual(keys, {
    theme: "kasitek-spectra-theme",
    accent: "kasitek-spectra-accent",
    density: "kasitek-spectra-density",
    uiSize: "kasitek-spectra-ui-size",
    contentSize: "kasitek-spectra-content-size",
    codeSize: "kasitek-spectra-code-size",
    contrast: "kasitek-spectra-contrast",
    motion: "kasitek-spectra-motion",
    legacyReduceMotion: "kasitek-spectra-pref-reduce-motion",
  });

  const storage = memoryStorage();
  const options = { persist: true, storageNamespace: "spectra", storage };
  assert.deepEqual(readSharedDesignStorage(options), {});
  writeSharedDesignStorage(
    {
      theme: "dark",
      accent: "spectra",
      density: "compact",
      uiSize: 18,
      contentSize: 20,
      codeSize: 16,
      contrast: "high",
      motion: "reduce",
    },
    options,
  );
  assert.equal(storage.map.get("kasitek-spectra-theme"), "dark");
  assert.equal(storage.map.get("kasitek-spectra-ui-size"), "18");
  assert.deepEqual(readSharedDesignStorage(options), {
    theme: "dark",
    accent: "spectra",
    density: "compact",
    uiSize: 18,
    contentSize: 20,
    codeSize: 16,
    contrast: "high",
    motion: "reduce",
  });
  clearSharedDesignStorage(options);
  assert.equal(storage.map.size, 0);

  writeSharedDesignStorage({ ...DEFAULT_SHARED_APPEARANCE }, {
    persist: false,
    storage,
  });
  assert.equal(storage.map.size, 0);

  const legacy = memoryStorage({
    "kasitek-spectra-pref-reduce-motion": "1",
  });
  assert.deepEqual(
    readSharedDesignStorage({
      persist: true,
      storageNamespace: "spectra",
      storage: legacy,
    }),
    { motion: "reduce" },
  );

  const malformed = memoryStorage({
    "kasitek-spectra-theme": "neon",
    "kasitek-spectra-accent": "blue",
    "kasitek-spectra-density": "dense",
    "kasitek-spectra-ui-size": "nope",
    "kasitek-spectra-content-size": "999",
    "kasitek-spectra-contrast": "extreme",
    "kasitek-spectra-motion": "slow",
  });
  assert.deepEqual(
    readSharedDesignStorage({
      persist: true,
      storageNamespace: "spectra",
      storage: malformed,
    }),
    { contentSize: 24 },
  );

  const broken = {
    getItem() {
      throw new Error("denied");
    },
    setItem() {
      throw new Error("denied");
    },
    removeItem() {
      throw new Error("denied");
    },
  };
  assert.deepEqual(readSharedDesignStorage({ persist: true, storage: broken }), {});
  assert.doesNotThrow(() =>
    writeSharedDesignStorage(
      { ...DEFAULT_SHARED_APPEARANCE },
      { persist: true, storage: broken },
    ),
  );
  assert.doesNotThrow(() =>
    clearSharedDesignStorage({ persist: true, storage: broken }),
  );
});

function ContextProbe() {
  const shared = useSharedDesignContext();
  return h("div", {
    "data-probe": "true",
    "data-accent": shared?.appearance.accent,
    "data-theme": shared?.appearance.theme,
    "data-resolved": shared?.resolvedTheme,
    "data-density": shared?.appearance.density,
    "data-contrast": shared?.appearance.contrast,
    "data-motion": shared?.appearance.motion,
    "data-effective-motion": shared?.effectiveAppearance.motion,
    "data-ui-size": shared?.appearance.uiSize,
    "data-default-accent": shared?.defaults.accent,
    "data-portal": String(Boolean(shared?.portalContainer)),
  });
}

test("SharedDesignProvider maps full appearance props and context additively", () => {
  const defaults = render(h(SharedDesignProvider, null, h(ContextProbe)));
  const defaultsRoot = defaults.slice(0, defaults.indexOf(">") + 1);
  assert.match(defaults, /class="kt-design[^"]*"/);
  assert.match(defaults, /data-mode="light"/);
  assert.match(defaults, /data-accent="teal"/);
  assert.match(defaults, /data-density="comfortable"/);
  assert.doesNotMatch(defaultsRoot, /data-contrast=/);
  assert.doesNotMatch(defaultsRoot, /data-motion=/);
  assert.match(defaults, /--kt-ui:0.875rem/);
  assert.match(defaults, /data-default-accent="teal"/);
  assert.match(defaults, /data-effective-motion="system"/);

  const html = render(
    h(
      SharedDesignProvider,
      {
        theme: "dark",
        accent: "spectra",
        density: "compact",
        uiSize: 18,
        contentSize: 20,
        codeSize: 16,
        contrast: "high",
        motion: "reduce",
      },
      h(ContextProbe),
    ),
  );
  assert.match(html, /data-mode="dark"/);
  assert.match(html, /data-accent="spectra"/);
  assert.match(html, /data-density="compact"/);
  assert.match(html, /data-contrast="high"/);
  assert.match(html, /data-motion="reduce"/);
  assert.match(html, /--kt-ui:1.125rem/);
  assert.match(html, /--kt-content:1.25rem/);
  assert.match(html, /--kt-code:1rem/);
  assert.match(html, /data-theme="dark"/);
  assert.match(html, /data-resolved="dark"/);
  assert.match(html, /data-motion="reduce"/);
  assert.match(html, /data-effective-motion="reduce"/);
  assert.match(html, /data-ui-size="18"/);
  assert.match(html, /data-portal="false"/);

  const system = render(
    h(SharedDesignProvider, { theme: "system" }, h(ContextProbe)),
  );
  assert.match(system, /data-mode="light"/);
  assert.match(system, /data-resolved="light"/);

  const controlled = render(
    h(
      SharedDesignProvider,
      {
        value: { accent: "ripple", density: "compact", theme: "dark" },
        onChange: () => {},
      },
      h(ContextProbe),
    ),
  );
  assert.match(controlled, /data-accent="ripple"/);
  assert.match(controlled, /data-density="compact"/);
  assert.match(controlled, /data-mode="dark"/);
});

test("SharedDesignProvider keeps SSR initial state deterministic before effects sync preferences", () => {
  const originalWindow = globalThis.window;
  let matchMediaCalls = 0;
  let storageReads = 0;
  const stored = {
    "kasitek-ssr-theme": "dark",
    "kasitek-ssr-accent": "spectra",
    "kasitek-ssr-ui-size": "20",
  };
  const storage = {
    getItem(key) {
      storageReads += 1;
      return stored[key] ?? null;
    },
    setItem() {},
    removeItem() {},
  };
  globalThis.window = {
    matchMedia(query) {
      matchMediaCalls += 1;
      return {
        matches: query.includes("dark") || query.includes("reduce"),
        addEventListener() {},
        removeEventListener() {},
      };
    },
  };

  try {
    const html = render(
      h(
        SharedDesignProvider,
        {
          persist: true,
          storage,
          storageNamespace: "ssr",
          theme: "system",
          motion: "system",
        },
        h(ContextProbe),
      ),
    );
    assert.equal(matchMediaCalls, 0);
    assert.equal(storageReads, 0);
    assert.match(html, /data-mode="light"/);
    assert.match(html, /data-resolved="light"/);
    assert.match(html, /data-theme="system"/);
    assert.match(html, /data-accent="teal"/);
    assert.match(html, /data-ui-size="14"/);
    assert.match(html, /data-motion="system"/);
    assert.match(html, /data-effective-motion="system"/);
  } finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
});

test("SharedDesignProvider forwards tenantBrand to the design root and preserves accent precedence", () => {
  const vessel = render(
    h(
      SharedDesignProvider,
      {
        accent: "vessel",
        tenantBrand: {
          id: "tenant-a",
          accent: { light: "#176b4b", dark: "#bce8c9" },
        },
        "data-product": "agency",
      },
      h(ContextProbe),
    ),
  );
  assert.match(vessel, /data-accent="vessel"/);
  assert.match(vessel, /data-tenant-accent="custom"/);
  assert.match(vessel, /--kt-accent:light-dark\(#176b4b, #bce8c9\)/);
  assert.match(vessel, /data-product="agency"/);

  const teal = render(
    h(
      SharedDesignProvider,
      {
        accent: "teal",
        tenantBrand: { accent: "#176b4b" },
      },
      h(ContextProbe),
    ),
  );
  assert.match(teal, /data-accent="teal"/);
  assert.doesNotMatch(teal, /data-tenant-accent=/);
  assert.doesNotMatch(teal, /--kt-accent:/);
});

function KitProbe() {
  const kit = useDesignKit();
  const legacy = useDesignPilotKit();
  const optional = useOptionalDesignKit();
  return h("div", {
    "data-kit-button": String(Boolean(kit.Button)),
    "data-legacy-button": String(Boolean(legacy?.Button)),
    "data-optional-button": String(Boolean(optional?.Button)),
    "data-same-kit": String(legacy === kit && optional === kit),
  });
}

function LegacyKitProbe() {
  const kit = useDesignPilotKit();
  return h("div", { "data-has-kit": String(Boolean(kit)) });
}

test("canonical design kit hook is non-nullable while legacy hook stays optional", () => {
  const inside = render(h(SharedDesignProvider, null, h(KitProbe)));
  assert.match(inside, /data-kit-button="true"/);
  assert.match(inside, /data-legacy-button="true"/);
  assert.match(inside, /data-optional-button="true"/);
  assert.match(inside, /data-same-kit="true"/);

  assert.match(render(h(LegacyKitProbe)), /data-has-kit="false"/);
  assert.throws(
    () => render(h(KitProbe)),
    /useDesignKit must be used within SharedDesignProvider or DesignKitContext\.Provider/,
  );
});

test("shared portal helper mirrors appearance on one ref-counted root", () => {
  const originalDocument = globalThis.document;
  const created = [];
  const body = {
    appendChild(element) {
      element.isConnected = true;
      created.push(element);
      return element;
    },
  };
  const makeElement = () => ({
    className: "",
    dataset: {},
    attrs: {},
    isConnected: false,
    style: {
      values: {},
      colorScheme: "",
      setProperty(name, value) {
        this.values[name] = value;
      },
      removeProperty(name) {
        delete this.values[name];
      },
      getPropertyValue(name) {
        return this.values[name] ?? "";
      },
    },
    setAttribute(name, value) {
      this.attrs[name] = value;
    },
    removeAttribute(name) {
      delete this.attrs[name];
    },
    remove() {
      this.isConnected = false;
    },
  });
  globalThis.document = {
    body,
    createElement() {
      return makeElement();
    },
  };

  try {
    const ownerA = Symbol("a");
    const ownerB = Symbol("b");
    const dark = normalizeSharedAppearance({
      theme: "dark",
      accent: "spectra",
      density: "compact",
      uiSize: 18,
      contentSize: 20,
      codeSize: 16,
      contrast: "high",
      motion: "reduce",
    });
    const light = normalizeSharedAppearance({
      theme: "light",
      accent: "vessel",
      density: "comfortable",
    });

    const scopeA = {
      className: "product-a public-surface",
      style: {
        "--kt-accent": "light-dark(#176b4b, #bce8c9)",
        "--kt-ui": "1.2rem",
        "--custom-gap": "2rem",
        marginTop: "4px",
      },
      attributes: {
        "data-product": "agency",
        dir: "ltr",
        "data-shared-design-portal": "false",
        "data-mode": "dark",
      },
    };
    const scopeB = {
      className: "product-b",
      style: {
        "--kt-accent": "light-dark(#654321, #fedcba)",
        "--other": "1px",
      },
      attributes: {
        "data-product": "spectra",
        "data-tenant-accent": "partial",
      },
    };

    const root = acquireSharedDesignPortal(ownerA, dark, "dark", scopeA);
    assert.ok(root);
    assert.equal(root.className, "kt-design product-a public-surface");
    assert.equal(root.attrs[SHARED_DESIGN_PORTAL_ROOT_ATTR], "");
    assert.equal(root.attrs["data-shared-design-portal"], "true");
    assert.equal(root.attrs["data-product"], "agency");
    assert.equal(root.attrs.dir, "ltr");
    assert.equal(root.attrs["data-mode"], undefined);
    assert.equal(root.dataset.mode, "dark");
    assert.equal(root.dataset.accent, "spectra");
    assert.equal(root.dataset.density, "compact");
    assert.equal(root.dataset.contrast, "high");
    assert.equal(root.dataset.motion, "reduce");
    assert.equal(root.style.values["--kt-ui"], "1.2rem");
    assert.equal(root.style.values["--kt-content"], "1.25rem");
    assert.equal(root.style.values["--kt-code"], "1rem");
    assert.equal(
      root.style.values["--kt-accent"],
      "light-dark(#176b4b, #bce8c9)",
    );
    assert.equal(root.style.values["--custom-gap"], "2rem");
    assert.equal(root.style.values["margin-top"], "4px");
    assert.equal(root.style.colorScheme, "dark");
    assert.equal(sharedDesignPortalState().ownerCount, 1);

    const second = acquireSharedDesignPortal(ownerB, light, "light", scopeB);
    assert.equal(second, root);
    assert.equal(sharedDesignPortalState().ownerCount, 2);
    assert.equal(root.className, "kt-design product-b");
    assert.equal(root.attrs["data-product"], "spectra");
    assert.equal(root.attrs["data-tenant-accent"], "partial");
    assert.equal(root.attrs.dir, undefined);
    assert.equal(root.dataset.mode, "light");
    assert.equal(root.dataset.accent, "vessel");
    assert.equal(root.dataset.density, "comfortable");
    assert.equal(root.dataset.contrast, undefined);
    assert.equal(root.dataset.motion, undefined);
    assert.equal(
      root.style.values["--kt-accent"],
      "light-dark(#654321, #fedcba)",
    );
    assert.equal(root.style.values["--kt-ui"], "0.875rem");
    assert.equal(root.style.values["--other"], "1px");
    assert.equal(root.style.values["--custom-gap"], undefined);
    assert.equal(root.style.values["margin-top"], undefined);
    assert.equal(root.style.colorScheme, "light");

    acquireSharedDesignPortal(
      ownerA,
      normalizeSharedAppearance({ ...dark, accent: "ripple" }),
      "dark",
    );
    assert.equal(root.dataset.accent, "vessel");
    assert.equal(root.className, "kt-design product-b");

    releaseSharedDesignPortal(ownerB);
    assert.equal(sharedDesignPortalState().ownerCount, 1);
    assert.equal(root.dataset.accent, "ripple");
    assert.equal(root.dataset.mode, "dark");
    assert.equal(root.className, "kt-design product-a public-surface");
    assert.equal(root.attrs["data-product"], "agency");
    assert.equal(root.attrs.dir, "ltr");
    assert.equal(root.attrs["data-tenant-accent"], undefined);
    assert.equal(
      root.style.values["--kt-accent"],
      "light-dark(#176b4b, #bce8c9)",
    );
    assert.equal(root.style.values["--kt-ui"], "1.2rem");
    assert.equal(root.style.values["--custom-gap"], "2rem");
    assert.equal(root.style.values["--other"], undefined);

    releaseSharedDesignPortal(ownerA);
    assert.equal(sharedDesignPortalState().root, null);
    assert.equal(sharedDesignPortalState().ownerCount, 0);
    assert.equal(root.isConnected, false);
  } finally {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});
