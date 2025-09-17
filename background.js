function initializeExtension() {
  chrome.storage.sync.set({ highlightColor: '#ffff00' });
  chrome.storage.session.set({ activeMode: 'none' });
  updateIcon('none');
}

chrome.runtime.onInstalled.addListener(() => {
  initializeExtension();
});

chrome.runtime.onStartup.addListener(() => {
  initializeExtension();
});

initializeExtension();

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' && tab.active) {
    chrome.storage.session.set({ activeMode: 'none' });
    updateIcon('none');
  }
});


chrome.commands.onCommand.addListener(async (command) => {
  if (command === "save-highlights") {
    initiateSaveProcess();
    return;
  }
  
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;

  const currentData = await chrome.storage.session.get('activeMode');
  let currentMode = currentData.activeMode || 'none';
  let newMode = 'none';

  switch (command) {
    case 'toggle-highlight-mode':
      newMode = currentMode === 'highlight' ? 'none' : 'highlight';
      break;
    case 'clear-all-highlights':
      chrome.tabs.sendMessage(tab.id, { action: 'clear-all-highlights' });
      return;
  }

  await chrome.storage.session.set({ activeMode: newMode });
  updateIcon(newMode);
  chrome.tabs.sendMessage(tab.id, { action: 'mode-changed', newMode: newMode });
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "trigger-save") {
    initiateSaveProcess();
  }
});

async function initiateSaveProcess() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;

  console.log("initiateSaveProcess: sending get-highlights-text to tab", tab.id);
  chrome.tabs.sendMessage(tab.id, { action: "get-highlights-text" }, (response) => {
    if (chrome.runtime.lastError) {
      console.error("Unable to communicate with the content script:", chrome.runtime.lastError.message);
      return;
    }
    console.log("background: received response from content:", response);

    if (!response || !response.texts) {
      console.log("Not found saved highlights");
      return;
    }

    let payload = response.texts;
    if (Array.isArray(payload)) {
      payload = payload.join("\n\n");
    } else {
      payload = String(payload);
    }

    if (payload.length === 0) {
      console.log("skipping save when highlighted text is empty");
      return;
    }

    saveToFile(payload);
  });
}

function updateIcon(mode) {
  let iconPath;
  if (mode === 'highlight') {
    iconPath = {
      16: "icons/icon16.png",
      48: "icons/icon48.png",
      128: "icons/icon128.png"
    };
  } else {
    iconPath = {
      16: "icons/off16.png",
      48: "icons/off48.png",
      128: "icons/off128.png"
    };
  }
  chrome.action.setIcon({ path: iconPath });
}

function saveToFile(content) {
  console.log("saveToFile: content length =", content.length);

  const MAX_BYTES = 2 * 1024 * 1024;
  const approxBytes = new Blob([content]).size;
  if (approxBytes > MAX_BYTES) {
    console.warn("The content is large (approximately " + approxBytes + " bytes), data URL may fail. Consider using a background page or other methods to handle it.");
  }

  const filename = 'highlights.txt';
  const dataUrl = 'data:text/plain;charset=utf-8,' + encodeURIComponent(content);

  chrome.downloads.download({
    url: dataUrl,
    filename: filename,
    saveAs: true
  }, (downloadId) => {
    if (chrome.runtime.lastError) {
      console.error("chrome.downloads.download failed:", chrome.runtime.lastError.message);
    } else {
      console.log("Download task has been created, ID:", downloadId);
    }
  });
}
