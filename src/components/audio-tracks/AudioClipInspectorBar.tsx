/**
 * AudioClipInspectorBar.tsx
 * Barra contextual DAW de inspección y transformación no destructiva para el clip de audio seleccionado.
 * Permite detectar/editar BPM, sincronizar al tempo del proyecto (Warp), ajustar a N compases,
 * elegir preservación de tono (WSOLA vs Cinta), transponer pitch, normalizar, invertir y recortar silencio.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowDownToLine,
  ArrowUpRight,
  FlipHorizontal2,
  Gauge,
  Lock,
  RotateCcw,
  ScissorsLineDashed,
  Sparkles,
  Triangle,
  Unlock,
  Volume2,
  Wand2
} from 'lucide-react';
import { AudioPrismPopover } from './AudioPrismPopover';
import { useSongStore } from '../../store/songStore';
import {
  clamp,
  dbToGainSafe,
  formatClipDb,
  gainToDbSafe,
  getEffectiveClipDurationBeats,
  getEffectiveClipDurationSeconds,
  getEffectiveClipPlaybackRate,
  MAX_CLIP_BPM,
  MIN_CLIP_BPM
} from '../../core/audio/audioClipDsp';

const FIT_BAR_OPTIONS = [1, 2, 4, 8, 16];

export const AudioClipInspectorBar: React.FC = () => {
  const tracksViewMode = useSongStore((s) => s.tracksViewMode);
  const audioClips = useSongStore((s) => s.audioClips);
  const audioTracks = useSongStore((s) => s.audioTracks);
  const selectedClipIds = useSongStore((s) => s.selectedClipIds);
  const projectBpm = useSongStore((s) => s.bpm || 120);
  const timeSignature = useSongStore((s) => s.timeSignature || '4/4');

  const updateAudioClip = useSongStore((s) => s.updateAudioClip);
  const detectClipBpm = useSongStore((s) => s.detectClipBpm);
  const setClipDetectedBpm = useSongStore((s) => s.setClipDetectedBpm);
  const toggleClipWarp = useSongStore((s) => s.toggleClipWarp);
  const toggleClipPreservePitch = useSongStore((s) => s.toggleClipPreservePitch);
  const applyClipBpmToProject = useSongStore((s) => s.applyClipBpmToProject);
  const fitClipToBars = useSongStore((s) => s.fitClipToBars);
  const normalizeClip = useSongStore((s) => s.normalizeClip);
  const trimClipLeadingSilence = useSongStore((s) => s.trimClipLeadingSilence);
  const toggleClipReverse = useSongStore((s) => s.toggleClipReverse);
  const setClipGain = useSongStore((s) => s.setClipGain);
  const setClipPitch = useSongStore((s) => s.setClipPitch);
  const setClipFade = useSongStore((s) => s.setClipFade);
  const resetClipTransforms = useSongStore((s) => s.resetClipTransforms);

  const selectedClip = selectedClipIds.length > 0
    ? audioClips.find((c) => c.id === selectedClipIds[0]) || null
    : null;

  const parentTrack = selectedClip
    ? audioTracks.find((t) => t.id === selectedClip.trackId) || null
    : null;

  const [nameInput, setNameInput] = useState(selectedClip?.name || '');
  const [bpmInput, setBpmInput] = useState(
    selectedClip?.detectedBpm ? String(selectedClip.detectedBpm) : ''
  );
  const [fitMenuPos, setFitMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [prismRect, setPrismRect] = useState<DOMRect | null>(null);
  const fitMenuRef = useRef<HTMLDivElement | null>(null);
  const fitBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setNameInput(selectedClip?.name || '');
    setBpmInput(selectedClip?.detectedBpm ? String(selectedClip.detectedBpm) : '');
    setFitMenuPos(null);
    setPrismRect(null);
  }, [selectedClip?.id, selectedClip?.name, selectedClip?.detectedBpm]);

  useEffect(() => {
    if (!fitMenuPos) return;
    const close = (e: MouseEvent) => {
      if (fitMenuRef.current && !fitMenuRef.current.contains(e.target as Node)) {
        setFitMenuPos(null);
      }
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [fitMenuPos]);

  // No ocupar altura extra cuando todavía no existe ningún clip en la sesión
  if (audioClips.length === 0) return null;

  if (!selectedClip) {
    // En modo SONG 1:1 mantenemos el timeline limpio: el inspector aparece solo al seleccionar un clip de audio
    if (tracksViewMode === 'song') return null;
    return (
      <div className="audio-clip-inspector empty">
        <div className="inspector-idle-hint">
          <Wand2 size={13} />
          <span>
            Selecciona un clip para editar <strong>BPM / Warp</strong>, ajustar a compases, cambiar <strong>Pitch</strong>, <strong>Ganancia</strong>, <strong>Fades</strong> o invertir audio.
            <span className="inspector-shortcut-strip">
              {' '}· <strong>C</strong> Cuchilla · <strong>Shift+Borde</strong> Estirar · <strong>Ctrl+Arrastre</strong> Clonar
            </span>
          </span>
        </div>
      </div>
    );
  }

  const beatsPerMeasure = timeSignature === '3/4' ? 3 : timeSignature === '6/8' ? 6 : 4;
  const effectiveRate = getEffectiveClipPlaybackRate(selectedClip, projectBpm);
  const effectiveDurSec = getEffectiveClipDurationSeconds(selectedClip, projectBpm);
  const effectiveBars = getEffectiveClipDurationBeats(selectedClip, projectBpm) / beatsPerMeasure;
  const pitchSt = selectedClip.pitchSemitones ?? 0;
  const gainLinear = selectedClip.gain ?? 1.0;
  const gainDb = gainToDbSafe(gainLinear);
  const sliderGainDb = Number.isFinite(gainDb) ? clamp(gainDb, -24, 12) : -24;
  const preservePitch = selectedClip.preservePitch ?? true;
  const isWarped = Boolean(selectedClip.warpToProjectBpm);
  const isReversed = Boolean(selectedClip.reversed);

  const hasTransforms =
    isWarped ||
    isReversed ||
    pitchSt !== 0 ||
    Math.abs((selectedClip.playbackRate ?? 1) - 1) > 0.005 ||
    Math.abs(gainLinear - 1) > 0.01 ||
    (selectedClip.fadeInSeconds ?? 0.005) > 0.02 ||
    (selectedClip.fadeOutSeconds ?? 0.005) > 0.02;

  const commitName = () => {
    const trimmed = nameInput.trim();
    if (trimmed && trimmed !== selectedClip.name) {
      updateAudioClip(selectedClip.id, { name: trimmed });
    } else {
      setNameInput(selectedClip.name);
    }
  };

  const commitBpm = () => {
    const parsed = parseFloat(bpmInput.replace(',', '.'));
    if (Number.isFinite(parsed) && parsed >= MIN_CLIP_BPM && parsed <= MAX_CLIP_BPM) {
      setClipDetectedBpm(selectedClip.id, parsed);
    } else {
      setBpmInput(selectedClip.detectedBpm ? String(selectedClip.detectedBpm) : '');
    }
  };

  const handleFoldBpm = (factor: 0.5 | 2) => {
    const base = selectedClip.detectedBpm || projectBpm;
    const next = clamp(Math.round(base * factor * 10) / 10, MIN_CLIP_BPM, MAX_CLIP_BPM);
    setClipDetectedBpm(selectedClip.id, next);
  };

  return (
    <div className="audio-clip-inspector" role="region" aria-label="Inspector de clip de audio">
      {/* 1. Identidad del Clip */}
      <div className="inspector-group inspector-identity">
        <span
          className="inspector-track-swatch"
          style={{ backgroundColor: parentTrack?.color || '#e5a93c' }}
        />
        <input
          type="text"
          className="inspector-name-input"
          value={nameInput}
          onChange={(e) => setNameInput(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commitName();
              e.currentTarget.blur();
            } else if (e.key === 'Escape') {
              setNameInput(selectedClip.name);
              e.currentTarget.blur();
            }
          }}
          title="Renombrar clip seleccionado"
        />
        {selectedClipIds.length > 1 && (
          <span className="inspector-multi-badge" title={`${selectedClipIds.length} clips seleccionados`}>
            +{selectedClipIds.length - 1}
          </span>
        )}
        <span className="inspector-meta-readout" title="Duración musical y tiempo real del clip">
          {effectiveBars.toFixed(2)}c · {effectiveDurSec.toFixed(1)}s
        </span>
      </div>

      <div className="inspector-divider" />

      {/* 2. Tempo, Detección BPM, Warp Sync y Fit-to-Bars */}
      <div className="inspector-group inspector-tempo">
        <span className="inspector-label">BPM</span>
        <div className="inspector-bpm-field" title="BPM original del clip (editable manualmente)">
          <input
            type="text"
            className="inspector-bpm-input"
            value={bpmInput}
            placeholder="---"
            onChange={(e) => setBpmInput(e.target.value)}
            onBlur={commitBpm}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                commitBpm();
                e.currentTarget.blur();
              }
            }}
          />
          <button
            type="button"
            className="inspector-mini-btn"
            onClick={() => handleFoldBpm(0.5)}
            title="Dividir BPM detectado a la mitad (½×)"
          >
            ½×
          </button>
          <button
            type="button"
            className="inspector-mini-btn"
            onClick={() => handleFoldBpm(2)}
            title="Duplicar BPM detectado (2×)"
          >
            2×
          </button>
        </div>

        <button
          type="button"
          className="inspector-btn"
          onClick={() => detectClipBpm(selectedClip.id)}
          title="Analizar el audio y detectar su BPM automáticamente"
        >
          <Activity size={12} />
          <span>DETECTAR</span>
        </button>

        <button
          type="button"
          className={`inspector-btn ${isWarped ? 'active-warp' : ''}`}
          onClick={() => toggleClipWarp(selectedClip.id)}
          title={
            isWarped
              ? `Sincronizado al proyecto (${selectedClip.detectedBpm} → ${projectBpm} BPM · ${effectiveRate.toFixed(2)}×)`
              : 'Sincronizar velocidad del clip al BPM del proyecto (Tecla W)'
          }
        >
          <Gauge size={12} />
          <span>{isWarped ? `WARP ${effectiveRate.toFixed(2)}×` : 'SYNC BPM'}</span>
        </button>

        <button
          type="button"
          className="inspector-btn"
          onClick={() => applyClipBpmToProject(selectedClip.id)}
          title="Ajustar el BPM global del proyecto al BPM de este clip"
        >
          <ArrowUpRight size={12} />
          <span>AL PROYECTO</span>
        </button>

        {/* Menú rápido: Ajustar a N compases */}
        <div className="inspector-fit-wrapper" ref={fitMenuRef}>
          <button
            ref={fitBtnRef}
            type="button"
            className={`inspector-btn ${fitMenuPos ? 'active' : ''}`}
            onClick={() => {
              if (fitMenuPos) {
                setFitMenuPos(null);
              } else if (fitBtnRef.current) {
                const r = fitBtnRef.current.getBoundingClientRect();
                setFitMenuPos({
                  top: r.bottom + 4,
                  left: Math.min(r.left, window.innerWidth - 172)
                });
              }
            }}
            title="Estirar/encajar el clip exactamente a N compases musicales"
          >
            <ArrowDownToLine size={12} />
            <span>ENCAJAR</span>
          </button>
          {fitMenuPos && (
            <div
              className="inspector-fit-popover"
              style={{ top: fitMenuPos.top, left: fitMenuPos.left }}
            >
              <div className="inspector-fit-title">AJUSTAR A COMPASES</div>
              <div className="inspector-fit-grid">
                {FIT_BAR_OPTIONS.map((bars) => (
                  <button
                    key={bars}
                    type="button"
                    className="inspector-fit-option"
                    onClick={() => {
                      fitClipToBars(selectedClip.id, bars);
                      setFitMenuPos(null);
                    }}
                  >
                    {bars} {bars === 1 ? 'compás' : 'comp.'}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Preservación de tono vs Modo Cinta */}
        <button
          type="button"
          className={`inspector-btn compact ${preservePitch ? 'active-pitchlock' : ''}`}
          onClick={() => toggleClipPreservePitch(selectedClip.id)}
          title={
            preservePitch
              ? 'Modo Tono Fijo (WSOLA): cambia el tempo sin alterar la afinación. Clic para modo Cinta (Repitch).'
              : 'Modo Cinta (Repitch): el cambio de tempo modifica el tono como un vinilo/cinta. Clic para Tono Fijo.'
          }
        >
          {preservePitch ? <Lock size={11} /> : <Unlock size={11} />}
          <span>{preservePitch ? 'TONO FIJO' : 'CINTA'}</span>
        </button>
      </div>

      <div className="inspector-divider" />

      {/* 3. Pitch / Transposición */}
      <div className="inspector-group inspector-pitch">
        <span className="inspector-label">PITCH</span>
        <div className="inspector-stepper">
          <button
            type="button"
            className="inspector-step-btn"
            onClick={() => setClipPitch(selectedClip.id, pitchSt - 1)}
            disabled={pitchSt <= -12}
            title="Bajar 1 semitono"
          >
            −
          </button>
          <span
            className={`inspector-step-value ${pitchSt !== 0 ? 'modified' : ''}`}
            onDoubleClick={() => setClipPitch(selectedClip.id, 0)}
            title="Doble clic para restablecer a 0 st"
          >
            {pitchSt > 0 ? `+${pitchSt}` : pitchSt} st
          </span>
          <button
            type="button"
            className="inspector-step-btn"
            onClick={() => setClipPitch(selectedClip.id, pitchSt + 1)}
            disabled={pitchSt >= 12}
            title="Subir 1 semitono"
          >
            +
          </button>
        </div>
      </div>

      <div className="inspector-divider" />

      {/* 4. Ganancia, Normalización y Fades */}
      <div className="inspector-group inspector-gain">
        <Volume2 size={12} className="inspector-icon-muted" />
        <input
          type="range"
          className="inspector-gain-slider"
          min={-24}
          max={12}
          step={0.5}
          value={sliderGainDb}
          onChange={(e) => {
            const db = parseFloat(e.target.value);
            setClipGain(selectedClip.id, dbToGainSafe(db));
          }}
          onDoubleClick={() => setClipGain(selectedClip.id, 1.0)}
          title="Ganancia del clip (-24 a +12 dB · doble clic para 0 dB)"
        />
        <span
          className={`inspector-db-readout ${Math.abs(gainLinear - 1) > 0.02 ? 'modified' : ''}`}
          onDoubleClick={() => setClipGain(selectedClip.id, 1.0)}
          title="Doble clic para 0.0 dB"
        >
          {formatClipDb(gainLinear)}
        </span>

        <button
          type="button"
          className="inspector-btn compact"
          onClick={() => normalizeClip(selectedClip.id, -1.0)}
          title="Normalizar pico del clip a -1.0 dBFS (Tecla N)"
        >
          <Sparkles size={11} />
          <span>NORM</span>
        </button>

        <span
          className="inspector-fade-pill"
          onDoubleClick={() => setClipFade(selectedClip.id, 0.005, 0.005)}
          title="Fade In / Fade Out activos (arrastra las esquinas del clip o doble clic aquí para reiniciar)"
        >
          F {Math.round((selectedClip.fadeInSeconds ?? 0.005) * 1000)}/{Math.round((selectedClip.fadeOutSeconds ?? 0.005) * 1000)}ms
        </span>
      </div>

      <div className="inspector-divider" />

      {/* 5. Utilidades rápidas: Reverse, Recortar silencio, Reset */}
      <div className="inspector-group inspector-utils">
        <button
          type="button"
          className={`inspector-btn compact ${isReversed ? 'active-reverse' : ''}`}
          onClick={() => toggleClipReverse(selectedClip.id)}
          title="Invertir reproducción del clip (Reverse · Shift+R)"
        >
          <FlipHorizontal2 size={12} />
          <span>REV</span>
        </button>

        <button
          type="button"
          className="inspector-btn compact"
          onClick={() => trimClipLeadingSilence(selectedClip.id)}
          title="Recortar silencio inicial y alinear el primer transiente al inicio del clip"
        >
          <ScissorsLineDashed size={12} />
          <span>SILENCIO</span>
        </button>

        {hasTransforms && (
          <button
            type="button"
            className="inspector-btn compact reset-btn"
            onClick={() => resetClipTransforms(selectedClip.id)}
            title="Restablecer BPM Warp, Pitch, Reverse, Ganancia y Fades de este clip"
          >
            <RotateCcw size={11} />
          </button>
        )}
      </div>

      <div className="inspector-divider" />

      {/* 6. Oído Prisma (Tonalidad, Armonía, Notas y Drums en 1 clic) */}
      <div className="inspector-group">
        <button
          type="button"
          className={`inspector-btn compact prism-trigger-btn ${prismRect ? 'active' : ''}`}
          onClick={(e) => {
            if (prismRect) {
              setPrismRect(null);
            } else {
              setPrismRect(e.currentTarget.getBoundingClientRect());
            }
          }}
          aria-label="Oído Prisma"
        >
          <Triangle size={11} />
        </button>
      </div>

      {prismRect && (
        <AudioPrismPopover
          clip={selectedClip}
          anchorRect={prismRect}
          onClose={() => setPrismRect(null)}
        />
      )}
    </div>
  );
};
