/**
 * The page operations' pure planners on model workspaces: drop and paste semantics of a move
 * (ported from the old app's `stage/arrange-actions.test.ts`, `planTransfer`), where inserted
 * pages land, the keyboard's row and section edges and steps, and the one-page rule of delete.
 */
import {
  assertWorkspaceInvariants,
  type DocumentId,
  type PageId,
} from '@pdf-editor/document-model';
import { describe, expect, it } from 'vitest';

import {
  deletesEveryPage,
  edgeTarget,
  insertionTarget,
  type PageMovePlan,
  type PageRefusal,
  planPageMove,
  stepGap,
} from './operations';
import { open, pageIds } from './test-workspace';

function planned(plan: PageMovePlan | PageRefusal): PageMovePlan {
  if (!('workspace' in plan)) throw new Error(`refused: ${plan.code}`);
  return plan;
}

describe('insertionTarget (Insert blank, Insert pages from file…)', () => {
  it('lands after the focused target page, else the last one, across documents', () => {
    const { ws, docs } = open(['report', 4], ['Invoice', 3]);
    const [a, b] = docs as [DocumentId, DocumentId];
    const [p1, p2, p3] = pageIds(ws, a);
    const [q1] = pageIds(ws, b);
    const none = { document: a };
    expect(insertionTarget(ws, [p1!, p3!], p1!, none)).toEqual({ document: a, index: 1 });
    expect(insertionTarget(ws, [p1!, p3!], null, none)).toEqual({ document: a, index: 3 });
    expect(insertionTarget(ws, [p2!, q1!], p2!, none)).toEqual({ document: a, index: 2 });
    expect(insertionTarget(ws, [p2!, q1!], null, none)).toEqual({ document: b, index: 1 });
  });

  it('lands after the whole run of target pages the focused one is in', () => {
    const { ws, docs } = open(['report', 5]);
    const [a] = docs as [DocumentId];
    const [p1, p2, p3, p4, p5] = pageIds(ws, a);
    const none = { document: a };
    expect(insertionTarget(ws, [p2!, p3!, p4!], p2!, none)).toEqual({ document: a, index: 4 });
    expect(insertionTarget(ws, [p1!, p2!, p5!], p1!, none)).toEqual({ document: a, index: 2 });
    expect(insertionTarget(ws, [p4!, p5!], p4!, none)).toEqual({ document: a, index: 5 });
  });

  it('with no target pages: after the page being read, else at the end; nothing open, none', () => {
    const { ws, docs } = open(['report', 4]);
    const [a] = docs as [DocumentId];
    expect(insertionTarget(ws, [], null, { document: a, after: 1 })).toEqual({
      document: a,
      index: 2,
    });
    expect(insertionTarget(ws, [], null, { document: a, after: 9 })).toEqual({
      document: a,
      index: 4,
    });
    expect(insertionTarget(ws, [], null, { document: a })).toEqual({ document: a, index: 4 });
    expect(insertionTarget(ws, [], null, { document: undefined })).toBeUndefined();
  });
});

