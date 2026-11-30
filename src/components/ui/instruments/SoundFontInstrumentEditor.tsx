/**
 * SoundFontInstrumentEditor.tsx
 * Interfaz VST open-canvas y minimalista para Phosphor Sampler (SoundFont SF2 / SF3 / WAF).
 * - Vista principal VST: Arte vectorial Phosphor por familia (Keys, Bass, Guitar, Drums, Strings, Brass),
 *   nombre prominente del sonido, navegación ◀/▶, knobs AMP / CHORUS / REVERB y teclado de 4 octavas (C2–C6).
 * - Explorador de bancos y búsqueda oculto bajo el botón "Explorar sonidos", con auto-scroll instantáneo
 *   centrado en el patch activo al abrirse.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Copy,
  ListMusic,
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
import { SoundFontHeroArt } from './SoundFontHeroArt';
import {
  SOUNDFONT_CATEGORY_LABELS,
  detectSoundFontCategory
} from './soundfontCategory';
import type {
  ChannelSoundFontConfig,
  SoundFontAsset,
  SoundFontChorusConfig,
  SoundFontPatchInfo,
  SoundFontReverbConfig
} from '../../../utils/typeDefinitions';

const PATCH_PAGE_SIZE = 140;

const OCTAVE_NOTES: ReadonlyArray<{ pitch: string; isBlack: boolean }> = [
  { pitch: 'C', isBlack: false },
  { pitch: 'C#', isBlack: true },
  { pitch: 'D', isBlack: false },
  { pitch: 'D#', isBlack: true },
  { pitch: 'E', isBlack: false },
  { pitch: 'F', isBlack: false },
  { pitch: 'F#', isBlack: true },
  { pitch: 'G', isBlack: false },
  { pitch: 'G#', isBlack: true },
  { pitch: 'A', isBlack: false },
  { pitch: 'A#', isBlack: true },
  { pitch: 'B', isBlack: false }
];

/** Teclado interactivo de 4 octavas: C2 a C6 (ideal para bajos, medios y agudos) */
const MINI_KEYBOARD_NOTES: ReadonlyArray<{ note: string; isBlack: boolean; label?: string }> = [
  ...[2, 3, 4, 5].flatMap((oct) =>
    OCTAVE_NOTES.map((k) => ({
      note: `${k.pitch}${oct}`,
      isBlack: k.isBlack,
      label: k.pitch === 'C' ? `C${oct}` : undefined
    }))
  ),
  { note: 'C6', isBlack: false, label: 'C6' }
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
  const hasAssignedSf = Boolean(activeConfig?.soundfontId);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const activePatchRef = useRef<HTMLButtonElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [isBrowserOpen, setIsBrowserOpen] = useState<boolean>(() => !hasAssignedSf);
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

  // Si el canal cambia o se queda sin patch asignado, ajustar visibilidad del explorador
  useEffect(() => {
    if (!hasAssignedSf) {
      setIsBrowserOpen(true);
    }
  }, [channelId, hasAssignedSf]);

  // Sincronizar banco seleccionado en el explorador
  useEffect(() => {
    if (activeConfig?.soundfontId && soundfonts.some((s) => s.id === activeConfig.soundfontId)) {
      setSelectedSoundFontId(activeConfig.soundfontId);
    } else if (soundfonts.length > 0 && !soundfonts.some((s) => s.id === selectedSoundFontId)) {
      setSelectedSoundFontId(soundfonts[0].id);
    } else if (soundfonts.length === 0) {
      setSelectedSoundFontId('');
    }
  }, [channelId, activeConfig?.soundfontId, soundfonts, selectedSoundFontId]);

  // Verificar disponibilidad binaria del banco seleccionado o activo
  const checkSoundFontId = selectedSoundFontId || activeConfig?.soundfontId || '';
  useEffect(() => {
    if (!checkSoundFontId) return;
    let cancelled = false;
    if (soundfontRegistry.has(checkSoundFontId)) {
      setMissingBinaryMap((prev) =>
        prev[checkSoundFontId] ? { ...prev, [checkSoundFontId]: false } : prev
      );
      return;
    }
    soundfontRegistry.ensureLoaded(checkSoundFontId).then((parsed) => {
      if (cancelled) return;
      setMissingBinaryMap((prev) => ({ ...prev, [checkSoundFontId]: !parsed }));
    });
    return () => {
      cancelled = true;
    };
  }, [checkSoundFontId]);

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

  const activeAsset: SoundFontAsset | undefined = useMemo(
    () => soundfonts.find((sf) => sf.id === activeConfig?.soundfontId),
    [soundfonts, activeConfig?.soundfontId]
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

  // Índice del patch activo dentro de la lista filtrada para garantizar que se renderice y se centre
  const activeFilteredIndex = useMemo(() => {
    if (!activeConfig || !selectedAsset || activeConfig.soundfontId !== selectedAsset.id) return -1;
    return filteredPatches.findIndex(
      (p) => p.bank === activeConfig.bank && p.program === activeConfig.program
    );
  }, [activeConfig, selectedAsset, filteredPatches]);

  const effectiveLimit = useMemo(() => {
    if (activeFilteredIndex >= visibleLimit) {
      return activeFilteredIndex + 40;
    }
    return visibleLimit;
  }, [activeFilteredIndex, visibleLimit]);

  const visiblePatches = useMemo(
    () => filteredPatches.slice(0, effectiveLimit),
    [filteredPatches, effectiveLimit]
  );

  // Al abrir el explorador (o cambiar de banco), hacer scroll directo al patch activo
  useEffect(() => {
    if (!isBrowserOpen) return;
    if (activeConfig?.soundfontId && selectedSoundFontId !== activeConfig.soundfontId && !searchQuery) {
      setSelectedSoundFontId(activeConfig.soundfontId);
    }
    const rafId = requestAnimationFrame(() => {
      activePatchRef.current?.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior });
    });
    return () => cancelAnimationFrame(rafId);
  }, [isBrowserOpen, selectedSoundFontId, activeFilteredIndex, activeConfig?.soundfontId, searchQuery]);

  const visualCategory = useMemo(
    () =>
      detectSoundFontCategory(
        activeConfig?.patchName,
        activeConfig?.bank ?? 0,
        activeConfig?.program ?? 0
      ),
    [activeConfig?.patchName, activeConfig?.bank, activeConfig?.program]
  );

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
          setIsBrowserOpen(false);
        }
      } finally {
        setIsUploading(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    },
    [channelId]
  );

  const handleSelectPatch = useCallback(
    (asset: SoundFontAsset, patch: SoundFontPatchInfo, shouldPreview = autoPreview) => {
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

      if (shouldPreview) {
        const cat = detectSoundFontCategory(patch.name, patch.bank, patch.program);
        const previewNote =
          patch.bank === 128 ? 'C2' : cat === 'bass' ? `${currentKey}2` : `${currentKey}4`;
        setTimeout(() => {
          toneEngine.playNotePreview(previewNote, channelId, 0.8);
        }, 35);
      }
    },
    [activeConfig, autoPreview, channelId, currentKey, setChannelSoundFontConfig]
  );

  const handleStepPatch = useCallback(
    (delta: -1 | 1) => {
      if (!activeAsset || activeAsset.patches.length === 0 || !activeConfig) return;
      const list = activeAsset.patches;
      const curIdx = list.findIndex(
        (p) => p.bank === activeConfig.bank && p.program === activeConfig.program
      );
      const nextIdx =
        curIdx < 0 ? 0 : (curIdx + delta + list.length) % list.length;
      handleSelectPatch(activeAsset, list[nextIdx], true);
    },
    [activeAsset, activeConfig, handleSelectPatch]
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
    const octave = visualCategory === 'bass' ? 2 : 4;
    const notes =
      visualCategory === 'bass'
        ? [`${scaleNotes[0] || 'C'}2`, `${scaleNotes[4] || 'G'}2`, `${scaleNotes[0] || 'C'}3`]
        : [
            `${scaleNotes[0] || 'C'}${octave}`,
            `${scaleNotes[2] || 'E'}${octave}`,
            `${scaleNotes[4] || 'G'}${octave}`
          ];
    notes.forEach((n, idx) => {
      setTimeout(() => toneEngine.playNotePreview(n, channelId, 0.78), idx * (visualCategory === 'bass' ? 140 : 42));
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

  const handleToggleBrowser = () => {
    setIsBrowserOpen((open) => {
      const next = !open;
      if (next && activeConfig?.soundfontId) {
        setSelectedSoundFontId(activeConfig.soundfontId);
        setBankFilter('all');
        setSearchQuery('');
      }
      return next;
    });
  };

  const isCurrentMissing = Boolean(checkSoundFontId && missingBinaryMap[checkSoundFontId]);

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

      {/* Subbar superior minimalista */}
      <div className="vst-subbar">
        <div className="sf-subbar-left">
          {hasAssignedSf && (
            <button
              type="button"
              className={`sf-browser-toggle-btn ${isBrowserOpen ? 'is-open' : ''}`}
              onClick={handleToggleBrowser}
              title={isBrowserOpen ? 'Volver al editor VST' : 'Explorar bancos y buscar sonidos'}
            >
              {isBrowserOpen ? <ArrowLeft size={12} /> : <ListMusic size={12} />}
              <span>{isBrowserOpen ? 'Volver al editor' : 'Explorar sonidos'}</span>
            </button>
          )}

          {hasAssignedSf && activeAsset && activeAsset.patches.length > 1 && (
            <div className="sf-patch-nav-group" title="Cambiar al sonido anterior / siguiente">
              <button
                type="button"
                className="sf-patch-nav-btn"
                onClick={() => handleStepPatch(-1)}
                aria-label="Sonido anterior"
              >
                <ChevronLeft size={13} />
              </button>
              <button
                type="button"
                className="sf-patch-nav-btn"
                onClick={() => handleStepPatch(1)}
                aria-label="Siguiente sonido"
              >
                <ChevronRight size={13} />
              </button>
            </div>
          )}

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
          {isBrowserOpen && soundfonts.length > 0 && (
            <button
              type="button"
              className={`instrument-studio-icon-btn ${autoPreview ? 'is-sf-active' : ''}`}
              onClick={() => setAutoPreview((v) => !v)}
              title="Reproducir nota al elegir patch"
            >
              <Volume2 size={12} />
              <span>AUTO</span>
            </button>
          )}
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
            title="Escuchar prueba en la tonalidad actual"
          >
            <Play size={11} />
            <span>TEST</span>
          </button>
        </div>
      </div>

      {/* Cuerpo principal: Estado vacío | Explorador colapsable | Vista Hero VST */}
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
      ) : isBrowserOpen || !hasAssignedSf ? (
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

          {/* Columna derecha: Buscador + Lista de Patches con auto-scroll al activo */}
          <div className="sf-patches-col">
            <div className="sf-patches-toolbar">
              <div className="sf-search-field">
                <Search size={12} className="sf-search-ic" />
                <input
                  ref={searchInputRef}
                  type="text"
                  className="sf-search-input"
                  placeholder="Buscar sonido por nombre o número..."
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

            {isCurrentMissing && (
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
                        ref={isPatchActive ? activePatchRef : undefined}
                        type="button"
                        className={`sf-patch-item ${isPatchActive ? 'is-active' : ''}`}
                        onClick={() => handleSelectPatch(selectedAsset, patch)}
                        onDoubleClick={() => {
                          handleSelectPatch(selectedAsset, patch);
                          setIsBrowserOpen(false);
                        }}
                      >
                        <span className="sf-patch-item-num">
                          {formatPatchNumber(patch.bank, patch.program)}
                        </span>
                        <span className="sf-patch-item-name">{patch.name}</span>
                      </button>
                    );
                  })}
                  {filteredPatches.length > effectiveLimit && (
                    <button
                      type="button"
                      className="sf-show-more-btn"
                      onClick={() => setVisibleLimit((n) => n + PATCH_PAGE_SIZE)}
                    >
                      Mostrar más ({filteredPatches.length - effectiveLimit} restantes)
                    </button>
                  )}
                </>
              ) : (
                <div className="sf-patches-empty">Sin coincidencias</div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Vista principal VST limpia: Arte por familia + Nombre del sonido (estilo Phosphor Grand) */
        <>
          {isCurrentMissing && (
            <div className="sf-missing-banner-open">
              <AlertTriangle size={12} />
              <span>Archivo SoundFont no encontrado localmente.</span>
              <button
                type="button"
                className="sf-missing-reload-btn"
                onClick={() => fileInputRef.current?.click()}
              >
                Recargar archivo
              </button>
            </div>
          )}

          <div className="sf-vst-hero-open">
            <div className="sf-vst-hero-art-wrap">
              <SoundFontHeroArt category={visualCategory} />
            </div>

            <div className="sf-vst-hero-identity">
              <div className="sf-hero-meta-row">
                <span className="sf-hero-category-chip">
                  {SOUNDFONT_CATEGORY_LABELS[visualCategory]}
                </span>
                {activeConfig && (
                  <span className="sf-hero-code">
                    {formatPatchNumber(activeConfig.bank, activeConfig.program)}
                  </span>
                )}
              </div>

              <button
                type="button"
                className="sf-hero-patch-title-btn"
                onClick={handleToggleBrowser}
                title="Clic para explorar y cambiar de sonido"
              >
                {activeConfig?.patchName || 'SoundFont'}
              </button>

              <div className="sf-hero-bank-sub">
                <span>{activeAsset?.name || 'Banco SoundFont'}</span>
                {activeAsset && activeAsset.patches.length > 0 && (
                  <span className="sf-hero-bank-count">
                    · {activeAsset.patches.length}{' '}
                    {activeAsset.patches.length === 1 ? 'sonido' : 'sonidos'}
                  </span>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* Strip VST inferior: AMP / CHORUS / REVERB con RotaryKnobs (visible en vista principal) */}
      {!isBrowserOpen && hasAssignedSf && (
        <div className="sf-vst-controls-open">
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
                size={40}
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
                size={40}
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
                    onClick={() => updateParam({ transpose: Math.max(-24, transposeVal - 12) })}
                    title="-1 octava"
                  >
                    -12
                  </button>
                  <button
                    type="button"
                    className="sf-step-btn"
                    onClick={() => updateParam({ transpose: Math.max(-24, transposeVal - 1) })}
                    title="-1 semitono"
                  >
                    -1
                  </button>
                  <button
                    type="button"
                    className="sf-transpose-val"
                    onClick={() => updateParam({ transpose: 0 })}
                    title="Restablecer a 0"
                  >
                    {transposeVal > 0 ? `+${transposeVal}` : transposeVal}
                  </button>
                  <button
                    type="button"
                    className="sf-step-btn"
                    onClick={() => updateParam({ transpose: Math.min(24, transposeVal + 1) })}
                    title="+1 semitono"
                  >
                    +1
                  </button>
                  <button
                    type="button"
                    className="sf-step-btn"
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
                size={40}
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
                size={40}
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
                size={40}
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
                size={40}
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
                size={40}
                accentColor="#c084fc"
                onChange={(v) => updateReverb({ enabled: true, mix: v / 100 })}
              />
            </div>
          </div>
        </div>
      )}

      {/* Mini teclado interactivo de 4 octavas (C2 - C6) siempre accesible para audicionar */}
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
