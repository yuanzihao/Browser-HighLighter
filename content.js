let currentMode = 'none';

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "mode-changed") {
    currentMode = request.newMode;
    return;
  }

  if (request.action === "clear-all-highlights") {
    clearAllHighlights();
    return;
  }

  if (request.action === "get-highlights-text") {
    const textsArray = getAllHighlightedTexts();

    let payload;
    if (Array.isArray(textsArray)) {
      payload = textsArray.join("\n\n");
    } else if (typeof textsArray === 'string') {
      payload = textsArray;
    } else {
      payload = String(textsArray || '');
    }

    console.log("content.js: returning highlights text (length)", payload.length);
    sendResponse({ texts: payload });

    return true;
  }
});

document.addEventListener('mouseup', () => {
  if (currentMode === 'none') return;

  const selection = window.getSelection();
  if (selection && !selection.isCollapsed) {
    setTimeout(() => {
      if (currentMode === 'highlight') {
        highlightSelection(selection);
      } else if (currentMode === 'unhighlight') {
        removeHighlightFromSelection(selection);
      }
    }, 0);
  }
});

function _walkerRoot(range) {
  const cac = range.commonAncestorContainer;
  return cac.nodeType === Node.TEXT_NODE ? cac.parentNode : cac;
}

function getTextNodesInRange(range) {
  const fragment = range.cloneContents();
  const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT, null, false);
  const nodes = [];
  let node;
  while ((node = walker.nextNode())) {
    nodes.push(node);
  }
  return nodes;
}

function mergeWithSiblings(node) {
  if (!node || !node.parentNode) return node;

  let next = node.nextSibling;
  while (next && isSimilarHighlight(node, next)) {
    while (next.firstChild) {
      node.appendChild(next.firstChild);
    }
    const toRemove = next;
    next = next.nextSibling;
    toRemove.parentNode.removeChild(toRemove);
  }

  let prev = node.previousSibling;
  while (prev && isSimilarHighlight(node, prev)) {
    while (node.firstChild) {
      prev.appendChild(node.firstChild);
    }
    const toRemove = node;
    node = prev;
    prev = node.previousSibling;
    toRemove.parentNode.removeChild(toRemove);
  }

  node.normalize();
  return node;
}

function isSimilarHighlight(nodeA, nodeB) {
  if (!nodeA || !nodeB || nodeA.nodeType !== Node.ELEMENT_NODE || nodeB.nodeType !== Node.ELEMENT_NODE) {
    return false;
  }
  return (
    nodeA.tagName === 'SPAN' &&
    nodeB.tagName === 'SPAN' &&
    nodeA.className === 'super-highlighter-mark' &&
    nodeB.className === 'super-highlighter-mark' &&
    nodeA.style.backgroundColor === nodeB.style.backgroundColor
  );
}