describe('planPageMove (drop semantics)', () => {
  it('moves across documents and says where the pages landed', () => {
    const { ws, ids, docs } = open(['report', 4], ['Invoice', 3]);
    const [a, b] = docs as [DocumentId, DocumentId];
    const moving = pageIds(ws, a).slice(1, 3);
    const plan = planned(planPageMove(ws, moving, { document: b, index: 1 }, false, ids));
    assertWorkspaceInvariants(plan.workspace);
    expect(pageIds(plan.workspace, b)).toEqual([
      pageIds(ws, b)[0],
      ...moving,
      ...pageIds(ws, b).slice(1),
    ]);
    expect(plan).toMatchObject({ placed: moving, position: 2, crossDocument: true });
    expect(plan.workspace.activeDocument).toBe(b);
  });

  it('uses pre-removal gap indices within one document', () => {
    const { ws, ids, docs } = open(['report', 5]);
    const [a] = docs as [DocumentId];
    const [p0, p1, p2, p3, p4] = pageIds(ws, a);
    // Drop p0 into the gap before p3 (index 3) → p1 p2 p0 p3 p4.
    const plan = planned(planPageMove(ws, [p0!], { document: a, index: 3 }, false, ids));
    expect(pageIds(plan.workspace, a)).toEqual([p1, p2, p0, p3, p4]);
    expect(plan).toMatchObject({ position: 3, crossDocument: false });
  });

  it('refuses a drop back into the same place', () => {
    const { ws, ids, docs } = open(['report', 5]);
    const [a] = docs as [DocumentId];
    const [, p1] = pageIds(ws, a);
    expect(planPageMove(ws, [p1!], { document: a, index: 1 }, false, ids)).toEqual({
      ok: false,
      code: 'no-change',
    });
    expect(planPageMove(ws, [p1!], { document: a, index: 2 }, false, ids)).toEqual({
      ok: false,
      code: 'no-change',
    });
  });

  it('duplicates at the target with Alt, keeping the originals', () => {
    const { ws, ids, docs } = open(['report', 3], ['Invoice', 2]);
    const [a, b] = docs as [DocumentId, DocumentId];
    const copies = pageIds(ws, a).slice(0, 2);
    const plan = planned(planPageMove(ws, copies, { document: b, index: 2 }, true, ids));
    assertWorkspaceInvariants(plan.workspace);
    expect(pageIds(plan.workspace, a)).toEqual(pageIds(ws, a));
    expect(plan.workspace.documents[b]?.pages).toHaveLength(4);
    expect(plan.placed).toHaveLength(2);
    expect(plan.placed).not.toContain(copies[0]);
    expect(plan).toMatchObject({ position: 3, crossDocument: true });
  });

  it('moves selected pages in document order regardless of selection order', () => {
    const { ws, ids, docs } = open(['a', 3], ['b', 3], ['c', 1]);
    const [a, b, c] = docs as [DocumentId, DocumentId, DocumentId];
    const picked = [pageIds(ws, b)[2]!, pageIds(ws, a)[1]!, pageIds(ws, b)[0]!];
    const plan = planned(planPageMove(ws, picked, { document: c, index: 1 }, false, ids));
    expect(pageIds(plan.workspace, c).slice(1)).toEqual([
      pageIds(ws, a)[1],
      pageIds(ws, b)[0],
      pageIds(ws, b)[2],
    ]);
  });

  it('clamps the gap, leaves out pages that went, and says why it refuses', () => {
    const { ws, ids, docs } = open(['a', 3]);
    const [a] = docs as [DocumentId];
    const [p0, p1, p2] = pageIds(ws, a);
    const gone = 'gone' as PageId;
    const plan = planned(planPageMove(ws, [gone, p0!], { document: a, index: 99 }, false, ids));
    expect(pageIds(plan.workspace, a)).toEqual([p1, p2, p0]);
    expect(planPageMove(ws, [], { document: a, index: 0 }, false, ids)).toMatchObject({
      code: 'no-pages',
    });
    expect(planPageMove(ws, [gone], { document: a, index: 0 }, false, ids)).toMatchObject({
      code: 'unknown-page',
    });
    expect(
      planPageMove(ws, [p0!], { document: 'x' as DocumentId, index: 0 }, false, ids),
    ).toMatchObject({ code: 'unknown-document' });
  });
});

describe('keyboard moves and the one-page rule', () => {
  it('computes row and section edges', () => {
    const { ws, docs } = open(['a', 10]);
    const doc = ws.documents[docs[0]!]!;
    const pick = new Set([doc.pages[5]!.id, doc.pages[6]!.id]);
    expect(edgeTarget(doc, pick, 'row-start', 4)).toBe(4);
    expect(edgeTarget(doc, pick, 'row-end', 4)).toBe(8);
    expect(edgeTarget(doc, new Set([doc.pages[9]!.id]), 'row-end', 4)).toBe(10);
    expect(edgeTarget(doc, pick, 'section-start', 4)).toBe(0);
    expect(edgeTarget(doc, pick, 'section-end', 4)).toBe(10);
    expect(edgeTarget(doc, new Set(), 'row-end', 4)).toBeUndefined();
  });

  it('steps a block one slot or one row, clamped to the document', () => {
    // Pages 3 and 4 of 10: one left is the gap before page 2, one right the gap after page 5.
    expect(stepGap([3, 4], 10, -1)).toBe(2);
    expect(stepGap([3, 4], 10, 1)).toBe(6);
    expect(stepGap([3, 4], 10, -4)).toBe(0);
    expect(stepGap([3, 4], 10, 4)).toBe(9);
    expect(stepGap([8, 9], 10, 1)).toBe(10);
  });

  it('refuses a delete that would leave any document without a page', () => {
    const { ws, docs } = open(['a', 2], ['b', 1]);
    const [p0, p1] = pageIds(ws, docs[0]);
    const [q0] = pageIds(ws, docs[1]);
    expect(deletesEveryPage(ws, [p0!])).toBe(false);
    expect(deletesEveryPage(ws, [p0!, p1!])).toBe(true);
    expect(deletesEveryPage(ws, [p0!, q0!])).toBe(true);
  });
});
