import type { NivelLogro, PresetCatalog, PresetPhraseGroup } from '../types';
import {
  APOYOS_GROUPS,
  ASISTENCIA_GROUPS,
  BARRERAS_GROUPS,
  CONDUCTA_GROUPS,
  DEBILIDADES_GROUPS,
  FAMILIA_OBS_PHRASES,
  FORTALEZAS_GROUPS,
  JUSTIFICA_PHRASES,
  PUNTUALIDAD_GROUPS,
  RECOMENDACIONES_GROUPS,
  RELACION_GROUPS,
} from './phraseBank';

export interface ResolvedCatalog {
  fortalezas: Record<NivelLogro, PresetPhraseGroup[]>;
  debilidades: PresetPhraseGroup[];
  relacion: PresetPhraseGroup[];
  asistencia: PresetPhraseGroup[];
  puntualidad: PresetPhraseGroup[];
  conducta: PresetPhraseGroup[];
  barreras: PresetPhraseGroup[];
  apoyos: PresetPhraseGroup[];
  recomendaciones: PresetPhraseGroup[];
  familiaObs: {
    viveCon: string[];
    participacion: string[];
    comunicacion: string[];
    situacionAfecta: string[];
    apoyo: string[];
  };
  justifica: string[];
}

export function buildDefaultCatalog(): PresetCatalog {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    fortalezas: FORTALEZAS_GROUPS,
    debilidades: DEBILIDADES_GROUPS,
    relacion: RELACION_GROUPS,
    asistencia: ASISTENCIA_GROUPS,
    puntualidad: PUNTUALIDAD_GROUPS,
    conducta: CONDUCTA_GROUPS,
    barreras: BARRERAS_GROUPS,
    apoyos: APOYOS_GROUPS,
    recomendaciones: RECOMENDACIONES_GROUPS,
    familiaObs: FAMILIA_OBS_PHRASES,
    justifica: JUSTIFICA_PHRASES,
  };
}

function mergeGroups(
  defaults: PresetPhraseGroup[],
  custom?: PresetPhraseGroup[]
): PresetPhraseGroup[] {
  if (!Array.isArray(custom) || custom.length === 0) return defaults;
  const byLabel = new Map<string, PresetPhraseGroup>();
  for (const g of defaults) {
    byLabel.set(g.label.trim().toLowerCase(), { label: g.label, phrases: [...g.phrases] });
  }
  for (const g of custom) {
    if (!g || typeof g.label !== 'string' || !Array.isArray(g.phrases)) continue;
    const cleanLabel = g.label.trim();
    if (!cleanLabel) continue;
    const key = cleanLabel.toLowerCase();
    const cleanPhrases = g.phrases
      .filter((p): p is string => typeof p === 'string')
      .map((p) => p.trim())
      .filter(Boolean);
    if (!cleanPhrases.length) continue;
    const existing = byLabel.get(key);
    if (existing) {
      const seen = new Set(existing.phrases.map((x) => x.toLowerCase()));
      for (const p of cleanPhrases) {
        if (!seen.has(p.toLowerCase())) {
          existing.phrases.push(p);
          seen.add(p.toLowerCase());
        }
      }
    } else {
      byLabel.set(key, { label: cleanLabel, phrases: cleanPhrases });
    }
  }
  return Array.from(byLabel.values());
}

function mergeStringList(defaults: string[], custom?: string[]): string[] {
  if (!Array.isArray(custom) || custom.length === 0) return defaults;
  const out = [...defaults];
  const seen = new Set(out.map((x) => x.toLowerCase()));
  for (const p of custom) {
    if (typeof p !== 'string') continue;
    const clean = p.trim();
    if (clean && !seen.has(clean.toLowerCase())) {
      out.push(clean);
      seen.add(clean.toLowerCase());
    }
  }
  return out;
}

