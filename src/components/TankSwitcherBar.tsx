import { Fuel, Plus } from 'lucide-react';
import type { FuelTank } from '../types/fuel';
import { unitAbbr } from '../utils/fuelLogic';
import type { FuelUnit } from '../types/fuel';

interface TankSwitcherBarProps {
  tanks: readonly FuelTank[];
  selectedTankId: string;
  onSelectTank: (tankId: string) => void;
  unit: FuelUnit;
  showAllOption?: boolean;
  onManageTanks?: () => void;
  alertCountsByTank?: ReadonlyMap<string, number>;
}

export function TankSwitcherBar({
  tanks,
  selectedTankId,
  onSelectTank,
  unit,
  showAllOption = false,
  onManageTanks,
  alertCountsByTank,
}: TankSwitcherBarProps) {
  const abbr = unitAbbr(unit);
  const totalBalance = tanks.reduce((sum, t) => sum + (Number(t.tankBalance) || 0), 0);

  return (
    <div
      role="tablist"
      aria-label="Select diesel tank"
      className="no-print flex items-center gap-1.5 overflow-x-auto pb-1"
    >
      {showAllOption && (
        <button
          type="button"
          role="tab"
          aria-selected={selectedTankId === 'all'}
          onClick={() => onSelectTank('all')}
          className={`inline-flex min-h-[42px] shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors ${
            selectedTankId === 'all'
              ? 'border-sky-500 bg-sky-500 text-white shadow-sm'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-white/[0.1] dark:bg-[#0D1A30] dark:text-slate-200 dark:hover:bg-[#132645]'
          }`}
        >
          <span>All Tanks ({tanks.length})</span>
          <span
            className={`font-mono text-[11px] tabular-nums ${
              selectedTankId === 'all' ? 'text-sky-100' : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {Math.round(totalBalance).toLocaleString()} {abbr}
          </span>
        </button>
      )}

      {tanks.map((tank) => {
        const active = selectedTankId === tank.id;
        const alertCount = alertCountsByTank?.get(tank.id) ?? 0;
        return (
          <button
            key={tank.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onSelectTank(tank.id)}
            className={`inline-flex min-h-[42px] shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors ${
              active
                ? 'border-sky-500 bg-sky-500 text-white shadow-sm'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-white/[0.1] dark:bg-[#0D1A30] dark:text-slate-200 dark:hover:bg-[#132645]'
            }`}
          >
            <Fuel className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{tank.name}</span>
            <span
              className={`font-mono text-[11px] tabular-nums ${
                active ? 'text-sky-100' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {Math.round(tank.tankBalance).toLocaleString()} {abbr}
            </span>
            {alertCount > 0 && (
              <span
                className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                  active
                    ? 'bg-white/20 text-white'
                    : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                }`}
              >
                {alertCount}
              </span>
            )}
          </button>
        );
      })}

      {onManageTanks && (
        <button
          type="button"
          onClick={onManageTanks}
          className="inline-flex min-h-[42px] shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border border-dashed border-slate-300 bg-transparent px-3 py-2 text-xs font-semibold text-slate-600 transition-colors hover:border-sky-400 hover:text-sky-600 dark:border-white/[0.18] dark:text-slate-300 dark:hover:border-sky-400 dark:hover:text-sky-300"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          Add Tank
        </button>
      )}
    </div>
  );
}
