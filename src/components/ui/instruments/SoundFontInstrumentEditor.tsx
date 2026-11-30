/**
 * SoundFontInstrumentEditor.tsx
 * Interfaz VST open-canvas y minimalista para Phosphor Sampler (SoundFont SF2 / SF3 / WAF).
 * Comparte el mismo chasis y filosofía sin cajas anidadas que Phosphor Grand y Phosphor-1:
 * - Browser de bancos y patches limpio con búsqueda rápida y render incremental
 * - Strip inferior con RotaryKnobs nativos (AMP / CHORUS / REVERB) y stepper de transposición
 * - Mini teclado interactivo de 2 octavas (C3–C5)
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ClipboardPaste,
  Copy,
  Play,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  Volume2
} from 'lucide-react';
import { useSongStore } from '../../../store/songStore';
import { useShallow } from 'zustand/react/shallow';
import { toneEngine } from '../../../audio/toneEngine';
import { RotaryKnob } from '../RotaryKnob';
import { importSoundFontFiles } from '../../../core/session/projectFileImport';
import { formatPatchNumber } from '../../../core/audio/soundfont/sf2Parser';
import { soundfontRegistry } from '../../../core/audio/soundfont/soundfontRegistry';
import {
  DEFAULT_SOUNDFONT_CHORUS,
  DEFAULT_SOUNDFONT_REVERB
} from '../../../core/audio/soundfont/soundfontFx';
import { getChannelSoundFontParams } from '../../../core/audio/instruments/instrumentRegistry';
import { getScaleNotes, type ScaleType } from '../../../core/music';
import type {
  ChannelSoundFontConfig,
  SoundFontAsset,
  SoundFontChorusConfig,
  SoundFontPatchInfo,
  SoundFontReverbConfig
} from '../../../utils/typeDefinitions';

const PATCH_PAGE_SIZE = 140;

const MINI_KEYBOARD_NOTES: ReadonlyArray<{ note: string; isBlack: boolean; label?: string }> = [
  { note: 'C3', isBlack: false, label: 'C3' },
  { note: 'C#3', isBlack: true },
  { note: 'D3', isBlack: false },
  { note: 'D#3', isBlack: true },
  { note: 'E3', isBlack: false },
  { note: 'F3', isBlack: false },
  { note: 'F#3', isBlack: true },
  { note: 'G3', isBlack: false },
  { note: 'G#3', isBlack: true },
  { note: 'A3', isBlack: false },
  { note: 'A#3', isBlack: true },
  { note: 'B3', isBlack: false },
  { note: 'C4', isBlack: false, label: 'C4' },
  { note: 'C#4', isBlack: true },
  { note: 'D4', isBlack: false },
  { note: 'D#4', isBlack: true },
  { note: 'E4', isBlack: false },
  { note: 'F4', isBlack: false },
  { note: 'F#4', isBlack: true },
  { note: 'G4', isBlack: false },
  { note: 'G#4', isBlack: true },
  { note: 'A4', isBlack: false },
  { note: 'A#4', isBlack: true },
  { note: 'B4', isBlack: false },
  { note: 'C5', isBlack: false, label: 'C5' }
];

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface SoundFontInstrumentEditorProps {
  channelId: string;
}

export const SoundFontInstrumentEditor: React.FC<SoundFontInstrumentEditorProps> = ({ channelId }) => {
  const {
    channel,
    soundfonts,
    soundfontClipboard,
    setChannelSoundFontConfig,
    removeSoundFontAsset,
    hydrateSoundFontCatalog,
    copySoundFontConfig,
    pasteSoundFontConfig,
    currentKey,
    currentScale
  } = useSongStore(
    useShallow((s) => ({
      channel: s.channels[channelId],
      soundfonts: s.soundfonts || [],
      soundfontClipboard: s.soundfontClipboard,
      setChannelSoundFontConfig: s.setChannelSoundFontConfig,
      removeSoundFontAsset: s.removeSoundFontAsset,
      hydrateSoundFontCatalog: s.hydrateSoundFontCatalog,
      copySoundFontConfig: s.copySoundFontConfig,
      pasteSoundFontConfig: s.pasteSoundFontConfig,
      currentKey: s.key || 'C',
      currentScale: (s.scale || 'major') as ScaleType
    }))
  );

  const activeConfig = useMemo(() => getChannelSoundFontParams(channel), [channel]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedSoundFontId, setSelectedSoundFontId] = useState<string>(
    () => activeConfig?.soundfontId || soundfonts[0]?.id || ''
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [bankFilter, setBankFilter] = useState<number | 'all'>('all');
  const [visibleLimit, setVisibleLimit] = useState(PATCH_PAGE_SIZE);
  const [autoPreview, setAutoPreview] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [pressedKey, setPressedKey] = useState<string | null>(null);
  const [copiedNotice, setCopiedNotice] = useState(false);
  const [missingBinaryMap, setMissingBinaryMap] = useState<Record<string, boolean>>({});

  // Hidratar catálogo ligero desde IndexedDB bajo demanda al abrir el editor
  useEffect(() => {
    hydrateSoundFontCatalog().catch(() => {});
  }, [hydrateSoundFontCatalog]);

  // Sincronizar SoundFont seleccionado cuando cambia canal o lista
  useEffect(() => {
    if (activeConfig?.soundfontId && soundfonts.some((s) => s.id === activeConfig.soundfontId)) {
      setSelectedSoundFontId(activeConfig.soundfontId);
    } else if (soundfonts.length > 0 && !soundfonts.some((s) => s.id === selectedSoundFontId)) {
      setSelectedSoundFontId(soundfonts[0].id);
    } else if (soundfonts.length === 0) {
      setSelectedSoundFontId('');
    }
  }, [channelId, activeConfig?.soundfontId, soundfonts, selectedSoundFontId]);

  // Verificar disponibilidad binaria en RAM o IndexedDB para el banco seleccionado
  useEffect(() => {
    if (!selectedSoundFontId) return;
    let cancelled = false;
    if (soundfontRegistry.has(selectedSoundFontId)) {
      setMissingBinaryMap((prev) =>
        prev[selectedSoundFontId] ? { ...prev, [selectedSoundFontId]: false } : prev
      );
      return;
    }
    soundfontRegistry.ensureLoaded(selectedSoundFontId).then((parsed) => {
      if (cancelled) return;
      setMissingBinaryMap((prev) => ({ ...prev, [selectedSoundFontId]: !parsed }));
    });
    return () => {
      cancelled = true;
    };
  }, [selectedSoundFontId]);

  useEffect(() => {
    setBankFilter('all');
    setSearchQuery('');
    setVisibleLimit(PATCH_PAGE_SIZE);
  }, [selectedSoundFontId]);

  useEffect(() => {
    setVisibleLimit(PATCH_PAGE_SIZE);
  }, [searchQuery, bankFilter]);

  const selectedAsset: SoundFontAsset | undefined = useMemo(
    () => soundfonts.find((sf) => sf.id === selectedSoundFontId),
    [soundfonts, selectedSoundFontId]
  );

  const availableBanks = useMemo(() => {
    if (!selectedAsset) return [];
    const banks = new Set<number>();
    for (const p of selectedAsset.patches) banks.add(p.bank);
    return Array.from(banks).sort((a, b) => a - b);
  }, [selectedAsset]);

  const filteredPatches = useMemo(() => {
    if (!selectedAsset) return [];
    const q = searchQuery.trim().toLowerCase();
    return selectedAsset.patches.filter((p) => {
      if (bankFilter !== 'all' && p.bank !== bankFilter) return false;
      if (!q) return true;
      const code = formatPatchNumber(p.bank, p.program);
      return (
        p.name.toLowerCase().includes(q) ||
        code.includes(q) ||
        String(p.program).includes(q)
      );
    });
  }, [selectedAsset, bankFilter, searchQuery]);

  const visiblePatches = useMemo(
    () => filteredPatches.slice(0, visibleLimit),
    [filteredPatches, visibleLimit]
  );

  const hasAssignedSf = Boolean(activeConfig?.soundfontId);
  const gainVal = activeConfig?.gain ?? 1.0;
  const releaseMult = activeConfig?.releaseMultiplier ?? 1.0;
  const transposeVal = activeConfig?.transpose ?? 0;

  const chorusCfg: SoundFontChorusConfig = useMemo(
    () =>
      activeConfig?.chorus
        ? { ...DEFAULT_SOUNDFONT_CHORUS, ...activeConfig.chorus }
        : DEFAULT_SOUNDFONT_CHORUS,
    [activeConfig?.chorus]
  );

  const reverbCfg: SoundFontReverbConfig = useMemo(
    () =>
      activeConfig?.reverb
        ? { ...DEFAULT_SOUNDFONT_REVERB, ...activeConfig.reverb }
        : DEFAULT_SOUNDFONT_REVERB,
    [activeConfig?.reverb]
  );

  const handleUploadFiles = useCallback(
    async (files: FileList | File[] | null) => {
      if (!files || files.length === 0) return;
      setIsUploading(true);
      try {
        const imported = await importSoundFontFiles(Array.from(files), channelId, {
          allowWebAudioFont: true
        });
        if (imported.length > 0) {
          setSelectedSoundFontId(imported[0].id);
          setMissingBinaryMap((prev) => ({ ...prev, [imported[0].id]: false }));
        }
      } finally {
        setIsUploading(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    },
    [channelId]
  );

  const handleSelectPatch = useCallback(
    (asset: SoundFontAsset, patch: SoundFontPatchInfo) => {
      const nextConfig: ChannelSoundFontConfig = {
        soundfontId: asset.id,
        bank: patch.bank,
        program: patch.program,
        patchName: patch.name,
        gain: activeConfig?.gain ?? 1.0,
        releaseMultiplier: activeConfig?.releaseMultiplier ?? 1.0,
        transpose: activeConfig?.transpose ?? 0,
        ...(activeConfig?.chorus ? { chorus: { ...activeConfig.chorus } } : {}),
        ...(activeConfig?.reverb ? { reverb: { ...activeConfig.reverb } } : {})
      };
      setChannelSoundFontConfig(channelId, nextConfig);

      if (autoPreview) {
        const previewNote = patch.bank === 128 ? 'C2' : `${currentKey}4`;
        setTimeout(() => {
          toneEngine.playNotePreview(previewNote, channelId, 0.8);
        }, 35);
      }
    },
    [activeConfig, autoPreview, channelId, currentKey, setChannelSoundFontConfig]
  );

  const updateParam = useCallback(
    (patch: Partial<ChannelSoundFontConfig>) => {
      if (!activeConfig?.soundfontId) return;
      setChannelSoundFontConfig(channelId, { ...activeConfig, ...patch });
    },
    [activeConfig, channelId, setChannelSoundFontConfig]
  );

  const updateChorus = useCallback(
    (patch: Partial<SoundFontChorusConfig>) => {
      if (!activeConfig?.soundfontId) return;
      setChannelSoundFontConfig(channelId, {
        ...activeConfig,
        chorus: { ...chorusCfg, ...patch }
      });
    },
    [activeConfig, channelId, chorusCfg, setChannelSoundFontConfig]
  );

  const updateReverb = useCallback(
    (patch: Partial<SoundFontReverbConfig>) => {
      if (!activeConfig?.soundfontId) return;
      setChannelSoundFontConfig(channelId, {
        ...activeConfig,
        reverb: { ...reverbCfg, ...patch }
      });
    },
    [activeConfig, channelId, reverbCfg, setChannelSoundFontConfig]
  );

  const handleResetParams = () => {
    if (!activeConfig?.soundfontId) return;
    setChannelSoundFontConfig(channelId, {
      ...activeConfig,
      gain: 1.0,
      releaseMultiplier: 1.0,
      transpose: 0,
      chorus: { ...DEFAULT_SOUNDFONT_CHORUS },
      reverb: { ...DEFAULT_SOUNDFONT_REVERB }
    });
  };

  const handleCopy = () => {
    copySoundFontConfig(channelId);
    setCopiedNotice(true);
    setTimeout(() => setCopiedNotice(false), 1200);
  };

  const handlePaste = () => {
    pasteSoundFontConfig(channelId);
  };

  const handleAuditionChord = () => {
    if (!hasAssignedSf) return;
    const scaleNotes = getScaleNotes(currentKey, currentScale);
    const notes = [
      `${scaleNotes[0] || 'C'}4`,
      `${scaleNotes[2] || 'E'}4`,
      `${scaleNotes[4] || 'G'}4`
    ];
    notes.forEach((n, idx) => {
      setTimeout(() => toneEngine.playNotePreview(n, channelId, 0.78), idx * 42);
    });
  };

  const handleKeyDownMouse = (note: string) => {
    if (!hasAssignedSf) return;
    setPressedKey(note);
    toneEngine.startNote(note, channelId, 0.85);
  };

  const handleKeyUpMouse = (note: string) => {
    if (!hasAssignedSf) return;
    setPressedKey((curr) => (curr === note ? null : curr));
    toneEngine.stopNote(note, channelId);
  };

  const handleDeleteAsset = (e: React.MouseEvent, asset: SoundFontAsset) => {
    e.stopPropagation();
    removeSoundFontAsset(asset.id);
    if (selectedSoundFontId === asset.id) {
      const remaining = soundfonts.filter((s) => s.id !== asset.id);
      setSelectedSoundFontId(remaining[0]?.id || '');
    }
  };

  const isSelectedMissing = Boolean(selectedSoundFontId && missingBinaryMap[selectedSoundFontId]);

  return (
    <div className="vst-open-canvas sf-vst-canvas">
      <input
        ref={fileInputRef}
        type="file"
        accept=".sf2,.sf3,.js,.json"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => handleUploadFiles(e.target.files)}
      />

      {/* Subbar superior: patch activo + subir + utilidades */}
      <div className="vst-subbar">
        <div className="sf-subbar-left">
          <div className={`sf-active-patch-readout ${hasAssignedSf ? 'has-patch' : ''}`}>
            {activeConfig ? (
              <>
                <span className="sf-patch-code-tag">
                  {formatPatchNumber(activeConfig.bank, activeConfig.program)}
                </span>
                <span className="sf-patch-active-name">{activeConfig.patchName || 'Patch'}</span>
              </>
            ) : (
              <span className="sf-patch-empty-label">Sin patch seleccionado</span>
            )}
          </div>

          <button
            type="button"
            className="sf-upload-pill-btn"
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploading}
            title="Cargar archivo SoundFont (.sf2, .sf3 o WebAudioFont .js/.json)"
          >
            <Upload size={12} />
            <span>{isUploading ? 'Cargando...' : 'Cargar SF2 / SF3'}</span>
          </button>
        </div>

        <div className="vst-subbar-actions">
          <button
            type="button"
            className={`instrument-studio-icon-btn ${autoPreview ? 'is-sf-active' : ''}`}
            onClick={() => setAutoPreview((v) => !v)}
            title="Reproducir nota al elegir patch"
          >
            <Volume2 size={12} />
            <span>AUTO</span>
          </button>
          <button
            type="button"
            className="instrument-studio-icon-btn"
            onClick={handleCopy}
            disabled={!hasAssignedSf}
            title="Copiar ajustes"
          >
            {copiedNotice ? <Check size={12} style={{ color: '#fbbf24' }} /> : <Copy size={12} />}
          </button>
          <button
            type="button"
            className="instrument-studio-icon-btn"
            onClick={handlePaste}
            disabled={!soundfontClipboard}
            title={soundfontClipboard ? 'Pegar ajustes' : 'Portapapeles vacío'}
          >
            <ClipboardPaste size={12} />
          </button>
          <button
            type="button"
            className="instrument-studio-icon-btn"
            onClick={handleResetParams}
            disabled={!hasAssignedSf}
            title="Restablecer parámetros y FX"
          >
            <RotateCcw size={12} />
          </button>
          <button
            type="button"
            className="instrument-studio-icon-btn is-audition is-sf-audition"
            onClick={handleAuditionChord}
            disabled={!hasAssignedSf}
            title="Escuchar acorde en la tonalidad actual"
          >
            <Play size={11} />
            <span>TEST</span>
          </button>
        </div>
      </div>

      {/* Zona principal abierta: Bancos | Patches (sin cajas anidadas) */}
      {soundfonts.length === 0 ? (
        <div className="sf-empty-open-canvas">
          <button
            type="button"
            className="sf-empty-drop-trigger"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={22} strokeWidth={1.6} />
            <span className="sf-empty-title">Arrastra o selecciona un archivo SoundFont</span>
            <span className="sf-empty-sub">.sf2 · .sf3 · WebAudioFont (.js / .json)</span>
          </button>
        </div>
      ) : (
        <div className="sf-browser-open">
          {/* Columna izquierda: Bancos */}
          <div className="sf-banks-col">
            <div className="vst-section-kicker">
              <span>BANCOS</span>
              <span className="vst-kicker-val">{soundfonts.length}</span>
            </div>
            <div className="sf-banks-list">
              {soundfonts.map((asset) => {
                const isSelected = asset.id === selectedSoundFontId;
                const isAssigned = activeConfig?.soundfontId === asset.id;
                return (
                  <div
                    key={asset.id}
                    className={`sf-bank-row ${isSelected ? 'is-selected' : ''} ${isAssigned ? 'is-assigned' : ''}`}
                    onClick={() => setSelectedSoundFontId(asset.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedSoundFontId(asset.id);
                      }
                    }}
                  >
                    <div className="sf-bank-row-main">
                      <span className="sf-bank-name" title={asset.fileName}>
                        {isAssigned && <span className="sf-bank-dot" />}
                        <span className="sf-truncate">{asset.name}</span>
                      </span>
                      <button
                        type="button"
                        className="sf-bank-del-btn"
                        onClick={(e) => handleDeleteAsset(e, asset)}
                        title="Eliminar banco"
                        aria-label={`Eliminar ${asset.name}`}
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                    <div className="sf-bank-meta">
                      <span>{asset.patches.length} patches</span>
                      <span>{formatBytes(asset.sizeBytes)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Columna derecha: Buscador + Lista de Patches */}
          <div className="sf-patches-col">
            <div className="sf-patches-toolbar">
              <div className="sf-search-field">
                <Search size={12} className="sf-search-ic" />
                <input
                  type="text"
                  className="sf-search-input"
                  placeholder="Buscar patch..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {searchQuery && (
                  <button
                    type="button"
                    className="sf-search-clear-btn"
                    onClick={() => setSearchQuery('')}
                    aria-label="Limpiar búsqueda"
                  >
                    ×
                  </button>
                )}
              </div>

              {selectedAsset && (
                <span className="vst-kicker-val">
                  {filteredPatches.length}/{selectedAsset.patches.length}
                </span>
              )}
            </div>

            {availableBanks.length > 1 && (
              <div className="sf-bank-filter-strip">
                <button
                  type="button"
                  className={`sf-filter-chip ${bankFilter === 'all' ? 'active' : ''}`}
                  onClick={() => setBankFilter('all')}
                >
                  Todos
                </button>
                {availableBanks.map((bank) => (
                  <button
                    key={bank}
                    type="button"
                    className={`sf-filter-chip ${bankFilter === bank ? 'active' : ''}`}
                    onClick={() => setBankFilter(bank)}
                  >
                    {bank === 128 ? 'Drums' : `B${String(bank).padStart(3, '0')}`}
                  </button>
                ))}
              </div>
            )}

            {isSelectedMissing && (
              <div className="sf-missing-inline">
                <AlertTriangle size={12} />
                <span>Archivo local no encontrado. Vuelve a cargarlo para reproducir.</span>
                <button
                  type="button"
                  className="sf-missing-reload-btn"
                  onClick={() => fileInputRef.current?.click()}
                >
                  Cargar
                </button>
              </div>
            )}

            <div className="sf-patches-list">
              {selectedAsset && visiblePatches.length > 0 ? (
                <>
                  {visiblePatches.map((patch) => {
                    const isPatchActive =
                      activeConfig?.soundfontId === selectedAsset.id &&
                      activeConfig.bank === patch.bank &&
                      activeConfig.program === patch.program;
                    return (
                      <button
                        key={`${patch.bank}-${patch.program}-${patch.name}`}
                        type="button"
                        className={`sf-patch-item ${isPatchActive ? 'is-active' : ''}`}
                        onClick={() => handleSelectPatch(selectedAsset, patch)}
                      >
                        <span className="sf-patch-item-num">
                          {formatPatchNumber(patch.bank, patch.program)}
                        </span>
                        <span className="sf-patch-item-name">{patch.name}</span>
                      </button>
                    );
                  })}
                  {filteredPatches.length > visibleLimit && (
                    <button
                      type="button"
                      className="sf-show-more-btn"
                      onClick={() => setVisibleLimit((n) => n + PATCH_PAGE_SIZE)}
                    >
                      Mostrar más ({filteredPatches.length - visibleLimit} restantes)
                    </button>
                  )}
                </>
              ) : (
                <div className="sf-patches-empty">Sin coincidencias</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Strip VST inferior: AMP / CHORUS / REVERB con RotaryKnobs (cero cajas anidadas) */}
      <div className={`sf-vst-controls-open ${!hasAssignedSf ? 'is-disabled' : ''}`}>
        {/* 1. AMP & PITCH */}
        <div className="vst-open-col">
          <div className="vst-section-kicker">
            <span>AMP · PITCH</span>
          </div>
          <div className="sf-knobs-row">
            <RotaryKnob
              label="GAIN"
              value={Math.round(gainVal * 100)}
              min={0}
              max={200}
              step={1}
              defaultValue={100}
              unit="%"
              size={38}
              accentColor="#f59e0b"
              onChange={(v) => updateParam({ gain: v / 100 })}
            />
            <RotaryKnob
              label="RELEASE"
              value={releaseMult}
              min={0.2}
              max={3.0}
              step={0.05}
              defaultValue={1.0}
              size={38}
              accentColor="#f59e0b"
              displayValue={`${releaseMult.toFixed(2)}x`}
              onChange={(v) => updateParam({ releaseMultiplier: v })}
            />
            <div className="sf-transpose-block">
              <span className="sf-transpose-label">TRANSPOSE</span>
              <div className="sf-transpose-stepper">
                <button
                  type="button"
                  className="sf-step-btn"
                  disabled={!hasAssignedSf}
                  onClick={() => updateParam({ transpose: Math.max(-24, transposeVal - 12) })}
                  title="-1 octava"
                >
                  -12
                </button>
                <button
                  type="button"
                  className="sf-step-btn"
                  disabled={!hasAssignedSf}
                  onClick={() => updateParam({ transpose: Math.max(-24, transposeVal - 1) })}
                  title="-1 semitono"
                >
                  -1
                </button>
                <button
                  type="button"
                  className="sf-transpose-val"
                  disabled={!hasAssignedSf}
                  onClick={() => updateParam({ transpose: 0 })}
                  title="Restablecer a 0"
                >
                  {transposeVal > 0 ? `+${transposeVal}` : transposeVal}
                </button>
                <button
                  type="button"
                  className="sf-step-btn"
                  disabled={!hasAssignedSf}
                  onClick={() => updateParam({ transpose: Math.min(24, transposeVal + 1) })}
                  title="+1 semitono"
                >
                  +1
                </button>
                <button
                  type="button"
                  className="sf-step-btn"
                  disabled={!hasAssignedSf}
                  onClick={() => updateParam({ transpose: Math.min(24, transposeVal + 12) })}
                  title="+1 octava"
                >
                  +12
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* 2. CHORUS */}
        <div className="vst-open-col">
          <div className="vst-section-kicker">
            <span>CHORUS</span>
            <button
              type="button"
              className={`sf-fx-toggle-chip ${chorusCfg.enabled ? 'active' : ''}`}
              disabled={!hasAssignedSf}
              onClick={() => updateChorus({ enabled: !chorusCfg.enabled })}
            >
              {chorusCfg.enabled ? 'ON' : 'OFF'}
            </button>
          </div>
          <div className={`sf-knobs-row ${!chorusCfg.enabled ? 'is-bypassed' : ''}`}>
            <RotaryKnob
              label="RATE"
              value={chorusCfg.rate}
              min={0.1}
              max={8.0}
              step={0.1}
              defaultValue={DEFAULT_SOUNDFONT_CHORUS.rate}
              size={38}
              accentColor="#38bdf8"
              displayValue={`${chorusCfg.rate.toFixed(1)}Hz`}
              onChange={(v) => updateChorus({ enabled: true, rate: v })}
            />
            <RotaryKnob
              label="DEPTH"
              value={Math.round(chorusCfg.depth * 100)}
              min={0}
              max={100}
              step={1}
              defaultValue={Math.round(DEFAULT_SOUNDFONT_CHORUS.depth * 100)}
              unit="%"
              size={38}
              accentColor="#38bdf8"
              onChange={(v) => updateChorus({ enabled: true, depth: v / 100 })}
            />
            <RotaryKnob
              label="MIX"
              value={Math.round(chorusCfg.mix * 100)}
              min={0}
              max={100}
              step={1}
              defaultValue={Math.round(DEFAULT_SOUNDFONT_CHORUS.mix * 100)}
              unit="%"
              size={38}
              accentColor="#38bdf8"
              onChange={(v) => updateChorus({ enabled: true, mix: v / 100 })}
            />
          </div>
        </div>

        {/* 3. REVERB */}
        <div className="vst-open-col">
          <div className="vst-section-kicker">
            <span>REVERB</span>
            <button
              type="button"
              className={`sf-fx-toggle-chip ${reverbCfg.enabled ? 'active' : ''}`}
              disabled={!hasAssignedSf}
              onClick={() => updateReverb({ enabled: !reverbCfg.enabled })}
            >
              {reverbCfg.enabled ? 'ON' : 'OFF'}
            </button>
          </div>
          <div className={`sf-knobs-row ${!reverbCfg.enabled ? 'is-bypassed' : ''}`}>
            <RotaryKnob
              label="DECAY"
              value={reverbCfg.decay}
              min={0.3}
              max={6.0}
              step={0.1}
              defaultValue={DEFAULT_SOUNDFONT_REVERB.decay}
              unit="s"
              size={38}
              accentColor="#c084fc"
              onChange={(v) => updateReverb({ enabled: true, decay: v })}
            />
            <RotaryKnob
              label="MIX"
              value={Math.round(reverbCfg.mix * 100)}
              min={0}
              max={100}
              step={1}
              defaultValue={Math.round(DEFAULT_SOUNDFONT_REVERB.mix * 100)}
              unit="%"
              size={38}
              accentColor="#c084fc"
              onChange={(v) => updateReverb({ enabled: true, mix: v / 100 })}
            />
          </div>
        </div>
      </div>

      {/* Mini teclado interactivo de audición (C3 - C5) */}
      <div className="sf-mini-keyboard-strip">
        <div className={`sf-mini-keyboard ${!hasAssignedSf ? 'disabled' : ''}`}>
          {MINI_KEYBOARD_NOTES.map((k) => (
            <button
              key={k.note}
              type="button"
              disabled={!hasAssignedSf}
              className={`sf-kb-key ${k.isBlack ? 'black' : 'white'} ${pressedKey === k.note ? 'active' : ''}`}
              onPointerDown={(e) => {
                e.preventDefault();
                handleKeyDownMouse(k.note);
              }}
              onPointerUp={() => handleKeyUpMouse(k.note)}
              onPointerLeave={() => {
                if (pressedKey === k.note) handleKeyUpMouse(k.note);
              }}
              onPointerCancel={() => {
                if (pressedKey === k.note) handleKeyUpMouse(k.note);
              }}
              title={k.note}
            >
              {k.label && <span className="sf-kb-label">{k.label}</span>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
