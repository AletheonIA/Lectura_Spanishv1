import type { SelectionRange } from './types';

const MAPPED = '[data-start][data-end]';

function bounds(node: Node): SelectionRange | null {
  const element = node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement;
  if (!element) return null;
  const mapped = element.closest<HTMLElement>(MAPPED);
  if (mapped) return { start: Number(mapped.dataset.start), end: Number(mapped.dataset.end) };
  const descendants = element.querySelectorAll<HTMLElement>(MAPPED);
  if (!descendants.length) return null;
  return { start: Number(descendants[0].dataset.start), end: Number(descendants[descendants.length - 1].dataset.end) };
}

function boundaryOffset(root: HTMLElement, node: Node, offset: number, end: boolean): number | null {
  if (node.nodeType === Node.TEXT_NODE) {
    const token = node.parentElement?.closest<HTMLElement>(MAPPED);
    if (!token || !root.contains(token)) return null;
    // Range measures the prefix correctly even if a token has several text
    // nodes or nested markup; a raw offset only measures one text node.
    const prefix = root.ownerDocument.createRange();
    prefix.selectNodeContents(token);
    prefix.setEnd(node, Math.min(offset, node.textContent?.length ?? 0));
    return Math.min(Number(token.dataset.end), Number(token.dataset.start) + prefix.toString().length);
  }
  if (!root.contains(node)) return null;
  const children = node.childNodes;
  if (end) {
    for (let index = Math.min(offset, children.length) - 1; index >= 0; index--) {
      const mapped = bounds(children[index]);
      if (mapped) return mapped.end;
    }
    return bounds(node)?.start ?? null;
  }
  for (let index = offset; index < children.length; index++) {
    const mapped = bounds(children[index]);
    if (mapped) return mapped.start;
  }
  return bounds(node)?.end ?? null;
}

export function readerSelectionOffsets(root: HTMLElement, selection = root.ownerDocument.getSelection()): SelectionRange | null {
  if (!selection?.rangeCount || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0).cloneRange();
  if (!range.intersectsNode(root)) return null;
  const reading = root.ownerDocument.createRange();
  reading.selectNodeContents(root);
  // Only the reader's intersection belongs to a reading selection. Mouse
  // release or keyboard selection can extend into its margin or the panel.
  if (range.compareBoundaryPoints(Range.START_TO_START, reading) < 0) range.setStart(reading.startContainer, reading.startOffset);
  if (range.compareBoundaryPoints(Range.END_TO_END, reading) > 0) range.setEnd(reading.endContainer, reading.endOffset);
  const start = boundaryOffset(root, range.startContainer, range.startOffset, false);
  const end = boundaryOffset(root, range.endContainer, range.endOffset, true);
  return start === null || end === null || start >= end ? null : { start, end };
}