async function highlightSelection(selection) {
  if (!selection || selection.rangeCount === 0) return;

  let color = "#ffff00";
  try {
    color = await new Promise((resolve) => {
      chrome.storage.sync.get("highlightColor", (data) => {
        resolve(data.highlightColor || "#ffff00");
      });
    });
  } catch (e) {
    console.warn("Super Highlighter: Failed to read color, using default yellow", e);
  }

  const virtualNode = document.createElement('span');
  virtualNode.className = 'super-highlighter-mark';
  virtualNode.style.backgroundColor = color;
  virtualNode.style.color = 'black';

  const ranges = [];
  for (let i = 0; i < selection.rangeCount; i++) {
    ranges.push(selection.getRangeAt(i));
  }

  const allCreatedHighlights = new Set();

  for (const range of ranges) {
    if (range.collapsed) continue;
    const walkerRoot = (range.commonAncestorContainer && range.commonAncestorContainer.nodeType === Node.TEXT_NODE)
      ? range.commonAncestorContainer.parentNode
      : range.commonAncestorContainer;

    if (!walkerRoot) continue;

    const walker = document.createTreeWalker(
      walkerRoot,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode: (node) => {
          return range.intersectsNode(node) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
        }
      }
    );

    const textNodes = [];
    while (walker.nextNode()) {
      textNodes.push(walker.currentNode);
    }
    
    for (const node of textNodes) {
      const parent = node.parentNode;
      if (!parent) continue;

      if (isSimilarHighlight(parent, virtualNode)) {
        continue;
      }

      let startOffset, endOffset;
      const isStartNode = node === range.startContainer;
      const isEndNode = node === range.endContainer;

      if (isStartNode && isEndNode) {
        startOffset = range.startOffset;
        endOffset = range.endOffset;
      } else if (isStartNode) {
        startOffset = range.startOffset;
        endOffset = node.nodeValue.length;
      } else if (isEndNode) {
        startOffset = 0;
        endOffset = range.endOffset;
      } else {
        startOffset = 0;
        endOffset = node.nodeValue.length;
      }

      if (startOffset >= endOffset) continue;

      try {
        let working = node;
        if (endOffset < working.nodeValue.length) {
          working.splitText(endOffset);
        }

        let middleNode;
        if (startOffset > 0) {
          middleNode = working.splitText(startOffset);
        } else {
          middleNode = working;
        }

        if (!middleNode || middleNode.nodeType !== Node.TEXT_NODE || middleNode.nodeValue === '') {
          continue;
        }

        const wrapper = document.createElement('span');
        wrapper.className = 'super-highlighter-mark';
        wrapper.dataset.superHighlighter = '1';
        wrapper.style.backgroundColor = color;
        wrapper.style.color = 'black';
        wrapper.style.display = 'inline';

        const middleParent = middleNode.parentNode;
        if (!middleParent) continue;
        middleParent.replaceChild(wrapper, middleNode);
        wrapper.appendChild(middleNode);

        allCreatedHighlights.add(wrapper);

      } catch (e) {
        console.error("Super Highlighter: Failed to wrap a text segment.", e);
      }
    }
  }


  const finalHighlightNodes = new Set();
  const processedForMerge = new Set();
  for (let hl of allCreatedHighlights) {
    if (hl.parentNode && !processedForMerge.has(hl)) {
      const mergedNode = mergeWithSiblings(hl);
      finalHighlightNodes.add(mergedNode);
      allCreatedHighlights.forEach(originalHl => {
        if (!originalHl.parentNode) {
          processedForMerge.add(originalHl);
        }
      });
    }
  }

  const finalHighlightsArray = Array.from(finalHighlightNodes);

  if (finalHighlightsArray.length > 0) {
    finalHighlightsArray.sort((a, b) => {
      const pos = a.compareDocumentPosition(b);
      if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
      if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
      return 0;
    });

    const firstHighlight = finalHighlightsArray[0];
    const lastHighlight = finalHighlightsArray[finalHighlightsArray.length - 1];

    const newRange = document.createRange();
    newRange.setStartBefore(firstHighlight);
    newRange.setEndAfter(lastHighlight);

    selection.removeAllRanges();
    selection.addRange(newRange);
  }

  const processedForNesting = new Set();
  for (let hl of finalHighlightNodes) {
    if (!hl.parentNode || processedForNesting.has(hl)) continue;

    processedForNesting.add(hl);

    const parent = hl.parentNode;
    if (isSimilarHighlight(hl, parent)) {
      const grandParent = parent.parentNode;
      if (grandParent) {
          while (hl.firstChild) grandParent.insertBefore(hl.firstChild, parent);
          grandParent.removeChild(parent);
          grandParent.normalize();
      }
    }
  }
}

function unwrapElement(el) {
  if (!el || !el.parentNode) return;
  const parent = el.parentNode;
  while (el.firstChild) parent.insertBefore(el.firstChild, el);
  parent.removeChild(el);
  if (parent.normalize) parent.normalize();
}

