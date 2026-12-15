import type { MaterialData, MaterialFixData } from '../services/materialService';
import { fileDate, type ExportMeta } from './exportShared';
import { buildMaterialsWorkbook } from './materialsWorkbook';
import { downloadWorkbook } from './xlsxStyle';

export function exportMaterialsXlsx(
  materials: MaterialData[],
  meta: ExportMeta,
  includePrices: boolean,
  fixes?: Record<number, MaterialFixData[]>,
): void {
  const workbook = buildMaterialsWorkbook(materials, meta, includePrices, fixes);
  downloadWorkbook(
    workbook,
    `materials-${meta.projectId}-${fileDate(meta.exportedAt)}.xlsx`,
  );
}
