import React from 'react';
import { CheckCircle2, Lock, LockOpen, ShieldCheck } from 'lucide-react';
import type { BlockKey, BlockLocks, ClassroomData } from '../types';
import { computeBlockTrafficLight, formatRoleBadge } from '../lib/roles';

interface BlockTrafficLightProps {
  classroom: ClassroomData;
  canManageLocks: boolean;
  canValidate: boolean;
  savingMeta?: boolean;
  onToggleBlockLock?: (block: BlockKey, nextLocked: boolean) => void;
  onToggleValidate?: (nextValidated: boolean) => void;
  compact?: boolean;
}

export const BlockTrafficLight: React.FC<BlockTrafficLightProps> = ({
  classroom,
  canManageLocks,
  canValidate,
  savingMeta = false,
  onToggleBlockLock,
  onToggleValidate,
  compact = false,
}) => {
  const items = computeBlockTrafficLight(classroom);
  const meta = classroom.meta;
  const validated = Boolean(meta?.tutorValidado);
  const completedBlocks = items.filter((i) => i.state === 'complete').length;
  const locks: BlockLocks = meta?.bloqueosPorRol || {};

  return (
    <div
      className={`rounded-xl border ${
        validated
          ? 'bg-emerald-50/70 border-emerald-300'
          : 'bg-white border-[#BAE6FD]'
      } ${compact ? 'p-3.5' : 'p-4 md:p-5'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xs md:text-sm font-bold text-[#0C4A6E]">
              Semáforo de bloques del Anexo N.° 3 ({completedBlocks}/4 completos)
            </h3>
            {validated && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-700 text-white text-[10.5px] font-semibold">
                <CheckCircle2 className="w-3 h-3" />
                Validado por Tutoría
              </span>
            )}
          </div>
          {meta?.updatedByName && (
            <p className="text-[11px] text-slate-600 mt-0.5">
              Último cambio: <strong>{meta.updatedByName}</strong>
              {meta.updatedByRole ? ` (${formatRoleBadge(meta.updatedByRole)})` : ''}
              {meta.revision ? ` · Rev. #${meta.revision}` : ''}
              {validated && meta.tutorValidadoPor
                ? ` · Cerrado por ${meta.tutorValidadoPor}`
                : ''}
            </p>
          )}
        </div>

        {canValidate && onToggleValidate && classroom.students.length > 0 && (
          <button
            type="button"
            disabled={savingMeta}
            onClick={() => onToggleValidate(!validated)}
            className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 ${
              validated
                ? 'bg-white border border-amber-400 text-amber-900 hover:bg-amber-50'
                : 'bg-emerald-700 hover:bg-emerald-800 text-white'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            {validated ? 'Reabrir aula' : 'Validar y cerrar aula'}
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        {items.map((item) => {
          const isLocked = Boolean(locks[item.key]);
          const dotColor =
            item.state === 'complete'
              ? 'bg-emerald-500'
              : item.state === 'partial'
              ? 'bg-amber-500'
              : 'bg-slate-300';
          const statusLabel =
            item.state === 'complete'
              ? 'Completo'
              : item.state === 'partial'
              ? 'Parcial'
              : 'Pendiente';
          const cardTone =
            item.state === 'complete'
              ? 'bg-emerald-50/50 border-emerald-200'
              : item.state === 'partial'
              ? 'bg-amber-50/45 border-amber-200'
              : 'bg-slate-50 border-slate-200';

          return (
            <div
              key={item.key}
              className={`rounded-lg border p-2.5 flex flex-col justify-between gap-2 ${cardTone}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`w-2.5 h-2.5 rounded-full shrink-0 ${dotColor}`}
                      aria-hidden="true"
                    />
                    <span className="text-[11.5px] font-bold text-slate-900 truncate">
                      {item.key === 'II_III'
                        ? 'II–III. Familia'
                        : item.key === 'IV_VII_VIII'
                        ? 'IV–VII–VIII. Áreas'
                        : item.key === 'V_VI'
                        ? 'V–VI. Auxiliar'
                        : 'I. Nómina base'}
                    </span>
                  </div>
                  <div className="text-[10.5px] text-slate-600 mt-0.5 truncate">
                    {item.ownerLabel}
                  </div>
                </div>

                {canManageLocks && onToggleBlockLock && (
                  <button
                    type="button"
                    disabled={savingMeta}
                    onClick={() => onToggleBlockLock(item.key, !isLocked)}
                    title={isLocked ? 'Desbloquear bloque' : 'Bloquear bloque'}
                    aria-label={isLocked ? `Desbloquear ${item.label}` : `Bloquear ${item.label}`}
                    className={`p-1 rounded border cursor-pointer shrink-0 ${
                      isLocked
                        ? 'bg-amber-100 border-amber-300 text-amber-800'
                        : 'bg-white border-slate-200 text-slate-400 hover:text-slate-700'
                    }`}
                  >
                    {isLocked ? (
                      <Lock className="w-3 h-3" />
                    ) : (
                      <LockOpen className="w-3 h-3" />
                    )}
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between text-[11px] tabular-nums">
                <span className="font-semibold text-slate-700">{statusLabel}</span>
                <span className="text-slate-600">
                  {item.filledCount}/{item.totalCount}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
