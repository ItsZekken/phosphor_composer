/**
 * InstrumentStudioModal.tsx
 * Chasis VST unificado para todos los instrumentos de Phosphor Composer.
 * Tanto la cuadrícula de instrumentos como Phosphor Grand y Phosphor-1 comparten
 * exactamente la misma ventana, cabecera minimalista, paleta y lenguaje visual abierto.
 */

import React, { useEffect } from 'react';
import { LayoutGrid, X } from 'lucide-react';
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

  const isBrowser = instrumentModalMode === 'browser';
  const isSynthEditor = !isBrowser && activeInstrumentId === 'synth';

  return (
    <div
      className="instrument-studio-overlay"
      onClick={() => setSynthModalOpen(false)}
    >
      <div
        className={`instrument-studio-container ${
          isBrowser ? 'is-browser' : isSynthEditor ? 'is-synth' : 'is-piano'
        }`}
        style={{ '--studio-accent': activeDef.accentColor } as React.CSSProperties}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabecera única compartida por Browser, Phosphor Grand y Phosphor-1 */}
        <div className="instrument-studio-header">
          <div className="instrument-studio-header-left">
            {isBrowser ? (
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
                <span className="instrument-studio-header-sep" />
                <span className="instrument-studio-header-sub">Instrumentos</span>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  className="instrument-studio-grid-btn"
                  onClick={() => setInstrumentModalMode('browser')}
                  title="Cambiar instrumento"
                >
                  <LayoutGrid size={13} />
                  <span>Instrumentos</span>
                </button>

                <span className="instrument-studio-header-sep" />

                <div className="instrument-studio-active-brand">
                  <InstrumentMiniIcon
                    instrumentId={activeInstrumentId}
                    size={15}
                    color={activeDef.accentColor}
                  />
                  <span className="instrument-studio-brand-title">{activeDef.name}</span>
                </div>
              </>
            )}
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

        {/* Contenido VST en espacio abierto */}
        {isBrowser ? (
          <InstrumentBrowserGrid
            activeInstrumentId={activeInstrumentId}
            onSelectInstrument={handleSelectInstrument}
          />
        ) : activeInstrumentId === 'piano' ? (
          <PianoInstrumentEditor channelId={editingChannelId} />
        ) : (
          <AnalogSynthEditor embedded />
        )}
      </div>
    </div>
  );
};
