document.addEventListener('DOMContentLoaded', () => {
    const shortcutsListDiv = document.getElementById('shortcuts-list');
    const goToShortcutsBtn = document.getElementById('goToShortcuts');

    chrome.commands.getAll((commands) => {
        if (commands && commands.length > 0) {
            let html = '';
            commands.forEach(command => {
                if (!command.description) return;
                html += `
                    <div class="shortcut-item">
                        <span class="command-name">${command.description}:</span>
                        <span class="shortcut-key">${command.shortcut || 'Not set'}</span>
                    </div>
                `;
            });
            shortcutsListDiv.innerHTML = html;
        }
    });

    goToShortcutsBtn.addEventListener('click', () => {
        chrome.tabs.create({ url: 'edge://extensions/shortcuts' });
    });
});
