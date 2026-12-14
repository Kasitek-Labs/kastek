"use client";
import { useRef, useState } from "react";
import Image from "next/image";
import type { products } from "./products";
type Step = (typeof products)[number]["steps"][number];
export function Preview({ step }: { step: Step }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const image = (
    <Image
      src={step.image}
      alt={step.label + " preview"}
      width={1280}
      height={800}
      unoptimized
    />
  );
  return (
    <>
      <button
        type="button"
        className="shot"
        aria-label={"Enlarge " + step.label + " preview"}
        onClick={() => dialog.current?.showModal()}
      >
        {image}
      </button>
      <dialog ref={dialog} aria-label={step.label + " preview"}>
        <button type="button" onClick={() => dialog.current?.close()}>
          Close ×
        </button>
        {image}
      </dialog>
    </>
  );
}
export function Tour({ steps, caption }: { steps: Step[]; caption: string }) {
  const [selected, setSelected] = useState(0);
  const step = steps[selected];
  return (
    <div className="tour">
      <div>
        {steps.map((item, i) => (
          <button
            type="button"
            className="step"
            key={item.label}
            aria-pressed={selected === i}
            onClick={() => setSelected(i)}
          >
            <span className="indicator" aria-hidden="true">
              {selected === i ? "−" : "+"}
            </span>
            {item.heading}
            {selected === i && <span className="copy">{item.copy}</span>}
          </button>
        ))}
      </div>
      <div>
        <Preview step={step} />
        <div className="caption" aria-live="polite">
          {step.label} · {caption}
        </div>
      </div>
    </div>
  );
}
