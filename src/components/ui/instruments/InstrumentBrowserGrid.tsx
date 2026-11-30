/**
 * InstrumentBrowserGrid.tsx
 * Cuadrícula visual grande de selección de instrumentos estilo Phosphor.
 * Muestra tarjetas con arte vectorial, categoría, estado de descarga bajo demanda del pack
 * y permite cambiar en cualquier momento preservando los ajustes del instrumento previo.
 */

import React from 'react';
import { Check, Download, Loader2, Sparkles } from 'lucide-react';
import type { InstrumentId } from '../../../utils/typeDefinitions';
import {
  getAllInstrumentDefinitions,
  type InstrumentDefinition
} from '../../../core/audio/instruments/instrumentRegistry';
import { useInstrumentPackState } from '../../../core/audio/instruments/instrumentAssetLoader';
import { InstrumentHeroArt } from './InstrumentArtwork';

interface InstrumentBrowserCardProps {
  def: InstrumentDefinition;
  isActive: boolean;
  onSelect: (id: InstrumentId) => void;
}

const InstrumentBrowserCard: React.FC<InstrumentBrowserCardProps> = ({
  def,
  isActive,
  onSelect
}) => {
  const packState = useInstrumentPackState(def.packId);

  const renderPackStatus = () => {
    if (!def.packId) {
      return (
        <span className="instrument-pack-status is-ready">
          <Check size={11} />
          <span>{def.packLabel}</span>
        </span>
      );
    }
    if (packState.status === 'loading') {
      return (
        <span className="instrument-pack-status is-loading">
          <Loader2 size={11} className="track-inst-spin" />
          <span>Cargando muestras...</span>
        </span>
      );
    }
    if (packState.status === 'ready') {
      return (
        <span className="instrument-pack-status is-ready">
          <Check size={11} />
          <span>Pack listo</span>
        </span>
      );
    }
    if (packState.status === 'error') {
      return (
        <span className="instrument-pack-status is-error">
          <span>Error de carga · Reintentar</span>
        </span>
      );
    }
    return (
      <span className="instrument-pack-status">
        <Download size={10} />
        <span>{def.packLabel}</span>
      </span>
    );
  };

  return (
    <button
      type="button"
      className={`instrument-browser-card ${isActive ? 'is-active' : ''}`}
      style={{ '--card-accent': def.accentColor } as React.CSSProperties}
      onClick={() => onSelect(def.id)}
    >
      <div className="instrument-card-art-frame">
        <InstrumentHeroArt instrumentId={def.id} />
      </div>

      <div className="instrument-card-meta">
        <div className="instrument-card-title-row">
          <span className="instrument-card-name">{def.name}</span>
          <span className="instrument-card-category">{def.categoryLabel}</span>
        </div>
        <span className="instrument-card-tagline">{def.tagline}</span>
      </div>

      <div className="instrument-card-footer">
        {renderPackStatus()}
        <span className="instrument-card-active-pill">
          {isActive ? 'ACTIVO · EDITAR' : 'SELECCIONAR'}
        </span>
      </div>
    </button>
  );
};

interface InstrumentBrowserGridProps {
  activeInstrumentId: InstrumentId;
  onSelectInstrument: (id: InstrumentId) => void;
}

export const InstrumentBrowserGrid: React.FC<InstrumentBrowserGridProps> = ({
  activeInstrumentId,
  onSelectInstrument
}) => {
  const instruments = getAllInstrumentDefinitions();

  return (
    <div className="instrument-browser-body">
      <div className="instrument-browser-grid">
        {instruments.map((def) => (
          <InstrumentBrowserCard
            key={def.id}
            def={def}
            isActive={activeInstrumentId === def.id}
            onSelect={onSelectInstrument}
          />
        ))}

        {/* Ranura visual extensible para futuros sintes y samplers */}
        <div className="instrument-browser-card is-coming-soon" aria-hidden="true">
          <Sparkles size={18} strokeWidth={1.6} />
          <span className="instrument-coming-soon-title">EXPANSIÓN PHOSPHOR</span>
          <span className="instrument-coming-soon-sub">
            Arquitectura lista para futuros sintes dedicados e instrumentos sampleados
          </span>
        </div>
      </div>
    </div>
  );
};
