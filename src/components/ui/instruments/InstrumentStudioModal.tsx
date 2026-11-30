/**
 * InstrumentStudioModal.tsx
 * Contenedor VST unificado para todos los instrumentos de Phosphor Composer.
 * Soporta dos vistas fluidas intercambiables en 1 clic:
 * - 'browser': Cuadrícula visual grande de instrumentos registrados (con arte Phosphor y estado de pack).
 * - 'editor': Interfaz VST dedicada del instrumento activo (Phosphor Grand / Phosphor-1 / futuros).
 */

import React, { useEffect } from 'react';
import { LayoutGrid, Sliders, X } from 'lucide-react';
import './instrumentStudio.css';
import { useSongStore } from '../../../store/songStore';
import {
  getInstrumentDefinition,
  resolveChannelInstrumentId
} from '../../../core/audio/instruments/instrumentRegistry';
import type { InstrumentId } from '../../../utils/typeDefinitions';
import { InstrumentBrowserGrid } from './InstrumentBrowserGrid';
import { PianoInstrumentEditor } from './PianoInstrumentEditor';
import { InstrumentMiniIcon } from './InstrumentArtwork';
import { AnalogSynthEditor } from '../SynthConfigModal';

export const InstrumentStudioModal: React.FC = () => {
  const isOpen = useSongStore((s) => s.isSynthModalOpen);
  if (!isOpen) return null;
  return <InstrumentStudioModalContent />;
};

const InstrumentStudioModalContent: React.FC = () => {
  const editingChannelId = useSongStore((s) => s.editingChannelId) || 'chords';
  const instrumentModalMode = useSongStore((s) => s.instrumentModalMode);
  const setSynthModalOpen = useSongStore((s) => s.setSynthModalOpen);
  const setInstrumentModalMode = useSongStore((s) => s.setInstrumentModalMode);
  const setChannelInstrument = useSongStore((s) => s.setChannelInstrument);
  const channel = useSongStore((s) => s.channels[editingChannelId] || s.channels.chords);

  const activeInstrumentId = resolveChannelInstrumentId(channel);
  const activeDef = getInstrumentDefinition(activeInstrumentId);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSynthModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setSynthModalOpen]);

  const handleSelectInstrument = (nextId: InstrumentId) => {
    setChannelInstrument(editingChannelId, nextId);
    setInstrumentModalMode('editor');
  };

  // En modo editor de Phosphor-1 (Synth), delegamos al editor analógico completo con switcher integrado
  if (instrumentModalMode === 'editor' && activeInstrumentId === 'synth') {
    return <AnalogSynthEditor onOpenBrowser={() => setInstrumentModalMode('browser')} />;
  }

  const isBrowser = instrumentModalMode === 'browser';

  return (
    <div
      className="instrument-studio-overlay"
      onClick={() => setSynthModalOpen(false)}
    >
      <div
        className={`instrument-studio-container ${isBrowser ? 'is-browser' : 'is-editor'}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="instrument-studio-header">
          <div className="instrument-studio-header-left">
            <div className="instrument-studio-channel-tag">
              <span
                className="instrument-studio-channel-dot"
                style={{
                  backgroundColor: channel?.color || activeDef.accentColor,
                  color: channel?.color || activeDef.accentColor
                }}
              />
              <span className="instrument-studio-channel-name">
                {channel?.name || editingChannelId}
              </span>
            </div>

            <div className="instrument-studio-mode-tabs">
              <button
                type="button"
                className={`instrument-studio-mode-btn ${isBrowser ? 'active' : ''}`}
                onClick={() => setInstrumentModalMode('browser')}
              >
                <LayoutGrid size={12} />
                <span>INSTRUMENTOS</span>
              </button>
              <button
                type="button"
                className={`instrument-studio-mode-btn ${!isBrowser ? 'active' : ''}`}
                onClick={() => setInstrumentModalMode('editor')}
              >
                <InstrumentMiniIcon instrumentId={activeInstrumentId} size={12} color={activeDef.accentColor} />
                <span>{activeDef.name.toUpperCase()}</span>
                <Sliders size={11} style={{ opacity: 0.7 }} />
              </button>
            </div>
          </div>

          <div className="instrument-studio-header-right">
            <button
              type="button"
              className="instrument-studio-close-btn"
              onClick={() => setSynthModalOpen(false)}
              title="Cerrar (Esc)"
              aria-label="Cerrar"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        {isBrowser ? (
          <InstrumentBrowserGrid
            activeInstrumentId={activeInstrumentId}
            onSelectInstrument={handleSelectInstrument}
          />
        ) : (
          <PianoInstrumentEditor channelId={editingChannelId} />
        )}
      </div>
    </div>
  );
};