function createHighlightTooltip() {
  const tooltip = document.createElement("div");
  tooltip.id = "highlight-tooltip";
  tooltip.style.position = "absolute";
  tooltip.style.padding = "4px 8px";
  tooltip.style.background = "rgba(0,0,0,0.85)";
  tooltip.style.color = "#fff";
  tooltip.style.borderRadius = "8px";
  tooltip.style.fontSize = "12px";
  tooltip.style.display = "none";
  tooltip.style.zIndex = "99999";
  tooltip.style.boxShadow = "0 3px 8px rgba(0,0,0,0.25)";
  tooltip.style.whiteSpace = "nowrap";
  tooltip.style.textAlign = "center";

  const btnRemove = document.createElement("button");
  btnRemove.textContent = "undo";
  btnRemove.style.background = "#ff4d4f";
  btnRemove.style.color = "#fff";
  btnRemove.style.border = "none";
  btnRemove.style.padding = "4px 8px";
  btnRemove.style.borderRadius = "6px";
  btnRemove.style.cursor = "pointer";
  btnRemove.style.fontSize = "12px";

  tooltip.appendChild(btnRemove);
  document.body.appendChild(tooltip);

  return { tooltip, btnRemove };
}

const { tooltip, btnRemove} = createHighlightTooltip();
let currentTargetSpan = null;

function showTooltipAt(x, y) {
  const offset = 6;
  tooltip.style.display = "block";
  tooltip.style.left = `${x + window.scrollX + offset}px`;
  tooltip.style.top = `${y + window.scrollY + offset}px`;
}

function hideTooltip() {
  tooltip.style.display = "none";
  currentTargetSpan = null;
}

function bindHighlightHoverEvents() {
  const highlights = document.querySelectorAll('span.super-highlighter-mark[data-super-highlighter="1"]');
  highlights.forEach(span => {
    if (span.dataset.superHighlighterBound === "1") return;
    span.dataset.superHighlighterBound = "1";

    span.addEventListener("mouseenter", (e) => {
      currentTargetSpan = span;
      span.style.textDecoration = "underline";
      span.style.textDecorationColor = "#000000ff";
      span.style.textDecorationThickness = "1.5px";
      showTooltipAt(e.clientX, e.clientY);
    });

    span.addEventListener("mouseleave", () => {
      span.style.textDecoration = "";
      span.style.textDecorationColor = "";
      setTimeout(() => {
        if (!tooltip.matches(":hover")) {
          hideTooltip();
        }
      }, 150);
    });
  });
}

tooltip.addEventListener("mouseleave", () => {
  setTimeout(() => {
    if (currentTargetSpan && !currentTargetSpan.matches(":hover")) {
      currentTargetSpan.style.textDecoration = "";
      currentTargetSpan.style.textDecorationColor = "";
      hideTooltip();
    }
  }, 120);
});


btnRemove.addEventListener("click", () => {
  if (currentTargetSpan) {
    unwrapElement(currentTargetSpan);
    hideTooltip();
  }
});

bindHighlightHoverEvents();

if (typeof highlightSelection === "function") {
  const oldHighlightSelection = highlightSelection;
  highlightSelection = async function(selection) {
    await oldHighlightSelection(selection);
    bindHighlightHoverEvents();
  };
}

async function clearAllHighlights() {
  const highlights = document.querySelectorAll('span.super-highlighter-mark[data-super-highlighter="1"]');
  highlights.forEach(h => {
    const parent = h.parentNode;
    while (h.firstChild) {
      parent.insertBefore(h.firstChild, h);
    }
    parent.removeChild(h);
  });
}



function getAllHighlightedTexts() {
  const selector = 'span.super-highlighter-mark[data-super-highlighter="1"]';
  const highlights = Array.from(document.querySelectorAll(selector));
  const texts = [];
  highlights.forEach(h => {
    const t = (h.textContent || '').trim();
    if (t) texts.push(t);
  });
  return texts;
}
