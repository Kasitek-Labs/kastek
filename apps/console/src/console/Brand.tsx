import * as React from 'react'
import { Avatar, AvatarFallback } from '@kasitek-labs/ui/avatar'
import { PRODUCT_DEFAULTS, type ProductId } from '../lib/config'
import type { DemoPerson } from '../lib/model'
import kasitekLogo from '../marks/kasitek.png'
import nexusMark from '../marks/nexus.svg'
import spectraMark from '../marks/spectra.svg'
import rippleMark from '../marks/ripple.svg'
import vesselMark from '../marks/vessel.svg'

export const PRODUCT_MARKS: Record<ProductId, string> = {
  nexus: nexusMark,
  spectra: spectraMark,
  ripple: rippleMark,
  vessel: vesselMark,
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}

export function LogoMark() {
  return (
    <span className="logo">
      <img src={kasitekLogo} alt="" />
    </span>
  )
}

export function ProductMark({ productId }: { productId: ProductId }) {
  const product = PRODUCT_DEFAULTS.find((item) => item.id === productId)
  const color = product?.color ?? '#c4bbff'
  return (
    <span className="mark" style={{ '--c': color } as React.CSSProperties}>
      <img src={PRODUCT_MARKS[productId]} alt="" />
    </span>
  )
}

export function PersonAvatar({ person }: { person: DemoPerson }) {
  return (
    <Avatar className="avatar" style={{ background: person.color }}>
      <AvatarFallback>{initials(person.name)}</AvatarFallback>
    </Avatar>
  )
}

export function NineDots() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      {Array.from({ length: 9 }, (_, index) => (
        <circle
          key={index}
          cx={4 + (index % 3) * 8}
          cy={4 + Math.floor(index / 3) * 8}
          r="2"
        />
      ))}
    </svg>
  )
}

function wavePath(index: number, productIndex: number): string {
  const t = index / 31
  if (productIndex === 0) {
    return `M0 ${85 + index * 2} C90 ${162 - 130 * t} 118 ${-68 + 180 * t} 189 ${18 + 40 * t} S260 ${110 - 120 * t} 310 ${-55 + 120 * t}`
  }
  if (productIndex === 1) {
    return `M0 ${42 + index * 3} C90 ${148 - 65 * t} 102 ${-25 + 115 * t} 158 ${26 + 44 * t} S206 ${-42 + 245 * t} 300 ${24 - 85 * t}`
  }
  if (productIndex === 2) {
    return `M0 ${110 + index} C120 ${100 - 110 * t} 145 ${116 - 122 * t} 195 ${44 + 25 * t} S253 ${-46 + 158 * t} 312 ${-49 + 60 * t}`
  }
  return `M0 ${85 + 40 * t} C80 ${-39 + 200 * t} 136 ${123 - 154 * t} 178 ${43 - 20 * t} S240 ${-83 + 214 * t} 307 ${12 + 32 * t}`
}

export function Waves({ productIndex }: { productIndex: number }) {
  return (
    <svg
      aria-hidden="true"
      className="art"
      viewBox="0 0 280 146"
      preserveAspectRatio="none"
      fill="none"
      stroke="currentColor"
      style={{ strokeWidth: 0.8 }}
    >
      {Array.from({ length: 32 }, (_, index) => {
        const t = index / 31
        return (
          <path
            key={index}
            d={wavePath(index, productIndex)}
            opacity={0.25 + 0.48 * (1 - t)}
          />
        )
      })}
    </svg>
  )
}
