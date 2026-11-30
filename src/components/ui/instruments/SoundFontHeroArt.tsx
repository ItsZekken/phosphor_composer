/**
 * SoundFontHeroArt.tsx
 * Ilustraciones vectoriales SVG estilo Phosphor por familia instrumental
 * para el hero open-canvas de Phosphor Sampler.
 */

import React from 'react';
import type { SoundFontVisualCategory } from './soundfontCategory';

interface SoundFontHeroArtProps {
  category: SoundFontVisualCategory;
  className?: string;
}

export const SoundFontHeroArt: React.FC<SoundFontHeroArtProps> = ({
  category,
  className = ''
}) => {
  if (category === 'keys') {
    return (
      <svg viewBox="0 0 360 128" fill="none" className={`sf-hero-svg ${className}`} aria-hidden="true">
        <defs>
          <linearGradient id="sfKeysGlow" x1="0" y1="0" x2="360" y2="128" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.22" />
            <stop offset="60%" stopColor="#fbbf24" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#0f0b18" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="sfKeyLit" x1="0" y1="54" x2="0" y2="114" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fbbf24" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.08" />
          </linearGradient>
        </defs>
        <rect width="360" height="128" rx="8" fill="url(#sfKeysGlow)" />
        {/* Resonancias armónicas sobre las teclas */}
        <path d="M28 46 C 90 14, 210 12, 332 46" stroke="#fbbf24" strokeOpacity="0.42" strokeWidth="1.4" />
        <path d="M44 46 C 110 24, 220 24, 316 46" stroke="#f59e0b" strokeOpacity="0.2" strokeWidth="1" />
        <circle cx="118" cy="27" r="2.4" fill="#fde68a" />
        <circle cx="186" cy="23" r="2.8" fill="#fbbf24" />
        <circle cx="242" cy="30" r="2" fill="#f59e0b" fillOpacity="0.8" />
        {/* Teclado vintage eléctrico */}
        <rect x="26" y="52" width="308" height="4" rx="2" fill="#f59e0b" fillOpacity="0.34" />
        <rect x="26" y="57" width="308" height="58" rx="4" fill="#130f1e" stroke="#f59e0b" strokeOpacity="0.36" strokeWidth="1.2" />
        {[27, 79, 131, 209, 261].map((x) => (
          <rect key={x} x={x} y="58" width="25" height="56" rx="1.5" fill="url(#sfKeyLit)" />
        ))}
        <g stroke="#f59e0b" strokeOpacity="0.2" strokeWidth="1">
          {[52, 78, 104, 130, 156, 182, 208, 234, 260, 286, 312].map((x) => (
            <line key={x} x1={x} y1="58" x2={x} y2="114" />
          ))}
        </g>
        {[44, 70, 122, 148, 174, 226, 252, 304].map((x) => (
          <rect key={x} x={x} y="57" width="15" height="35" rx="2" fill="#0b0813" stroke="#fde68a" strokeOpacity="0.45" strokeWidth="1" />
        ))}
      </svg>
    );
  }

  if (category === 'bass') {
    return (
      <svg viewBox="0 0 360 128" fill="none" className={`sf-hero-svg ${className}`} aria-hidden="true">
        <defs>
          <linearGradient id="sfBassGlow" x1="0" y1="0" x2="360" y2="128" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.24" />
            <stop offset="55%" stopColor="#ea580c" stopOpacity="0.08" />
            <stop offset="100%" stopColor="#0f0b18" stopOpacity="0" />
          </linearGradient>
        </defs>
        <rect width="360" height="128" rx="8" fill="url(#sfBassGlow)" />
        {/* Diapasón + cuerpo estilizado de bajo eléctrico */}
        <rect x="20" y="26" width="320" height="76" rx="8" fill="#120e1c" stroke="#f59e0b" strokeOpacity="0.28" strokeWidth="1.2" />
        {/* Trastes verticales */}
        <g stroke="#f59e0b" strokeOpacity="0.16" strokeWidth="1.2">
          {[62, 106, 148, 188, 226].map((x) => (
            <line key={x} x1={x} y1="28" x2={x} y2="100" />
          ))}
        </g>
        {/* Inlays de diapasón */}
        <circle cx="84" cy="64" r="3" fill="#fde68a" fillOpacity="0.4" />
        <circle cx="168" cy="64" r="3" fill="#fde68a" fillOpacity="0.4" />
        {/* Pastilla humbucker doble */}
        <rect x="248" y="34" width="26" height="60" rx="4" fill="#1b152a" stroke="#fbbf24" strokeOpacity="0.55" strokeWidth="1.2" />
        {[44, 57, 71, 84].map((y) => (
          <g key={y}>
            <circle cx="256" cy={y} r="2.6" fill="#fde68a" fillOpacity="0.8" />
            <circle cx="266" cy={y} r="2.6" fill="#f59e0b" fillOpacity="0.7" />
          </g>
        ))}
        {/* Puente */}
        <rect x="304" y="34" width="18" height="60" rx="3" fill="#181226" stroke="#f59e0b" strokeOpacity="0.42" strokeWidth="1.1" />
        {/* 4 cuerdas gruesas de bajo (con vibración sub en la cuerda E) */}
        <line x1="20" y1="44" x2="322" y2="44" stroke="#fde68a" strokeOpacity="0.75" strokeWidth="1.4" />
        <line x1="20" y1="57" x2="322" y2="57" stroke="#fbbf24" strokeOpacity="0.82" strokeWidth="2.0" />
        <line x1="20" y1="71" x2="322" y2="71" stroke="#f59e0b" strokeOpacity="0.88" strokeWidth="2.6" />
        <path d="M20 84 Q 95 77, 170 84 T 322 84" stroke="#fb923c" strokeWidth="3.2" strokeLinecap="round" />
        <path d="M20 84 Q 95 91, 170 84 T 322 84" stroke="#f59e0b" strokeOpacity="0.32" strokeWidth="5.5" strokeLinecap="round" />
      </svg>
    );
  }

  if (category === 'guitar') {
    return (
      <svg viewBox="0 0 360 128" fill="none" className={`sf-hero-svg ${className}`} aria-hidden="true">
        <defs>
          <linearGradient id="sfGtrGlow" x1="0" y1="0" x2="360" y2="128" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fbbf24" stopOpacity="0.22" />
            <stop offset="60%" stopColor="#f59e0b" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#0f0b18" stopOpacity="0" />
          </linearGradient>
        </defs>
        <rect width="360" height="128" rx="8" fill="url(#sfGtrGlow)" />
        {/* Boca acústica / roseta brillante */}
        <circle cx="242" cy="64" r="44" fill="#100c1a" stroke="#f59e0b" strokeOpacity="0.45" strokeWidth="1.4" />
        <circle cx="242" cy="64" r="36" stroke="#fde68a" strokeOpacity="0.26" strokeWidth="1" strokeDasharray="4 4" />
        <circle cx="242" cy="64" r="28" fill="#090710" stroke="#f59e0b" strokeOpacity="0.24" strokeWidth="1" />
        {/* Trastes a la izquierda */}
        <g stroke="#f59e0b" strokeOpacity="0.18" strokeWidth="1.1">
          {[48, 86, 122, 156, 186].map((x) => (
            <line key={x} x1={x} y1="26" x2={x} y2="102" />
          ))}
        </g>
        {/* 6 cuerdas de guitarra */}
        {[34, 46, 58, 70, 82, 94].map((y, idx) => (
          <line
            key={y}
            x1="22"
            y1={y}
            x2="338"
            y2={y}
            stroke={idx < 3 ? '#fde68a' : '#f59e0b'}
            strokeOpacity={0.55 + idx * 0.07}
            strokeWidth={0.9 + idx * 0.25}
          />
        ))}
        {/* Puntos de acorde en el mástil */}
        <circle cx="67" cy="58" r="3.2" fill="#fde68a" />
        <circle cx="104" cy="46" r="3.2" fill="#fbbf24" />
        <circle cx="140" cy="70" r="3.2" fill="#f59e0b" />
        {/* Puente */}
        <rect x="308" y="30" width="12" height="68" rx="3" fill="#181226" stroke="#fbbf24" strokeOpacity="0.48" strokeWidth="1.2" />
      </svg>
    );
  }

  if (category === 'drums') {
    return (
      <svg viewBox="0 0 360 128" fill="none" className={`sf-hero-svg ${className}`} aria-hidden="true">
        <defs>
          <linearGradient id="sfDrumGlow" x1="0" y1="0" x2="360" y2="128" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.22" />
            <stop offset="60%" stopColor="#ef4444" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#0f0b18" stopOpacity="0" />
          </linearGradient>
        </defs>
        <rect width="360" height="128" rx="8" fill="url(#sfDrumGlow)" />
        {/* Platillo izquierda */}
        <ellipse cx="78" cy="40" rx="44" ry="12" fill="#161124" stroke="#fde68a" strokeOpacity="0.52" strokeWidth="1.2" />
        <ellipse cx="78" cy="40" rx="12" ry="3.5" fill="#f59e0b" fillOpacity="0.4" />
        {/* Bombo central con anillos concéntricos */}
        <circle cx="180" cy="68" r="44" fill="#120e1c" stroke="#f59e0b" strokeOpacity="0.58" strokeWidth="1.6" />
        <circle cx="180" cy="68" r="33" stroke="#fbbf24" strokeOpacity="0.3" strokeWidth="1" strokeDasharray="3 3" />
        <circle cx="180" cy="68" r="18" fill="#0b0813" stroke="#fde68a" strokeOpacity="0.42" strokeWidth="1.2" />
        <circle cx="180" cy="68" r="6" fill="#fbbf24" fillOpacity="0.75" />
        {/* Caja / tom derecha */}
        <circle cx="284" cy="72" r="28" fill="#141020" stroke="#fbbf24" strokeOpacity="0.48" strokeWidth="1.3" />
        <circle cx="284" cy="72" r="16" stroke="#f59e0b" strokeOpacity="0.28" strokeWidth="1" />
        {/* Pads de disparo abajo izquierda */}
        {[42, 68, 94].map((x, idx) => (
          <rect
            key={x}
            x={x}
            y="78"
            width="20"
            height="20"
            rx="4"
            fill={idx === 1 ? '#f59e0b' : '#181226'}
            fillOpacity={idx === 1 ? 0.3 : 1}
            stroke={idx === 1 ? '#fde68a' : 'rgba(255,255,255,0.14)'}
            strokeWidth="1"
          />
        ))}
      </svg>
    );
  }

  if (category === 'strings') {
    return (
      <svg viewBox="0 0 360 128" fill="none" className={`sf-hero-svg ${className}`} aria-hidden="true">
        <defs>
          <linearGradient id="sfStrGlow" x1="0" y1="0" x2="360" y2="128" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fbbf24" stopOpacity="0.22" />
            <stop offset="60%" stopColor="#c084fc" stopOpacity="0.08" />
            <stop offset="100%" stopColor="#0f0b18" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="sfStrArc" x1="20" y1="64" x2="340" y2="64" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fde68a" stopOpacity="0.2" />
            <stop offset="50%" stopColor="#fbbf24" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.2" />
          </linearGradient>
        </defs>
        <rect width="360" height="128" rx="8" fill="url(#sfStrGlow)" />
        {/* Ondas sinfónicas fluidas (arco + cuerdas resonantes) */}
        <path d="M22 86 C 92 22, 168 106, 240 42 C 276 12, 314 38, 340 62" stroke="url(#sfStrArc)" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M22 72 C 102 18, 178 96, 250 52 C 288 28, 316 54, 340 72" stroke="#fde68a" strokeOpacity="0.52" strokeWidth="1.4" strokeLinecap="round" />
        <path d="M22 96 C 110 42, 192 108, 266 64 C 296 46, 320 68, 340 82" stroke="#f59e0b" strokeOpacity="0.34" strokeWidth="1.2" strokeLinecap="round" />
        {/* F-holes geométricos sutiles */}
        <path d="M138 36 C 128 52, 146 76, 134 92" stroke="#fde68a" strokeOpacity="0.38" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M222 36 C 232 52, 214 76, 226 92" stroke="#fde68a" strokeOpacity="0.38" strokeWidth="1.5" strokeLinecap="round" />
        {/* Línea de arco cruzando */}
        <line x1="68" y1="108" x2="294" y2="20" stroke="#fde68a" strokeOpacity="0.55" strokeWidth="1.3" strokeDasharray="3 4" />
        <circle cx="180" cy="64" r="3" fill="#fde68a" />
      </svg>
    );
  }

  if (category === 'brass') {
    return (
      <svg viewBox="0 0 360 128" fill="none" className={`sf-hero-svg ${className}`} aria-hidden="true">
        <defs>
          <linearGradient id="sfBrassGlow" x1="0" y1="0" x2="360" y2="128" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fbbf24" stopOpacity="0.25" />
            <stop offset="65%" stopColor="#f59e0b" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#0f0b18" stopOpacity="0" />
          </linearGradient>
        </defs>
        <rect width="360" height="128" rx="8" fill="url(#sfBrassGlow)" />
        {/* Campana estilizada de metal/viento */}
        <path d="M40 58 L168 58 C 204 58, 224 38, 242 22 L242 106 C 224 90, 204 70, 168 70 L40 70 Z" fill="#161124" stroke="#fbbf24" strokeOpacity="0.55" strokeWidth="1.4" />
        {/* 3 pistones */}
        {[92, 114, 136].map((x) => (
          <g key={x}>
            <rect x={x} y="38" width="10" height="34" rx="3" fill="#1e172f" stroke="#fde68a" strokeOpacity="0.52" strokeWidth="1.1" />
            <line x1={x - 1} y1="36" x2={x + 11} y2="36" stroke="#fde68a" strokeWidth="2" strokeLinecap="round" />
          </g>
        ))}
        {/* Ondas acústicas proyectadas */}
        <path d="M262 42 A 28 28 0 0 1 262 86" stroke="#fde68a" strokeOpacity="0.82" strokeWidth="2" strokeLinecap="round" />
        <path d="M282 30 A 44 44 0 0 1 282 98" stroke="#fbbf24" strokeOpacity="0.52" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M304 20 A 60 60 0 0 1 304 108" stroke="#f59e0b" strokeOpacity="0.28" strokeWidth="1.3" strokeLinecap="round" />
      </svg>
    );
  }

  // Generic Sampler / Synth wave + pads
  return (
    <svg viewBox="0 0 360 128" fill="none" className={`sf-hero-svg ${className}`} aria-hidden="true">
      <defs>
        <linearGradient id="sfGenGlow" x1="0" y1="0" x2="360" y2="128" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.22" />
          <stop offset="60%" stopColor="#fbbf24" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#0f0b18" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="sfGenWave" x1="28" y1="24" x2="332" y2="104" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fde68a" />
          <stop offset="50%" stopColor="#f59e0b" />
          <stop offset="100%" stopColor="#fb923c" />
        </linearGradient>
      </defs>
      <rect width="360" height="128" rx="8" fill="url(#sfGenGlow)" />
      <rect x="20" y="18" width="320" height="92" rx="6" fill="#0d0a15" stroke="#f59e0b" strokeOpacity="0.32" strokeWidth="1.2" />
      <line x1="20" y1="64" x2="340" y2="64" stroke="#f59e0b" strokeOpacity="0.14" strokeWidth="1" />
      <rect x="96" y="22" width="144" height="84" fill="#f59e0b" fillOpacity="0.06" />
      <g stroke="url(#sfGenWave)" strokeWidth="2.2" strokeLinecap="round">
        {[
          [36, 58, 70], [48, 42, 86], [60, 28, 100], [72, 36, 92], [84, 48, 80],
          [96, 54, 74], [108, 40, 88], [120, 32, 96], [132, 46, 82], [144, 52, 76],
          [156, 38, 90], [168, 30, 98], [180, 44, 84], [192, 50, 78], [204, 40, 88],
          [216, 46, 82], [228, 52, 76], [240, 44, 84], [252, 48, 80], [264, 54, 74],
          [276, 50, 78], [288, 56, 72], [300, 58, 70], [312, 60, 68], [324, 62, 66]
        ].map(([x, y1, y2]) => (
          <line key={x} x1={x} y1={y1} x2={x} y2={y2} />
        ))}
      </g>
      <circle cx="96" cy="24" r="2.4" fill="#fde68a" />
      <circle cx="240" cy="24" r="2.4" fill="#f59e0b" />
    </svg>
  );
};