export function resolveCatalog(custom: PresetCatalog | null): ResolvedCatalog {
  const f = custom?.fortalezas;
  return {
    fortalezas: {
      AD: mergeGroups(FORTALEZAS_GROUPS.AD, f?.AD),
      A: mergeGroups(FORTALEZAS_GROUPS.A, f?.A),
      B: mergeGroups(FORTALEZAS_GROUPS.B, f?.B),
      C: mergeGroups(FORTALEZAS_GROUPS.C, f?.C),
    },
    debilidades: mergeGroups(DEBILIDADES_GROUPS, custom?.debilidades),
    relacion: mergeGroups(RELACION_GROUPS, custom?.relacion),
    asistencia: mergeGroups(ASISTENCIA_GROUPS, custom?.asistencia),
    puntualidad: mergeGroups(PUNTUALIDAD_GROUPS, custom?.puntualidad),
    conducta: mergeGroups(CONDUCTA_GROUPS, custom?.conducta),
    barreras: mergeGroups(BARRERAS_GROUPS, custom?.barreras),
    apoyos: mergeGroups(APOYOS_GROUPS, custom?.apoyos),
    recomendaciones: mergeGroups(RECOMENDACIONES_GROUPS, custom?.recomendaciones),
    familiaObs: {
      viveCon: mergeStringList(FAMILIA_OBS_PHRASES.viveCon, custom?.familiaObs?.viveCon),
      participacion: mergeStringList(
        FAMILIA_OBS_PHRASES.participacion,
        custom?.familiaObs?.participacion
      ),
      comunicacion: mergeStringList(
        FAMILIA_OBS_PHRASES.comunicacion,
        custom?.familiaObs?.comunicacion
      ),
      situacionAfecta: mergeStringList(
        FAMILIA_OBS_PHRASES.situacionAfecta,
        custom?.familiaObs?.situacionAfecta
      ),
      apoyo: mergeStringList(FAMILIA_OBS_PHRASES.apoyo, custom?.familiaObs?.apoyo),
    },
    justifica: mergeStringList(JUSTIFICA_PHRASES, custom?.justifica),
  };
}

export type CatalogFlatSection =
  | 'fortalezas_AD'
  | 'fortalezas_A'
  | 'fortalezas_B'
  | 'fortalezas_C'
  | 'debilidades'
  | 'relacion'
  | 'barreras'
  | 'apoyos'
  | 'recomendaciones'
  | 'asistencia'
  | 'puntualidad'
  | 'conducta';

function normalizeBlockKey(raw: string): CatalogFlatSection | null {
  const k = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  if (k.includes('fortaleza') && k.includes('ad')) return 'fortalezas_AD';
  if (k.includes('fortaleza') && k.includes('b')) return 'fortalezas_B';
  if (k.includes('fortaleza') && k.includes('c')) return 'fortalezas_C';
  if (k.includes('fortaleza')) return 'fortalezas_A';
  if (k.includes('debilidad') || k.includes('necesidad') || k.includes('limitacion')) return 'debilidades';
  if (k.includes('relacion') || k.includes('convivencia') || k.includes('companero')) return 'relacion';
  if (k.includes('barrera') || k === 'vii_barreras') return 'barreras';
  if (k.includes('apoyo') || k === 'vii_apoyos') return 'apoyos';
  if (k.includes('recomendacion') || k === 'viii') return 'recomendaciones';
  if (k.includes('puntualidad')) return 'puntualidad';
  if (k.includes('asistencia') || k === 'v') return 'asistencia';
  if (k.includes('conducta') || k === 'vi') return 'conducta';
  return null;
}

