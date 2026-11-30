/**
 * PianoInstrumentEditor.tsx
 * Interfaz VST moderna y minimalista para Phosphor Grand (Sampler Acústico).
 * Pura interactividad con RotaryKnobs, curva ADSR viva en SVG, presets curados
 * y controles de Tone, Dynamics, Reverb y Delay sincronizado al BPM.
 */

import React, { useMemo, useState } from 'react';
import { Check, ClipboardPaste, Copy, Loader2, Play, RotateCcw } from 'lucide-react';
import { useSongStore } from '../../../store/songStore';
import { toneEngine } from '../../../audio/toneEngine';
import { RotaryKnob } from '../RotaryKnob';
import { InstrumentHeroArt } from './InstrumentArtwork';
import {
  DEFAULT_PIANO_SETTINGS,
  PIANO_PRESETS
} from '../../../core/audio/instruments/pianoPresets';
import {
  getChannelPianoParams,
  getInstrumentDefinition
} from '../../../core/audio/instruments/instrumentRegistry';
import { useInstrumentPackState } from '../../../core/audio/instruments/instrumentAssetLoader';
import { getScaleNotes, type ScaleType } from '../../../core/music';
import type { PianoDelayDivision, PianoSamplerSettings } from '../../../utils/typeDefinitions';

const PIANO_DELAY_DIVS: ReadonlyArray<{ id: PianoDelayDivision; label: string }> = [
  { id: '16n', label: '1/16' },
  { id: '8n', label: '1/8' },
  { id: '8n.', label: '1/8D' },
  { id: '4n', label: '1/4' }
];

interface PianoInstrumentEditorProps {
  channelId: string;
}

