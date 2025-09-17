document.addEventListener('DOMContentLoaded', () => {
    const colorPicker = document.getElementById('colorPicker');
    const saveHighlightsBtn = document.getElementById('saveHighlightsBtn');
    const goToShortcutsBtn = document.getElementById('goToShortcutsBtn');

    chrome.storage.sync.get('highlightColor', (data) => {
        if (data.highlightColor) {
            colorPicker.value = data.highlightColor;
        }
    });

    colorPicker.addEventListener('input', () => {
        const color = colorPicker.value;
        chrome.storage.sync.set({ highlightColor: color });
    });

    saveHighlightsBtn.addEventListener('click', () => {
        chrome.runtime.sendMessage({ action: "trigger-save" });
        window.close();
    });

    goToShortcutsBtn.addEventListener('click', () => {
        chrome.tabs.create({ url: 'edge://extensions/shortcuts' });
    });
});