export function appendPhraseToCatalog(
  base: PresetCatalog | null,
  section: CatalogFlatSection,
  category: string,
  phrase: string
): PresetCatalog {
  const cleanCat = category.trim() || 'Personalizado';
  const cleanPhrase = phrase.trim();
  const next: PresetCatalog = base
    ? JSON.parse(JSON.stringify(base))
    : { version: 1, updatedAt: new Date().toISOString() };
  next.version = 1;
  next.updatedAt = new Date().toISOString();

  if (!cleanPhrase) return next;

  const pushInto = (arr: PresetPhraseGroup[] | undefined): PresetPhraseGroup[] => {
    const list = Array.isArray(arr) ? arr.map((g) => ({ label: g.label, phrases: [...g.phrases] })) : [];
    const idx = list.findIndex((g) => g.label.toLowerCase() === cleanCat.toLowerCase());
    if (idx >= 0) {
      if (!list[idx].phrases.some((p) => p.toLowerCase() === cleanPhrase.toLowerCase())) {
        list[idx].phrases.push(cleanPhrase);
      }
    } else {
      list.push({ label: cleanCat, phrases: [cleanPhrase] });
    }
    return list;
  };

  if (
    section === 'fortalezas_AD' ||
    section === 'fortalezas_A' ||
    section === 'fortalezas_B' ||
    section === 'fortalezas_C'
  ) {
    const lvl = section.split('_')[1] as NivelLogro;
    next.fortalezas = next.fortalezas || { AD: [], A: [], B: [], C: [] };
    next.fortalezas[lvl] = pushInto(next.fortalezas[lvl]);
  } else {
    next[section] = pushInto(next[section]);
  }
  return next;
}

/**
 * Parses either:
 * 1) Full presets.json schema (PresetCatalog)
 * 2) Tab- / semicolon- / comma-separated table: Bloque | Categoría | Texto corto
 */
export function parseCatalogImport(
  rawText: string,
  existing: PresetCatalog | null
): { ok: true; catalog: PresetCatalog; addedCount: number } | { ok: false; error: string } {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: false, error: 'El archivo o texto está vacío.' };
  }

  // Try JSON first
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const catalog: PresetCatalog = {
          version: 1,
          updatedAt: new Date().toISOString(),
          ...(parsed as Partial<PresetCatalog>),
        };
        const countGroups = (gs?: PresetPhraseGroup[]) =>
          Array.isArray(gs) ? gs.reduce((s, g) => s + (Array.isArray(g.phrases) ? g.phrases.length : 0), 0) : 0;
        const addedCount =
          countGroups(catalog.fortalezas?.AD) +
          countGroups(catalog.fortalezas?.A) +
          countGroups(catalog.fortalezas?.B) +
          countGroups(catalog.fortalezas?.C) +
          countGroups(catalog.debilidades) +
          countGroups(catalog.relacion) +
          countGroups(catalog.barreras) +
          countGroups(catalog.apoyos) +
          countGroups(catalog.recomendaciones) +
          countGroups(catalog.asistencia) +
          countGroups(catalog.puntualidad) +
          countGroups(catalog.conducta);
        return { ok: true, catalog, addedCount };
      }
      return { ok: false, error: 'El JSON debe ser un objeto con el esquema presets.json.' };
    } catch {
      return { ok: false, error: 'El texto JSON no tiene un formato válido.' };
    }
  }

  // Otherwise parse flat table lines: Bloque | Categoría | Texto corto
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  let next: PresetCatalog = existing
    ? JSON.parse(JSON.stringify(existing))
    : { version: 1, updatedAt: new Date().toISOString() };
  let added = 0;

  for (const line of lines) {
    const parts = line.split(/\t|;|\|/).map((p) => p.trim());
    if (parts.length < 2) continue;
    // Skip header row
    if (parts[0].toLowerCase() === 'bloque') continue;
    const section = normalizeBlockKey(parts[0]);
    if (!section) continue;
    const category = parts.length >= 3 ? parts[1] : 'Personalizado';
    const text = parts.length >= 3 ? parts.slice(2).join(' — ') : parts[1];
    if (!text) continue;
    next = appendPhraseToCatalog(next, section, category, text);
    added += 1;
  }

  if (!added) {
    return {
      ok: false,
      error:
        'No se reconocieron filas válidas. Usa JSON (presets.json) o tabla con 3 columnas separadas por tabulación: Bloque | Categoría | Texto corto.',
    };
  }
  return { ok: true, catalog: next, addedCount: added };
}

export function downloadCatalogJson(catalog: PresetCatalog | null): void {
  const payload = catalog ?? buildDefaultCatalog();
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'presets_anexo3_san_ramon.json';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
