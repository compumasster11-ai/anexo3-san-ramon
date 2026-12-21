import React, { useRef, useState } from 'react';
import { Download, Plus, RotateCcw, Upload, X } from 'lucide-react';
import type { PresetCatalog } from '../types';
import {
  appendPhraseToCatalog,
  downloadCatalogJson,
  parseCatalogImport,
  type CatalogFlatSection,
} from '../lib/presetCatalog';

interface CatalogManagerModalProps {
  open: boolean;
  onClose: () => void;
  catalog: PresetCatalog | null;
  canEdit: boolean;
  onSaveCatalog: (catalog: PresetCatalog | null, reset?: boolean) => Promise<{ ok: boolean; error?: string }>;
}

const SECTION_OPTIONS: Array<{ value: CatalogFlatSection; label: string }> = [
  { value: 'fortalezas_AD', label: 'III. Fortalezas (Perfil AD)' },
  { value: 'fortalezas_A', label: 'III. Fortalezas (Perfil A)' },
  { value: 'fortalezas_B', label: 'III. Fortalezas (Perfil B)' },
  { value: 'fortalezas_C', label: 'III. Fortalezas (Perfil C)' },
  { value: 'debilidades', label: 'III. Debilidades y necesidades' },
  { value: 'relacion', label: 'III. Relación con compañeros / convivencia' },
  { value: 'asistencia', label: 'V. Asistencia' },
  { value: 'puntualidad', label: 'V. Puntualidad' },
  { value: 'conducta', label: 'VI. Conducta' },
  { value: 'barreras', label: 'VII. Barreras educativas' },
  { value: 'apoyos', label: 'VII. Apoyos requeridos' },
  { value: 'recomendaciones', label: 'VIII. Recomendaciones' },
];

export const CatalogManagerModal: React.FC<CatalogManagerModalProps> = ({
  open,
  onClose,
  catalog,
  canEdit,
  onSaveCatalog,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [section, setSection] = useState<CatalogFlatSection>('barreras');
  const [category, setCategory] = useState('Institucional San Ramón');
  const [phrase, setPhrase] = useState('');
  const [importText, setImportText] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  if (!open) return null;

  const handleAddSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phrase.trim()) return;
    setBusy(true);
    setFeedback(null);
    try {
      const next = appendPhraseToCatalog(catalog, section, category, phrase);
      const res = await onSaveCatalog(next);
      if (res.ok) {
        setPhrase('');
        setFeedback({ kind: 'ok', text: 'Frase agregada al catálogo institucional.' });
      } else {
        setFeedback({ kind: 'error', text: res.error || 'No se pudo guardar la frase.' });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleImportRaw = async (raw: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      const parsed = parseCatalogImport(raw, catalog);
      if (!parsed.ok) {
        setFeedback({ kind: 'error', text: parsed.error });
        return;
      }
      const res = await onSaveCatalog(parsed.catalog);
      if (res.ok) {
        setImportText('');
        setFeedback({
          kind: 'ok',
          text: `Catálogo actualizado (${parsed.addedCount} frase(s) procesada(s)).`,
        });
      } else {
        setFeedback({ kind: 'error', text: res.error || 'No se pudo guardar el catálogo.' });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      void handleImportRaw(String(reader.result || ''));
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleReset = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await onSaveCatalog(null, true);
      if (res.ok) {
        setConfirmReset(false);
        setFeedback({ kind: 'ok', text: 'Se restauró el catálogo base por defecto.' });
      } else {
        setFeedback({ kind: 'error', text: res.error || 'No se pudo restaurar el catálogo.' });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Catálogo de frases preestablecidas"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white rounded-xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-sky-50/70">
          <div>
            <h2 className="text-base font-bold text-[#0C4A6E]">
              Catálogo de frases preestablecidas (JSON / tabla)
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Personaliza las opciones de selección múltiple para los puntos III, V, VI, VII y VIII sin tocar código.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          {!canEdit && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              Solo <strong>Admin / PIP</strong> puede editar o importar el catálogo institucional. Puedes descargar la copia actual en JSON.
            </div>
          )}

          {/* Export / Import actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
            <div className="text-xs text-slate-600">
              {catalog?.updatedAt
                ? `Última actualización: ${new Intl.DateTimeFormat('es-PE', {
                    day: '2-digit',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  }).format(new Date(catalog.updatedAt))}`
                : 'Usando catálogo institucional predeterminado.'}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => downloadCatalogJson(catalog)}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Exportar presets.json
              </button>
              {canEdit && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => fileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#0369A1] hover:bg-[#075985] text-white text-xs font-semibold cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Subir JSON
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="application/json,.json,.txt,.tsv,.csv"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  {confirmReset ? (
                    <div className="inline-flex items-center gap-1 bg-red-50 border border-red-200 rounded-lg px-2 h-8">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleReset()}
                        className="text-[11px] font-semibold text-red-700 hover:underline cursor-pointer"
                      >
                        Confirmar
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmReset(false)}
                        className="text-[11px] text-slate-600 hover:underline cursor-pointer"
                      >
                        No
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={busy || !catalog}
                      onClick={() => setConfirmReset(true)}
                      className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-40 text-xs text-slate-700 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Restaurar base
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {canEdit && (
            <>
              {/* Quick add single phrase */}
              <form onSubmit={(e) => void handleAddSingle(e)} className="space-y-2.5">
                <div className="text-xs font-bold text-[#0C4A6E]">
                  Agregar una frase rápida
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <select
                    value={section}
                    onChange={(e) => setSection(e.target.value as CatalogFlatSection)}
                    className="h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg"
                  >
                    {SECTION_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="Categoría (ej.: Conectividad)"
                    className="h-9 px-3 text-xs bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={phrase}
                    onChange={(e) => setPhrase(e.target.value)}
                    placeholder="Escribe la frase corta que aparecerá como botón..."
                    className="flex-1 h-9 px-3 text-xs bg-white border border-slate-300 rounded-lg"
                  />
                  <button
                    type="submit"
                    disabled={busy || !phrase.trim()}
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#0369A1] hover:bg-[#075985] disabled:bg-slate-300 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Agregar
                  </button>
                </div>
              </form>

              {/* Paste table or JSON */}
              <div className="space-y-2 pt-3 border-t border-slate-100">
                <div className="text-xs font-bold text-[#0C4A6E]">
                  Pegar tabla desde Excel (Bloque · Categoría · Texto corto) o contenido JSON
                </div>
                <p className="text-[11px] text-slate-600">
                  Ejemplo (separado por tabulación o punto y coma):{' '}
                  <span className="font-mono">Barreras; Conectividad; Sin acceso estable a internet en casa.</span>
                </p>
                <textarea
                  rows={5}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder={`Barreras\tConectividad\tComparte celular con sus hermanos.\nApoyos\tPedagógicos\tGuía impresa con letra ampliada.\nRecomendaciones\tAprendizaje\tPriorizar comprensión lectora en marzo.`}
                  className="w-full p-3 text-xs font-mono bg-slate-50 border border-slate-300 rounded-lg"
                />
                <button
                  type="button"
                  disabled={busy || !importText.trim()}
                  onClick={() => void handleImportRaw(importText)}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#0C4A6E] hover:bg-[#082F49] disabled:bg-slate-300 text-white text-xs font-semibold cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {busy ? 'Guardando...' : 'Importar y guardar catálogo'}
                </button>
              </div>
            </>
          )}

          {feedback && (
            <div
              className={`rounded-lg px-3 py-2 text-xs font-medium border ${
                feedback.kind === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-900'
              }`}
            >
              {feedback.text}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
