/**
 * InstrumentArtwork.tsx
 * Ilustraciones vectoriales SVG hechas a medida en estilo Phosphor CRT/Analógico
 * para el catálogo visual de instrumentos y sus botones de acceso rápido (0 emojis).
 */

import React from 'react';
import type { InstrumentId } from '../../../utils/typeDefinitions';

interface InstrumentIconProps {
  instrumentId: InstrumentId;
  size?: number;
  color?: string;
}

/** Ícono minimalista de 12–16px para cabeceras de pista y barras de herramientas */
export const InstrumentMiniIcon: React.FC<InstrumentIconProps> = ({
  instrumentId,
  size = 13,
  color = 'currentColor'
}) => {
  if (instrumentId === 'piano') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        style={{ flexShrink: 0 }}
      >
        <rect x="1.5" y="2.5" width="13" height="11" rx="1.8" stroke={color} strokeWidth="1.25" />
        <path d="M5.8 2.5V13.5M10.2 2.5V13.5" stroke={color} strokeWidth="0.9" strokeOpacity="0.45" />
        <rect x="4.3" y="2.5" width="2.4" height="6.2" rx="0.6" fill={color} />
        <rect x="9.3" y="2.5" width="2.4" height="6.2" rx="0.6" fill={color} />
      </svg>
    );
  }

  if (instrumentId === 'soundfont') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        style={{ flexShrink: 0 }}
      >
        <rect x="1.5" y="2.5" width="13" height="11" rx="1.8" stroke={color} strokeWidth="1.2" strokeOpacity="0.65" />
        <path
          d="M3.8 10V6.2M6.2 11.2V4.8M8.6 9.6V6.6M11 10.6V5.4M12.6 8.8V7.2"
          stroke={color}
          strokeWidth="1.35"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // Phosphor-1 Analog Synth (onda analógica + nodo oscilador)
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <rect x="1.5" y="2.5" width="13" height="11" rx="1.8" stroke={color} strokeWidth="1.2" strokeOpacity="0.55" />
      <path
        d="M2.8 10.2L5.8 5.2V10.4L9.3 5.2L11.4 8.6L13.2 6.8"
        stroke={color}
        strokeWidth="1.45"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

interface InstrumentHeroArtProps {
  instrumentId: InstrumentId;
  className?: string;
}

/**
 * Ilustración grande estilo Phosphor para la cuadrícula visual del Instrument Studio
 * y la cabecera hero del editor VST.
 */
