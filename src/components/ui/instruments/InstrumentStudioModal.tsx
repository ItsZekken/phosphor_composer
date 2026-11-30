/**
 * InstrumentStudioModal.tsx
 * Chasis VST unificado para todos los instrumentos de Phosphor Composer.
 * Tanto la cuadrícula de instrumentos como Phosphor Grand y Phosphor-1 comparten
 * exactamente la misma ventana, cabecera minimalista, paleta y lenguaje visual abierto.
 */

import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { LayoutGrid, Loader2, Upload, X } from 'lucide-react';
import './instrumentStudio.css';
import { useSongStore } from '../../../store/songStore';
import {
  getInstrumentDefinition,
  resolveChannelInstrumentId
} from '../../../core/audio/instruments/instrumentRegistry';
import {
  hasExternalFilesPayload,
  importSoundFontFiles,
  isSupportedSoundFontUploadFile
} from '../../../core/session/projectFileImport';
import type { InstrumentId } from '../../../utils/typeDefinitions';
import { InstrumentBrowserGrid } from './InstrumentBrowserGrid';
import { PianoInstrumentEditor } from './PianoInstrumentEditor';
import { InstrumentMiniIcon } from './InstrumentArtwork';
import { AnalogSynthEditor } from '../SynthConfigModal';

const SoundFontInstrumentEditor = lazy(() =>
  import('./SoundFontInstrumentEditor').then((m) => ({ default: m.SoundFontInstrumentEditor }))
);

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

  const [isDraggingSf, setIsDraggingSf] = useState(false);
  const dragDepthRef = useRef(0);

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

  const handleDragEnter = (e: React.DragEvent) => {
    if (!hasExternalFilesPayload(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setIsDraggingSf(true);
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (!hasExternalFilesPayload(e)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!hasExternalFilesPayload(e)) return;
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDraggingSf(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    if (!hasExternalFilesPayload(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDraggingSf(false);

    (e.nativeEvent as unknown as { __phosphorDropHandled?: boolean }).__phosphorDropHandled = true;

    const files = Array.from(e.dataTransfer?.files || []);
    const sfFiles = files.filter(isSupportedSoundFontUploadFile);
    if (sfFiles.length > 0) {
      await importSoundFontFiles(sfFiles, editingChannelId, {
        openStudio: true,
        allowWebAudioFont: true
      });
    }
  };

  const isBrowser = instrumentModalMode === 'browser';
  const isSynthEditor = !isBrowser && activeInstrumentId === 'synth';
  const isSoundFontEditor = !isBrowser && activeInstrumentId === 'soundfont';

  return (
    <div
      className="instrument-studio-overlay"
      onClick={() => setSynthModalOpen(false)}
    >
      <div
        className={`instrument-studio-container ${
          isBrowser
            ? 'is-browser'
            : isSynthEditor
            ? 'is-synth'
            : isSoundFontEditor
            ? 'is-soundfont'
            : 'is-piano'
        } ${isDraggingSf ? 'is-drop-active' : ''}`}
        style={{ '--studio-accent': activeDef.accentColor } as React.CSSProperties}
        onClick={(e) => e.stopPropagation()}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {/* Cabecera única compartida por Browser, Phosphor Grand, Phosphor-1 y Phosphor Sampler */}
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
        ) : activeInstrumentId === 'soundfont' ? (
          <Suspense
            fallback={
              <div className="sf-lazy-fallback">
                <Loader2 size={16} className="track-inst-spin" />
                <span>Cargando Phosphor Sampler...</span>
              </div>
            }
          >
            <SoundFontInstrumentEditor channelId={editingChannelId} />
          </Suspense>
        ) : (
          <AnalogSynthEditor embedded />
        )}

        {/* Overlay sutil al arrastrar un .sf2/.sf3 directamente sobre el selector o editor */}
        {isDraggingSf && (
          <div className="instrument-studio-drop-overlay" aria-hidden="true">
            <Upload size={24} />
            <span className="instrument-studio-drop-title">
              Suelta el SoundFont para asignarlo a {channel?.name || editingChannelId}
            </span>
            <span className="instrument-studio-drop-sub">.sf2 · .sf3 · WebAudioFont</span>
          </div>
        )}
      </div>
    </div>
  );
};
