/**
 * InstrumentBrowserGrid.tsx
 * Cuadrícula visual limpia de instrumentos de Phosphor Composer.
 * Sin textos técnicos innecesarios: arte vectorial Phosphor, nombre, categoría breve
 * y barra de descarga discreta únicamente mientras un pack está bajando.
 */

import React from 'react';
import { Check, Loader2, Plus } from 'lucide-react';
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
  const isLoading = packState.status === 'loading';

  return (
    <button
      type="button"
      className={`instrument-browser-card ${isActive ? 'is-active' : ''}`}
      style={{ '--card-accent': def.accentColor } as React.CSSProperties}
      onClick={() => onSelect(def.id)}
    >
      <div className="instrument-card-art-frame">
        <InstrumentHeroArt instrumentId={def.id} />
        {isActive && (
          <span className="instrument-card-check-badge" aria-label="Activo">
            <Check size={11} strokeWidth={2.6} />
          </span>
        )}
        {isLoading && (
          <div className="instrument-card-loading-bar" aria-label="Cargando muestras">
            <Loader2 size={10} className="track-inst-spin" />
            <span>Cargando...</span>
          </div>
        )}
      </div>

      <div className="instrument-card-meta">
        <div className="instrument-card-title-row">
          <span className="instrument-card-name">{def.name}</span>
          <span className="instrument-card-category">{def.categoryLabel}</span>
        </div>
        <span className="instrument-card-tagline">{def.tagline}</span>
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

        <div className="instrument-browser-card is-coming-soon" aria-hidden="true">
          <Plus size={18} strokeWidth={1.6} />
          <span className="instrument-coming-soon-title">Más instrumentos</span>
          <span className="instrument-coming-soon-sub">Próximamente</span>
        </div>
      </div>
    </div>
  );
};
