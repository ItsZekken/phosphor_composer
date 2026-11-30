/**
 * ChannelInstrumentControl.tsx
 * Botón unificado de Instrumento para Chord Palette y Piano Roll.
 * - Clic principal: abre el Instrument Studio Modal en el editor VST del instrumento activo.
 * - Botón [⊞] (o clic derecho): abre la cuadrícula visual de instrumentos o menú Copiar/Pegar parche.
 */

import React, { useEffect, useState } from 'react';
import { LayoutGrid, Loader2, Sliders, Copy, ClipboardPaste, Check } from 'lucide-react';
import { useSongStore } from '../../store/songStore';
import { useShallow } from 'zustand/react/shallow';
import {
  getInstrumentDefinition,
  resolveChannelInstrumentId
} from '../../core/audio/instruments/instrumentRegistry';
import { useInstrumentPackState } from '../../core/audio/instruments/instrumentAssetLoader';
import { InstrumentMiniIcon } from './instruments/InstrumentArtwork';
import { ContextMenuContainer } from './ContextMenuContainer';
import './instruments/instrumentStudio.css';

interface ChannelInstrumentControlProps {
  channelId: string;
  style?: React.CSSProperties;
  selectStyle?: React.CSSProperties;
}

export const ChannelInstrumentControl: React.FC<ChannelInstrumentControlProps> = ({
  channelId,
  style
}) => {
  const {
    channel,
    openInstrumentStudio,
    copySynthSettings,
    pasteSynthSettings,
    copyPianoSettings,
    pastePianoSettings,
    synthClipboard,
    pianoClipboard
  } = useSongStore(
    useShallow((state) => ({
      channel: state.channels[channelId],
      openInstrumentStudio: state.openInstrumentStudio,
      copySynthSettings: state.copySynthSettings,
      pasteSynthSettings: state.pasteSynthSettings,
      copyPianoSettings: state.copyPianoSettings,
      pastePianoSettings: state.pastePianoSettings,
      synthClipboard: state.synthClipboard,
      pianoClipboard: state.pianoClipboard
    }))
  );

  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [copied, setCopied] = useState(false);

  const instrumentId = resolveChannelInstrumentId(channel);
  const def = getInstrumentDefinition(instrumentId);
  const packState = useInstrumentPackState(def.packId);
  const isLoading = packState.status === 'loading';

  useEffect(() => {
    if (!menuPos) return;
    const close = () => setMenuPos(null);
    window.addEventListener('click', close);
    window.addEventListener('contextmenu', close);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('contextmenu', close);
    };
  }, [menuPos]);

  const canPaste = instrumentId === 'piano' ? Boolean(pianoClipboard) : Boolean(synthClipboard);

  const handleCopy = () => {
    if (instrumentId === 'piano') {
      copyPianoSettings(channelId);
    } else {
      copySynthSettings(channelId);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
    setMenuPos(null);
  };

  const handlePaste = () => {
    if (instrumentId === 'piano') {
      pastePianoSettings(channelId);
    } else {
      pasteSynthSettings(channelId);
    }
    setMenuPos(null);
  };

  return (
    <div className="channel-inst-trigger-wrap" style={style}>
      <button
        type="button"
        className="channel-inst-trigger-btn"
        style={{ '--inst-accent': def.accentColor } as React.CSSProperties}
        onClick={() => openInstrumentStudio(channelId, 'editor')}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setMenuPos({ x: e.clientX, y: e.clientY });
        }}
        title={`${def.name} (${def.tagline}) · Clic: abrir editor VST · Clic derecho: opciones y copiar/pegar`}
      >
        {isLoading ? (
          <Loader2 size={12} className="track-inst-spin" />
        ) : (
          <InstrumentMiniIcon instrumentId={instrumentId} size={13} color={def.accentColor} />
        )}
        <span>{def.name}</span>
      </button>

      <button
        type="button"
        className="channel-inst-swap-btn"
        onClick={() => openInstrumentStudio(channelId, 'browser')}
        title="Cambiar instrumento (Cuadrícula visual)"
        aria-label="Cambiar instrumento"
      >
        <LayoutGrid size={12} />
      </button>

      {menuPos && (
        <ContextMenuContainer x={menuPos.x} y={menuPos.y} className="audio-clip-context-menu">
          <button
            type="button"
            className="context-menu-item"
            onClick={() => {
              openInstrumentStudio(channelId, 'editor');
              setMenuPos(null);
            }}
          >
            <Sliders size={12} />
            <span>Abrir editor ({def.name})</span>
          </button>
          <button
            type="button"
            className="context-menu-item"
            onClick={() => {
              openInstrumentStudio(channelId, 'browser');
              setMenuPos(null);
            }}
          >
            <LayoutGrid size={12} />
            <span>Cambiar instrumento...</span>
          </button>
          <div className="context-menu-divider" />
          <button type="button" className="context-menu-item" onClick={handleCopy}>
            {copied ? <Check size={12} /> : <Copy size={12} />}
            <span>Copiar ajustes de {def.shortName}</span>
          </button>
          <button
            type="button"
            className="context-menu-item"
            disabled={!canPaste}
            onClick={handlePaste}
          >
            <ClipboardPaste size={12} />
            <span>Pegar ajustes de {def.shortName}</span>
          </button>
        </ContextMenuContainer>
      )}
    </div>
  );
};