export const InstrumentHeroArt: React.FC<InstrumentHeroArtProps> = ({
  instrumentId,
  className = ''
}) => {
  if (instrumentId === 'piano') {
    return (
      <svg
        viewBox="0 0 280 124"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`instrument-hero-svg ${className}`}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="pgGlow" x1="0" y1="0" x2="280" y2="124" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#60a5fa" stopOpacity="0.24" />
            <stop offset="55%" stopColor="#38bdf8" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#0f172a" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="pgHarp" x1="40" y1="16" x2="240" y2="70" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#93c5fd" stopOpacity="0.65" />
            <stop offset="100%" stopColor="#60a5fa" stopOpacity="0.14" />
          </linearGradient>
          <linearGradient id="pgKeyActive" x1="0" y1="62" x2="0" y2="112" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#60a5fa" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#60a5fa" stopOpacity="0.12" />
          </linearGradient>
        </defs>

        {/* Fondo ambiental */}
        <rect x="0" y="0" width="280" height="124" rx="8" fill="url(#pgGlow)" />

        {/* Cuerdas y arpa estilizada de piano de cola */}
        <path
          d="M28 58 C 46 22, 118 14, 178 24 C 214 30, 238 42, 252 58"
          stroke="url(#pgHarp)"
          strokeWidth="1.4"
        />
        <g stroke="#60a5fa" strokeOpacity="0.22" strokeWidth="1">
          <line x1="46" y1="58" x2="64" y2="28" />
          <line x1="62" y1="58" x2="86" y2="22" />
          <line x1="78" y1="58" x2="108" y2="19" />
          <line x1="94" y1="58" x2="130" y2="19" />
          <line x1="110" y1="58" x2="152" y2="21" />
          <line x1="126" y1="58" x2="174" y2="25" />
          <line x1="142" y1="58" x2="194" y2="30" />
          <line x1="158" y1="58" x2="212" y2="37" />
          <line x1="174" y1="58" x2="228" y2="44" />
          <line x1="190" y1="58" x2="241" y2="51" />
        </g>

        {/* Puntos de martillos resonando */}
        <circle cx="94" cy="40" r="2.2" fill="#93c5fd" fillOpacity="0.85" />
        <circle cx="142" cy="36" r="2.5" fill="#60a5fa" fillOpacity="0.95" />
        <circle cx="174" cy="43" r="2" fill="#38bdf8" fillOpacity="0.75" />

        {/* Barra de fieltro roja/ámbar sutil de piano acústico */}
        <rect x="26" y="57" width="228" height="3.5" rx="1.5" fill="#60a5fa" fillOpacity="0.32" />

        {/* Cama de teclas blancas */}
        <rect x="26" y="61" width="228" height="50" rx="4" fill="#13101d" stroke="#60a5fa" strokeOpacity="0.4" strokeWidth="1.2" />

        {/* Teclas iluminadas (acorde Cmaj7 sutil) */}
        <rect x="27" y="62" width="22" height="48" rx="1.5" fill="url(#pgKeyActive)" />
        <rect x="73" y="62" width="22" height="48" rx="1.5" fill="url(#pgKeyActive)" />
        <rect x="119" y="62" width="22" height="48" rx="1.5" fill="url(#pgKeyActive)" />
        <rect x="165" y="62" width="22" height="48" rx="1.5" fill="url(#pgKeyActive)" />

        {/* Divisiones de teclas blancas (10 teclas) */}
        <g stroke="#60a5fa" strokeOpacity="0.22" strokeWidth="1">
          {[49, 72, 95, 118, 141, 164, 187, 210, 233].map((x) => (
            <line key={x} x1={x} y1="62" x2={x} y2="110" />
          ))}
        </g>

        {/* Teclas negras elevadas */}
        {[42, 65, 111, 134, 157, 203, 226].map((x) => (
          <g key={x}>
            <rect
              x={x}
              y="61"
              width="13"
              height="30"
              rx="2"
              fill="#0c0a14"
              stroke="#93c5fd"
              strokeOpacity="0.48"
              strokeWidth="1"
            />
            <line x1={x + 3} y1="87" x2={x + 10} y2="87" stroke="#60a5fa" strokeOpacity="0.35" strokeWidth="1" />
          </g>
        ))}
      </svg>
    );
  }

  if (instrumentId === 'soundfont') {
    return (
      <svg
        viewBox="0 0 280 124"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`instrument-hero-svg ${className}`}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="sfGlow" x1="0" y1="0" x2="280" y2="124" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.22" />
            <stop offset="55%" stopColor="#fbbf24" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#0f0b18" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="sfWaveGrad" x1="28" y1="24" x2="174" y2="96" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fde68a" />
            <stop offset="50%" stopColor="#f59e0b" />
            <stop offset="100%" stopColor="#ea580c" />
          </linearGradient>
        </defs>

        <rect x="0" y="0" width="280" height="124" rx="8" fill="url(#sfGlow)" />

        {/* Pantalla de muestras multipista / slice zones */}
        <rect x="20" y="18" width="152" height="88" rx="6" fill="#0d0a15" stroke="#f59e0b" strokeOpacity="0.38" strokeWidth="1.2" />
        <g stroke="#f59e0b" strokeOpacity="0.14" strokeWidth="1" strokeDasharray="2 3">
          <line x1="60" y1="22" x2="60" y2="102" />
          <line x1="98" y1="22" x2="98" y2="102" />
          <line x1="136" y1="22" x2="136" y2="102" />
        </g>
        <line x1="20" y1="62" x2="172" y2="62" stroke="#f59e0b" strokeOpacity="0.16" strokeWidth="1" />

        {/* Forma de onda sampleada con transientes */}
        <g stroke="url(#sfWaveGrad)" strokeWidth="2" strokeLinecap="round">
          <line x1="30" y1="56" x2="30" y2="68" />
          <line x1="37" y1="44" x2="37" y2="80" />
          <line x1="44" y1="30" x2="44" y2="94" />
          <line x1="51" y1="38" x2="51" y2="86" />
          <line x1="58" y1="48" x2="58" y2="76" />
          <line x1="65" y1="53" x2="65" y2="71" />
          <line x1="72" y1="40" x2="72" y2="84" />
          <line x1="79" y1="34" x2="79" y2="90" />
          <line x1="86" y1="46" x2="86" y2="78" />
          <line x1="93" y1="52" x2="93" y2="72" />
          <line x1="100" y1="56" x2="100" y2="68" />
          <line x1="107" y1="42" x2="107" y2="82" />
          <line x1="114" y1="36" x2="114" y2="88" />
          <line x1="121" y1="48" x2="121" y2="76" />
          <line x1="128" y1="54" x2="128" y2="70" />
          <line x1="135" y1="50" x2="135" y2="74" />
          <line x1="142" y1="44" x2="142" y2="80" />
          <line x1="149" y1="52" x2="149" y2="72" />
          <line x1="156" y1="56" x2="156" y2="68" />
          <line x1="163" y1="59" x2="163" y2="65" />
        </g>

        {/* Región de loop resaltada */}
        <rect x="60" y="22" width="76" height="80" fill="#f59e0b" fillOpacity="0.06" />
        <circle cx="60" cy="24" r="2.2" fill="#fde68a" />
        <circle cx="136" cy="24" r="2.2" fill="#f59e0b" />

        {/* Matriz de pads / bancos de patches a la derecha */}
        <rect x="182" y="18" width="78" height="88" rx="6" fill="#130f1e" stroke="rgba(255,255,255,0.1)" strokeWidth="1" />
        {[
          { x: 190, y: 28, active: true },
          { x: 211, y: 28, active: false },
          { x: 232, y: 28, active: false },
          { x: 190, y: 50, active: false },
          { x: 211, y: 50, active: true },
          { x: 232, y: 50, active: false },
          { x: 190, y: 72, active: false },
          { x: 211, y: 72, active: false },
          { x: 232, y: 72, active: false }
        ].map((pad, idx) => (
          <rect
            key={idx}
            x={pad.x}
            y={pad.y}
            width="17"
            height="17"
            rx="3"
            fill={pad.active ? '#f59e0b' : '#1b152a'}
            fillOpacity={pad.active ? 0.28 : 1}
            stroke={pad.active ? '#fbbf24' : 'rgba(255,255,255,0.12)'}
            strokeWidth="1"
          />
        ))}
        <rect x="190" y="95" width="59" height="4" rx="2" fill="#f59e0b" fillOpacity="0.22" />
        <rect x="190" y="95" width="28" height="4" rx="2" fill="#fbbf24" fillOpacity="0.82" />
      </svg>
    );
  }

  // Phosphor-1 Analog Synthesizer SVG
  return (
    <svg
      viewBox="0 0 280 124"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`instrument-hero-svg ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="syGlow" x1="0" y1="0" x2="280" y2="124" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#a78bfa" stopOpacity="0.24" />
          <stop offset="60%" stopColor="#e5a93c" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#0f0b18" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="syWave" x1="26" y1="0" x2="176" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#a78bfa" />
          <stop offset="55%" stopColor="#e879f9" />
          <stop offset="100%" stopColor="#ffd875" />
        </linearGradient>
      </defs>

      <rect x="0" y="0" width="280" height="124" rx="8" fill="url(#syGlow)" />

      {/* Pantalla CRT osciloscopio izquierda */}
      <rect x="22" y="18" width="142" height="88" rx="6" fill="#0d0a15" stroke="#a78bfa" strokeOpacity="0.42" strokeWidth="1.2" />
      <g stroke="#a78bfa" strokeOpacity="0.12" strokeWidth="1">
        <line x1="22" y1="62" x2="164" y2="62" />
        <line x1="58" y1="18" x2="58" y2="106" />
        <line x1="93" y1="18" x2="93" y2="106" />
        <line x1="128" y1="18" x2="128" y2="106" />
      </g>

      {/* Onda diente de sierra / modulada brillante */}
      <path
        d="M30 78 L58 34 L58 84 L92 32 C104 52, 114 90, 128 62 C138 42, 146 38, 156 54"
        stroke="url(#syWave)"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M30 78 L58 34 L58 84 L92 32 C104 52, 114 90, 128 62 C138 42, 146 38, 156 54"
        stroke="#a78bfa"
        strokeOpacity="0.28"
        strokeWidth="6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Panel derecho de perillas analógicas */}
      <rect x="176" y="18" width="82" height="88" rx="6" fill="#130f1e" stroke="rgba(255,255,255,0.1)" strokeWidth="1" />

      {/* Perilla grande VCF Cutoff */}
      <circle cx="217" cy="48" r="18" fill="#1a1527" stroke="#a78bfa" strokeOpacity="0.55" strokeWidth="1.4" />
      <path
        d="M204 59 A17 17 0 1 1 232 41"
        stroke="#ffd875"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <line x1="217" y1="48" x2="227" y2="39" stroke="#ffd875" strokeWidth="2" strokeLinecap="round" />

      {/* Dos perillas pequeñas abajo (RES / ENV) */}
      <circle cx="198" cy="86" r="10" fill="#1a1527" stroke="rgba(167,139,250,0.45)" strokeWidth="1.2" />
      <line x1="198" y1="86" x2="193" y2="79" stroke="#a78bfa" strokeWidth="1.8" strokeLinecap="round" />

      <circle cx="236" cy="86" r="10" fill="#1a1527" stroke="rgba(229,169,60,0.45)" strokeWidth="1.2" />
      <line x1="236" y1="86" x2="243" y2="81" stroke="#ffd875" strokeWidth="1.8" strokeLinecap="round" />

      {/* LEDs de estado */}
      <circle cx="187" cy="28" r="2.2" fill="#ffd875" />
      <circle cx="196" cy="28" r="2.2" fill="#a78bfa" fillOpacity="0.7" />
    </svg>
  );
};