export const PianoInstrumentEditor: React.FC<PianoInstrumentEditorProps> = ({ channelId }) => {
  const channel = useSongStore((s) => s.channels[channelId]);
  const setChannelPianoSettings = useSongStore((s) => s.setChannelPianoSettings);
  const copyPianoSettings = useSongStore((s) => s.copyPianoSettings);
  const pastePianoSettings = useSongStore((s) => s.pastePianoSettings);
  const pianoClipboard = useSongStore((s) => s.pianoClipboard);
  const currentKey = useSongStore((s) => s.key || 'C');
  const currentScale = (useSongStore((s) => s.scale) || 'major') as ScaleType;

  const [copiedNotice, setCopiedNotice] = useState(false);

  const settings = useMemo(() => getChannelPianoParams(channel), [channel]);
  const def = getInstrumentDefinition('piano');
  const packState = useInstrumentPackState(def.packId);

  const updateSettings = (patch: Partial<PianoSamplerSettings>) => {
    setChannelPianoSettings(channelId, { ...patch, presetName: 'Custom' });
  };

  const updateEnv = (patch: Partial<PianoSamplerSettings['envelope']>) => {
    setChannelPianoSettings(channelId, {
      envelope: { ...settings.envelope, ...patch },
      presetName: 'Custom'
    });
  };

  const updateFx = (patch: Partial<PianoSamplerSettings['fx']>) => {
    setChannelPianoSettings(channelId, {
      fx: { ...settings.fx, ...patch },
      presetName: 'Custom'
    });
  };

  const handleApplyPreset = (presetSettings: PianoSamplerSettings) => {
    setChannelPianoSettings(channelId, presetSettings);
  };

  const handleReset = () => {
    setChannelPianoSettings(channelId, DEFAULT_PIANO_SETTINGS);
  };

  const handleCopy = () => {
    copyPianoSettings(channelId);
    setCopiedNotice(true);
    setTimeout(() => setCopiedNotice(false), 1200);
  };

  const handlePaste = () => {
    pastePianoSettings(channelId);
  };

  // Notas rápidas en la tonalidad actual para audición inmediata
  const auditionNotes = useMemo(() => {
    const scaleNotes = getScaleNotes(currentKey, currentScale);
    const base = scaleNotes.slice(0, 5);
    return base.map((n, idx) => `${n}${idx < 4 ? 4 : 5}`);
  }, [currentKey, currentScale]);

  const handleAuditionChord = () => {
    const notes = [auditionNotes[0] || 'C4', auditionNotes[2] || 'E4', auditionNotes[4] || 'G4'];
    notes.forEach((n, i) => {
      setTimeout(() => toneEngine.playNotePreview(n, channelId, 0.78), i * 28);
    });
  };

  // Curva SVG viva del ADSR (coordenadas normalizadas dentro de 320×68)
  const adsrGeometry = useMemo(() => {
    const { attack, decay, sustain, release } = settings.envelope;
    const x0 = 8;
    const yBottom = 60;
    const yTop = 10;
    const usableH = yBottom - yTop;

    // Mapeo visual proporcional (no lineal en attack para buena lectura)
    const atkW = 8 + Math.pow(attack / 0.8, 0.55) * 68;
    const decW = 24 + (decay / 4.0) * 76;
    const holdW = 54;
    const relW = 20 + (release / 3.5) * 74;

    const xA = x0 + atkW;
    const xD = xA + decW;
    const xS = xD + holdW;
    const xR = Math.min(312, xS + relW);
    const yS = yBottom - sustain * usableH;

    const linePath = `M ${x0} ${yBottom} L ${xA.toFixed(1)} ${yTop} Q ${(xA + decW * 0.35).toFixed(1)} ${yS.toFixed(1)}, ${xD.toFixed(1)} ${yS.toFixed(1)} L ${xS.toFixed(1)} ${yS.toFixed(1)} Q ${(xS + (xR - xS) * 0.35).toFixed(1)} ${yBottom}, ${xR.toFixed(1)} ${yBottom}`;
    const fillPath = `${linePath} L ${x0} ${yBottom} Z`;

    return { linePath, fillPath, xA, xD, xS, xR, yTop, yS, yBottom };
  }, [settings.envelope]);

  const formatTimeMs = (sec: number) =>
    sec < 1 ? `${Math.round(sec * 1000)}ms` : `${sec.toFixed(1)}s`;

  const formatToneHz = (hz: number) =>
    hz >= 1000 ? `${(hz / 1000).toFixed(1)}k` : `${Math.round(hz)}`;

  const formatGainDb = (g: number) => {
    const db = 20 * Math.log10(Math.max(0.05, g));
    if (Math.abs(db) < 0.25) return '0dB';
    return `${db > 0 ? '+' : ''}${db.toFixed(1)}`;
  };

  return (
    <div className="piano-vst-body">
      {packState.status === 'loading' && (
        <div className="piano-vst-loading-banner">
          <Loader2 size={13} className="track-inst-spin" />
          <span>Descargando banco acústico Phosphor Grand (9 muestras)...</span>
        </div>
      )}

      {/* Barra de presets rápidos + utilidades */}
      <div className="piano-vst-preset-bar">
        <div className="piano-vst-presets">
          {PIANO_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={`piano-vst-preset-chip ${settings.presetName === preset.name ? 'active' : ''}`}
              onClick={() => handleApplyPreset(preset.settings)}
            >
              {preset.shortName}
            </button>
          ))}
        </div>

        <div className="instrument-studio-header-right">
          <button
            type="button"
            className="instrument-studio-icon-btn"
            onClick={handleCopy}
            title="Copiar ajustes de Phosphor Grand"
          >
            {copiedNotice ? <Check size={12} style={{ color: '#60a5fa' }} /> : <Copy size={12} />}
          </button>
          <button
            type="button"
            className="instrument-studio-icon-btn"
            onClick={handlePaste}
            disabled={!pianoClipboard}
            title={pianoClipboard ? 'Pegar ajustes de Phosphor Grand' : 'Portapapeles vacío'}
          >
            <ClipboardPaste size={12} />
          </button>
          <button
            type="button"
            className="instrument-studio-icon-btn"
            onClick={handleReset}
            title="Restablecer Concert Grand"
          >
            <RotateCcw size={12} />
          </button>
        </div>
      </div>

      {/* Hero visual: arte Phosphor Grand + curva ADSR reactiva */}
      <div className="piano-vst-hero-row">
        <div className="piano-vst-hero-art">
          <InstrumentHeroArt instrumentId="piano" />
        </div>

        <div className="piano-vst-adsr-display">
          <div className="piano-vst-display-top">
            <span>ENVELOPE RESPONSE</span>
            <span>
              {formatTimeMs(settings.envelope.attack)} · {formatTimeMs(settings.envelope.release)}
            </span>
          </div>
          <svg viewBox="0 0 320 68" className="piano-vst-adsr-svg" aria-hidden="true">
            <defs>
              <linearGradient id="pianoAdsrFill" x1="0" y1="0" x2="0" y2="68" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#60a5fa" stopOpacity="0.34" />
                <stop offset="100%" stopColor="#60a5fa" stopOpacity="0.02" />
              </linearGradient>
            </defs>
            <line x1="8" y1="60" x2="312" y2="60" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
            <path d={adsrGeometry.fillPath} fill="url(#pianoAdsrFill)" />
            <path
              d={adsrGeometry.linePath}
              fill="none"
              stroke="#60a5fa"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx={adsrGeometry.xA} cy={adsrGeometry.yTop} r="3" fill="#dbeafe" />
            <circle cx={adsrGeometry.xD} cy={adsrGeometry.yS} r="3" fill="#60a5fa" />
            <circle cx={adsrGeometry.xS} cy={adsrGeometry.yS} r="2.5" fill="#60a5fa" fillOpacity="0.7" />
          </svg>
        </div>
      </div>

      {/* 3 Módulos minimalistas de knobs: ENV · TONE · SPACE */}
      <div className="piano-vst-modules-grid">
        {/* 1. ENVELOPE (ADSR) */}
        <div className="piano-vst-module">
          <div className="piano-vst-module-title">
            <span>ENV</span>
          </div>
          <div className="piano-vst-knobs-row">
            <RotaryKnob
              label="ATK"
              value={settings.envelope.attack}
              min={0.001}
              max={0.8}
              step={0.001}
              defaultValue={0.003}
              logScale
              size={38}
              accentColor="#60a5fa"
              displayValue={formatTimeMs(settings.envelope.attack)}
              onChange={(v) => updateEnv({ attack: v })}
            />
            <RotaryKnob
              label="DEC"
              value={settings.envelope.decay}
              min={0.05}
              max={4.0}
              step={0.01}
              defaultValue={1.2}
              logScale
              size={38}
              accentColor="#60a5fa"
              displayValue={formatTimeMs(settings.envelope.decay)}
              onChange={(v) => updateEnv({ decay: v })}
            />
            <RotaryKnob
              label="SUS"
              value={Math.round(settings.envelope.sustain * 100)}
              min={0}
              max={100}
              step={1}
              defaultValue={85}
              unit="%"
              size={38}
              accentColor="#60a5fa"
              onChange={(v) => updateEnv({ sustain: v / 100 })}
            />
            <RotaryKnob
              label="REL"
              value={settings.envelope.release}
              min={0.05}
              max={3.5}
              step={0.01}
              defaultValue={0.35}
              logScale
              size={38}
              accentColor="#60a5fa"
              displayValue={formatTimeMs(settings.envelope.release)}
              onChange={(v) => updateEnv({ release: v })}
            />
          </div>
        </div>

        {/* 2. TONE & DYNAMICS */}
        <div className="piano-vst-module">
          <div className="piano-vst-module-title">
            <span>TONE</span>
          </div>
          <div className="piano-vst-knobs-row">
            <RotaryKnob
              label="BRIGHT"
              value={settings.tone}
              min={600}
              max={16000}
              step={10}
              defaultValue={11500}
              logScale
              size={40}
              accentColor="#38bdf8"
              displayValue={formatToneHz(settings.tone)}
              onChange={(v) => updateSettings({ tone: v })}
            />
            <RotaryKnob
              label="DYN"
              value={Math.round(settings.dynamics * 100)}
              min={20}
              max={100}
              step={1}
              defaultValue={75}
              unit="%"
              size={38}
              accentColor="#38bdf8"
              onChange={(v) => updateSettings({ dynamics: v / 100 })}
            />
            <RotaryKnob
              label="OUT"
              value={settings.masterGain}
              min={0.25}
              max={1.75}
              step={0.01}
              defaultValue={1.0}
              size={38}
              accentColor="#38bdf8"
              displayValue={formatGainDb(settings.masterGain)}
              onChange={(v) => updateSettings({ masterGain: v })}
            />
          </div>
        </div>

        {/* 3. SPACE (REVERB + DELAY BPM SYNC) */}
        <div className="piano-vst-module">
          <div className="piano-vst-module-title">
            <span>SPACE</span>
            <div className="piano-vst-delay-div-bar" title="Subdivisión del Delay sincronizado al BPM">
              {PIANO_DELAY_DIVS.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  className={`piano-vst-div-btn ${settings.fx.delayTime === d.id ? 'active' : ''}`}
                  onClick={() => updateFx({ delayTime: d.id })}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>
          <div className="piano-vst-knobs-row">
            <RotaryKnob
              label="REV"
              value={Math.round(settings.fx.reverbMix * 100)}
              min={0}
              max={85}
              step={1}
              defaultValue={18}
              unit="%"
              size={38}
              accentColor="#ffd875"
              onChange={(v) => updateFx({ reverbMix: v / 100 })}
            />
            <RotaryKnob
              label="SIZE"
              value={settings.fx.reverbDecay}
              min={0.4}
              max={5.5}
              step={0.1}
              defaultValue={2.1}
              unit="s"
              size={38}
              accentColor="#ffd875"
              onChange={(v) => updateFx({ reverbDecay: v })}
            />
            <RotaryKnob
              label="DLY"
              value={Math.round(settings.fx.delayMix * 100)}
              min={0}
              max={70}
              step={1}
              defaultValue={0}
              unit="%"
              size={38}
              accentColor="#ffd875"
              onChange={(v) => updateFx({ delayMix: v / 100 })}
            />
            <RotaryKnob
              label="FDBK"
              value={Math.round(settings.fx.delayFeedback * 100)}
              min={0}
              max={72}
              step={1}
              defaultValue={32}
              unit="%"
              size={38}
              accentColor="#ffd875"
              onChange={(v) => updateFx({ delayFeedback: v / 100 })}
            />
          </div>
        </div>
      </div>

      {/* Tira minimalista de audición en vivo */}
      <div className="piano-vst-audition-strip">
        <div className="piano-vst-mini-keys">
          {auditionNotes.map((note) => (
            <button
              key={note}
              type="button"
              className="piano-vst-key-btn"
              onMouseDown={() => toneEngine.playNotePreview(note, channelId, 0.82)}
              title={`Escuchar ${note}`}
            >
              {note}
            </button>
          ))}
        </div>

        <button
          type="button"
          className="instrument-studio-icon-btn is-audition"
          onClick={handleAuditionChord}
          title="Escuchar acorde de prueba en la tonalidad actual"
        >
          <Play size={11} />
          <span>TEST</span>
        </button>
      </div>
    </div>
  );
};
