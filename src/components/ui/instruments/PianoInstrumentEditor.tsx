/**
 * PianoInstrumentEditor.tsx
 * Interfaz VST moderna y minimalista en espacio abierto para Phosphor Grand.
 * Sin cajas dentro de cajas: divisiones sutiles de 1px, curva ADSR fluida,
 * RotaryKnobs directos, presets en 1 clic y audición inmediata.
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

  const adsrGeometry = useMemo(() => {
    const { attack, decay, sustain, release } = settings.envelope;
    const x0 = 6;
    const yBottom = 64;
    const yTop = 10;
    const usableH = yBottom - yTop;

    const atkW = 8 + Math.pow(attack / 0.8, 0.55) * 72;
    const decW = 26 + (decay / 4.0) * 84;
    const holdW = 64;
    const relW = 22 + (release / 3.5) * 82;

    const xA = x0 + atkW;
    const xD = xA + decW;
    const xS = xD + holdW;
    const xR = Math.min(354, xS + relW);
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
    <div className="vst-open-canvas piano-vst-canvas">
      {packState.status === 'loading' && (
        <div className="piano-vst-loading-banner">
          <Loader2 size={13} className="track-inst-spin" />
          <span>Cargando muestras de Phosphor Grand...</span>
        </div>
      )}

      {/* Banda superior: presets + utilidades + audición */}
      <div className="vst-subbar">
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

        <div className="vst-subbar-actions">
          <button
            type="button"
            className="instrument-studio-icon-btn"
            onClick={handleCopy}
            title="Copiar ajustes"
          >
            {copiedNotice ? <Check size={12} style={{ color: '#60a5fa' }} /> : <Copy size={12} />}
          </button>
          <button
            type="button"
            className="instrument-studio-icon-btn"
            onClick={handlePaste}
            disabled={!pianoClipboard}
            title={pianoClipboard ? 'Pegar ajustes' : 'Portapapeles vacío'}
          >
            <ClipboardPaste size={12} />
          </button>
          <button
            type="button"
            className="instrument-studio-icon-btn"
            onClick={handleReset}
            title="Restablecer"
          >
            <RotateCcw size={12} />
          </button>
          <button
            type="button"
            className="instrument-studio-icon-btn is-audition"
            onClick={handleAuditionChord}
            title="Escuchar acorde en la tonalidad actual"
          >
            <Play size={11} />
            <span>TEST</span>
          </button>
        </div>
      </div>

      {/* Zona visual abierta: ilustración Phosphor Grand + curva ADSR viva sin cajas */}
      <div className="piano-vst-hero-open">
        <div className="piano-vst-hero-art-open">
          <InstrumentHeroArt instrumentId="piano" />
        </div>

        <div className="piano-vst-adsr-open">
          <div className="vst-section-kicker">
            <span>ENVELOPE</span>
            <span className="vst-kicker-val">
              {formatTimeMs(settings.envelope.attack)} · {formatTimeMs(settings.envelope.release)}
            </span>
          </div>
          <svg viewBox="0 0 360 72" className="piano-vst-adsr-svg" aria-hidden="true">
            <defs>
              <linearGradient id="pianoAdsrFill" x1="0" y1="0" x2="0" y2="72" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#60a5fa" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#60a5fa" stopOpacity="0.01" />
              </linearGradient>
            </defs>
            <line x1="6" y1="64" x2="354" y2="64" stroke="rgba(255,255,255,0.07)" strokeWidth="1" />
            <line x1="6" y1="37" x2="354" y2="37" stroke="rgba(255,255,255,0.035)" strokeDasharray="3 4" strokeWidth="1" />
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
            <circle cx={adsrGeometry.xS} cy={adsrGeometry.yS} r="2.5" fill="#60a5fa" fillOpacity="0.65" />
          </svg>
        </div>
      </div>

      {/* Zona abierta de knobs separada solo por líneas sutiles de 1px */}
      <div className="piano-vst-sections-open">
        {/* 1. ENVELOPE */}
        <div className="vst-open-col">
          <div className="vst-section-kicker">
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
              size={40}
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
              size={40}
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
              size={40}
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
              size={40}
              accentColor="#60a5fa"
              displayValue={formatTimeMs(settings.envelope.release)}
              onChange={(v) => updateEnv({ release: v })}
            />
          </div>
        </div>

        {/* 2. TONE & DYNAMICS */}
        <div className="vst-open-col">
          <div className="vst-section-kicker">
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
              size={42}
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
              size={40}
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
              size={40}
              accentColor="#38bdf8"
              displayValue={formatGainDb(settings.masterGain)}
              onChange={(v) => updateSettings({ masterGain: v })}
            />
          </div>
        </div>

        {/* 3. SPACE */}
        <div className="vst-open-col">
          <div className="vst-section-kicker">
            <span>SPACE</span>
            <div className="piano-vst-delay-div-bar" title="Subdivisión del Delay">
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
              size={40}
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
              size={40}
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
              size={40}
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
              size={40}
              accentColor="#ffd875"
              onChange={(v) => updateFx({ delayFeedback: v / 100 })}
            />
          </div>
        </div>
      </div>

      {/* Tira minimalista de notas rápidas */}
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
      </div>
    </div>
  );
};
