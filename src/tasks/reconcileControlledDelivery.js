// Read-only evidence matching. This module has no dispatch capability.
import { CONTROLLED_SCENARIO_ID } from './controlledDelivery.js';

const uuid = value => typeof value === 'string'
  && /^(?:[0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.test(value)
  ? value.replaceAll('-', '').toLowerCase() : null;
const no = reason => ({ state:'Needs Manual Review', reason });

export function reconcileControlledDelivery({ key, delivery, historyComplete, notionRows, runs, sheetRows }) {
  if (!delivery || delivery.task_key !== key ||
      !['Dispatching','Awaiting verification'].includes(delivery.state)) return no('NO_PENDING_RESERVATION');
  if (historyComplete !== true || !Array.isArray(notionRows) ||
      !Array.isArray(runs) || !Array.isArray(sheetRows)) return no('INCOMPLETE_PROVIDER_EVIDENCE');
  const pages = notionRows.filter(row => row.taskId === key);
  if (pages.length !== 1 || pages[0].testRun !== true ||
      !['Completed','Verified'].includes(pages[0].status)) return no('NOTION_NOT_UNIQUE_OR_COMPLETE');
  const page = pages[0];
  const pageId = uuid(page.pageId);
  if (delivery.notion_id && uuid(delivery.notion_id) !== pageId) return no('RESERVED_DESTINATION_MISMATCH');
  const since = Date.parse(delivery.reserved_at);
  if (!pageId || !Number.isFinite(since)) return no('INVALID_RESERVATION_OR_PAGE');
  // Match only runs Correlated by provider output, not by proximity in time.
  const candidates = runs.filter(run =>
    run.scenarioId === (delivery.scenario_id ?? CONTROLLED_SCENARIO_ID) && uuid(run.notionId) === pageId &&
    Date.parse(run.executedAt) >= since);
  if (candidates.length !== 1) return no('MAKE_RUN_NOT_UNIQUE');
  const run = candidates[0];
  if (run.status !== 'success' || !uuid(run.executionId) ||
      (delivery.execution_id && delivery.execution_id !== run.executionId) ||
      (page.executionId && page.executionId !== run.executionId) ||
      !Number.isInteger(run.sheetRow) || run.sheetRow < 2 ||
      (delivery.sheet_row && run.sheetRow !== delivery.sheet_row)) return no('MAKE_RESULT_NOT_CONFIRMED');
  const records = sheetRows.filter(row => row.rowNumber === run.sheetRow);
  if (records.length !== 1 || records[0].title !== 'TEST ONLY - Supervisor integration' ||
      records[0].note !== `Not a job listing. Task ${key}; Notion ${run.notionId}`) {
    return no('SHEET_EVIDENCE_MISMATCH');
  }
  return { state:'Correlated', evidence: {
    scenarioId:run.scenarioId, taskId:key, notionId:run.notionId,
    executionId:run.executionId, executedAt:run.executedAt,
    sheetRow:run.sheetRow, status:run.status,
  }};
}
