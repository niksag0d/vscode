// Desktop VS Code injects this script into the workbench through Custom CSS and JS Loader.
// Keep all state private. VS Code still handles scrolling, focus and keyboard input.
(() => {
    'use strict';

    const CONFIG = {
        fadeRows: 2,           // Full shadow after two standard rows have scrolled past.
        fallbackRowHeight: 22 // CSS pixels, used only before Monaco has measured a row.
    };

    const SELECTORS = {
        picker: '.monaco-workbench .quick-input-widget',
        rows: '.quick-input-list .monaco-list .monaco-list-rows',
        firstRow: '.monaco-list-row[data-index="0"]',
        row: '.monaco-list-row'
    };
    const progressProperty = '--palette-scroll-progress';
    const attached = new WeakSet();

    // Ease in and out at the ends. Half the scroll distance gives half the shadow.
    function smoothstep(fraction) {
        const t = Math.max(0, Math.min(1, fraction));
        return t * t * (3 - 2 * t);
    }

    function watchPicker(picker) {
        if (attached.has(picker)) return;
        attached.add(picker);

        let rows = null;
        let list = null;
        let rowHeight = CONFIG.fallbackRowHeight;

        function updateFade() {
            if (!list || !rows) return;

            // Monaco moves the virtual rows with a negative inline top offset.
            // The native scrollTop of the surrounding element can stay at zero.
            const offset = Math.max(0, -parseFloat(rows.style.top) || 0);
            const distance = Math.max(1, CONFIG.fadeRows * rowHeight);
            const progress = smoothstep(offset / distance).toFixed(4);

            // The CSS transition animates both layers. Avoid redundant style writes
            // once the shadow is saturated, even during long scrolls.
            if (list.style.getPropertyValue(progressProperty) !== progress) {
                list.style.setProperty(progressProperty, progress);
            }
        }

        function measureRows() {
            // The first item may be recycled when it scrolls out of view.
            // Prefer the inline height to avoid a layout read on every scroll tick.
            const row = rows.querySelector(SELECTORS.firstRow) || rows.querySelector(SELECTORS.row);
            rowHeight = parseFloat(row?.style.height) || row?.offsetHeight || CONFIG.fallbackRowHeight;
        }

        const scrollObserver = new MutationObserver(records => {
            if (records.some(record => record.type === 'childList')) measureRows();
            updateFade();
        });

        function bindRows() {
            const next = picker.querySelector(SELECTORS.rows);
            if (rows === next) return;

            // A picker can replace its list when the provider or query changes.
            scrollObserver.disconnect();
            list?.style.removeProperty(progressProperty);
            rows = next;
            list = rows?.closest('.monaco-list');
            if (!list) return;

            scrollObserver.observe(rows, {
                attributes: true,
                attributeFilter: ['style'],
                childList: true
            });
            measureRows();
            updateFade();
        }

        // Watch only this picker for a late or replacement row container.
        // Recycled row contents do not require a new search while it is still attached.
        const structureObserver = new MutationObserver(() => {
            if (!rows || !picker.contains(rows)) bindRows();
        });
        structureObserver.observe(picker, { childList: true, subtree: true });
        bindRows();
    }

    // Some pickers are created lazily. Listen for focus instead of observing every
    // change in the editor, Explorer and terminal. Also handle an already open picker.
    document.addEventListener('focusin', event => {
        const picker = event.target.closest?.(SELECTORS.picker);
        if (picker) watchPicker(picker);
    }, true);
    document.querySelectorAll(SELECTORS.picker).forEach(watchPicker);
})();
